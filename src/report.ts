import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { readJournal, readJson } from "./telemetry.js";
import type { MorningReportData, ShiftCheckpoint, ShiftEvent, TelemetrySample } from "./types.js";
import { html, markdown } from "./handover.js";

function readData(state: ShiftCheckpoint): MorningReportData {
  const { runDir } = state.config;
  const confirmations: Record<string, TelemetrySample[]> = {};
  for (const { leakId } of state.attempts) {
    const path = join(runDir, leakId + "-confirmation.json");
    if (existsSync(path)) confirmations[leakId] = readJson<TelemetrySample[]>(path);
  }
  return { state, confirmations, samples: readJournal<TelemetrySample>(join(runDir, "telemetry.jsonl")),
    events: readJournal<ShiftEvent>(join(runDir, "events.jsonl")) };
}

function publish(path: string, content: string) {
  const temp = path + "." + randomUUID() + ".tmp";
  writeFileSync(temp, content, { flush: true });
  renameSync(temp, path);
}

export function generateReport(state: ShiftCheckpoint) {
  const data = readData(state);
  const page = html(data);
  const summary = markdown(data);
  for (const dir of [state.config.runDir, resolve(state.config.runDir, "../../reports")]) {
    mkdirSync(dir, { recursive: true });
    publish(join(dir, "morning-report.html"), page);
    publish(join(dir, "morning-report.md"), summary);
  }
}
