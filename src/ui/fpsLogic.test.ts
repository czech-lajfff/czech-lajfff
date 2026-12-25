import { describe, expect, it } from 'vitest';
import { FpsCounter, SLOW_LONG_MS, FPS_EVERY_MS, fpsState, type FpsSample } from './fpsLogic';

const run = (c: FpsCounter, ms: number, seconds: number): FpsSample[] => {
  const out: FpsSample[] = [];
  for (let t = 0; t < seconds * 1000; t += ms) { const s = c.add(ms); if (s) out.push(s); }
  return out;
};

describe('FPS metr', () => {
  it('číslo se mění nejvýš dvakrát za sekundu a odpovídá době snímku', () => {
    for (const ms of [1000 / 144, 1000 / 60, 40, 200]) {
      const samples = run(new FpsCounter(), ms, 10);
      expect(samples.length).toBeLessThanOrEqual(10_000 / FPS_EVERY_MS);
      expect(samples.at(-1)!.fps).toBe(Math.round(1000 / ms));
    }
  });
  it('stav: plynulé, kolísá, pomalé', () => {
    expect(fpsState(60, 17)).toBe('smooth');
    expect(fpsState(58, 80)).toBe('uneven');
    expect(fpsState(42, 30)).toBe('uneven');
    expect(fpsState(24, 45)).toBe('slow');
    expect([fpsState(30, 35, 30), fpsState(30, 35, 120), fpsState(14, 80, 30)]).toEqual(['smooth', 'uneven', 'slow']);
  });
  it('jediný zásek stav nezmění, trvalé zpomalení ano', () => {
    const c = new FpsCounter();
    run(c, 1000 / 60, 2);
    c.add(120);
    expect(run(c, 1000 / 60, 2).every((s) => s.state === 'smooth')).toBe(true);
    expect(run(c, 40, 3).at(-1)!.state).toBe('slow');
  });
  it('i několikasekundový snímek dá číslo', () => {
    expect(new FpsCounter().add(1500)).toMatchObject({ fps: 1, state: 'slow' });
    expect(new FpsCounter().add(4000)).toMatchObject({ fps: 1, state: 'slow' });
  });
  it('dlouhé zpomalení se počítá bez přestávky', () => {
    const c = new FpsCounter();
    run(c, 100, 9); expect(c.slowMs).toBeLessThan(SLOW_LONG_MS);
    run(c, 100, 3); expect(c.slowMs).toBeGreaterThanOrEqual(SLOW_LONG_MS);
    run(c, 1000 / 60, 2); expect(c.slowMs).toBe(0);
  });
  it('uspaný počítač ani neplatná doba se nepočítá', () => {
    const c = new FpsCounter();
    for (const ms of [0, -5, NaN, 60_000]) expect(c.add(ms)).toBeNull();
    expect(run(c, 1000 / 60, 1)[0].fps).toBe(60);
  });
});
