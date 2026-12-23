import { createGroundTruthReceipt, createOmegaEvidenceProofReceipt, createPromotionLedger,
  decidePromotion, type PromotionLedgerEntry } from "@future-agi/omega-core";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { probe, probeLimits } from "./bisector.js";
import { escalate, verifyPatch } from "./surgeon.js";
import { runUnitTests } from "./target-repo.js";
import { manufactureRegressionTest } from "./test-factory.js";
import { classifyLeak, readJson, regress, writeJsonAtomic } from "./telemetry.js";
import type { LeakFinding, PatchAttempt, SlowBleedConfig, SonarGateResult, TelemetrySample } from "./types.js";

interface SonarResponse {
  projectStatus?: { status?: string };
  paging?: { total?: number };
  total?: number;
  errors?: { msg: string }[];
}

function message(reason: unknown): string {
  if (!(reason instanceof Error)) return String(reason);
  return reason.cause ? reason.message + " — " + message(reason.cause) : reason.message;
}

async function sonarRequest(path: string, signal: AbortSignal) {
  const token = process.env.SONAR_TOKEN;
  const response = await fetch("https://sonarcloud.io/api/" + path, { signal, redirect: "error",
    headers: token ? { Authorization: "Bearer " + token } : {} });
  const body = await response.text();
  if (!response.ok) {
    const reason = body.startsWith("{") ? (JSON.parse(body) as SonarResponse).errors?.[0]?.msg : undefined;
    throw new Error(`${path.split("?")[0]} HTTP ${response.status} ${reason || response.statusText}`);
  }
  return JSON.parse(body) as SonarResponse;
}

export async function querySonar(signal?: AbortSignal): Promise<SonarGateResult> {
  const project = process.env.SONAR_PROJECT_KEY || "N-45div_night-shift-hack";
  const key = encodeURIComponent(project);
  const timeout = AbortSignal.timeout(8000);
  const abort = signal ? AbortSignal.any([timeout, signal]) : timeout;
  const [gate, search] = await Promise.allSettled([
    sonarRequest(`qualitygates/project_status?projectKey=${key}`, abort),
    sonarRequest(`issues/search?componentKeys=${key}&resolved=false&ps=1`, abort)
  ]);
  signal?.throwIfAborted();
  if (gate.status === "rejected") return { status: "UNCONFIGURED_LOCAL", reason: `${project} · ${message(gate.reason)}` };
  const value = gate.value.projectStatus?.status;
  const issues = search.status === "fulfilled" ? search.value.paging?.total ?? search.value.total : undefined;
  const count = Number.isSafeInteger(issues) ? `${issues} unresolved issues` : "Issue count unavailable";
  const detail = search.status === "rejected" ? " — " + message(search.reason) : "";
  const reason = `${project} · Quality gate ${value ?? "missing"} · ${count}${detail}`;
  if (!value || value === "NONE") return { status: "UNCONFIGURED_LOCAL", reason, issues };
  return { status: value === "OK" ? "OK" : "ERROR", reason, issues };
}

function openLedger(runDir: string) {
  const path = join(runDir, "promotion-ledger.json");
  const load = () => existsSync(path) ? readJson<PromotionLedgerEntry[]>(path) : [];
  const ledger = createPromotionLedger(() => new Date().toISOString(), { entryStore: {
    load, append: entry => writeJsonAtomic(path, [...load(), entry])
  } });
  if (!ledger.verifyChain().valid) throw new Error("Invalid Omega promotion ledger chain");
  return ledger;
}

interface Check {
  id: string;
  status: "passed" | "failed" | "skipped";
  assertions: string[];
}

function recordDecision(config: SlowBleedConfig, finding: LeakFinding, patch: PatchAttempt, checks: Check[]) {
  const ledger = openLedger(config.runDir);
  const subject = { kind: "patch", id: patch.branch, ref: patch.commit };
  const key = finding.check.signal;
  const evidenceRefs = { before: [finding.id + "-reproducer.json"],
    tests: checks.some(c => c.id === "unit-tests") ? [finding.id + "-tests.json"] : [],
    after: patch.after ? [finding.id + "-confirmation.json"] : [] };
  const proof = createOmegaEvidenceProofReceipt({ surface: "slowbleed-gatekeeper", subject, checks, evidenceRefs,
    metrics: { signal: key, before: finding.before[key].slope, after: patch.after?.[key].slope ?? null },
    metadata: { scope: "local branch", sonar: patch.sonar?.reason ?? "not run" } });
  if (!proof.integrity) throw new Error("Missing Omega proof integrity metadata");
  const receiptId = proof.integrity.digest;
  writeJsonAtomic(join(config.runDir, finding.id + "-proof.json"), proof);
  // Omega execution evidence covers only performed checks. The proof retains skipped cloud checks.
  const receipt = createGroundTruthReceipt({ subject, checks: checks.filter(c => c.status !== "skipped"), evidenceRefs,
    verifier: { id: "gatekeeper", kind: "execution", trustTier: "strong", independent: true } });
  return ledger.record(decidePromotion({ subject, receipts: [receipt], proofReceiptRefs: [receiptId],
    producer: { id: "surgeon", kind: "agent" }, decidedBy: "gatekeeper", rollbackRef: patch.base }));
}

