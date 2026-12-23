import type { LeakFinding, MorningReportData, PatchAttempt, ShiftCheckpoint, TirionTelemetry } from "./types.js";
import { vitals } from "./vitals.js";

const title = "Good morning. Here is what happened while you slept.";
const escalationTitle = "Honest Escalations & Needs Your Eyes";
const sonarUrl = "https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack";

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function stats(state: ShiftCheckpoint) {
  const seconds = Math.round(((state.finishedAt ?? Date.now()) - state.startedAt) / 1000);
  const duration = `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m ${seconds % 60}s`;
  const verified = state.attempts.filter(a => a.status === "verified");
  const escalated = state.attempts.filter(a => a.status === "escalated");
  const recovery = state.recoveries.length ? `Recovered × ${state.recoveries.length}` : "Uninterrupted";
  return { duration, verified, escalated, recovery };
}

function slopes(f: LeakFinding, a?: PatchAttempt) {
  const key = f.check.signal;
  const unit = key === "heap" || key === "external" ? "MB/hr" : "handles/hr";
  const before = f.before[key];
  const after = a?.after?.[key];
  return {
    unit,
    from: before.slope.toFixed(2),
    to: after?.slope.toFixed(2) ?? "—",
    fit: before.rSquared.toFixed(4),
    postFit: after?.rSquared.toFixed(4) ?? "—"
  };
}

function diffView(diff: string) {
  const lines = diff.split("\n").map(line => {
    let style = "";
    if (line.startsWith("+")) style = "add";
    else if (line.startsWith("-")) style = "del";
    return `<span class="${style}">${escape(line)}</span>`;
  });
  return `<details><summary>Unified git diff</summary><pre>${lines.join("\n")}</pre></details>`;
}

function generatedTestView(a?: PatchAttempt) {
  const proof = a?.generatedTest;
  if (!proof) return "";
  const verdict = proof.redOnMain && proof.greenOnBranch ? "RED on main → GREEN on branch" : "Check failed";
  return `<details><summary>Generated regression test · ${escape(proof.file)} (${verdict})</summary><pre>${escape(proof.code)}</pre></details>`;
}

function reviewCommands(branch: string) {
  const diffCmd = `git diff main..${branch}`;
  const mergeCmd = `git merge --no-ff ${branch}`;
  return `<div class="actions"><code class="cmd" title="Click to select diff command">${escape(diffCmd)}</code>` +
    `<code class="cmd" title="Click to select merge command">${escape(mergeCmd)}</code></div>`;
}

function change(f: LeakFinding, data: MorningReportData) {
  const samples = data.confirmations[f.id];
  const after = data.state.attempts.find(a => a.leakId === f.id)?.after;
  const last = samples?.at(-1);
  if (!last || !after) return "";
  const hours = (last.timestamp - samples[0].timestamp) / 3_600_000;
  const growth = hours * after[f.check.signal].slope;
  const unit = f.check.signal === "heap" || f.check.signal === "external" ? "MB" : f.check.signal;
  return `<p>Probe growth ${growth.toFixed(3)} ${unit} · Noise floor ${f.check.minGrowth} ${unit}</p>`;
}

function tirionRow(t?: TirionTelemetry) {
  if (!t) return "";
  const hit = t.inputTokens > 0 ? Math.round((t.cachedInputTokens / t.inputTokens) * 100) : 0;
  return `<dt>Tirion Surgery</dt><dd>${escape(t.sessionId)} · ${escape(t.model)} · ${t.toolCalls} calls · ${hit}% cache · $${t.estimatedUsd.toFixed(3)}</dd>`;
}

