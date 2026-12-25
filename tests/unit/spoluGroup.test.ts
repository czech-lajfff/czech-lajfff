import { describe, expect, it } from 'vitest';
import { Weather } from '../../src/city/Weather';
import { kindOf, realParams, sampleAt, usable } from '../../src/city/realWeather';
import { paramsAt } from '../../src/city/weatherModel';
import { groupLook } from '../../src/multiplayer/groupLook';
import { packWeather, readWeather } from '../../src/multiplayer/protocol.mjs';
import { DEFAULT_LOOK, sanitizeLook, wornLook } from '../../src/player/playerLook';

describe('oblečení ve skupině', () => {
  it('osm lidí ve výchozím vzhledu se od sebe liší, v létě, v zimě i na běžkách', () => {
    for (const [winter, skiing, cut] of [[false, false, 'casual'], [true, false, 'coat-winter'], [true, true, 'jacket-winter'], [false, true, 'jacket-winter']] as const) {
      const looks = Array.from({ length: 8 }, (_, i) => groupLook(wornLook(sanitizeLook(null), winter, skiing), i + 1));
      expect(new Set(looks.map((l) => l.top)).size).toBe(8);
      expect(looks[0]).toEqual(wornLook({ ...DEFAULT_LOOK }, winter, skiing));
      expect(looks.every((l) => l.cut === cut)).toBe(true);
      for (const l of looks) expect(sanitizeLook(l)).toEqual(l);
    }
  });
  it('zvolený vzhled nemění', () => {
    const own = { ...DEFAULT_LOOK, top: 0x123456 };
    expect(groupLook(own, 3)).toBe(own);
  });
});

describe('počasí klimatického modelu pro skupinu', () => {
  it('po cestě přes server odpovídá modelu a platí aspoň 6 hodin', () => {
    const now = 1_798_000_000, h = 495_000.4;
    for (let seed = 1; seed <= 12; seed++) {
      const w = new Weather(() => 11, seed), shared = readWeather(packWeather(w.modelSeries(h, now)))!;
      expect(usable(shared, now + 5.9 * 3600)).toBe(true);
      const s = sampleAt(shared, now)!, p = realParams(s), want = paramsAt((w as unknown as { segs: Parameters<typeof paramsAt>[0] }).segs, h);
      for (const k of ['cloud', 'fog', 'rain', 'snow', 'wind'] as const) expect(p[k], `${k}, semínko ${seed}`).toBeCloseTo(want[k], 1);
      expect(kindOf(s)).not.toBe('thunder');
    }
  });
});
