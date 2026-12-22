import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, truncateSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import type { Classification, LeakRegression, Regression, Signal, TelemetrySample, Thresholds } from "./types.js";

export const defaults: Thresholds = { mbPerHour: 1, handlesPerHour: 2, minRSquared: 0.8 };

export function ols(samples: TelemetrySample[], value: (sample: TelemetrySample) => number): Regression {
  if (!samples.length) return { slope: 0, intercept: 0, rSquared: 0 };
  const hours = samples.map(s => (s.timestamp - samples[0].timestamp) / 3_600_000);
  const values = samples.map(value);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const x = mean(hours);
  const y = mean(values);
  let xx = 0, xy = 0, yy = 0;
  for (const [i, t] of hours.entries()) {
    xx += (t - x) ** 2;
    xy += (t - x) * (values[i] - y);
    yy += (values[i] - y) ** 2;
  }
  const slope = xx ? xy / xx : 0;
  return { slope, intercept: y - slope * x, rSquared: xx && yy ? Math.min(1, xy ** 2 / (xx * yy)) : 0 };
}

export function regress(samples: TelemetrySample[]): LeakRegression {
  const heap = ols(samples, s => s.heapUsedMB);
  const handles = ols(samples, s => s.activeHandles);
  return { heap, handles, mbPerHour: heap.slope, handlesPerHour: handles.slope,
    listeners: ols(samples, s => s.listeners), external: ols(samples, s => s.externalMB) };
}

export function classifyLeak(fit: LeakRegression, limits = defaults, signals: Signal[] = ["heap", "handles", "listeners", "external"]): Classification {
  let result: Classification = "healthy";
  for (const key of signals) {
    const threshold = key === "heap" || key === "external" ? limits.mbPerHour : limits.handlesPerHour;
    if (fit[key].slope < threshold) continue;
    if (fit[key].rSquared >= limits.minRSquared) return "confirmed_leak";
    result = "suspicious";
  }
  return result;
}

export function writeJsonAtomic(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(data, null, 2), { flush: true });
  renameSync(temp, path);
}
export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8"));
}
export function appendJsonLine(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(data) + "\n", { flush: true });
}

// Only a newline commits a journal record. A killed writer can leave an incomplete tail.
export function readJournal<T>(path: string, repair = false): T[] {
  if (!existsSync(path)) return [];
  const bytes = readFileSync(path);
  const end = bytes.lastIndexOf(10) + 1;
  if (repair && end !== bytes.length) truncateSync(path, end);
  return bytes.toString("utf8", 0, end).split("\n").filter(Boolean).map(line => JSON.parse(line));
}