async function localChecks(config: SlowBleedConfig, finding: LeakFinding, patch: PatchAttempt,
  checks: Check[], signal?: AbortSignal) {
  verifyPatch(config, patch);
  const tap = runUnitTests(patch.worktree);
  writeJsonAtomic(join(config.runDir, finding.id + "-tests.json"), { commit: patch.commit, tap });
  checks.push({ id: "unit-tests", status: "passed", assertions: ["node --test --test-reporter=tap server.test.mjs passed"] });
  const samples = await probe(patch.worktree, finding.check, signal);
  writeJsonAtomic(join(config.runDir, finding.id + "-confirmation.json"), samples);
  patch.after = regress(samples);
  const key = finding.check.signal;
  const result = classifyLeak(patch.after, probeLimits(config, finding.check, samples), [key]);
  if (result !== "healthy") throw new Error(`Confirmation failed: ${key} is ${result} (${patch.after[key].slope}/hr)`);
  verifyPatch(config, patch);
  checks.push({ id: "confirmation", status: "passed", assertions: [`${key} classified healthy on ${samples.length} samples`] });
  const generated = manufactureRegressionTest(config, finding, patch);
  patch.generatedTest = generated;
  if (!generated.redOnMain || !generated.greenOnBranch) {
    throw new Error(`Regression test factory check failed (redOnMain=${generated.redOnMain}, greenOnBranch=${generated.greenOnBranch})`);
  }
  checks.push({ id: "regression-test-factory", status: "passed",
    assertions: [`${generated.file} failed on main and passed on ${patch.branch}`] });
  return samples;
}

function cloudCheck(sonar: SonarGateResult): Check {
  const statuses = { OK: "passed", ERROR: "failed", UNCONFIGURED_LOCAL: "skipped" } as const;
  return { id: "sonar-project", status: statuses[sonar.status], assertions: [sonar.reason] };
}

// A process can die after the ledger append but before the workflow checkpoint.
// Restore the original measurements so the proof always refers to the same probe.
function priorDecision(config: SlowBleedConfig, patch: PatchAttempt) {
  const entry = openLedger(config.runDir).list().find(e => e.decision.subject.ref === patch.commit);
  if (!entry) return undefined;
  const { decision } = entry;
  patch.decisionId = decision.id;
  patch.receiptId = decision.proofReceiptRefs?.[0];
  const path = join(config.runDir, patch.leakId + "-confirmation.json");
  const samples = existsSync(path) ? readJson<TelemetrySample[]>(path) : [];
  if (samples.length) patch.after = regress(samples);
  if (decision.decision !== "promote") {
    const failure = decision.groundTruthReceipts[0]?.checks.find(c => c.status === "failed");
    throw new Error(failure?.assertions[0] ?? decision.reason);
  }
  verifyPatch(config, patch);
  patch.status = "verified";
  return samples;
}

export async function gatekeep(config: SlowBleedConfig, finding: LeakFinding, patch: PatchAttempt,
  sonar: SonarGateResult, signal?: AbortSignal): Promise<TelemetrySample[]> {
  const checks: Check[] = [];
  let samples: TelemetrySample[] = [];
  patch.sonar = sonar;
  try {
    const saved = priorDecision(config, patch);
    if (saved) return saved;
  } catch (error) {
    escalate(config, patch, error);
    return samples;
  }
  try {
    samples = await localChecks(config, finding, patch, checks, signal);
  } catch (error) {
    signal?.throwIfAborted();
    checks.push({ id: "local-gate", status: "failed", assertions: [message(error)] });
  }
  checks.push(cloudCheck(sonar));
  try {
    const decision = recordDecision(config, finding, patch, checks);
    patch.receiptId = decision.proofReceiptRefs?.[0];
    patch.decisionId = decision.id;
    const failure = checks.find(check => check.status === "failed");
    if (failure || decision.decision !== "promote") throw new Error(failure?.assertions[0] ?? decision.reason);
    patch.status = "verified";
  } catch (error) {
    escalate(config, patch, error);
  }
  return samples;
}
