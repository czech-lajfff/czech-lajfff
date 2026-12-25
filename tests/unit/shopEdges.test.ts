import { describe, it, expect } from 'vitest';
import { buildTileGeometry, markShopEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { SHOP_PACK_MIN, SHOP_PACK_TAG } from '../../src/world/shopFrontPlan';
import type { BuildingRec } from '../../src/data/types';

// Přízemí: maska výloh jen na průčelí s POI, jinde běžná fasáda.

const house = (id: number, p: number[]): PlacedBuilding => ({
  rec: { id, p: new Float32Array(p), h: 15, t: 'residential' } as unknown as BuildingRec,
  base: 0, top: 15,
});
// dva sousední domy 12 × 10 m: A (x 0–12), B (x 12–24), ulice na jihu (z < 0); hrany 0 = jižní fasáda
const A = [0, 0, 12, 0, 12, 10, 0, 10];
const B = [12, 0, 24, 0, 24, 10, 12, 10];

describe('výlohy podle provozoven z OSM', () => {
  it('obchod na chodníku před domem označí jeho nejbližší stěnu', () => {
    const list = [house(1, A), house(2, B)];
    markShopEdges(list, [{ x: 6, z: -1.5, k: 'shop' }]);
    expect([...(list[0].shopEdges ?? [])]).toEqual([0]);
    expect(list[1].shopEdges).toBeUndefined();
  });

  it('bod uvnitř obrysu patří domu, i když má blíž ke stěně souseda', () => {
    const list = [house(1, A), house(2, B)];
    markShopEdges(list, [{ x: 11.5, z: 5, k: 'cafe' }]);
    expect(list[0].shopEdges?.has(1)).toBe(true); // východní stěna domu A
    expect(list[1].shopEdges).toBeUndefined();
  });

  it('vzdálené body a jiné kategorie (hotel, muzeum) výlohu nedají', () => {
    const list = [house(1, A)];
    markShopEdges(list, [{ x: 6, z: -9, k: 'shop' }, { x: 6, z: -1, k: 'hotel' }, { x: 6, z: 5, k: 'museum' }]);
    expect(list[0].shopEdges).toBeUndefined();
  });

  it('úzká zalomená fasáda nese společnou osu dveří, i když se na jednotlivé hrany portál nevejde', () => {
    const b = house(1, [0, 0, 1, -0.02, 2, 0, 2, 8, 0, 8]);
    const g = buildTileGeometry([b], () => false)!;
    const us = new Set<number>();
    for (let i = 0; i < g.normal.length / 3; i++) {
      if (g.normal[i * 3 + 2] < -0.99 && g.extra[i * 4 + 2] === 2) us.add(Math.round(g.extra[i * 4]));
    }
    expect([...us].sort()).toEqual([0, 1, 2]);
  });

  it('aFac.z nese plán jen na obchodním průčelí, patra nezmění délku ani geometrii', () => {
    const b = house(1, A);
    markShopEdges([b], [{ x: 6, z: -1, k: 'restaurant' }]);
    const g = buildTileGeometry([b], () => false)!;
    const plain = buildTileGeometry([house(1, A)], () => false)!;
    expect(g.index).toEqual(plain.index);
    expect(g.position).toEqual(plain.position);
    const ws = new Set<number>();
    for (let i = 0; i < g.normal.length / 3; i++) if (g.normal[i * 3 + 1] === 0) ws.add(g.extra[i * 4 + 2]);
    expect([...ws].filter(w => w < SHOP_PACK_MIN).sort()).toEqual([10, 12]);
    const packed = [...ws].filter(w => w >= SHOP_PACK_MIN);
    expect(packed).toHaveLength(1);
    const data = new Uint32Array(new Float32Array(packed).buffer)[0] - SHOP_PACK_TAG;
    expect(data & 0xfff).toBe(12 * 20);
    expect(data >>> 12).not.toBe(0);
  });
});

 it('souvislý parter je jen na uliční fasádě, nikoli do dvora ani na stěně u souseda', () => {
  const b = house(41, A), neighbor = house(42, B);
  const road = { p: Float32Array.from([-10, -5, 35, -5]), w: 6, t: 'residential', crowded: true };
  markShopEdges([b, neighbor], [{ x: 5, z: -1, k: 'shop' }], [], [road]);
  expect([...b.shopFullRuns ?? []]).toEqual([0]);
  expect(b.shopFullRuns?.has(1)).toBe(false);
  expect(b.shopFullRuns?.has(2)).toBe(false);
});

it('neudělá souvislou frontu směrem k ulici zakryté sousedním domem', () => {
  const b = house(51, A), neighbor = house(52, [0, 10.1, 12, 10.1, 12, 11, 0, 11]);
  const road = { p: Float32Array.from([-10, 15, 25, 15]), w: 4, t: 'residential', crowded: true };
  markShopEdges([b, neighbor], [{ x: 5, z: 1, k: 'shop' }], [], [road]);
  expect(b.shopFullRuns).toBeUndefined();
});
