import { verifyPromotionChain, type PromotionLedgerEntry, type SubagentSessionRecord } from "@future-agi/omega-core";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { readJournal, readJson } from "./telemetry.js";
import type {
  MorningReportData,
  OmegaAuditSummary,
  ShiftCheckpoint,
  ShiftEvent,
  TelemetrySample,
  TirionTelemetry
} from "./types.js";
import { html, markdown } from "./handover.js";
import { deliverHandover } from "./notify.js";

interface RawTirionResult {
  session_id?: string;
  final_text?: string;
  tools?: { calls?: number };
  usage?: {
    pricing_status?: { model?: string }[];
    turn?: {
      input_tokens?: number;
      cached_input_tokens?: number;
      output_tokens?: number;
      estimated_usd_micros?: number;
    };
  };
}

function readTirionResult(path: string): TirionTelemetry | undefined {
  if (!existsSync(path)) return undefined;
  const raw = readJson<RawTirionResult>(path);
  const turn = raw.usage?.turn;
  const firstLine = (raw.final_text ?? "").split("\n")[0]?.trim() ?? "";
  return {
    sessionId: raw.session_id ?? "unknown",
    model: raw.usage?.pricing_status?.[0]?.model ?? "tirion",
    toolCalls: raw.tools?.calls ?? 0,
    inputTokens: turn?.input_tokens ?? 0,
    cachedInputTokens: turn?.cached_input_tokens ?? 0,
    outputTokens: turn?.output_tokens ?? 0,
    estimatedUsd: (turn?.estimated_usd_micros ?? 0) / 1_000_000,
    summary: firstLine
  };
}

function readAudit(state: ShiftCheckpoint): OmegaAuditSummary {
  const { runDir } = state.config;
  const sessionsPath = join(runDir, "subagent-sessions.json");
  const sessions = existsSync(sessionsPath) ? readJson<SubagentSessionRecord[]>(sessionsPath) : [];
  const ledgerPath = join(runDir, "promotion-ledger.json");
  const ledger = existsSync(ledgerPath) ? readJson<PromotionLedgerEntry[]>(ledgerPath) : [];
  const chainValid = ledger.length === 0 ? true : verifyPromotionChain(ledger).valid;
  const memoryEpisodes = state.findings.filter(f => Boolean(f.memoryId)).length;
  const recalledEpisodes = state.findings.reduce((sum, f) => sum + (f.recalledMemoryIds?.length ?? 0), 0);
  return {
    supersteps: state.omega?.superstep ?? state.completedSteps.length,
    memoryEpisodes,
    recalledEpisodes,
    subagentSessions: sessions.length,
    ledgerEntries: ledger.length,
    chainValid
  };
}

function readData(state: ShiftCheckpoint): MorningReportData {
  const { runDir } = state.config;
  const confirmations: Record<string, TelemetrySample[]> = {};
  const tirion: Record<string, TirionTelemetry> = {};
  for (const { leakId } of state.attempts) {
    const confPath = join(runDir, leakId + "-confirmation.json");
    if (existsSync(confPath)) confirmations[leakId] = readJson<TelemetrySample[]>(confPath);
    const tirionStats = readTirionResult(join(runDir, leakId + "-tirion.json"));
    if (tirionStats) tirion[leakId] = tirionStats;
  }
  return {
    state,
    confirmations,
    tirion,
    audit: readAudit(state),
    samples: readJournal<TelemetrySample>(join(runDir, "telemetry.jsonl")),
    events: readJournal<ShiftEvent>(join(runDir, "events.jsonl"))
  };
}

function publish(path: string, content: string) {
  const temp = path + "." + randomUUID() + ".tmp";
  writeFileSync(temp, content, { flush: true });
  renameSync(temp, path);
}

export async function generateReport(state: ShiftCheckpoint, signal?: AbortSignal) {
  const data = readData(state);
  const page = html(data);
  const summary = markdown(data);
  for (const dir of [state.config.runDir, resolve(state.config.runDir, "../../reports")]) {
    mkdirSync(dir, { recursive: true });
    publish(join(dir, "morning-report.html"), page);
    publish(join(dir, "morning-report.md"), summary);
  }
  await deliverHandover(state, summary, signal);
}
