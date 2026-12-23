# Real-World Use Case: 24/7 Clinical Telemetry & IEC 62304 Overnight Burn-In Verification

SlowBleed's **ICU / ECG Vital Signs Handover** is not a cosmetic metaphor — it maps directly to one of the highest-stakes software verification workflows in engineering: **overnight soak (burn-in) testing and traceable remediation for 24/7 medical device and clinical telemetry software** (IEC 62304 Class B/C, FDA 510(k) premarket software validation).

## Why Standard CI Fails Mission-Critical 24/7 Services

Bedside patient monitors, ECG/SpO2 telemetry gateways, infusion pump hubs, and HL7/FHIR bedside stream brokers run continuously for days or weeks:

| Production Failure Mode | Why 4-Second Unit Tests Miss It | How SlowBleed Catches & Proves the Fix |
| :--- | :--- | :--- |
| **Unbounded message / idempotency cache** (e.g., HL7/FHIR retry dedup buffer) | Passes single-request unit tests; grows ~1–5 KB/min until OOM crash 14 hours into a shift | **Watchman** detects monotonic `heapUsedMB` slope (`R² ≥ 0.80`) over multi-hour soak cycles; **Surgeon (`Tirion`)** bounds cache retention in an isolated worktree |
| **Dangling SSE / WebSocket reconnect listener** (bedside monitor reconnect churn) | Handshake test passes; leaves 1 listener closure retained per disconnect | **Coroner** isolates the streaming endpoint; **Test Factory** manufactures a permanent `RED → GREEN` regression test catching listener growth in CI |
| **Unclosed alarm / heartbeat timer** (stale retry interval after ack) | Single dispatch test passes; leaks active handles until event-loop starvation | **Coroner** proves active-handle slope; **Gatekeeper** confirms `0.00 handles/hr` post-patch flatline |
| **Architectural external-buffer redesign** (large telemetry export / streaming pipeline) | Unsafe for an unattended 3 AM auto-patch | **Surgeon** enforces strict diff policy bounds, refuses auto-mutation, cleans up the worktree, and escalates honestly in the Morning Handover |

## 1-to-1 Traceability Matrix (IEC 62304 Verification Expectations)

Regulated engineering teams cannot allow an autonomous AI agent to push unverified edits to `main`. SlowBleed enforces the exact traceability chain required for high-assurance release governance:

1. **No Direct `main` Mutation:** Every repair executes inside an isolated `git worktree` branch (`slowbleed/fix-<leak>-<shiftId>`). Humans review and merge; SlowBleed never merges.
2. **Static Analysis & Security Gate (SonarQube Cloud):** Gatekeeper checks the live SonarQube Cloud Quality Gate (`OK · 0 unresolved issues`, A/A/A ratings) before approving any branch for promotion.
3. **Objective Reproduction + Regression Test Factory:** Every verified fix ships with a standalone runnable regression test (`generated-tests/<leak>.leak.test.mjs`) proven **RED on `main`** (reproduces the leak) and **GREEN on the repair branch** (prevents silent regression in future PRs).
4. **Tamper-Evident Verification Receipts:** Future AGI Omega's `createOmegaEvidenceProofReceipt`, `createGroundTruthReceipt`, and SHA-256 `createPromotionLedger` bind the pre-patch reproducer, unit-test TAP log, post-patch confirmation soak, regression test proof, and SonarQube status into a verifiable promotion chain.
5. **Crash-Safe Long-Duration Execution:** Multi-hour burn-in runs survive host restarts or power drops via atomic per-cycle checkpoints and Omega superstep persistence — resuming cleanly without repeating finished work.

## Real Open-Source Architectural Inspirations

SlowBleed's bundled target (`examples/ledger-api/`) and overnight soak-verification architecture were directly inspired by real production failure modes in long-running open-source TypeScript/Node.js clinical, telemetry, and webhook infrastructure:

- **[Medplum (`medplum/medplum`)](https://github.com/medplum/medplum):** Open-source TypeScript/Node.js FHIR-native clinical backend handling idempotent FHIR REST ingestion, real-time FHIR subscriptions, and webhook bots — the exact class of 24/7 Node.js service where unbounded request caches, unremoved `EventEmitter` subscription listeners on client disconnect, and unclosed retry timers accumulate silently across multi-hour shifts.
- **[OpenICE (`mdpnp/mdpnp`)](https://github.com/mdpnp/mdpnp):** Open-source Integrated Clinical Environment middleware for bedside vital-signs monitors, ventilators, and infusion pumps — the real-world inspiration for SlowBleed's **ICU / ECG Vital-Signs Handover** and IEC 62304 continuous burn-in traceability model.
- **Node.js 24/7 Ledger & Webhook Workers (e.g., [BullMQ](https://github.com/taskforcesh/bullmq) / Express / Fastify SSE relays):** Classic production Node.js memory-retention patterns (`Map` idempotency caches without eviction, missing `res.on("close", () => emitter.off(...))`, and dangling `setInterval` retry heartbeats) that pass unit tests cleanly and only surface under multi-hour soak loads.

## Applying SlowBleed to Your Own 24/7 Node.js Service

Point SlowBleed at any standalone Node.js HTTP/telemetry repository that exposes `/metrics` (or adapt the probe mix in `src/soak-runner.ts`):

```sh
npm run shift -- \
  --shift-id clinical-burnin-01 \
  --target /path/to/your-telemetry-gateway \
  --duration-minutes 375 \
  --cycle-seconds 120 \
  --requests-per-route 2
```

In the morning, review `reports/morning-report.html` for the continuous vital-signs curve, click-to-select `git diff` / `git merge --no-ff` commands, generated `RED → GREEN` regression tests, Tirion session cost telemetry, and honest escalations.
