import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { firstOwnWeatherAction } from '../../src/city/lateWeather';
import { parseOpenMeteo, sampleAt, type RealWeather } from '../../src/city/realWeather';
import { Weather } from '../../src/city/Weather';

const raw = (name: string): unknown => JSON.parse(readFileSync(new URL(`../fixtures/weather/${name}.json`, import.meta.url), 'utf8'));
const day = (name: string, hour: number): { r: RealWeather; t: number } => {
  const t0 = (raw(name) as { hourly: { time: number[] } }).hourly.time[0], t = t0 + hour * 3600;
  return { r: parseOpenMeteo(raw(name), t)!, t };
};

const ready = { applied: false, shared: false, live: true, held: false, ready: true };

describe('první skutečné počasí po startu', () => {
  it('první data za 5 s srovnají počasí hned', () => {
    expect(firstOwnWeatherAction({ ...ready, elapsedSec: 5 })).toBe('snap');
    const { r, t } = day('clear', 18), w = new Weather(() => 6, 1), H = 20000 * 24 + 10;
    w.snap(H);
    const climate = w.temp;
    w.real = r;
    w.update(0.016, H, t);
    expect(Math.abs(w.temp - sampleAt(r, t)!.temp)).toBeGreaterThan(0.5);
    expect(w.snapReal(H, t)).toBe(true);
    expect(w.temp).toBeCloseTo(sampleAt(r, t)!.temp);
    expect(w.temp).not.toBeCloseTo(climate);
  });

  it('první data za 13 s (přímý odkaz) nastaví hned jen teplotu', () => {
    expect(firstOwnWeatherAction({ ...ready, elapsedSec: 13 })).toBe('temp');
  });

  it('první data za 10 minut nastaví hned jen teplotu', () => {
    expect(firstOwnWeatherAction({ ...ready, elapsedSec: 600 })).toBe('temp');
    const { r, t } = day('rain', 0), w = new Weather(() => 6, 1), H = 20000 * 24 + 10;
    w.snap(H);
    const rain = w.p.rain, wet = w.wet;
    w.real = r;
    expect(w.snapRealTemp(t)).toBe(true);
    expect(w.temp).toBeCloseTo(sampleAt(r, t)!.temp);
    expect(w.p.rain).toBe(rain);
    expect(w.wet).toBe(wet);
  });

  it('druhá obnova už počasí znovu nesrovná', () => {
    expect(firstOwnWeatherAction({ ...ready, applied: true, elapsedSec: 20 })).toBe('none');
  });

  it('vynucené počasí první data nepřebije', () => {
    expect(firstOwnWeatherAction({ ...ready, held: true, elapsedSec: 5 })).toBe('none');
    const { r, t } = day('snow', 9), w = new Weather(() => 11, 1), H = 20000 * 24 + 10;
    w.snap(H);
    w.force('clear');
    w.update(0.016, H, t);
    w.real = r;
    const temp = w.temp;
    expect(w.snapRealTemp(t)).toBe(false);
    expect(w.holdReal).toBe(true);
    expect(w.kind).toBe('clear');
    expect(w.temp).toBe(temp);
  });
});
