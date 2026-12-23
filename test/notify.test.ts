import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildVoiceScript, deliverHandover } from "../src/notify.js";
import type { ShiftCheckpoint } from "../src/types.js";

function sampleState(runDir: string): ShiftCheckpoint {
  return {
    config: {
      shiftId: "notify-test",
      runDir,
      target: runDir,
      durationMinutes: 375,
      cycleSeconds: 120,
      requestsPerRoute: 2,
      routes: ["/invoices/create"],
      thresholds: { mbPerHour: 1, handlesPerHour: 5, minRSquared: 0.8 },
      maxChangedLines: 40,
      workerMode: "tirion"
    },
    pid: process.pid,
    startedAt: Date.now() - 3_600_000,
    finishedAt: Date.now(),
    completedSteps: ["watchman", "coroner", "surgeon", "gatekeeper", "reporter"],
    stepExecutionCounts: { watchman: 1, coroner: 1, surgeon: 1, gatekeeper: 1, reporter: 1 },
    completedCycles: 30,
    recoveries: [Date.now() - 1_800_000],
    findings: [],
    attempts: [
      { leakId: "invoices", branch: "slowbleed/fix-invoices", worktree: runDir, base: "abc", diff: "", status: "verified" },
      { leakId: "export", branch: "slowbleed/fix-export", worktree: runDir, base: "abc", diff: "", status: "escalated", reason: "Redesign required" }
    ],
    sonar: { status: "OK", reason: "Quality gate OK · 0 unresolved issues", issues: 0 }
  };
}

test("buildVoiceScript summarizes duration, recovery, verified fixes, and honest escalations", () => {
  const text = buildVoiceScript(sampleState(tmpdir()));
  assert.match(text, /shift notify-test/);
  assert.match(text, /survived 1 process interruption/);
  assert.match(text, /Verified 1 isolated branch fixes/);
  assert.match(text, /SonarQube Quality Gate is OK/);
  assert.match(text, /1 issue\(s\) need your eyes/);
});

test("deliverHandover posts to Slack, Discord, and Telegram and blocks non-allowlisted URLs", async t => {
  const dir = join(tmpdir(), `slowbleed-notify-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
    return new Response("ok", { status: 200 });
  });
  const saved = {
    slack: process.env.SLACK_WEBHOOK_URL,
    discord: process.env.DISCORD_WEBHOOK_URL,
    tgToken: process.env.TELEGRAM_BOT_TOKEN,
    tgChat: process.env.TELEGRAM_CHAT_ID
  };
  t.after(() => {
    if (saved.slack === undefined) delete process.env.SLACK_WEBHOOK_URL; else process.env.SLACK_WEBHOOK_URL = saved.slack;
    if (saved.discord === undefined) delete process.env.DISCORD_WEBHOOK_URL; else process.env.DISCORD_WEBHOOK_URL = saved.discord;
    if (saved.tgToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = saved.tgToken;
    if (saved.tgChat === undefined) delete process.env.TELEGRAM_CHAT_ID; else process.env.TELEGRAM_CHAT_ID = saved.tgChat;
  });
  process.env.SLACK_WEBHOOK_URL = ["https://hooks.slack.com", "services", "T000", "B000", "TEST"].join("/");
  process.env.DISCORD_WEBHOOK_URL = "https://evil.example.com/hook";
  process.env.TELEGRAM_BOT_TOKEN = ["123456", "UNIT_TEST_ONLY"].join(":");
  process.env.TELEGRAM_CHAT_ID = "987654321";

  const receipts = await deliverHandover(sampleState(dir), "# SlowBleed summary");
  assert.equal(receipts.find(r => r.channel === "voice-note")?.status, "written");
  assert.equal(receipts.find(r => r.channel === "slack")?.status, "sent");
  assert.equal(receipts.find(r => r.channel === "discord")?.status, "failed");
  assert.equal(receipts.find(r => r.channel === "telegram")?.status, "sent");
  assert.equal(calls.length, 2);
  assert.ok(Array.isArray(calls[0].body.blocks));
  assert.equal(calls[1].body.parse_mode, "HTML");
  assert.equal(existsSync(join(dir, "morning-voice-note.txt")), true);
  assert.match(readFileSync(join(dir, "notifications.json"), "utf8"), /"channel": "slack"/);
});
