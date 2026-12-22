# SlowBleed | WeMakeDevs Night Shift Hackathon

[Repository](https://github.com/N-45div/night-shift-hack) · SonarCloud project `N-45div_night-shift-hack` · [Architecture and setup](README.md#architecture)

## Inspect the live run first

The [live-tirion-v2 handover](reports/morning-report.md) records **3 verified locally, 1 escalated** in **3m 54s**, uninterrupted, using headless Tirion. It includes branch names and Omega receipt digests. A new demo replaces the latest report.

| Route | Extrapolated rate before → after | R² before → after |
|---|---:|---:|
| `/invoices/create` | 23748.09 → 308.53 MB/hr | 0.9993 → 0.9426 |
| `/streams/events` | 185977.20 → 0.00 handles/hr | 0.9996 → 0.0000 |
| `/webhooks/dispatch` | 197906.90 → 0.00 handles/hr | 0.9997 → 0.0000 |
| `/reports/export` | 36395.91 → — MB/hr | 0.9998 → — |

The invoice slope is nonzero but below the short probe’s growth floor. Streams measures listeners. Export needs a streaming redesign outside the repair budget; there is no after measurement. SonarCloud returned HTTP 404 for project status: **UNCONFIGURED_LOCAL**, not a cloud pass.

## Reproduce recovery

With Node.js 24 and Git, run from the repository root:

```sh
npm ci
npm run typecheck && npm test
npm run demo:crash
```

Look for `SIGKILL` then `PULL_THE_PLUG_VERIFIED`. This separate fixture demo needs no Tirion login. In `runs/<shiftId>/checkpoint.json`, Watchman and Coroner each ran once, Surgeon twice. Open `reports/morning-report.html` for the recovery marker and diffs.

## Try a live worker

Authenticate Tirion on PATH or set `TIRION_BIN`. Optionally set `SONAR_TOKEN`. Use a fresh shift ID:

```sh
npm run shift -- --shift-id judge-01 --duration-minutes 0.05 --cycle-seconds 1 --requests-per-route 4
npm run report -- --shift judge-01
```

The duration controls mixed traffic only. Repairs and verification take additional time.

```mermaid
flowchart LR
  A[Omega checkpoint and route probes] --> B[Tirion per worktree]
  B --> C[Diff check, tests and confirmation]
  D[SonarQube project gate] --> C
  C --> E[Omega ledger and handover]
```

Trace a repair in `runs/judge-01/`: compare `invoices-reproducer.json` with `invoices-confirmation.json`, inspect `invoices-tests.json`, then match `invoices-proof.json` to `promotion-ledger.json`. Omega supervises the worker; SlowBleed validates the patch independently. SonarQube supplies project context, not branch analysis. A failed gate blocks promotion. Verified branches remain separate and unmerged.
