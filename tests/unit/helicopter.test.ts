import { describe, expect, it } from 'vitest';
import { toLocal } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';
import {
  HELICOPTER_SECONDS, LKP1, helicopterAttitude, helicopterHours, helicopterRouteLength, helicopterRoutePoint,
  helicopterSpeed, helicopterUnavailable, insideLkp1,
} from '../../src/attractions/helicopterLogic';

const ok = { windMs: 4, rain: 0, snow: 0, visibilityScale: 1, thunder: false };

describe('vyhlídkový let vrtulníkem', () => {
  it('neletí zakázaným prostorem LKP1 a drží se v mapě', () => {
    const [x, z] = toLocal(50.0905, 14.4005);
    expect(insideLkp1(x, z)).toBe(true);
    const [x0, z1] = toLocal(BBOX.south, BBOX.west), [x1, z0] = toLocal(BBOX.north, BBOX.east);
    let nearest = Infinity;
    for (let d = 0; d < helicopterRouteLength(); d += 25) {
      const p = helicopterRoutePoint(d);
      expect(insideLkp1(p.x, p.z)).toBe(false);
      for (let i = 0; i < LKP1.length; i += 2) nearest = Math.min(nearest, Math.hypot(p.x - LKP1[i], p.z - LKP1[i + 1]));
      expect(p.x > x0 + 200 && p.x < x1 - 200 && p.z > z0 + 200 && p.z < z1 - 200).toBe(true);
    }
    expect(nearest).toBeGreaterThan(300);
  });

  it('okruh se uzavře za dvacet minut cestovní rychlostí lehkého vrtulníku', () => {
    expect(helicopterRoutePoint(helicopterRouteLength()).x).toBeCloseTo(helicopterRoutePoint(0).x, 3);
    expect(helicopterSpeed()).toBeGreaterThan(20);
    expect(helicopterSpeed()).toBeLessThan(55);
    for (let d = 0; d < helicopterRouteLength(); d += 50) {
      expect(Math.abs(helicopterAttitude(d).bank)).toBeLessThan(0.5);
    }
  });

  it('lítá jen za denního světla a poslední let skončí před zavřením', () => {
    for (const m of [1, 6, 12]) {
      const h = helicopterHours({ y: 2026, m, d: 21 })!;
      expect(h.close).toBeLessThanOrEqual(18);
      expect(h.lastEntry! + HELICOPTER_SECONDS / 3600).toBeLessThanOrEqual(h.close);
    }
    expect(helicopterHours({ y: 2026, m: 12, d: 21 })!.close).toBeLessThan(16.2);
  });

  it('nelétá za bouřky, silného větru, sněžení a mlhy', () => {
    expect(helicopterUnavailable(ok)).toBeNull();
    expect(helicopterUnavailable({ ...ok, thunder: true })).toBe('storm');
    expect(helicopterUnavailable({ ...ok, windMs: 14 })).toBe('wind');
    expect(helicopterUnavailable({ ...ok, snow: 0.3 })).toBe('precipitation');
    expect(helicopterUnavailable({ ...ok, visibilityScale: 0.3 })).toBe('visibility');
  });
});
