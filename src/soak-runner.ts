import { fork } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { appendJsonLine, readJournal } from "./telemetry.js";
import type { Route, SlowBleedConfig, TelemetrySample } from "./types.js";

export const routes: Route[] = ["/invoices/create", "/streams/events", "/webhooks/dispatch", "/reports/export"];

export async function withService<T>(dir: string, run: (url: string) => Promise<T>) {
  const child = fork(join(dir, "server.mjs"), [], { cwd: dir, execArgv: ["--expose-gc"],
    env: { PORT: "0", SystemRoot: process.env.SystemRoot }, silent: true, windowsHide: true });
  let error = "";
  child.stderr?.on("data", chunk => { error = (error + chunk).slice(-1000); });
  child.stdout?.resume();
  const exited = once(child, "exit");
  try {
    const [address] = await Promise.race([once(child, "message", { signal: AbortSignal.timeout(10000) }), exited]);
    if (!Number.isInteger(address?.port) || !address.port) throw new Error("LedgerFlow failed to start " + error);
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    child.kill("SIGKILL");
    await exited;
  }
}

async function request(url: string, body?: string) {
  const response = await fetch(url, { method: body ? "POST" : "GET", body, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response;
}

async function hit(url: string, route: Route) {
  const id = randomUUID();
  let body: string | undefined;
  if (route === "/invoices/create") body = JSON.stringify({ idempotencyKey: id, amount: 495, memo: "x".repeat(128 * 1024) });
  if (route === "/webhooks/dispatch") body = JSON.stringify({ id });
  const response = await request(url + route, body);
  if (route !== "/streams/events") {
    await response.json();
    return;
  }
  if (!response.body) throw new Error("Missing event stream body");
  const reader = response.body.getReader();
  await reader.read();
  await reader.cancel();
}

export async function burst(url: string, mix: Route[], count: number) {
  for (let i = 0; i < count; i++) {
    for (const route of mix) await hit(url, route);
  }
}

interface Metrics {
  memory: { heapUsed: number; external: number };
  pid: number;
  activeHandles: number;
  listeners: number;
  counters: Record<string, number>;
}
export async function sample(url: string, cycle: number): Promise<TelemetrySample> {
  const data = await (await request(url + "/metrics")).json() as Metrics;
  const requests = Object.values(data.counters).reduce((n, count) => n + count, 0) - data.counters["GET /metrics"];
  return { cycle, timestamp: Date.now(), requests, pid: data.pid, heapUsedMB: data.memory.heapUsed / 2 ** 20,
    externalMB: data.memory.external / 2 ** 20, listeners: data.listeners, activeHandles: data.activeHandles };
}

export function cycleCount(config: SlowBleedConfig) {
  return Math.ceil(config.durationMinutes * 60 / config.cycleSeconds);
}

export async function watch(config: SlowBleedConfig, progress: (cycle: number) => void, signal?: AbortSignal) {
  const path = join(config.runDir, "telemetry.jsonl");
  const samples = readJournal<TelemetrySample>(path, true);
  const total = cycleCount(config);
  if (samples.length) progress(samples.length);
  if (samples.length >= total) return samples;
  return withService(config.target, async url => {
    const start = Date.now();
    const done = samples.length;
    for (let i = done; i < total; i++) {
      signal?.throwIfAborted();
      await burst(url, config.routes, config.requestsPerRoute);
      const elapsed = Math.min(config.durationMinutes * 60000, (i + 1) * config.cycleSeconds * 1000);
      const due = start + elapsed - done * config.cycleSeconds * 1000;
      await delay(Math.max(1, due - Date.now()), undefined, { signal });
      const tick = await sample(url, i + 1);
      appendJsonLine(path, tick);
      samples.push(tick);
      progress(i + 1);
    }
    return samples;
  });
}