function diagnosis(finding: LeakFinding, data: MorningReportData) {
  const { state } = data;
  const a = state.attempts.find(item => item.leakId === finding.id);
  const { unit, from, to, fit, postFit } = slopes(finding, a);
  const status = a?.status ?? finding.classification;
  const branch = a?.status === "verified" ? a.branch : "—";
  const gate = a?.sonar?.status ?? "Not evaluated";
  const t = data.tirion?.[finding.id];
  const factoryTag = a?.generatedTest?.redOnMain && a.generatedTest.greenOnBranch
    ? `<span class="tag mint">Test Factory: RED→GREEN</span>` : "";
  return `<article class="panel ${status}">
    <div class="row"><span class="tag">${finding.check.signal} / ${unit}</span><b class="pill">${status}</b></div>
    <h3>${escape(finding.check.route)}</h3><p>${escape(finding.description)}</p>
    <div class="compare"><div><small>Before</small>${from}<small>R² ${fit}</small></div><span>→</span>
      <div><small>After</small>${to}<small>R² ${postFit}</small></div></div>
    ${change(finding, data)}
    ${factoryTag}
    <dl><dt>Branch</dt><dd>${escape(branch)}</dd><dt>Omega Proof Receipt</dt><dd>${a?.receiptId ?? "—"}</dd>
    <dt>Omega Memory</dt><dd>${escape(finding.memoryId ?? "—")}${finding.recalledMemoryIds?.length ? ` (recalled ${finding.recalledMemoryIds.length})` : ""}</dd>
    ${tirionRow(t)}<dt>SonarQube</dt><dd>${gate}</dd></dl>
    ${a?.status === "verified" ? reviewCommands(branch) : ""}
    ${a?.diff ? diffView(a.diff) : ""}
    ${generatedTestView(a)}</article>`;
}

function handoverNote(data: MorningReportData) {
  const { state, samples } = data;
  const { duration, verified, escalated } = stats(state);
  const recovered = state.recoveries.length
    ? `Survived ${state.recoveries.length} abrupt process kill(s) and resumed from Omega checkpoints with zero repeated work.`
    : "Ran uninterrupted from start to finish with zero manual intervention.";
  const escalatedNote = escalated.length
    ? `Left ${escalated.length} architectural issue(s) untouched on purpose so you don't wake up to a risky 3 AM band-aid.`
    : "No unresolved escalations left in the queue.";
  const testsBuilt = verified.filter(a => a.generatedTest?.redOnMain && a.generatedTest.greenOnBranch).length;
  return `<section class="panel brief"><h2>Night shift handover note</h2><ul>
    <li>Watched <b>${samples.length} soak cycles</b> over <b>${duration}</b> and isolated <b>${state.findings.length} leaks</b> that standard unit tests missed.</li>
    <li>Verified <b>${verified.length} isolated fixes</b> and manufactured <b>${testsBuilt} permanent leak regression tests</b> (proven red on <code>main</code>, green on each branch).</li>
    <li>${recovered} ${escalatedNote}</li></ul></section>`;
}

function telemetryStrip(data: MorningReportData) {
  const entries = Object.values(data.tirion ?? {});
  const totalUsd = entries.reduce((sum, item) => sum + item.estimatedUsd, 0);
  const totalIn = entries.reduce((sum, item) => sum + item.inputTokens, 0);
  const totalCached = entries.reduce((sum, item) => sum + item.cachedInputTokens, 0);
  const totalCalls = entries.reduce((sum, item) => sum + item.toolCalls, 0);
  const cachePct = totalIn > 0 ? Math.round((totalCached / totalIn) * 100) : 0;
  const tirionCard = entries.length
    ? `<div class="metric"><small>Sonar Tirion Surgery (${escape(entries[0].model)})</small><b>${entries.length} sessions · $${totalUsd.toFixed(3)}</b><p>${totalCalls} tool calls · ${totalIn.toLocaleString("en-US")} input tokens (${cachePct}% cached)</p></div>`
    : `<div class="metric"><small>Worker Mode</small><b>${escape(data.state.config.workerMode)}</b><p>Offline deterministic fixture mode (no external LLM spend)</p></div>`;
  const audit = data.audit;
  const chainLabel = audit?.chainValid ? "SHA-256 VERIFIED" : "CHECK FAILED";
  const omegaCard = audit
    ? `<div class="metric"><small>Future AGI Omega Durable Runtime</small><b>${audit.supersteps} supersteps · ${chainLabel}</b><p>${audit.memoryEpisodes} memory episodes (${audit.recalledEpisodes} recalled) · ${audit.subagentSessions} supervised sessions · ${audit.ledgerEntries} ledger proofs</p></div>`
    : "";
  return `<section class="strip">${tirionCard}${omegaCard}</section>`;
}

function header(state: ShiftCheckpoint) {
  const { duration, verified, escalated, recovery } = stats(state);
  const gate = state.sonar?.status ?? "Pending";
  return `<header><div class="row"><strong><svg width="39" height="23" viewBox="0 0 39 23" aria-hidden="true">
    <path d="M0 12H9L13 6L18 21L23 2L27 12H39" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>
    SlowBleed <span class="tag">/ ICU handover &amp; test factory</span></strong>
    <span class="tag">Shift ${escape(state.config.shiftId)} · ${duration} · ${state.config.workerMode}</span></div>
    <div class="row hero"><h1>Good morning. <span>Here is what happened while you slept.</span></h1>
    <div class="counts"><div>${verified.length}<small>Verified</small></div>
    <div>${escalated.length}<small>Escalated</small></div></div></div>
    <div class="pills"><b class="pill">${recovery}</b>
    <a class="pill link ${gate}" href="${sonarUrl}" target="_blank" rel="noopener">SonarQube Quality Gate · ${gate} ↗</a></div>
    <p>${escape(state.sonar?.reason ?? "Awaiting project status")}</p></header>`;
}

