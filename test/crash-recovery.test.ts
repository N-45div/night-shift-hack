import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readJournal, readJson } from "../src/telemetry.js";
import type { ShiftCheckpoint, ShiftEvent } from "../src/types.js";
import { temporaryRoot } from "./helpers.js";

test("real SIGKILL during Surgeon resumes the Omega frontier exactly once", t => {
  const cwd = temporaryRoot(t);
  const cli = join(import.meta.dirname, "../src/cli.js");
  const result = spawnSync(process.execPath, [cli, "crash-demo"], {
    cwd, shell: false, encoding: "utf8", windowsHide: true, timeout: 240_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /SIGKILL sent to \d+ during surgeon/);
  const id = /PULL_THE_PLUG_VERIFIED ([\w-]+)/.exec(result.stdout)?.[1];
  assert.ok(id);
  const dir = join(cwd, "runs", id);
  const state = readJson<ShiftCheckpoint>(join(dir, "checkpoint.json"));
  assert.deepEqual(state.stepExecutionCounts, { watchman: 1, coroner: 1, surgeon: 2, gatekeeper: 1, reporter: 1 });
  assert.equal(state.recoveries.length, 1);
  assert.equal(state.omega?.phase, "finished");
  const events = readJournal<ShiftEvent>(join(dir, "events.jsonl"));
  assert.equal(events.filter(e => e.type === "soak_cycle").length, 3);
  assert.equal(events.find(e => e.type === "crash_recovered")?.message,
    "Process interrupted at step surgeon; resumed from checkpoint without repeating finished steps");
  assert.match(readFileSync(join(dir, "morning-report.html"), "utf8"), /PULL-THE-PLUG CRASH &amp; RESUME/);
  assert.match(readFileSync(join(dir, "night-shift.log"), "utf8"), /resumed from checkpoint/);
});
