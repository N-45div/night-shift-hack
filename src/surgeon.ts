import { CommandSubagentRunner, createShellSubagentProfile, InMemorySubagentSessionStore,
  LocalSandbox, SubagentSupervisor, type SubagentSessionRecord } from "@future-agi/omega-core";
import { existsSync, lstatSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { git } from "./target-repo.js";
import { readJson, writeJsonAtomic } from "./telemetry.js";
import type { LeakFinding, PatchAttempt, SlowBleedConfig } from "./types.js";

const exportReason = "Export buffer worker requires streaming architecture redesign beyond safe overnight diff policy; escalated for human review.";

function tirionBinary() {
  if (process.env.TIRION_BIN) return process.env.TIRION_BIN;
  const executable = process.platform === "win32" ? "tirion.exe" : "tirion";
  const paths = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  if (process.env.LOCALAPPDATA) paths.push(join(process.env.LOCALAPPDATA, "Programs", "tirion"));
  return paths.map(dir => join(dir, executable)).find(path => existsSync(path)) ?? executable;
}

function profile(config: SlowBleedConfig, patch: PatchAttempt, task: string) {
  const { leakId, worktree } = patch;
  const fixture = config.workerMode === "test-fixture";
  const output = resolve(config.runDir, leakId + "-tirion");
  const args = fixture ? [fileURLToPath(new URL("./fixture-worker.js", import.meta.url)), leakId] :
    ["-C", worktree, "--prompt-permission-mode", "allow-and-record", "--timeout", "180",
      "--result-file", output + ".json", "-o", output + ".txt", "--prompt", task];
  return createShellSubagentProfile({ id: config.workerMode, command: fixture ? process.execPath : tirionBinary(),
    args, cwd: ".", timeoutMs: 195_000 });
}

function cleanSandbox(root: string) {
  const env: Record<string, string> = {};
  for (const name of ["PATH", "SystemRoot", "LOCALAPPDATA", "APPDATA", "USERPROFILE", "HOME", "TEMP", "TMP"]) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  return new LocalSandbox({ mode: "local", root, inheritEnv: false, env });
}

async function supervise(config: SlowBleedConfig, finding: LeakFinding, patch: PatchAttempt, signal?: AbortSignal) {
  const memoryHint = finding.priorLesson ? ` Omega memory recall: ${finding.priorLesson}.` : "";
  const task = `Fix ${finding.check.route}: ${finding.description}.${memoryHint} Edit only src/${finding.id}.mjs. ` +
    `Preserve behavior and tests. Limit additions plus deletions to ${config.maxChangedLines}. Do not commit.`;
  const path = join(config.runDir, "subagent-sessions.json");
  const store = new InMemorySubagentSessionStore();
  if (existsSync(path)) {
    for (const record of readJson<SubagentSessionRecord[]>(path)) await store.save(record);
  }
  const supervisor = new SubagentSupervisor({ runner: new CommandSubagentRunner(), store });
  try {
    await supervisor.sweepStaleSessions();
    const session = await supervisor.start({ task, signal, stdin: "", profile: profile(config, patch, task),
      sandbox: cleanSandbox(patch.worktree), parent: { runId: config.shiftId, workflowNodeId: "surgeon" } });
    patch.sessionId = session.id;
    writeJsonAtomic(path, await store.list());
    const done = await supervisor.wait(session.id);
    if (done.status !== "succeeded") {
      throw new Error(`Worker ${done.status}: ${done.error || done.result?.stderr.slice(-600) || done.result?.summary}`);
    }
  } finally {
    supervisor.dispose();
    writeJsonAtomic(path, await store.list());
  }
}

function status(dir: string) {
  return git(dir, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored").split("\0").filter(Boolean);
}

function checkHead(patch: PatchAttempt) {
  const { worktree, branch, base, commit } = patch;
  if (git(worktree, "branch", "--show-current").trim() !== branch ||
      git(worktree, "rev-parse", "HEAD").trim() !== (commit ?? base)) {
    throw new Error("Worker changed the expected branch or commit");
  }
}

function inspectDiff(config: SlowBleedConfig, patch: PatchAttempt) {
  const { worktree, base, leakId } = patch;
  const file = `src/${leakId}.mjs`;
  const stats = git(worktree, "diff", "--numstat", "--no-renames", base, "--").trim().split("\t");
  const lines = Number(stats[0]) + Number(stats[1]);
  if (stats.length !== 3 || stats[2] !== file || !lstatSync(join(worktree, file)).isFile()) {
    throw new Error(`Only edits to ${file} are permitted`);
  }
  if (!Number.isSafeInteger(lines) || lines <= 0 || lines > config.maxChangedLines) {
    throw new Error(`Patch size ${lines} outside 1–${config.maxChangedLines} changed lines`);
  }
  return git(worktree, "diff", "--no-color", "--no-ext-diff", base, "--");
}

export function verifyPatch(config: SlowBleedConfig, patch: PatchAttempt) {
  checkHead(patch);
  if (!patch.commit || status(patch.worktree).length || inspectDiff(config, patch) !== patch.diff) {
    throw new Error("Worktree differs from the reviewed patch");
  }
}

function commitPatch(config: SlowBleedConfig, patch: PatchAttempt) {
  checkHead(patch);
  const { worktree, leakId } = patch;
  const changes = status(worktree);
  const file = `src/${leakId}.mjs`;
  if (changes.length !== 1 || changes[0].slice(3) !== file || !/^( M|M |MM) /.test(changes[0])) {
    throw new Error(`Expected one edit to ${file}. Tests and other files are protected. Found ${changes.join(", ") || "no changes"}`);
  }
  patch.diff = inspectDiff(config, patch);
  git(worktree, "add", "--", file);
  git(worktree, "commit", "-m", `fix: stop ${leakId} resource retention`, "--", file);
  patch.commit = git(worktree, "rev-parse", "HEAD").trim();
  verifyPatch(config, patch);
}

function hasBranch(config: SlowBleedConfig, branch: string) {
  return Boolean(git(config.target, "branch", "--list", branch).trim());
}

export function discard(config: SlowBleedConfig, patch: PatchAttempt) {
  if (existsSync(patch.worktree)) git(config.target, "worktree", "remove", "--force", patch.worktree);
  if (hasBranch(config, patch.branch)) git(config.target, "branch", "-D", patch.branch);
}

export function escalate(config: SlowBleedConfig, patch: PatchAttempt, error: unknown) {
  patch.status = "escalated";
  patch.reason = error instanceof Error ? error.message : String(error);
  discard(config, patch);
}

export function planRepair(config: SlowBleedConfig, finding: LeakFinding): PatchAttempt {
  const name = `fix-${finding.id}-${config.shiftId}`;
  const patch: PatchAttempt = { leakId: finding.id, branch: "slowbleed/" + name, worktree: resolve(config.runDir, "../../.worktrees", name),
    base: git(config.target, "rev-parse", "HEAD").trim(), diff: "", status: "pending" };
  if (existsSync(patch.worktree) || hasBranch(config, patch.branch)) {
    patch.status = "escalated";
    patch.reason = "Repair branch or worktree already exists. Preserved the existing checkout.";
  }
  return patch;
}

export async function repair(config: SlowBleedConfig, finding: LeakFinding, patch: PatchAttempt, signal?: AbortSignal) {
  if (patch.status !== "pending" || patch.commit) return;
  git(config.target, "worktree", "add", "-b", patch.branch, patch.worktree, patch.base);
  try {
    if (finding.id === "export" || finding.check.route === "/reports/export") throw new Error(exportReason);
    if (finding.classification !== "confirmed_leak") throw new Error("Probe did not confirm a leak with sufficient confidence.");
    await supervise(config, finding, patch, signal);
    signal?.throwIfAborted();
    commitPatch(config, patch);
  } catch (error) {
    signal?.throwIfAborted();
    escalate(config, patch, error);
  }
}