function escalations(state: ShiftCheckpoint) {
  const { escalated } = stats(state);
  const rows = escalated.map(a => {
    const route = state.findings.find(f => f.id === a.leakId)?.check.route ?? a.leakId;
    return `<div><h3>${escape(route)}</h3><p>${escape(a.reason ?? "Review required")}</p></div>`;
  });
  return `<section class="panel alert"><h2>${escape(escalationTitle)}</h2>${rows.join("") || "<p>No escalations.</p>"}</section>`;
}

export function html(data: MorningReportData) {
  const { state } = data;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>SlowBleed · Morning report · ${escape(state.config.shiftId)}</title><style>${style}</style></head>
    <body><main>${header(state)}${handoverNote(data)}${telemetryStrip(data)}${vitals(data)}
    <div class="row"><h2>Route diagnoses &amp; manufactured regression tests</h2><span class="tag">${state.findings.length} targeted probes</span></div>
    <p>Hourly rates are extrapolated. Confirmation uses the observed growth floor for each short probe plus a generated regression test proven red on main and green on the branch.</p>
    <section class="cards">${state.findings.map(f => diagnosis(f, data)).join("")}</section>
    ${escalations(state)}
    <footer>SlowBleed / Future AGI Omega + Sonar Tirion · Local repair branches only · SonarQube reports live project status.</footer>
    </main></body></html>`;
}

function summary(f: LeakFinding, state: ShiftCheckpoint, tirion?: Record<string, TirionTelemetry>) {
  const a = state.attempts.find(p => p.leakId === f.id);
  const s = slopes(f, a);
  const heading = `### ${f.check.route} · ${a?.status ?? f.classification}`;
  const result = `${f.description}\n\n${s.from} → ${s.to} ${s.unit} · R² ${s.fit} → ${s.postFit}`;
  const evidence = a?.receiptId ? `\n\nOmega Proof Receipt \`${a.receiptId}\` · SonarQube ${a.sonar?.status}` : "";
  const branch = a?.status === "verified" ? `\n\nBranch \`${a.branch}\`` : "";
  const factory = a?.generatedTest?.redOnMain && a.generatedTest.greenOnBranch
    ? `\n\nGenerated regression test: \`${a.generatedTest.file}\` (RED on main → GREEN on branch)` : "";
  const t = tirion?.[f.id];
  const surgery = t ? `\n\nTirion session \`${t.sessionId}\` (${t.model}) · ${t.toolCalls} tool calls · $${t.estimatedUsd.toFixed(3)}` : "";
  return `${heading}\n\n${result}${branch}${factory}${surgery}${evidence}`;
}

export function markdown(data: MorningReportData) {
  const { state, events, tirion, audit } = data;
  const { recovery, verified, escalated, duration } = stats(state);
  const crashes = events.filter(e => e.type === "crash_recovered").map(e => e.message);
  const reasons = escalated.map(a => {
    const f = state.findings.find(finding => finding.id === a.leakId);
    return `- **${f?.check.route ?? a.leakId}** — ${escape(a.reason ?? "Review required")}`;
  });
  const auditLine = audit
    ? `Omega Durable Runtime: **${audit.supersteps} supersteps** · **${audit.memoryEpisodes} memory episodes** (${audit.recalledEpisodes} recalled) · **${audit.ledgerEntries} ledger proofs** (${audit.chainValid ? "SHA-256 verified" : "invalid"})`
    : "";
  return [
    `# SlowBleed · ${state.config.shiftId}`,
    title,
    `**${verified.length} verified · ${escalated.length} escalated** · ${duration} · ${recovery} · ${state.config.workerMode}`,
    ...crashes,
    `SonarQube Quality Gate **${state.sonar?.status ?? "Pending"}** — ${escape(state.sonar?.reason ?? "")}`,
    auditLine,
    "Cloud status covers the project. Branches were checked locally with unit tests, isolated probes, and generated leak regression tests.",
    ...state.findings.map(f => summary(f, state, tirion)),
    `## ${escalationTitle}`,
    reasons.join("\n") || "No escalations."
  ].filter(Boolean).join("\n\n") + "\n";
}

