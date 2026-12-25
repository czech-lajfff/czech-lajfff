import { ORLOJ } from '../../src/world/orlojModel';
import { describe, expect, it } from 'vitest';
import { LANDMARKS as CATALOG, PETRIN_TOWER_PRICE as CATALOG_PETRIN_PRICE } from '../../src/data/landmarks';
import { LANDMARKS, PETRIN_TOWER_PRICE, landmarkTarget, orlojTarget } from '../lib/golden-catalog.mjs';

describe('konstanty zlaté cesty proti katalogu památek', () => {
  it('opsané souřadnice, photo a vstupné na Petřín odpovídají src/data/landmarks.ts', () => {
    expect(PETRIN_TOWER_PRICE).toBe(CATALOG_PETRIN_PRICE);
    expect(Object.keys(LANDMARKS).length).toBeGreaterThan(0);
    for (const [id, copy] of Object.entries(LANDMARKS)) {
      const catalog = CATALOG.find((lm) => lm.id === id);
      expect(catalog, id).toBeDefined();
      expect(copy.lat, id).toBe(catalog.lat);
      expect(copy.lon, id).toBe(catalog.lon);
      expect(copy.photo, id).toBe(catalog.photo);
    }
  });

  it('landmarkTarget vrátí cíl a neznámé id odmítne', () => {
    expect(landmarkTarget('orloj')).toBe(LANDMARKS.orloj);
    expect(() => landmarkTarget('neexistuje')).toThrow(/Chybí cíl fotopasu/);
  });
});

it('pohled je před orlojem a míří na střed horního ciferníku i na natočené fasádě', () => {
  const a = -0.4252, origin = 17;
  const { pos: [x, z, y], stand: [sx, sz] } = orlojTarget({ c: [10, 30], a, origin });
  expect(y - origin).toBeCloseTo(ORLOJ.dialY);
  expect((x - 10) * Math.cos(a) + (z - 30) * Math.sin(a)).toBeCloseTo(0);
  expect((z - 30) * Math.cos(a) - (x - 10) * Math.sin(a)).toBeCloseTo(ORLOJ.face + 0.08);
  expect((sz - z) * Math.cos(a) - (sx - x) * Math.sin(a)).toBeGreaterThan(0);
});
