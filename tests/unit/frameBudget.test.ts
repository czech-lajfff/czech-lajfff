import { describe, it, expect } from 'vitest';
import { estimatePeriod, frameBudget, MIN_PERIOD_SAMPLES, targetPeriod } from '../../src/core/frameBudget.mjs';

/** razítka rAF: n snímků s periodou `period`, zaokrouhlená na 0,1 ms (Chrome bez cross-origin isolation) */
const stamps = (n: number, period: number, skip: (i: number) => number = () => 1, res = 0.1): number[] => {
  const out: number[] = [];
  let t = 1000.04, k = 0;
  for (let i = 0; i < n; i++) { out.push(Math.round(t / res) * res); k = skip(i); t += period * k; }
  return out;
};

describe('rozpočet doby snímku (frameBudget)', () => {
  it('odhadne periodu přesněji než rozlišení razítek', () => {
    const ts = stamps(900, 1000 / 59.95);
    const b = frameBudget(ts);
    expect(b.periodMs).toBeCloseTo(16.68, 2);
    // čtení 16,6 / 16,7 / 16,8: striktní p95 ≤ 16,7 může selhat i bez jediného vynechaného snímku
    expect(b.missed).toBe(0);
    expect(b.pass).toBe(true);
  });
  it('vynechané vsync se nezapočítají do periody a rozhodují o rozpočtu', () => {
    // každý 50. snímek trvá 2 vsync (2 %)
    const ts = stamps(1001, 16.667, (i) => (i % 50 === 49 ? 2 : 1));
    expect(estimatePeriod(ts.slice(1).map((t, i) => t - ts[i]))).toBeCloseTo(16.667, 2);
    const b = frameBudget(ts);
    expect(b.missed).toBe(20);
    expect(b.p95Ok).toBe(true);
    expect(b.missedOk).toBe(false);
    expect(b.pass).toBe(false);
  });
  it('1 % vynechaných snímků ještě projde, p95 nad periodou + 0,5 ms ne', () => {
    expect(frameBudget(stamps(1001, 16.667, (i) => (i % 100 === 99 ? 2 : 1))).pass).toBe(true);
    // pravidelný jitter 17,5 ms (bez vynechání) u 10 % snímků
    const intervals = Array.from({ length: 1000 }, (_, i) => (i % 10 === 0 ? 17.5 : 16.6));
    const b = frameBudget({ intervals }, { periodMs: 16.667 });
    expect(b.p95Ok).toBe(false);
    expect(b.missedOk).toBe(true);
  });
  it('cílová perioda: 60 FPS na 60, 120 a 144 Hz', () => {
    expect(targetPeriod(1000 / 59.95)).toBeCloseTo(16.68, 2);
    expect(targetPeriod(1000 / 60)).toBeCloseTo(16.667, 2);
    expect(targetPeriod(1000 / 120)).toBeCloseTo(16.667, 2);
    expect(targetPeriod(1000 / 144)).toBeCloseTo(20.83, 2);
    expect(targetPeriod(1000 / 50)).toBeCloseTo(20, 2);
  });
  it('120 Hz monitor a hra v 60 FPS: rozpočet splněn', () => {
    const b = frameBudget(stamps(600, 1000 / 120, () => 2));
    expect(b.periodMs).toBeCloseTo(16.667, 1); // každý snímek 2 vsync: z razítek je vidět jen tempo snímků
    expect(b.pass).toBe(true);
  });
  it('z mála vzorků se perioda obnovy neodhaduje: krátký zásek neprojde jako pomalý monitor', () => {
    const few = Array.from({ length: MIN_PERIOD_SAMPLES - 1 }, () => 100);
    expect(estimatePeriod(few)).toBeCloseTo(1000 / 60, 2);
    const b = frameBudget({ intervals: few });
    expect(b.periodMs).toBeCloseTo(16.667, 2);
    expect(b.targetMs).toBeCloseTo(16.667, 2);
    expect(b.p95Ms).toBe(100);
    expect(b.p95Ok).toBe(false);
    expect(b.missed).toBe(few.length);
    expect(b.missedOk).toBe(false);
    expect(b.pass).toBe(false);
    // od dostatku vzorků se perioda měří (144 Hz vsync = 6,944 ms → cíl 3 vsync)
    const enough = Array.from({ length: MIN_PERIOD_SAMPLES }, () => 1000 / 144);
    expect(estimatePeriod(enough)).toBeCloseTo(1000 / 144, 3);
    expect(targetPeriod(estimatePeriod(enough))).toBeCloseTo(3 * 1000 / 144, 2);
  });
  it('nulová, záporná nebo neplatná perioda použije nominálních 60 Hz místo NaN', () => {
    expect(targetPeriod(0)).toBeCloseTo(1000 / 60, 2);
    expect(targetPeriod(-16)).toBeCloseTo(1000 / 60, 2);
    expect(targetPeriod(Number.NaN)).toBeCloseTo(1000 / 60, 2);
    expect(targetPeriod(Number.POSITIVE_INFINITY)).toBeCloseTo(1000 / 60, 2);
    expect(estimatePeriod([])).toBeCloseTo(1000 / 60, 2);
    expect(estimatePeriod(Array.from({ length: MIN_PERIOD_SAMPLES }, () => 0))).toBeCloseTo(1000 / 60, 2);
    expect(estimatePeriod([16.7, 16.7, 0, -5, Number.NaN])).toBeCloseTo(1000 / 60, 2);
    const zero = frameBudget({ intervals: Array.from({ length: MIN_PERIOD_SAMPLES }, () => 0) });
    expect(zero.periodMs).toBeCloseTo(16.667, 2);
    expect(zero.targetMs).toBeCloseTo(16.667, 2);
    expect(Number.isNaN(zero.targetMs)).toBe(false);
    expect(zero.frames).toBe(0);
    expect(zero.p95Ms).toBe(0);
    expect(zero.maxMs).toBe(0);
    expect(zero.missedFrac).toBe(0);
    expect(zero.p95Ok).toBe(false);
    expect(zero.missedOk).toBe(false);
    expect(zero.pass).toBe(false);
    expect(zero.intervals).toEqual([]);
    const bad = frameBudget({ intervals: Array.from({ length: 10 }, () => 16.667) }, { periodMs: 0 });
    expect(bad.periodMs).toBeCloseTo(16.667, 2);
    expect(bad.targetMs).toBeCloseTo(16.667, 2);
    expect(bad.pass).toBe(true);
  });
  it('opakovaná razítka a neplatné intervaly se do metrik nepočítají ani neředí podíl zmeškaných', () => {
    // Deset stejných razítek = žádné platné intervaly, rozpočet neprojde.
    const repeated = frameBudget([1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000]);
    expect(repeated.frames).toBe(0);
    expect(repeated.intervals).toEqual([]);
    expect(repeated.pass).toBe(false);

    // 100 platných snímků, z toho 2 dlouhé (2 % > 1 %), a 200 nul/nečíselných hodnot.
    // Kdyby neplatné hodnoty vstupovaly do jmenovatele, podíl by spadl na 0,67 % a rozpočet by chybně prošel.
    const intervals = [
      ...Array.from({ length: 98 }, () => 16.667),
      40, 40,
      ...Array.from({ length: 150 }, () => 0),
      -5, Number.NaN, Number.POSITIVE_INFINITY, ...Array.from({ length: 50 }, () => 0),
    ];
    const b = frameBudget({ intervals }, { periodMs: 16.667 });
    expect(b.frames).toBe(100);
    expect(b.intervals).toHaveLength(100);
    expect(b.intervals.every((d) => Number.isFinite(d) && d > 0)).toBe(true);
    expect(b.missed).toBe(2);
    expect(b.missedFrac).toBe(0.02);
    expect(b.p95Ms).toBeCloseTo(16.667, 3);
    expect(b.p95Ok).toBe(true);
    expect(b.missedOk).toBe(false);
    expect(b.pass).toBe(false);
    expect(b.maxMs).toBe(40);
  });
  it('bez jediného intervalu rozpočet neprojde', () => {
    const emptyRuns: Array<number[] | { intervals: number[] }> = [[], [123], { intervals: [] }];
    for (const input of emptyRuns) {
      const b = frameBudget(input);
      expect(b.frames).toBe(0);
      expect(b.maxMs).toBe(0);
      expect(b.p95Ok).toBe(false);
      expect(b.missedOk).toBe(false);
      expect(b.pass).toBe(false);
    }
  });
  it('velký počet intervalů spočítá max bez přetečení zásobníku Math.max', () => {
    const intervals = Array.from({ length: 150_000 }, () => 16.667);
    intervals[123_456] = 40;
    const b = frameBudget({ intervals }, { periodMs: 16.667 });
    expect(b.frames).toBe(intervals.length);
    expect(b.maxMs).toBe(40);
  });
});
