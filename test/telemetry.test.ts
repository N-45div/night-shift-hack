import test from "node:test";
import assert from "node:assert/strict";
import { classifyLeak, defaults, ols, regress } from "../src/telemetry.js";
import type { TelemetrySample } from "../src/types.js";

function series(values: number[]): TelemetrySample[] {
  return values.map((heapUsedMB, cycle) => ({ cycle, heapUsedMB, timestamp: 172800000 + cycle * 1800000,
    pid: 123, activeHandles: 6, externalMB: 2, listeners: 0, requests: cycle * 10 }));
}

test("OLS fits per-hour slopes and R² from timestamps", () => {
  const fit = regress(series([3, 5, 7, 9]));
  assert.deepEqual(fit.heap, { slope: 4, intercept: 3, rSquared: 1 });
  assert.equal(fit.mbPerHour, 4);
  assert.equal(classifyLeak(fit), "confirmed_leak");
  assert.deepEqual(fit.handles, { slope: 0, intercept: 6, rSquared: 0 });
  assert.equal(classifyLeak(fit, defaults, ["handles"]), "healthy");
  const noisy = regress(series([0, 3, 2]));
  assert.equal(noisy.heap.slope, 2);
  assert.ok(Math.abs(noisy.heap.rSquared - 3 / 7) < 1e-10);
  assert.equal(classifyLeak(noisy), "suspicious");
});

test("flat, decreasing and insufficient observations are healthy", () => {
  for (const values of [[], [3], [3, 3, 3], [9, 6, 3], [1, 1.2, 1.4]]) {
    assert.equal(classifyLeak(regress(series(values))), "healthy");
  }
  const points = series([1, 2]);
  points[1].timestamp = points[0].timestamp;
  assert.equal(ols(points, point => point.heapUsedMB).slope, 0);
});

test("listener growth at the threshold confirms independently of heap", () => {
  const samples = series([1, 1, 1]).map(s => ({ ...s, listeners: s.cycle }));
  assert.equal(classifyLeak(regress(samples), defaults, ["listeners"]), "confirmed_leak");
});
