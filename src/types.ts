import type { AgentWorkflowCheckpoint } from "@future-agi/omega-core";

export type WorkerMode = "tirion" | "test-fixture";
export type Step = "watchman" | "coroner" | "surgeon" | "gatekeeper" | "reporter";
export type Signal = "heap" | "handles" | "listeners" | "external";
export type Route = "/invoices/create" | "/streams/events" | "/webhooks/dispatch" | "/reports/export";
export type Classification = "confirmed_leak" | "suspicious" | "healthy";
export interface Thresholds {
  mbPerHour: number;
  handlesPerHour: number;
  minRSquared: number;
}

export interface SlowBleedConfig {
  shiftId: string;
  runDir: string;
  target: string;
  durationMinutes: number;
  cycleSeconds: number;
  requestsPerRoute: number;
  routes: Route[];
  thresholds: Thresholds;
  maxChangedLines: number;
  workerMode: WorkerMode;
}

export interface TelemetrySample {
  timestamp: number;
  heapUsedMB: number;
  externalMB: number;
  activeHandles: number;
  listeners: number;
  requests: number;
  cycle: number;
  pid: number;
}
export interface Regression {
  slope: number;
  intercept: number;
  rSquared: number;
}
export interface LeakRegression extends Record<Signal, Regression> {
  mbPerHour: number;
  handlesPerHour: number;
}
export interface Reproducer {
  route: Route;
  signal: Signal;
  bursts: number;
  requests: number;
  warmup: number;
  minGrowth: number;
}
export interface LeakFinding {
  id: string;
  description: string;
  check: Reproducer;
  before: LeakRegression;
  classification: Classification;
  memoryId?: string;
  recalledMemoryIds?: string[];
  priorLesson?: string;
}
export interface TirionTelemetry {
  sessionId: string;
  model: string;
  toolCalls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  summary: string;
}
export interface OmegaAuditSummary {
  supersteps: number;
  memoryEpisodes: number;
  recalledEpisodes: number;
  subagentSessions: number;
  ledgerEntries: number;
  chainValid: boolean;
}
export interface SonarGateResult {
  status: "OK" | "ERROR" | "UNCONFIGURED_LOCAL";
  reason: string;
  issues?: number;
}
export interface GeneratedTestProof {
  file: string;
  redOnMain: boolean;
  greenOnBranch: boolean;
  code: string;
}
export interface PatchAttempt {
  leakId: string;
  branch: string;
  worktree: string;
  base: string;
  diff: string;
  sessionId?: string;
  reason?: string;
  after?: LeakRegression;
  sonar?: SonarGateResult;
  receiptId?: string;
  decisionId?: string;
  commit?: string;
  generatedTest?: GeneratedTestProof;
  status: "pending" | "verified" | "escalated";
}
export interface ShiftCheckpoint {
  config: SlowBleedConfig;
  pid: number;
  startedAt: number;
  finishedAt?: number;
  activeStep?: Step;
  completedSteps: Step[];
  stepExecutionCounts: Record<Step, number>;
  completedCycles: number;
  recoveries: number[];
  omega?: AgentWorkflowCheckpoint;
  findings: LeakFinding[];
  attempts: PatchAttempt[];
  sonar?: SonarGateResult;
  classification?: Classification;
}
export interface ShiftEvent {
  timestamp: number;
  type: string;
  message: string;
  step?: Step;
}
export interface MorningReportData {
  state: ShiftCheckpoint;
  samples: TelemetrySample[];
  events: ShiftEvent[];
  confirmations: Record<string, TelemetrySample[]>;
  tirion?: Record<string, TirionTelemetry>;
  audit?: OmegaAuditSummary;
}
