import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyOmegaEvidenceIntegrity, verifyPromotionChain, type PromotionLedgerEntry,
  type SubagentSessionRecord } from "@future-agi/omega-core";
import { diagnose, probeLimits } from "../src/bisector.js";
import { gatekeep, querySonar } from "../src/sonar-gate.js";
import { planRepair, repair } from "../src/surgeon.js";
import { git } from "../src/target-repo.js";
import { classifyLeak, readJson, regress } from "../src/telemetry.js";
import type { PatchAttempt, ShiftCheckpoint, TelemetrySample } from "../src/types.js";
import { runShift } from "../src/workflow.js";
import { fixture } from "./helpers.js";

function checkBranch(state: ShiftCheckpoint, a: PatchAttempt) {
  const { config } = state;
  assert.equal(a.status, "verified", a.reason);
  assert.equal(a.branch, `slowbleed/fix-${a.leakId}-${config.shiftId}`);
  assert.equal(git(a.worktree, "branch", "--show-current").trim(), a.branch);
  assert.equal(git(a.worktree, "diff", a.base, "HEAD"), a.diff);
  assert.equal(git(a.worktree, "diff", "--name-only", a.base, "HEAD").trim(), `src/${a.leakId}.mjs`);
  const finding = state.findings.find(f => f.id === a.leakId)!;
  const samples = readJson<TelemetrySample[]>(join(config.runDir, a.leakId + "-confirmation.json"));
  assert.equal(samples.length, finding.check.bursts + 1);
  assert.deepEqual(a.after, regress(samples));
  assert.equal(classifyLeak(a.after, probeLimits(config, finding.check, samples), [finding.check.signal]), "healthy");
  const proof = readJson(join(config.runDir, a.leakId + "-proof.json"));
  const integrity = verifyOmegaEvidenceIntegrity(proof);
  assert.equal(integrity.state, "verified");
  assert.equal(integrity.digest, a.receiptId);
  const tests = readJson<{ tap: string }>(join(config.runDir, a.leakId + "-tests.json"));
  assert.match(tests.tap, /# pass 4\b/);
}

function checkEvidence(state: ShiftCheckpoint) {
  const { runDir } = state.config;
  const sessions = readJson<SubagentSessionRecord[]>(join(runDir, "subagent-sessions.json"));
  assert.equal(sessions.length, 3);
  for (const session of sessions) {
    assert.equal(session.result?.evidence.sandboxMode, "local");
    assert.equal(session.status, "succeeded");
    assert.doesNotMatch(session.task, /reports\/export/);
  }
  const ledger = readJson<PromotionLedgerEntry[]>(join(runDir, "promotion-ledger.json"));
  assert.equal(ledger.length, 3);
  assert.equal(verifyPromotionChain(ledger).valid, true);
  for (const { decision } of ledger) {
    assert.equal(decision.decision, "promote");
    const patch = state.attempts.find(a => a.decisionId === decision.id);
    assert.ok(patch?.receiptId);
    assert.deepEqual(decision.proofReceiptRefs, [patch.receiptId]);
  }
}

function checkReports(runDir: string) {
  for (const filename of ["morning-report.html", "morning-report.md"]) {
    const report = readFileSync(join(runDir, filename), "utf8");
    assert.equal(report, readFileSync(join(runDir, "../../reports", filename), "utf8"));
    assert.match(report, /Good morning/);
    assert.match(report, /streaming architecture redesign/);
    assert.match(report, /UNCONFIGURED_LOCAL/);
    assert.match(report, /Omega Proof Receipt/);
  }
  const page = readFileSync(join(runDir, "morning-report.html"), "utf8");
  assert.match(page, /<svg[^>]*aria-label="ECG/);
  assert.match(page, /POST-PATCH CONFIRMATION FLATLINE/);
  assert.equal(page.match(/<details>/g)?.length, 6);
  assert.match(page, /RED on main → GREEN on branch/);
  assert.match(page, /diff --git a\/src\/streams.mjs/);
  assert.doesNotMatch(page, /<script|<link/);
}

test("durable shift verifies three independent repairs and refuses the export redesign", async t => {
  const config = fixture(t);
  const base = git(config.target, "rev-parse", "main");
  const request = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    if (url.startsWith("https://sonarcloud.io/")) throw new Error("offline test");
    return request(url, init);
  });
  const state = await runShift(config);
  assert.equal(state.sonar?.status, "UNCONFIGURED_LOCAL");
  assert.deepEqual(state.completedSteps, ["watchman", "coroner", "surgeon", "gatekeeper", "reporter"]);
  assert.equal(state.omega?.phase, "finished");
  assert.equal(state.attempts.length, 4);
  for (const a of state.attempts.slice(0, 3)) checkBranch(state, a);
  const refused = state.attempts[3];
  assert.equal(refused.leakId, "export");
  assert.equal(refused.status, "escalated");
  assert.equal(refused.sessionId, undefined);
  assert.equal(existsSync(refused.worktree), false);
  assert.equal(git(config.target, "branch", "--list", refused.branch), "");
  assert.equal(git(config.target, "rev-parse", "main"), base);
  assert.equal(git(config.target, "status", "--porcelain"), "");
  checkEvidence(state);
  checkReports(config.runDir);
  assert.deepEqual((await runShift(config, { resume: true })).stepExecutionCounts, state.stepExecutionCounts);
});

test("rejects a changed test and removes the worktree and branch", async t => {
  const config = fixture(t);
  const finding = await diagnose(config, "/streams/events");
  const patch = planRepair(config, finding);
  await repair(config, finding, patch);
  assert.ok(patch.commit, patch.reason);
  appendFileSync(join(patch.worktree, "server.test.mjs"), "\n// unexpected change\n");
  await gatekeep(config, finding, patch, { status: "UNCONFIGURED_LOCAL", reason: "offline test" });
  assert.equal(patch.status, "escalated");
  assert.match(patch.reason ?? "", /differs from the reviewed patch/);
  assert.equal(existsSync(patch.worktree), false);
  assert.equal(git(config.target, "branch", "--list", patch.branch), "");
});

test("a repair over the line budget is rejected before commit", async t => {
  const config = { ...fixture(t), maxChangedLines: 1 };
  const finding = await diagnose(config, "/invoices/create");
  const patch = planRepair(config, finding);
  await repair(config, finding, patch);
  assert.equal(patch.status, "escalated");
  assert.match(patch.reason ?? "", /Patch size/);
  assert.equal(patch.commit, undefined);
  assert.equal(existsSync(patch.worktree), false);
  assert.equal(git(config.target, "branch", "--list", patch.branch), "");
});

test("Sonar uses project status and unresolved total, even when the gate fails", async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    return Response.json(url.includes("qualitygates") ? { projectStatus: { status: "ERROR" } } : { paging: { total: 19 } });
  });
  const gate = await querySonar();
  assert.equal(gate.status, "ERROR");
  assert.equal(gate.issues, 19);
  assert.match(urls[1], /resolved=false&ps=1/);
});
