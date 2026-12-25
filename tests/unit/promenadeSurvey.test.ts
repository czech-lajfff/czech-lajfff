import { describe, expect, it } from 'vitest';
import { revetments, ways } from '../../src/data/promenadeSurvey';
import { toLatLon } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';

function expectPointsInBbox(flat: readonly number[], label: string) {
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const [lat, lon] = toLatLon(flat[i], flat[i + 1]);
    expect(Number.isFinite(lat) && Number.isFinite(lon), label).toBe(true);
    expect(lat, label).toBeGreaterThanOrEqual(BBOX.south);
    expect(lat, label).toBeLessThanOrEqual(BBOX.north);
    expect(lon, label).toBeGreaterThanOrEqual(BBOX.west);
    expect(lon, label).toBeLessThanOrEqual(BBOX.east);
  }
}

describe('katalog promenadeSurvey ways', () => {
  it('každý přístup je právě dvojice bodů a výška v metrech na konci', () => {
    expect(ways.length).toBeGreaterThan(0);
    for (const way of ways) {
      expect(way.length).toBe(5);
      for (const v of way) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('výšky přístupů jsou v rozsahu 0–50 m a souřadnice leží v BBOX', () => {
    for (const way of ways) {
      const elevation = way[way.length - 1];
      expect(elevation).toBeGreaterThanOrEqual(0);
      expect(elevation).toBeLessThanOrEqual(50);
      expectPointsInBbox(way.slice(0, -1), 'way');
    }
    expect(ways[0][ways[0].length - 1]).toBe(0);
  });

  it('přístupy se neopakují', () => {
    const keys = ways.map(w => w.join(','));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('katalog promenadeSurvey revetments', () => {
  it('každé opěrné zdi je sudý počet souřadnic alespoň dvou bodů', () => {
    expect(revetments.length).toBeGreaterThan(0);
    for (const wall of revetments) {
      expect(wall.length).toBeGreaterThanOrEqual(4);
      expect(wall.length % 2).toBe(0);
      for (const v of wall) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('všechny body opěrných zdí leží v BBOX', () => {
    for (const wall of revetments) expectPointsInBbox(wall, 'revetment');
  });

  it('opěrné zdi se neopakují', () => {
    const keys = revetments.map(w => w.join(','));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
