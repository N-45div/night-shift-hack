import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { FileMemoryStore, InMemoryMemoryStore, type MemorySnapshotBundle } from "@future-agi/omega-memory";
import { diagnose } from "../src/bisector.js";
import { watch } from "../src/soak-runner.js";
import { runUnitTests } from "../src/target-repo.js";
import { classifyLeak, readJson, regress } from "../src/telemetry.js";
import { fixture } from "./helpers.js";

async function episode(dir: string, id: string, memoryId: string) {
  const path = join(dir, id + "-episode");
  if (existsSync(path + ".snapshot.json")) {
    const store = new InMemoryMemoryStore();
    await store.restoreSnapshot(readJson<MemorySnapshotBundle>(path + ".snapshot.json"));
    return store.get(memoryId);
  }
  return new FileMemoryStore(path + ".json").get(memoryId);
}

test("LedgerFlow passes its unit tests while all four routes retain resources", async t => {
  const config = fixture(t);
  assert.match(runUnitTests(config.target), /health and resource counters/);
  const cycles: number[] = [];
  const samples = await watch(config, cycle => cycles.push(cycle));
  assert.deepEqual(cycles, [1, 2, 3, 4, 5]);
  const fit = regress(samples);
  assert.equal(classifyLeak(fit), "confirmed_leak");
  assert.ok(fit.heap.slope > 0 && fit.handles.slope > 0);
  for (const route of config.routes) {
    const f = await diagnose(config, route);
    assert.equal(f.classification, "confirmed_leak", route);
    assert.ok(f.memoryId);
    const record = await episode(config.runDir, f.id, f.memoryId);
    assert.equal(record?.kind, "episodic");
    assert.ok(record?.content.includes(route));
  }
});

test("Watchman resumes past the last committed sample and trims a torn tail", async t => {
  const config = fixture(t);
  const stop = new AbortController();
  await assert.rejects(watch(config, n => {
    if (n === 2) stop.abort();
  }, stop.signal), { name: "AbortError" });
  appendFileSync(join(config.runDir, "telemetry.jsonl"), '{"cycle":3');
  const samples = await watch(config, () => undefined);
  assert.deepEqual(samples.map(s => s.cycle), [1, 2, 3, 4, 5]);
  assert.notEqual(samples[1].pid, samples[2].pid);
});
