# SlowBleed

> **Your unit tests finish in 4 seconds. Your memory leaks take 4 hours.**
> SlowBleed is an autonomous, crash-resilient overnight memory, handle, and connection-leak soak crew built with **Sonar Tirion**, **Future AGI Omega**, and **SonarQube Cloud** for the WeMakeDevs Night Shift Hackathon.

## What SlowBleed Does Overnight

1. **Watchman (Omega Soak Agent):** Runs multi-hour sustained traffic against your Node.js service, sampling real `heapUsed`, `rss`, active handles, and listener counts, computing OLS leak slopes (`MB/hr`, `handles/hr`, `R²`), and checkpointing atomically to disk.
2. **Coroner (Omega Bisector & Memory Agent):** Isolates the leaking endpoint via targeted probe bursts, proves the leak before any code edit, and stores root-cause episodes in `@future-agi/omega-memory`.
3. **Surgeon (Omega `SubagentSupervisor` → Headless `tirion --prompt`):** Spins up an isolated `git worktree` (never mutating `main`) and invokes Sonar Tirion headlessly with `--writes-in=src` so tests cannot be weakened.
4. **Gatekeeper (Re-Soak + SonarQube Cloud + Omega Proof Ledger):** Re-runs unit tests, runs a post-patch confirmation soak proving the leak slope dropped flat, checks the SonarQube Cloud quality gate, and issues a content-addressed Omega Evidence Proof Receipt — or honestly discards & escalates anything unsafe to auto-patch.
5. **Morning ICU / ECG Handover Report:** Delivers `reports/morning-report.html` (interactive SVG vital-signs telemetry chart with crash/resume & patch markers) and `reports/morning-report.md`.

*(Active build in progress — commits landing incrementally.)*
