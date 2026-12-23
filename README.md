# SlowBleed

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=N-45div_night-shift-hack&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack)
[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=N-45div_night-shift-hack&metric=security_rating)](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack)
[![Maintainability Rating](https://sonarcloud.io/api/project_badges/measure?project=N-45div_night-shift-hack&metric=sqale_rating)](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack)

> **Your unit tests finish in 4 seconds. Your memory leaks take 6 hours.**
> SlowBleed is an autonomous, crash-resilient overnight soak crew and **Leak Regression Test Factory** built with **Sonar Tirion**, **Future AGI Omega**, and **SonarQube Cloud** for the [WeMakeDevs Night Shift Hackathon](https://www.wemakedevs.org/hackathons/nightshift).

[GitHub Repository](https://github.com/N-45div/night-shift-hack) · [Live ICU / ECG Morning Handover + Voice Note](https://slowbleed-handover.vercel.app) · [SonarQube Cloud (`Passed · 0 issues`)](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack) · [Judges’ Guide](JUDGES.md)

<p align="center">
  <a href="https://slowbleed-handover.vercel.app">
    <img src="docs/images/morning-handover.png" alt="SlowBleed 6h 28m ICU/ECG Morning Handover Dashboard with playable Morning Voice Note, Tirion Surgery Telemetry, Omega SHA-256 Audit Strip, Crash Recovery Markers, and Post-Patch Flatline" width="100%" />
  </a>
</p>

## Judges: Verify Every Claim in 2 Minutes

1. **Click the live Morning Handover + Voice Note:** [slowbleed-handover.vercel.app](https://slowbleed-handover.vercel.app) — press Play on the 0:59 audio handover, inspect the 187-cycle ECG curve, expand unified git diffs + RED→GREEN regression tests, and see why `/reports/export` was refused at 3 AM.
2. **Inspect the 6h 28m 39s unattended log:** [`runs/night-shift-day-2026-12-23/night-shift.log`](runs/night-shift-day-2026-12-23/night-shift.log) (`187` continuous cycles, `Recovered × 3`, `12` recalled Omega memory episodes, 3 headless Tirion commits, `SonarQube OK · 0 unresolved issues`).
3. **Check SonarQube Cloud `Red → Green` history:** [SonarCloud Activity](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack) — `tssecurity:S8707` caught on `main`, fixed by Tirion (`sess_ac26d1a12c878b62`, commit `8fd3015`), Quality Gate **Passed (`0` issues, `0.0%` duplications, A/A/A)**.
4. **Run the live `SIGKILL` Pull-the-Plug test yourself (no API keys required):**
   ```sh
   npm ci && npm run typecheck && npm test && npm run demo:crash
   ```
   Look for `SIGKILL sent to <pid> during surgeon` → automatic `--resume` → `watchman: 1`, `coroner: 1`, and `PULL_THE_PLUG_VERIFIED`.

---

## Why SlowBleed Exists

Long-running 24/7 services — **clinical/ICU telemetry gateways (IEC 62304 / FDA 510(k) burn-in)**, payment ledgers, webhook relays, and IoT edge collectors — routinely pass every 4-second unit test in CI while leaking heap buffers, EventEmitter listeners, or dangling heartbeat timers that OOM-crash production hours into a shift.

> **Real-World Mission-Critical Fit:** See [`docs/CLINICAL_TELEMETRY_USE_CASE.md`](docs/CLINICAL_TELEMETRY_USE_CASE.md) for the full **IEC 62304 / 24/7 Clinical Telemetry Burn-In Traceability Matrix** mapping SlowBleed's isolated worktrees, SonarQube gate, `RED → GREEN` Leak Regression Test Factory, and SHA-256 Omega Promotion Ledger directly to regulated verification workflows.

SlowBleed stays up overnight to catch what short CI cannot:
1. **Watchman (`Omega` durable soak):** Drives sustained traffic across hours, records real `heapUsedMB`, `externalMB`, `listeners`, and `activeHandles` every cycle, computes OLS regression slopes + `R²`, and checkpoints atomically to disk.
2. **Coroner (`Omega` bisector + `@future-agi/omega-memory`):** Isolates every leaking route in a fresh service instance, recalls prior Omega memory episodes across shifts, and stores new root-cause episodes.
3. **Surgeon (`Omega SubagentSupervisor` → headless `tirion --prompt`):** Spins up an isolated `git worktree` per leak (never touching `main`), invokes Sonar Tirion (`--prompt-permission-mode allow-and-record`), and enforces anti-cheat guards (single designated source file, diff budget ≤ 40 lines, zero test modifications).
4. **Gatekeeper (`SonarQube Cloud` + `Leak Regression Test Factory` + `Omega Proof Ledger`):** Re-runs unit tests, runs a post-patch confirmation soak proving the leak flatlined, **manufactures a permanent standalone regression test (`generated-tests/<leak>.leak.test.mjs`) proven RED on `main` → GREEN on the branch**, checks live SonarQube Cloud quality gate status, and seals a SHA-256 verified Omega Promotion Ledger entry.
5. **Morning ICU / ECG Handover & Multi-Channel Delivery (`reports/morning-report.html` + `.md` + `src/notify.ts`):** Delivers a zero-JS, self-contained vital-signs telemetry report ([live on Vercel with playable Morning Voice Note](https://slowbleed-handover.vercel.app)), generates `morning-voice-note.txt`, and optionally dispatches rich handover payloads to **Slack (Block Kit)**, **Discord (Embeds)**, and **Telegram (`sendMessage` HTML)** via env vars in `.env.example`.

---

## Architecture

```mermaid
flowchart LR
  W[Watchman: 6h+ soak & OLS telemetry] --> C[Coroner: route bisection]
  C <--> M[Omega Memory: cross-shift recall]
  C --> S[Surgeon: Omega SubagentSupervisor -> headless Tirion in git worktree]
  S --> G[Gatekeeper: unit tests + confirmation soak + Leak Regression Test Factory]
  Q[SonarQube Cloud Quality Gate] --> G
  G --> L[Omega Proof Receipts & SHA-256 Promotion Ledger]
  L --> R[Reporter: ICU/ECG HTML & Markdown Handover]
```

---

## Recorded 6h 28m Unattended Run (`night-shift-day-2026-12-23`)

Full archive: [`runs/night-shift-day-2026-12-23/`](runs/night-shift-day-2026-12-23/) · [`night-shift.log`](runs/night-shift-day-2026-12-23/night-shift.log) · [`morning-report.md`](reports/morning-report.md) · [`morning-report.html`](reports/morning-report.html)

- **Wall-clock duration:** **`6h 28m 39s`** (`187` continuous soak cycles)
- **Crash resilience verified live:** **`Recovered × 3`** — zero repeated cycles, exact checkpoint resumption
- **SonarQube Cloud Quality Gate:** **`OK` (`Green (was Red)` after Tirion fixed `tssecurity:S8707` in commit `8fd3015`) · `0` unresolved issues · A / A / A ratings · `0.0%` duplications**
- **Omega Durable Runtime:** `4` supersteps · `4` memory episodes (`12` recalled across shifts) · `3` SHA-256 verified promotion ledger proofs

| Route | Extrapolated Rate (Before → After) | R² (Before → After) | Leak Regression Test Factory | Tirion Session & Cost | Verdict |
| :--- | ---: | ---: | :--- | :--- | :--- |
| `/invoices/create` | `24,456.92 → 290.44 MB/hr` | `0.9995 → 0.9436` | [`invoices.leak.test.mjs`](runs/night-shift-day-2026-12-23/generated-tests/invoices.leak.test.mjs) (**RED → GREEN**) | `sess_eb7989e6f2edfe38` (`$0.139`) | **Verified** |
| `/streams/events` | `184,491.02 → 0.00 handles/hr` | `0.9997 → 0.0000` | [`streams.leak.test.mjs`](runs/night-shift-day-2026-12-23/generated-tests/streams.leak.test.mjs) (**RED → GREEN**) | `sess_5f9badd775cdf3dc` (`$0.160`) | **Verified** |
| `/webhooks/dispatch` | `181,403.01 → 0.00 handles/hr` | `0.9999 → 0.0000` | [`webhooks.leak.test.mjs`](runs/night-shift-day-2026-12-23/generated-tests/webhooks.leak.test.mjs) (**RED → GREEN**) | `sess_e9dd3e4c711ab1f4` (`$0.116`) | **Verified** |
| `/reports/export` | `34,399.68 → — MB/hr` | `0.9996 → —` | *Refused auto-patch (outside diff policy)* | — | **Escalated** |

### Real Sonar Tirion Cost Savings (`tirion savings`)

Measured across 8 real Tirion sessions (`chatgpt:gpt-6.3-astra`) covering both repository development/security remediation and live overnight worktree surgeries:

| Workspace | Sessions | Billed | Tirion Net Saved | Tokens Saved |
| :--- | ---: | ---: | ---: | ---: |
| `slowbleed` (repo audit & `tssecurity:S8707` fix) | 2 | `$0.985` | `$1.205` | `1,079,768` |
| `night-shift-day-2026-12-23` (6h 28m shift, 3 worktrees) | 3 | `$0.416` | `$1.619` | `1,037,293` |
| `live-tirion-v2` (pre-shift smoke, 3 worktrees) | 3 | `$0.361` | `$1.542` | `844,981` |
| **Total** | **8** | **`$1.762`** | **`$4.365` (71.24% reduction)** | **`2,962,042`** |

---

## Setup & Commands

Requires **Node.js 22.18+** (tested on Node 24) and **Git**.

```sh
npm ci
npm run typecheck
npm test          # 10/10 tests including real SIGKILL recovery & RED->GREEN test factory
npm run demo:crash # Pull-the-Plug test: sends real SIGKILL during Surgeon, resumes & prints PULL_THE_PLUG_VERIFIED
```

For a live shift using headless Sonar Tirion (install Tirion and run `tirion auth login` first; see `.env.example` for optional env vars):

```sh
npm run shift -- --shift-id night-01 --duration-minutes 375 --cycle-seconds 120 --requests-per-route 2
# Resume seamlessly after any crash or reboot without repeating finished steps:
npm run shift -- --resume night-01
# Rebuild the HTML + Markdown handover report from saved evidence:
npm run report -- --shift night-01
```

---

## Honest Limits & Safety Boundaries

- **Reference target:** The archived 6h 28m run targets our bundled `LedgerFlow` multi-endpoint Node.js API (`examples/ledger-api/`), designed to reproduce four real production leak classes (unbounded cache, dangling SSE listener, unclosed timer, external export buffer) while keeping unit tests green. Any standalone Node.js service exposing `/metrics` can be targeted via `--target <dir>`.
- **No direct merges to `main`:** SlowBleed creates isolated `git worktree` repair branches (`slowbleed/fix-*`) and never pushes or merges to `main` without human approval.
- **SonarQube scope:** Gatekeeper checks the live SonarQube Cloud project status (`OK · 0 unresolved issues`) on `main` and blocks promotion if the gate fails; per-branch local checks cover unit tests, confirmation soak flatline, and the generated `RED → GREEN` leak regression test.
- **No silent band-aids:** Repairs violating the 40-line diff budget, touching test files, or requiring architectural redesign (`/reports/export`) are rejected, cleaned up, and escalated honestly.

---

## AI Tools Used

- **Sonar Tirion (`0.6.0.998`, `gpt-6.3-astra` via ChatGPT provider):** Used both to audit/refactor `src/`, resolve SonarQube Cloud security issue `tssecurity:S8707` on `main`, and author documentation, AND invoked headlessly at runtime (`tirion --prompt --prompt-permission-mode allow-and-record`) by Future AGI Omega's `SubagentSupervisor` to repair leaks inside isolated git worktrees.
- **Other AI coding tools used during development:** **OpenAI Codex CLI (`gpt-6.3-astra`)** and **Google Antigravity** assisted with initial project scaffolding, architecture iteration, and test-harness verification alongside Tirion.

