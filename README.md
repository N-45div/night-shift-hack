# SlowBleed

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=N-45div_night-shift-hack&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack)
[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=N-45div_night-shift-hack&metric=security_rating)](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack)
[![Maintainability Rating](https://sonarcloud.io/api/project_badges/measure?project=N-45div_night-shift-hack&metric=sqale_rating)](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack)

[WeMakeDevs Night Shift Hackathon submission](https://github.com/N-45div/night-shift-hack) · [SonarQube Cloud](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack) · [Judges’ guide](JUDGES.md)

LedgerFlow passes its unit tests while retaining invoice payloads, listeners, timers and export buffers. SlowBleed applies sustained traffic, isolates each route and checks proposed fixes against the same workload. It leaves independent Git branches for review, never a merged repair.

## Setup and commands

Install Node.js 24 and Git. From the repository root:

```sh
npm ci
npm run typecheck && npm test
npm run demo:crash
```

The crash demo uses a fixture worker, not Tirion. It kills the shift during Surgeon and resumes from disk. Look for `PULL_THE_PLUG_VERIFIED` and the shift ID. In Windows PowerShell use `npm.cmd` if scripts are disabled and run chained commands separately.

For a live shift, install and authenticate Tirion. Put it on PATH or set `TIRION_BIN`. Set variables in the process environment; `.env.example` is a reference. `SONAR_PROJECT_KEY` defaults to `N-45div_night-shift-hack`; `SONAR_TOKEN` is optional.

```sh
npm run shift -- --shift-id night-01 --duration-minutes 372 --cycle-seconds 300 --requests-per-route 8
# Only if interrupted:
npm run shift -- --resume night-01
# Rebuild the handover from saved evidence:
npm run report -- --shift night-01
```

Use a fresh ID for each new shift. By default SlowBleed copies `examples/ledger-api` into `.omega-tmp/targets/<shiftId>`. Use `--target` only with a clean, trusted standalone LedgerFlow Git root. Omega LocalSandbox runs on the host.

## Architecture

```mermaid
flowchart LR
  W[Watchman: mixed traffic] --> C[Coroner: isolated probes]
  C --> M[Omega memory]
  C --> S[Surgeon: headless Tirion in Git worktree]
  S --> G[Gatekeeper: tests and repeat probe]
  Q[SonarQube Cloud project status] --> G
  G --> L[Omega proof and promotion ledger]
  L --> R[Reporter: HTML and Markdown]
```

Omega checkpoints the five workflow steps and saves progress within steps. Watchman estimates hourly growth and R² using linear regression. Coroner runs each route in a fresh service. For eligible confirmed leaks, Omega’s `SubagentSupervisor` runs `tirion --prompt` with `--prompt-permission-mode allow-and-record`. SlowBleed checks the resulting diff: one designated source file, at most 40 additions plus deletions, no test edits. Rejected repairs are discarded; verified worktrees stay in `.worktrees/`.

Gatekeeper reads the latest SonarQube Cloud project gate and unresolved issue count, not a scan of the repair branch. A failing gate blocks promotion. An unavailable or missing gate is recorded as `UNCONFIGURED_LOCAL` and permits local verification only.

## Recorded run: live-tirion-v2

[Morning report](reports/morning-report.md) · **3 locally verified, 1 escalated** · 3m 54s uninterrupted · Tirion. SonarCloud returned HTTP 404 (`UNCONFIGURED_LOCAL`).

| Route | Before → after | R² before → after |
|---|---:|---:|
| `/invoices/create` | 23748.09 → 308.53 MB/hr | 0.9993 → 0.9426 |
| `/streams/events` | 185977.20 → 0.00 handles/hr | 0.9996 → 0.0000 |
| `/webhooks/dispatch` | 197906.90 → 0.00 handles/hr | 0.9997 → 0.0000 |
| `/reports/export` | 36395.91 → — MB/hr | 0.9998 → — |

Rates extrapolate short probes, not hours of observed growth. Invoice growth fell below the probe noise floor. Export needs a streaming redesign and was not patched. Each shift retains its evidence in `runs/<shiftId>/`; the latest published `reports/morning-report.html` and `.md` are replaced on each report run.
