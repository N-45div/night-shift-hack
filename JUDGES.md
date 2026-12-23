# SlowBleed — Judges’ Verification Guide

[Repository](https://github.com/N-45div/night-shift-hack) · [SonarQube Cloud (`Passed · 0 issues`)](https://sonarcloud.io/summary/new_code?id=N-45div_night-shift-hack) · [README](README.md)

## 1. Verify the 6h 28m Unattended Shift Evidence

All artifacts from our completed **6h 28m 39s** live shift (`night-shift-day-2026-12-23`, headless **Sonar Tirion `gpt-6.3-astra`** + **Future AGI Omega `1.9.0`** + live **SonarQube Cloud**) are archived in [`runs/night-shift-day-2026-12-23/`](runs/night-shift-day-2026-12-23/):

- **Continuous 6h+ timestamped log (187 cycles + 3 real recoveries):** [`runs/night-shift-day-2026-12-23/night-shift.log`](runs/night-shift-day-2026-12-23/night-shift.log)
- **Interactive ICU / ECG Morning Handover:** [`reports/morning-report.html`](reports/morning-report.html) & [`reports/morning-report.md`](reports/morning-report.md)
- **Live SonarQube Cloud Quality Gate (`OK`, `Green (was Red)`):** Look at the SonarCloud activity timeline for `N-45div_night-shift-hack` — SonarCloud flagged `tssecurity:S8707` on `src/fixture-worker.ts`, Tirion (`sess_ac26d1a12c878b62`) fixed it in commit `8fd3015`, and Gatekeeper subsequently verified `Quality gate OK · 0 unresolved issues` inside the 6h 28m run.
- **Manufactured Leak Regression Tests (proven RED on `main` → GREEN on Tirion's branch):**
  - [`generated-tests/invoices.leak.test.mjs`](runs/night-shift-day-2026-12-23/generated-tests/invoices.leak.test.mjs)
  - [`generated-tests/streams.leak.test.mjs`](runs/night-shift-day-2026-12-23/generated-tests/streams.leak.test.mjs)
  - [`generated-tests/webhooks.leak.test.mjs`](runs/night-shift-day-2026-12-23/generated-tests/webhooks.leak.test.mjs)
- **Cryptographic Omega Evidence & Promotion Chain:** Compare [`invoices-proof.json`](runs/night-shift-day-2026-12-23/invoices-proof.json), [`streams-proof.json`](runs/night-shift-day-2026-12-23/streams-proof.json), and [`webhooks-proof.json`](runs/night-shift-day-2026-12-23/webhooks-proof.json) against [`promotion-ledger.json`](runs/night-shift-day-2026-12-23/promotion-ledger.json) and [`subagent-sessions.json`](runs/night-shift-day-2026-12-23/subagent-sessions.json).
- **Headless Tirion Session Receipts:** [`invoices-tirion.json`](runs/night-shift-day-2026-12-23/invoices-tirion.json), [`streams-tirion.json`](runs/night-shift-day-2026-12-23/streams-tirion.json), [`webhooks-tirion.json`](runs/night-shift-day-2026-12-23/webhooks-tirion.json).

## 2. Run the Pull-the-Plug Test Yourself (No Keys Required)

```sh
npm ci
npm run typecheck
npm test
npm run demo:crash
```

`npm run demo:crash` spawns a real child shift process, waits until Omega checkpoints `watchman` and `coroner` and enters `surgeon`, sends a real **`SIGKILL`**, restarts with `--resume`, verifies `stepExecutionCounts.watchman === 1 && stepExecutionCounts.coroner === 1`, verifies all 3 repairs + RED→GREEN regression tests + honest escalation of `/reports/export`, and prints `PULL_THE_PLUG_VERIFIED`.

## 3. Run a Fast Live Headless Tirion Shift

With Tirion installed and authenticated (`tirion auth login`):

```sh
npm run shift -- --shift-id judge-live-01 --duration-minutes 0.05 --cycle-seconds 1 --requests-per-route 4
```

## 4. Real Engineering Notes for the Sonar & Future AGI Teams

- **Future AGI Omega (`@future-agi/omega-memory@1.9.0` on Windows):** `FileMemoryStore.put()` acquires a symlink lease (`EPERM: symlink` on unprivileged Windows without Developer Mode). SlowBleed transparently detects `EPERM` and persists fingerprinted `InMemoryMemoryStore` bundles via `exportSnapshot()` / `restoreSnapshot()`, verified end-to-end across shifts.
- **Sonar Tirion (`0.6.0.998` headless CLI):** `--writes-in` is restricted to `tirion app-server`; for single-turn headless `--prompt` worker orchestration inside Omega's `SubagentSupervisor`, `--prompt-permission-mode allow-and-record` + `--result-file` worked cleanly across all 6 isolated git worktree repairs with a **71.24% measured cost reduction** (`tirion savings`).
