import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeJsonAtomic } from "./telemetry.js";
import type { ShiftCheckpoint } from "./types.js";

export interface DeliveryReceipt {
  channel: "slack" | "discord" | "telegram" | "voice-note";
  status: "sent" | "written" | "skipped" | "failed";
  detail: string;
}

const SLACK_PREFIX = "https://hooks.slack.com/services/";
const DISCORD_PREFIXES = ["https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/"];

function isValidUrl(value: string | undefined, prefixes: string[]): value is string {
  return Boolean(value && prefixes.some(prefix => value.startsWith(prefix)));
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function summaryStats(state: ShiftCheckpoint) {
  const verified = state.attempts.filter(a => a.status === "verified").length;
  const escalated = state.attempts.filter(a => a.status === "escalated").length;
  const seconds = Math.max(1, Math.round(((state.finishedAt ?? Date.now()) - state.startedAt) / 1000));
  const duration = `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;
  const gate = state.sonar?.status ?? "UNCONFIGURED_LOCAL";
  return { verified, escalated, duration, gate };
}

export function buildVoiceScript(state: ShiftCheckpoint): string {
  const { verified, escalated, duration, gate } = summaryStats(state);
  const recovery = state.recoveries.length
    ? `We survived ${state.recoveries.length} process interruption(s) and resumed from Omega checkpoints without repeating finished steps.`
    : "The shift ran uninterrupted from start to finish.";
  const escalationLine = escalated
    ? `${escalated} issue(s) need your eyes because we refused to auto-patch outside safe diff policy.`
    : "No escalations remain in the queue.";
  return [
    `Good morning. SlowBleed handover for shift ${state.config.shiftId} (${duration}, ${state.completedCycles} soak cycles).`,
    recovery,
    `Verified ${verified} isolated branch fixes with RED-to-GREEN regression tests. SonarQube Quality Gate is ${gate}.`,
    escalationLine
  ].join(" ");
}

function buildSlackPayload(state: ShiftCheckpoint, markdownSummary: string) {
  const { verified, escalated, duration, gate } = summaryStats(state);
  const fallback = `SlowBleed · ${state.config.shiftId}: ${verified} verified, ${escalated} escalated · SonarQube ${gate}`;
  return {
    text: fallback,
    blocks: [
      { type: "header", text: { type: "plain_text", text: `SlowBleed Handover · ${state.config.shiftId}` } },
      { type: "section", text: { type: "mrkdwn", text: markdownSummary.slice(0, 2800) } },
      { type: "context", elements: [{ type: "mrkdwn", text: `Duration: *${duration}* · Cycles: *${state.completedCycles}* · Recoveries: *${state.recoveries.length}* · SonarQube: *${gate}*` }] }
    ]
  };
}

function buildDiscordPayload(state: ShiftCheckpoint, markdownSummary: string) {
  const { verified, escalated, duration, gate } = summaryStats(state);
  return {
    content: `Good morning — SlowBleed shift \`${state.config.shiftId}\` finished.`,
    embeds: [
      {
        title: `SlowBleed Handover · ${state.config.shiftId}`,
        description: markdownSummary.slice(0, 3800),
        color: gate === "OK" ? 0x55e2bb : 0xffbd76,
        fields: [
          { name: "Verified", value: String(verified), inline: true },
          { name: "Escalated", value: String(escalated), inline: true },
          { name: "SonarQube Gate", value: gate, inline: true },
          { name: "Duration", value: duration, inline: true },
          { name: "Recoveries", value: String(state.recoveries.length), inline: true }
        ]
      }
    ]
  };
}

function buildTelegramPayload(chatId: string, state: ShiftCheckpoint, markdownSummary: string) {
  const { verified, escalated, duration, gate } = summaryStats(state);
  const header = `<b>SlowBleed Handover · ${escapeHtml(state.config.shiftId)}</b>\n` +
    `<b>${verified} verified · ${escalated} escalated</b> · ${escapeHtml(duration)} · SonarQube <b>${escapeHtml(gate)}</b>\n\n`;
  return {
    chat_id: chatId,
    parse_mode: "HTML",
    text: (header + escapeHtml(markdownSummary)).slice(0, 3900)
  };
}

async function postJson(url: string, payload: unknown, signal?: AbortSignal): Promise<void> {
  const timeout = AbortSignal.timeout(8000);
  const abort = signal ? AbortSignal.any([timeout, signal]) : timeout;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: abort
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
}

async function sendWebhook(
  channel: "slack" | "discord",
  url: string | undefined,
  prefixes: string[],
  payload: unknown,
  signal?: AbortSignal
): Promise<DeliveryReceipt> {
  if (!url) return { channel, status: "skipped", detail: "Webhook URL not configured" };
  if (!isValidUrl(url, prefixes)) return { channel, status: "failed", detail: "Rejected non-allowlisted webhook URL" };
  try {
    await postJson(url, payload, signal);
    return { channel, status: "sent", detail: "Delivered handover message" };
  } catch (error) {
    return { channel, status: "failed", detail: error instanceof Error ? error.message : String(error) };
  }
}

async function sendTelegram(state: ShiftCheckpoint, text: string, signal?: AbortSignal): Promise<DeliveryReceipt> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { channel: "telegram", status: "skipped", detail: "Telegram bot env vars not configured" };
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) return { channel: "telegram", status: "failed", detail: "Invalid Telegram bot token format" };
  try {
    await postJson(`https://api.telegram.org/bot${token}/sendMessage`, buildTelegramPayload(chatId, state, text), signal);
    return { channel: "telegram", status: "sent", detail: `Delivered to chat ${chatId}` };
  } catch (error) {
    return { channel: "telegram", status: "failed", detail: error instanceof Error ? error.message : String(error) };
  }
}

export async function deliverHandover(
  state: ShiftCheckpoint,
  markdownSummary: string,
  signal?: AbortSignal
): Promise<DeliveryReceipt[]> {
  const voiceScript = buildVoiceScript(state);
  const voicePath = join(state.config.runDir, "morning-voice-note.txt");
  writeFileSync(voicePath, voiceScript + "\n", "utf8");
  const receipts: DeliveryReceipt[] = [
    { channel: "voice-note", status: "written", detail: "morning-voice-note.txt" },
    await sendWebhook("slack", process.env.SLACK_WEBHOOK_URL, [SLACK_PREFIX], buildSlackPayload(state, markdownSummary), signal),
    await sendWebhook("discord", process.env.DISCORD_WEBHOOK_URL, DISCORD_PREFIXES, buildDiscordPayload(state, markdownSummary), signal),
    await sendTelegram(state, markdownSummary, signal)
  ];
  writeJsonAtomic(join(state.config.runDir, "notifications.json"), receipts);
  return receipts;
}
