import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { islandOnPhoto, PHOTO_ISLANDS } from '../../src/data/stopIslands';
import { parkingStops } from '../../src/vehicles/stopParking';

const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const stops = parkingStops(transit.routes.filter((r) => r.mode === 'tram'));
const at = (name: string) => {
  const out: number[][] = [];
  for (const r of transit.routes) if (r.mode === 'tram') for (const v of r.variants) for (const s of v.stops) if (s.name === name) {
    for (let i = 0; i < stops.length; i += 3) if (Math.hypot(stops[i] - s.x, stops[i + 1] - s.z) < 8) out.push([stops[i], stops[i + 1], stops[i + 2]]);
  }
  return out;
};

describe('nástupní ostrůvky podle ortofota', () => {
  it('každý odečet patří k zastávce z dnešních jízdních řádů', () => {
    expect(PHOTO_ISLANDS.length).toBe(107 * 3);
    for (let i = 0; i < PHOTO_ISLANDS.length; i += 3) {
      const [x, z, h] = PHOTO_ISLANDS.slice(i, i + 3);
      let found = false;
      for (let k = 0; k < stops.length && !found; k += 3) found = Math.hypot(stops[k] - x, stops[k + 1] - z) < 8 && Math.cos(stops[k + 2] - h) > 0.8;
      expect(found, `${x}, ${z}`).toBe(true);
    }
  });

  it('ostrůvek platí jen pro svůj směr a nevymýšlí se tam, kde ho snímek nedokládá', () => {
    const [x, z, h] = PHOTO_ISLANDS;
    expect(islandOnPhoto(x + 3, z, h)).toBe(true);
    expect(islandOnPhoto(x, z, h + Math.PI)).toBe(false);
    for (const name of ['Albertov', 'Vltavská']) {
      const list = at(name);
      expect(list.length).toBeGreaterThan(0);
      expect(list.some(([sx, sz, sh]) => islandOnPhoto(sx, sz, sh))).toBe(false);
    }
  });
});