const style = `
*{box-sizing:border-box}body{margin:0;background:#080f16;color:#f2f6fa;font:16px/1.5 "Segoe UI",system-ui,sans-serif;
--mint:#55e2bb;--amber:#ffbd76;--grey:#9eb1c1;--edge:#22323f;--mono:Consolas,monospace}
main{width:min(94%,1160px);margin:32px auto 60px}.row,.pills,.counts,strong,.compare,.actions{display:flex;align-items:center;gap:14px}
.row,.pills,.actions{flex-wrap:wrap}.row{justify-content:space-between}strong{font-size:21px;color:var(--mint)}
header>.row:first-child{padding-bottom:20px;border-bottom:1px solid var(--edge)}h1,h2,h3,p{margin:0}
.hero{margin:28px 0 20px}h1{font-size:clamp(32px,3.5vw,52px);letter-spacing:-.048em;line-height:1.09;font-weight:650}
h1 span{display:block;color:var(--grey);font-size:.65em;letter-spacing:-.03em;margin-top:6px}
.counts{font:600 48px/1 var(--mono);color:var(--mint);gap:38px;text-align:center;padding-right:12px}
.counts div+div,.alert h2,.escalated .pill,.UNCONFIGURED_LOCAL,.ERROR{color:var(--amber)}
.tag,small,.pill{font:600 12px/1.4 var(--mono);letter-spacing:.085em;text-transform:uppercase}
.tag,small,p,footer,dt{color:var(--grey)}.mint{color:var(--mint);display:inline-block;margin-top:8px}
small{display:block;margin:6px 0}.pill{color:var(--mint);background:#11272a;border-radius:6px;padding:6px 10px;letter-spacing:.04em;overflow-wrap:anywhere}
.pill.link{text-decoration:none;border:1px solid #1e4a4f}.pill.link:hover{border-color:var(--mint)}
.escalated .pill,.UNCONFIGURED_LOCAL,.ERROR{background:#30251d;color:var(--amber)}
p,footer{font-size:14px;margin-top:9px;overflow-wrap:anywhere}.panel{padding:24px;border:1px solid var(--edge);background:#0e1923;border-radius:16px}
.brief ul{margin:12px 0 0;padding-left:20px;color:#dbe7f0;line-height:1.7}.brief code{font-family:var(--mono);color:var(--mint)}
.strip{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:20px 0 28px}
.metric{padding:18px 20px;border:1px solid var(--edge);background:#0b151e;border-radius:14px}.metric b{font:600 19px var(--mono);color:#f2f6fa}
section{margin:24px 0 32px}h2{font-size:22px;letter-spacing:-.025em}.scroll{overflow-x:auto;margin-top:15px}
.scroll svg{display:block;width:100%;min-width:780px;fill:var(--grey);font:600 13px var(--mono)}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:16px}
h3{font:600 21px var(--mono);margin-top:18px;overflow-wrap:anywhere}.compare{margin-top:18px;
padding:12px 0;border-block:1px solid var(--edge);justify-content:space-between;font:26px var(--mono)}
.compare span{color:var(--grey)}.compare div:last-child{text-align:right}.verified .compare div:last-child,.add{color:var(--mint)}
dl{display:grid;grid-template-columns:125px 1fr;gap:10px;font-size:13px}dd{margin:0;font-family:var(--mono);overflow-wrap:anywhere}
.actions{margin:14px 0}.cmd{background:#122533;color:#cfe7ff;border:1px solid #2b485d;border-radius:8px;padding:6px 10px;font:600 12px var(--mono);user-select:all;cursor:pointer}
.cmd:hover{border-color:var(--mint);color:var(--mint)}
details{margin-top:10px}summary{cursor:pointer;color:#91c8ff;font-weight:600}pre{padding:12px;background:#070f16;overflow:auto;font:13px/1.65 var(--mono)}
.del{color:#ff969c}.alert{background:#211d1b;border-color:#594332}.alert p{color:#e8d6c4;white-space:pre-wrap}
@media(max-width:800px){.cards,.strip{grid-template-columns:1fr}.panel{padding:16px}.counts{font-size:32px}
.tag{font-size:11px}.compare{font-size:21px}dl{grid-template-columns:92px 1fr}.hero{gap:22px}}
`;
