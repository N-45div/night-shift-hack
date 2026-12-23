import { AgentWorkflowRunner, defineWorkflow, inputStep, outputStep, toolStep,
  type AgentWorkflowCheckpoint } from "@future-agi/omega-core";
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { diagnose } from "./bisector.js";
import { generateReport } from "./report.js";
import { watch } from "./soak-runner.js";
import { gatekeep, querySonar } from "./sonar-gate.js";
import { discard, planRepair, repair } from "./surgeon.js";
import { appendJsonLine, classifyLeak, readJournal, readJson, regress, writeJsonAtomic } from "./telemetry.js";
import type { ShiftCheckpoint, ShiftEvent, SlowBleedConfig, Step } from "./types.js";

const steps: Step[] = ["watchman", "coroner", "surgeon", "gatekeeper", "reporter"];

interface WorkflowOptions {
  resume?: boolean;
  signal?: AbortSignal;
  crashHook?: (step: Step, state: ShiftCheckpoint) => void | Promise<void>;
}

function save(state: ShiftCheckpoint) {
  writeJsonAtomic(join(state.config.runDir, "checkpoint.json"), state);
}

function log(state: ShiftCheckpoint, type: string, message: string, step = state.activeStep) {
  const timestamp = Date.now();
  const { runDir } = state.config;
  const event: ShiftEvent = { timestamp, type, message, step };
  appendJsonLine(join(runDir, "events.jsonl"), event);
  appendFileSync(join(runDir, "night-shift.log"), `${new Date(timestamp).toISOString()} [${step ?? "shift"}] ${message}\n`);
}

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

function initialize(config: SlowBleedConfig, resume?: boolean): ShiftCheckpoint {
  const path = join(config.runDir, "checkpoint.json");
  if (!resume) {
    if (existsSync(path)) throw new Error("Checkpoint exists. Use --resume or choose a new shift ID.");
    return { config, pid: process.pid, startedAt: Date.now(), completedSteps: [], completedCycles: 0,
      stepExecutionCounts: { watchman: 0, coroner: 0, surgeon: 0, gatekeeper: 0, reporter: 0 },
      recoveries: [], findings: [], attempts: [] };
  }
  const state = readJson<ShiftCheckpoint>(path);
  if (state.finishedAt) return state;
  if (state.pid !== process.pid && alive(state.pid)) throw new Error(`Shift is still running under PID ${state.pid}`);
  readJournal(join(config.runDir, "events.jsonl"), true);
  if (state.activeStep && state.pid !== process.pid) {
    state.recoveries.push(Date.now());
    log(state, "crash_recovered", `Process interrupted at step ${state.activeStep}; resumed from checkpoint without repeating finished steps`);
  }
  state.pid = process.pid;
  return state;
}

async function watchman(state: ShiftCheckpoint, signal?: AbortSignal) {
  const samples = await watch(state.config, cycle => {
    if (cycle <= state.completedCycles) return;
    state.completedCycles = cycle;
    save(state);
    log(state, "soak_cycle", `Watchman recorded cycle ${cycle}`);
  }, signal);
  state.classification = classifyLeak(regress(samples), state.config.thresholds);
  log(state, "classification", `Mixed traffic: ${state.classification}`);
}

async function coroner(state: ShiftCheckpoint, signal?: AbortSignal) {
  for (const route of state.config.routes) {
    if (state.findings.some(f => f.check.route === route)) continue;
    const finding = await diagnose(state.config, route, signal);
    state.findings.push(finding);
    save(state);
    const recalled = finding.recalledMemoryIds?.length ? ` · recalled ${finding.recalledMemoryIds.length} Omega episodes` : "";
    log(state, "diagnosis", `${route} · ${finding.classification} · ${finding.description}${recalled}`);
  }
}

