import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import type { TestContext } from "node:test";
import { routes } from "../src/soak-runner.js";
import { materializeTargetGitRepo } from "../src/target-repo.js";
import { defaults } from "../src/telemetry.js";
import type { SlowBleedConfig } from "../src/types.js";

export function temporaryRoot(t: TestContext) {
  const base = resolve(".omega-tmp", "tests");
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, "shift-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  return root;
}

export function fixture(t: TestContext): SlowBleedConfig {
  const root = temporaryRoot(t);
  return { shiftId: "unit", runDir: join(root, "runs", "unit"),
    target: materializeTargetGitRepo(join(root, "target")), routes, thresholds: defaults,
    workerMode: "test-fixture", cycleSeconds: 0.6, requestsPerRoute: 4, durationMinutes: 0.05,
    maxChangedLines: 20 };
}
