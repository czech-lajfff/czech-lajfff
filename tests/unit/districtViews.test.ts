import { describe, expect, it } from 'vitest';
// @ts-expect-error testovací pomůcka bez deklarací
import { DISTRICT_VIEWS } from '../dev/lib/district-views.mjs';

describe('district-views: pohledy městských částí', () => {
  it('má 12 pohledů s jedinečnými názvy', () => {
    expect(DISTRICT_VIEWS).toHaveLength(12);
    expect(new Set(DISTRICT_VIEWS.map((v: any) => v[0])).size).toBe(12);
  });

  it('každý pohled má 7 nebo 8 položek a souřadnice v Praze', () => {
    for (const view of DISTRICT_VIEWS) {
      expect([7, 8]).toContain(view.length);
      const [, lat, lon, tLat, tLon] = view;
      for (const value of [lat, lon, tLat, tLon]) expect(Number.isFinite(value)).toBe(true);
      expect(lat).toBeGreaterThan(49.9); expect(lat).toBeLessThan(50.3);
      expect(tLat).toBeGreaterThan(49.9); expect(tLat).toBeLessThan(50.3);
      expect(lon).toBeGreaterThan(14.2); expect(lon).toBeLessThan(14.8);
      expect(tLon).toBeGreaterThan(14.2); expect(tLon).toBeLessThan(14.8);
    }
  });

  it('názvy pokrývají městské části p1 až p3 a p5 až p8', () => {
    const prefixes = new Set(DISTRICT_VIEWS.map((v: any) => String(v[0]).slice(0, 2)));
    expect([...prefixes].sort()).toEqual(['p1', 'p2', 'p3', 'p5', 'p6', 'p7', 'p8']);
  });

  it('volitelná pevná výška očí je kladná a rozumná', () => {
    for (const view of DISTRICT_VIEWS) {
      if (view.length === 8) {
        expect(view[7]).toBeGreaterThan(0);
        expect(view[7]).toBeLessThan(300);
      }
    }
    expect(DISTRICT_VIEWS.filter((v: any) => v.length === 8).length).toBeGreaterThan(0);
  });

  it('vzdálenost kamery a sklon jsou konečné a v rozumném rozsahu', () => {
    for (const view of DISTRICT_VIEWS) {
      expect(Number.isFinite(view[5])).toBe(true);
      expect(Math.abs(view[5])).toBeLessThan(1.6);
      expect(Number.isFinite(view[6])).toBe(true);
      expect(view[6]).toBeGreaterThanOrEqual(0);
      expect(view[6]).toBeLessThan(50);
    }
  });
});
