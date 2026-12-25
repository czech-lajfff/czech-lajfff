// Vyhodnocení naměřených snímků benchmarku. Čistá logika, testy tests/unit/benchmark.test.ts.
import { percentile } from '../core/frameBudget.mjs';

/** Zátěž jednoho snímku v ms. `gpu` je z časovače karty, nebo čekání na dokreslení (horší odhad). */
export interface Load { cpu: number; gpu: number }

export interface Samples {
  /** rozestupy snímků z razítek requestAnimationFrame */
  raf: number[];
  cpu: number[];
  gpu: number[];
}

export interface Summary extends Load {
  frames: number;
  /** průměr FPS a průměr FPS nejhoršího procenta snímků */
  fps: number;
  low1: number;
  p50: number;
  p95: number;
  p99: number;
}

const mean = (a: readonly number[]): number => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const round = (n: number, d = 1): number => Math.round(n * 10 ** d) / 10 ** d;

export const emptySamples = (): Samples => ({ raf: [], cpu: [], gpu: [] });

export function summarize(s: Samples): Summary {
  const raf = s.raf.filter((ms) => ms > 0), worst = [...raf].sort((a, b) => b - a).slice(0, Math.max(1, Math.ceil(raf.length / 100)));
  const avg = mean(raf);
  return {
    frames: raf.length, fps: round(avg ? 1000 / avg : 0), low1: round(raf.length ? 1000 / mean(worst) : 0),
    p50: round(percentile(raf, 50)), p95: round(percentile(raf, 95)), p99: round(percentile(raf, 99)),
    cpu: round(percentile(s.cpu, 50), 2), gpu: round(percentile(s.gpu, 50), 2),
  };
}

/** Celá trasa dohromady: rozestupy ze všech scén, zátěž z té nejnáročnější. */
export function combine(scenes: readonly Samples[]): Summary {
  const all = summarize({ raf: scenes.flatMap((s) => s.raf), cpu: [], gpu: [] }), parts = scenes.map(summarize);
  return { ...all, cpu: Math.max(0, ...parts.map((p) => p.cpu)), gpu: Math.max(0, ...parts.map((p) => p.gpu)) };
}

/** Doba snímku, kterou zátěž znamená: procesor a karta pracují souběžně, rozhoduje pomalejší. */
export const loadMs = (l: Load): number => Math.max(l.cpu, l.gpu);

const RATES = [30, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 200, 240];
/** Obnova displeje podle nejkratších rozestupů, na které se snímky zarovnávají. */
export function refreshRate(raf: readonly number[]): number {
  const ms = percentile(raf.filter((v) => v > 2), 5);
  if (!ms) return 60;
  const hz = 1000 / ms;
  return RATES.reduce((best, r) => (Math.abs(r - hz) < Math.abs(best - hz) ? r : best));
}

/** Rozdíl mezi dvěma měřeními téhož nastavení, 0,15 = 15 %. */
export const drift = (a: Load, b: Load): number => {
  const x = loadMs(a), y = loadMs(b);
  return x && y ? Math.abs(x - y) / Math.min(x, y) : 0;
};
export const DRIFT_LIMIT = 0.2;