async function surgeon(state: ShiftCheckpoint, signal?: AbortSignal) {
  const { config, attempts } = state;
  for (const finding of state.findings) {
    signal?.throwIfAborted();
    if (finding.classification === "healthy") continue;
    const existing = attempts.find(a => a.leakId === finding.id);
    if (existing && (existing.status !== "pending" || existing.commit)) continue;
    // Only retry a workspace reserved by this checkpoint, never a pre-existing checkout.
    if (existing) discard(config, existing);
    const patch = existing ?? planRepair(config, finding);
    if (!existing) attempts.push(patch);
    save(state);
    await repair(config, finding, patch, signal);
    save(state);
    log(state, "repair", `${finding.id} · ${patch.reason ?? patch.commit}`);
  }
}

async function gatekeeper(state: ShiftCheckpoint, signal?: AbortSignal) {
  state.sonar ??= await querySonar(signal);
  save(state);
  log(state, "sonar", state.sonar.status + " · " + state.sonar.reason);
  for (const patch of state.attempts) {
    signal?.throwIfAborted();
    if (patch.status !== "pending") continue;
    const finding = state.findings.find(f => f.id === patch.leakId);
    if (!finding) throw new Error(`Missing finding for ${patch.leakId}`);
    const samples = await gatekeep(state.config, finding, patch, state.sonar, signal);
    save(state);
    const outcome = patch.reason ?? `${samples.length} confirmation samples · ${patch.receiptId}`;
    log(state, patch.status, `${finding.id} · ${outcome}`);
  }
}

const tasks = {
  watchman,
  coroner,
  surgeon,
  gatekeeper,
  reporter: (state: ShiftCheckpoint, signal?: AbortSignal) => generateReport(state, signal)
};

async function execute(step: Step, state: ShiftCheckpoint, options: WorkflowOptions) {
  if (state.completedSteps.includes(step)) throw new Error(`Refusing to repeat ${step}`);
  state.activeStep = step;
  state.stepExecutionCounts[step]++;
  save(state);
  log(state, "step_started", `Started ${step}`);
  await options.crashHook?.(step, state);
  const [name, ms] = (process.env.SLOWBLEED_PAUSE_BEFORE_STEP ?? "").split(":");
  if (name === step) await delay(Number(ms ?? 30000), undefined, { signal: options.signal });
  options.signal?.throwIfAborted();
  await tasks[step](state, options.signal);
  return { step };
}

function checkpoint(state: ShiftCheckpoint, omega: AgentWorkflowCheckpoint) {
  // Keep the previous runnable frontier if a tool aborts or fails.
  if (omega.phase === "failed") return;
  state.omega = omega;
  state.completedSteps = steps.filter(step => omega.completedNodeIds.includes(step));
  const step = state.activeStep;
  if (step && state.completedSteps.includes(step)) delete state.activeStep;
  if (omega.phase === "finished") state.finishedAt = Date.now();
  save(state);
  log(state, "checkpoint", `Superstep ${omega.superstep} · ${omega.phase} · ${omega.completedNodeIds.join(", ")}`, step);
}

export async function runShift(config: SlowBleedConfig, options: WorkflowOptions = {}) {
  const state = initialize(config, options.resume);
  if (state.finishedAt) return state;
  save(state);
  const tools = steps.map(step => toolStep(step, {
    name: step, description: `Run SlowBleed ${step}`, inputSchema: { type: "object" },
    execute: () => execute(step, state, options)
  }, { arguments: {}, failOnError: true }));
  const graph = defineWorkflow({ id: "slowbleed", name: "SlowBleed", steps: [inputStep(), ...tools, outputStep()] });
  // Checkpoint the full domain state with the graph frontier. Interrupted tools resume from
  // their own durable cycles and attempts, so an independent tool replay cache is unsafe.
  const runner = new AgentWorkflowRunner({ durability: "sync", journal: false, onCheckpoint: omega => checkpoint(state, omega) });
  for (const tool of graph.tools) runner.runtime.tools.register(tool);
  const input = { input: { shiftId: config.shiftId }, signal: options.signal };
  const result = state.omega ? await runner.resume(graph.workflow, input, { checkpoint: state.omega }) :
    await runner.run(graph.workflow, input);
  options.signal?.throwIfAborted();
  if (result.status !== "succeeded") {
    const error = result.steps.find(s => s.status === "failed")?.error ?? result.status;
    log(state, "failed", error);
    throw new Error(`Shift failed at ${state.activeStep}: ${error}`);
  }
  return state;
}
