import { FileMemoryStore, InMemoryMemoryStore, type MemorySnapshotBundle } from "@future-agi/omega-memory";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { burst, sample, withService } from "./soak-runner.js";
import { classifyLeak, regress, writeJsonAtomic } from "./telemetry.js";
import type { LeakFinding, Reproducer, Route, Signal, SlowBleedConfig, TelemetrySample } from "./types.js";

const diagnoses: Record<Route, [string, Signal, string]> = {
  "/invoices/create": ["invoices", "heap", "Idempotency cache retains full invoice payloads"],
  "/streams/events": ["streams", "listeners", "Disconnected event streams retain invoice listeners"],
  "/webhooks/dispatch": ["webhooks", "handles", "Retry heartbeats outlive acknowledged webhooks"],
  "/reports/export": ["export", "external", "Export worker retains external delivery buffers"]
};

export function reproducer(route: Route): Reproducer {
  const signal = diagnoses[route][1];
  return { route, signal, warmup: signal === "heap" ? 24 : 4, bursts: 6, requests: 5,
    minGrowth: signal === "heap" || signal === "external" ? 0.75 : 2 };
}

export async function probe(target: string, check: Reproducer, signal?: AbortSignal) {
  return withService(target, async url => {
    await burst(url, [check.route], check.warmup);
    const samples = [await sample(url, 0)];
    for (let i = 1; i <= check.bursts; i++) {
      signal?.throwIfAborted();
      const due = Date.now() + 80;
      await burst(url, [check.route], check.requests);
      await delay(Math.max(10, due - Date.now()), undefined, { signal });
      samples.push(await sample(url, i));
    }
    return samples;
  });
}

// Fast probes amplify tiny GC and socket fluctuations when extrapolated to an hour.
// Require the fitted change to exceed the instrument noise floor over the observed span.
export function probeLimits(config: SlowBleedConfig, check: Reproducer, samples: TelemetrySample[]) {
  const last = samples.at(-1);
  const hours = last ? (last.timestamp - samples[0].timestamp) / 3_600_000 : 0;
  if (!(hours > 0)) throw new Error("Probe has no measurable duration");
  const floor = check.minGrowth / hours;
  return { minRSquared: config.thresholds.minRSquared,
    mbPerHour: Math.max(floor, config.thresholds.mbPerHour),
    handlesPerHour: Math.max(floor, config.thresholds.handlesPerHour) };
}

export async function diagnose(config: SlowBleedConfig, route: Route, signal?: AbortSignal): Promise<LeakFinding> {
  const [id, key, description] = diagnoses[route];
  const check = reproducer(route);
  const samples = await probe(config.target, check, signal);
  const before = regress(samples);
  const limits = probeLimits(config, check, samples);
  const classification = classifyLeak(before, limits, [key]);
  const finding: LeakFinding = { id, check, description, before, classification };
  writeJsonAtomic(join(config.runDir, id + "-reproducer.json"), { check, samples, limits, before, classification });
  if (classification === "healthy") return finding;
  const file = join(config.runDir, id + "-episode.json");
  const prior = await recallPriorEpisodes(config.runDir, id);
  if (prior.ids.length) {
    finding.recalledMemoryIds = prior.ids;
    finding.priorLesson = prior.lesson;
  }
  const episode = await writeEpisode(file, { scope: "global", kind: "episodic", importance: 0.9,
    tags: ["slowbleed", config.shiftId, id], content: `${route} ${description} (${classification})`,
    metadata: { shift: config.shiftId, slope: before[key].slope, rSquared: before[key].rSquared, signal: key } });
  finding.memoryId = episode.id;
  return finding;
}

async function recallPriorEpisodes(runDir: string, id: string) {
  const parent = dirname(runDir);
  const current = basename(runDir);
  if (!existsSync(parent)) return { ids: [] as string[], lesson: undefined as string | undefined };
  const ids: string[] = [];
  let lesson: string | undefined;
  const filename = `${id}-episode.snapshot.json`;
  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === current) continue;
    const candidate = join(parent, entry.name, filename);
    if (!existsSync(candidate)) continue;
    const restored = new InMemoryMemoryStore();
    await restored.restoreSnapshot(JSON.parse(readFileSync(candidate, "utf8")) as MemorySnapshotBundle);
    const [record] = await restored.list();
    if (!record) continue;
    ids.push(record.id);
    lesson ??= `Prior shift ${entry.name}: ${record.content}`;
    if (ids.length >= 3) break;
  }
  return { ids, lesson };
}

async function writeEpisode(file: string, input: Parameters<FileMemoryStore["put"]>[0]) {
  const snapshotFile = file.replace(/\.json$/i, ".snapshot.json");
  if (existsSync(snapshotFile)) {
    const restored = new InMemoryMemoryStore();
    await restored.restoreSnapshot(JSON.parse(readFileSync(snapshotFile, "utf8")) as MemorySnapshotBundle);
    const [prior] = await restored.list();
    if (prior) return prior;
  }
  const store = new FileMemoryStore(file);
  const [prior] = await store.list();
  if (prior) return prior;
  try {
    return await store.put(input);
  } catch (error) {
    const failure = error as NodeJS.ErrnoException;
    if (failure.code !== "EPERM" || failure.syscall !== "symlink") throw error;
    // Unprivileged Windows disallows symlink leases used by FileMemoryStore;
    // persist a fingerprinted Omega InMemoryMemoryStore snapshot atomically instead.
    const memory = new InMemoryMemoryStore();
    const record = await memory.put(input);
    const bundle = await memory.exportSnapshot();
    writeJsonAtomic(snapshotFile, bundle);
    const verified = new InMemoryMemoryStore();
    await verified.restoreSnapshot(JSON.parse(readFileSync(snapshotFile, "utf8")) as MemorySnapshotBundle);
    const saved = await verified.get(record.id);
    if (!saved) throw new Error("Omega memory snapshot round-trip failed");
    return saved;
  }
}
