// Rozpočet doby snímku nezávislý na frekvenci monitoru a na rozlišení časových razítek (#28).
// Sdílí ho hra (testy), tests/dev/perf.mjs a tests/dev/vsync.mjs. Čistá logika, testy v tests/unit/perf.test.ts.
//
// Doba snímku = rozdíl razítek requestAnimationFrame. Razítka jsou zarovnaná na vsync a v Chrome bez
// cross-origin isolation zaokrouhlená na 0,1 ms, takže plynulý běh na 59,95 Hz (perioda 16,68 ms) se čte jako
// 16,6 / 16,7 / 16,8 ms. Rozpočet proto počítá s periodou obnovy změřenou z razítek:
//   1) p95 doby snímku ≤ cílová perioda + 0,5 ms (kvantizace 0,1 ms a kolísání razítek vsync),
//   2) podíl snímků delších než 1,5× cílové periody (vynechaný vsync) ≤ 1 %.
// Cílová perioda = nejmenší násobek periody obnovy, který je ≥ 1/60 s − 3 % (na 59,95 i 60 Hz jeden vsync,
// na 120 Hz dva, na 144 Hz tři), tj. cíl 60 FPS i na monitorech s vyšší frekvencí.
// Perioda obnovy se odhaduje jen z dostatku kladných intervalů; z jednoho záseku by jinak vyšel „monitor“
// s dlouhou periodou a rozpočet by zásek schválil. Nulová nebo neplatná perioda spadne na nominálních 60 Hz.
// Do metrik (p50/p95/p99, max, podíl zmeškaných) vstupují jen kladné konečné intervaly; opakovaná razítka,
// záporné a nečíselné hodnoty se zahodí, aby se nezředil podíl dlouhých snímků.
// Bez jediného platného intervalu rozpočet neprojde (žádná data nejsou splněný rozpočet).

export const TARGET_FPS = 60;
export const P95_TOLERANCE_MS = 0.5;
export const MISSED_FACTOR = 1.5;
export const MISSED_MAX_FRAC = 0.01;
/** nejmenší počet kladných intervalů, ze kterých se odhaduje perioda obnovy */
export const MIN_PERIOD_SAMPLES = 10;
const NOMINAL_PERIOD_MS = 1000 / TARGET_FPS;

/** percentil (0–100) metodou nejbližšího pořadí */
export function percentile(values, p) {
  const n = values.length;
  if (!n) return 0;
  const s = Array.from(values).sort((a, b) => a - b);
  return s[Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1))];
}

/**
 * Perioda obnovy z intervalů rAF: každému intervalu přiřadí celý počet vsync podle mediánu a vrátí
 * součet intervalů / součet vsync (přesnost lepší než rozlišení razítek, vynechané snímky nevadí).
 */
export function estimatePeriod(intervals) {
  const valid = intervals.filter((d) => Number.isFinite(d) && d > 0);
  // z minima vzorků nelze odlišit periodu monitoru od záseku
  if (valid.length < MIN_PERIOD_SAMPLES) return NOMINAL_PERIOD_MS;
  // medián jen z kratší poloviny rozdělení: odolné i vůči mnoha vynechaným snímkům
  const p0 = percentile(valid, 25);
  let sum = 0, n = 0;
  for (const d of valid) {
    const k = Math.max(1, Math.round(d / p0));
    if (k > 8) continue; // dlouhé záseky (načítání) do odhadu nepatří
    sum += d; n += k;
  }
  return n ? sum / n : NOMINAL_PERIOD_MS;
}

/** cílová perioda snímku pro danou periodu obnovy (viz hlavička) */
export function targetPeriod(refreshMs) {
  if (!Number.isFinite(refreshMs) || refreshMs <= 0) return NOMINAL_PERIOD_MS;
  const k = Math.max(1, Math.ceil(NOMINAL_PERIOD_MS * 0.97 / refreshMs));
  return k * refreshMs;
}

/**
 * Vyhodnocení rozpočtu z razítek rAF (ms, rostoucí) nebo přímo z intervalů (`{ intervals }`).
 * @returns {{ frames: number, periodMs: number, targetMs: number, p50Ms: number, p95Ms: number, p99Ms: number,
 *   maxMs: number, missed: number, missedFrac: number, p95LimitMs: number, p95Ok: boolean, missedOk: boolean,
 *   pass: boolean, intervals: number[] }}
 */
export function frameBudget(timestamps, opts = {}) {
  const raw = Array.isArray(timestamps) ? timestamps.slice(1).map((t, i) => t - timestamps[i]) : timestamps.intervals;
  const intervals = raw.filter((d) => Number.isFinite(d) && d > 0);
  const periodMs = Number.isFinite(opts.periodMs) && opts.periodMs > 0 ? opts.periodMs : estimatePeriod(intervals);
  const targetMs = targetPeriod(periodMs);
  const p95Ms = percentile(intervals, 95);
  const missed = intervals.filter((d) => d > MISSED_FACTOR * targetMs).length;
  const frames = intervals.length;
  const missedFrac = frames ? missed / frames : 0;
  const p95LimitMs = targetMs + P95_TOLERANCE_MS;
  const p95Ok = frames > 0 && p95Ms <= p95LimitMs + 1e-9;
  const missedOk = frames > 0 && missedFrac <= MISSED_MAX_FRAC + 1e-12;
  const maxMs = frames ? intervals.reduce((m, d) => (d > m ? d : m), intervals[0]) : 0;
  return {
    frames, periodMs, targetMs, p50Ms: percentile(intervals, 50), p95Ms, p99Ms: percentile(intervals, 99),
    maxMs, missed, missedFrac, p95LimitMs, p95Ok, missedOk, pass: p95Ok && missedOk, intervals,
  };
}
