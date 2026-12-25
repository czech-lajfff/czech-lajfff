// Typy pro frameBudget.mjs (sdílené hrou a prohlížečovými skripty v tests/dev).
export const TARGET_FPS: number;
export const P95_TOLERANCE_MS: number;
export const MISSED_FACTOR: number;
export const MISSED_MAX_FRAC: number;
export const MIN_PERIOD_SAMPLES: number;
export function percentile(values: ArrayLike<number>, p: number): number;
export function estimatePeriod(intervals: number[]): number;
export function targetPeriod(refreshMs: number): number;
export interface FrameBudget {
  frames: number; periodMs: number; targetMs: number; p50Ms: number; p95Ms: number; p99Ms: number; maxMs: number;
  missed: number; missedFrac: number; p95LimitMs: number; p95Ok: boolean; missedOk: boolean; pass: boolean; intervals: number[];
}
export function frameBudget(timestamps: number[] | { intervals: number[] }, opts?: { periodMs?: number }): FrameBudget;
