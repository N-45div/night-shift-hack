import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { generateReport } from "./report.js";
import { routes } from "./soak-runner.js";
import { git, materializeTargetGitRepo } from "./target-repo.js";
import { defaults, readJson } from "./telemetry.js";
import type { ShiftCheckpoint, SlowBleedConfig } from "./types.js";
import { runShift } from "./workflow.js";

function newId() {
  return new Date().toISOString().slice(0, 10) + "-" + randomUUID().slice(0, 8);
}

function runDirectory(id: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id)) throw new Error("Invalid shift ID");
  return resolve("runs", id);
}

function loadState(id: string) {
  return readJson<ShiftCheckpoint>(join(runDirectory(id), "checkpoint.json"));
}

function positive(value: string, name: string) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Expected a positive ${name}`);
  return n;
}

function configuration(values: Record<string, string | undefined>): SlowBleedConfig {
  const shiftId = values["shift-id"] ?? newId();
  const runDir = runDirectory(shiftId);
  const workerMode = values["worker-mode"] ?? "tirion";
  if (workerMode !== "tirion" && workerMode !== "test-fixture") throw new Error("Unknown worker mode");
  const durationMinutes = positive(values["duration-minutes"] ?? process.env.SLOWBLEED_SHIFT_MINUTES ?? "372", "duration");
  const cycleSeconds = positive(values["cycle-seconds"] ?? process.env.SLOWBLEED_CYCLE_SECONDS ?? "300", "cycle length");
  const requestsPerRoute = positive(values["requests-per-route"] ?? "8", "request count");
  if (!Number.isSafeInteger(requestsPerRoute)) throw new Error("Request count must be an integer");
  if (existsSync(runDir)) throw new Error("Shift directory already exists. Use --resume or a new ID.");
  const target = values.target ? resolve(values.target) : materializeTargetGitRepo(resolve(".omega-tmp", "targets", shiftId));
  if (git(target, "rev-parse", "--show-prefix").trim() || !existsSync(join(target, "server.mjs"))) {
    throw new Error("Target must be the root of a standalone LedgerFlow Git repository");
  }
  mkdirSync(runDir, { recursive: true });
  return { shiftId, runDir, target, durationMinutes, cycleSeconds, requestsPerRoute, workerMode,
    thresholds: defaults, routes, maxChangedLines: 40 };
}

async function shift(args: string[]) {
  const string = { type: "string" } as const;
  const { values } = parseArgs({ args, options: { "shift-id": string, "duration-minutes": string,
    "cycle-seconds": string, "requests-per-route": string, resume: string, target: string, "worker-mode": string } });
  const config = values.resume === undefined ? configuration(values) : loadState(values.resume).config;
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log(`Shift ${config.shiftId} · ${config.workerMode} · ${config.runDir}`);
  try {
    const state = await runShift(config, { resume: values.resume !== undefined, signal: controller.signal });
    for (const a of state.attempts) console.log(a.leakId, a.status, a.reason ?? a.branch);
    console.log("SonarQube", state.sonar?.status, state.sonar?.reason);
  } catch (error) {
    if (!controller.signal.aborted) throw error;
    console.error(`Shift interrupted. Resume with shift --resume ${config.shiftId}`);
    process.exitCode = 130;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

function launch(args: string[], pause = false) {
  const env = { ...process.env };
  if (pause) env.SLOWBLEED_PAUSE_BEFORE_STEP = "surgeon:60000";
  else delete env.SLOWBLEED_PAUSE_BEFORE_STEP;
  const child = spawn(process.execPath, [import.meta.filename, "shift", ...args], {
    env, stdio: "inherit", windowsHide: true, shell: false
  });
  return { child, exited: once(child, "exit") };
}

function surgeonReady(path: string) {
  if (!existsSync(path)) return false;
  const { activeStep, completedSteps } = readJson<ShiftCheckpoint>(path);
  if (activeStep !== "surgeon") return false;
  if (!completedSteps.includes("watchman") || !completedSteps.includes("coroner")) {
    throw new Error("Surgeon checkpoint was not reached");
  }
  return true;
}

async function pullPlug(id: string) {
  const { child, exited } = launch(["--worker-mode", "test-fixture", "--duration-minutes", "0.05",
    "--cycle-seconds", "1", "--requests-per-route", "4", "--shift-id", id], true);
  const path = join(runDirectory(id), "checkpoint.json");
  const deadline = Date.now() + 120_000;
  try {
    while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
      if (surgeonReady(path)) {
        if (!child.kill("SIGKILL")) throw new Error("Could not kill shift process");
        console.log(`SIGKILL sent to ${child.pid} during surgeon`);
        return;
      }
      await delay(50);
    }
    throw new Error("Surgeon checkpoint was not reached");
  } finally {
    if (!child.killed && child.exitCode === null) child.kill("SIGKILL");
    await exited;
  }
}

async function crashDemo() {
  const id = newId();
  await pullPlug(id);
  const { exited } = launch(["--resume", id]);
  const [code] = await exited;
  const { stepExecutionCounts: counts, recoveries, finishedAt } = loadState(id);
  if (code !== 0 || !finishedAt || counts.watchman !== 1 || counts.coroner !== 1 || !recoveries.length) {
    throw new Error("Crash recovery verification failed");
  }
  for (const ext of ["html", "md"]) {
    if (!existsSync(resolve("reports", "morning-report." + ext))) throw new Error("Missing handover report");
  }
  console.log("PULL_THE_PLUG_VERIFIED", id);
}

async function main() {
  const [, , command, ...args] = process.argv;
  if (command === "shift") return shift(args);
  if (command === "crash-demo") return crashDemo();
  if (command === "report") {
    const { values } = parseArgs({ args, options: { shift: { type: "string" } } });
    if (!values.shift) throw new Error("Expected report --shift <shiftId>");
    await generateReport(loadState(values.shift));
    console.log("Regenerated reports for", values.shift);
    return;
  }
  throw new Error("Expected shift, crash-demo or report --shift <shiftId>");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
