import { describe, expect, it } from 'vitest';
import { AutoResolution, FrameLimiter, MIN_SCALE } from '../../src/core/framePacing';

const drawn = (hz: number, limit: number, seconds = 10): number => {
  const l = new FrameLimiter(); l.limit = limit;
  let n = 0;
  for (let i = 0; i < hz * seconds; i++) if (!l.skip(1000 + i * 1000 / hz + (i % 3) * 0.1)) n++;
  return n / seconds;
};
/** `ms(scale)` = doba snímku při daném rozlišení */
const run = (a: AutoResolution, ms: (scale: number) => number, seconds: number, target = 16.7): number => {
  let changes = 0;
  for (let t = 0; t < seconds * 1000;) { const x = ms(a.scale); t += x; if (a.add(x, target)) changes++; }
  return changes;
};

describe('omezení FPS', () => {
  it('drží mez na běžných i rychlých monitorech a bez meze nic nevynechá', () => {
    expect(drawn(60, 0)).toBe(60);
    expect(drawn(60, 60)).toBe(60);
    expect(drawn(60, 30)).toBeCloseTo(30, 0);
    expect(drawn(144, 60)).toBeGreaterThan(55);
    expect(drawn(144, 60)).toBeLessThan(62);
    expect(drawn(59.94, 60)).toBeCloseTo(59.94, 0);
  });
  it('po dlouhé pauze nedohání', () => {
    const l = new FrameLimiter(); l.limit = 30;
    l.skip(0);
    expect(l.skip(60_000)).toBe(false);
    expect(l.skip(60_008)).toBe(true);
  });
});

describe('automatické rozlišení', () => {
  it('při dostatku výkonu nechá plné rozlišení', () => {
    const a = new AutoResolution();
    expect(run(a, () => 16.7, 60)).toBe(0);
    expect(a.scale).toBe(1);
  });
  it('sníží rozlišení, když brzdí grafika, a pak nekmitá', () => {
    const a = new AutoResolution(), gpu = (s: number): number => Math.max(16.7, 26 * s * s);
    run(a, gpu, 60);
    expect(a.scale).toBeLessThan(0.86);
    expect(a.scale).toBeGreaterThanOrEqual(MIN_SCALE);
    expect(run(a, gpu, 300)).toBeLessThan(24);
  });
  it('když brzdí procesor, vrátí plné rozlišení a minutu nic nezkouší', () => {
    const a = new AutoResolution();
    run(a, () => 30, 5);
    expect(a.scale).toBe(1);
    expect(run(a, () => 30, 50)).toBe(0);
  });
  it('na displeji s 30, 48 a 50 Hz obraz neblikne každou minutu', () => {
    for (const hz of [30, 48, 50]) {
      const a = new AutoResolution();
      // zhoršení a návrat hned na začátku, po minutě a po dalších čtyřech
      expect(run(a, () => 1000 / hz, 300)).toBeLessThanOrEqual(4);
      expect(run(a, () => 1000 / hz, 3600)).toBeLessThanOrEqual(6);
      expect(a.scale).toBe(1);
    }
  });
  it('po ulehčení se vrátí na plné rozlišení', () => {
    const a = new AutoResolution();
    run(a, (s) => 26 * s * s, 10);
    expect(a.scale).toBeLessThan(1);
    run(a, () => 16.7, 120);
    expect(a.scale).toBe(1);
  });
});
