import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { describe, it, expect } from 'vitest';
import { buildTileGeometry, markShopEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { wallRuns } from '../../src/world/facade';
import { shopSigns } from '../../src/world/shopSignLayout';
import { SHOP_ENTRANCE, SHOP_PACK_MIN, SHOP_PACK_TAG, shopFrontOpenings, shopFrontsForRing, shopPlanKinds } from '../../src/world/shopFrontPlan';
import type { BuildingRec } from '../../src/data/types';
import { SEIFERTOVA_FRONT } from '../../src/world/surveyedCornerFronts';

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
    expect(list[0].shopEdges).toBeUndefined(); // společná zeď bez dostupné ulice
    expect(list[1].shopEdges).toBeUndefined();
  });

  it('provozovna u společné zdi se otevře do klidné ulice svého domu', () => {
    const list = [house(1, A), house(2, B)];
    const poi = { x: 11.5, z: 5, k: 'cafe' };
    markShopEdges(list, [poi], [], [{ p: [-5, -4, 30, -4], w: 4, t: 'residential', crowded: false }]);
    expect([...list[0].shopEdges!]).toEqual([0]);
    expect(list[0].signPois?.get(0)).toEqual([poi]);
    expect(list[1].shopEdges).toBeUndefined();
  });

  it('na 40m zdi kontroluje výlohu přímo ve 2 m od rohu, kde první 3 m zakrývá soused', () => {
    const b = house(1, [0, 0, 40, 0, 40, 10, 0, 10]);
    const neighbor = house(2, [0, -4, 3, -4, 3, -0.1, 0, -0.1]);
    markShopEdges([b, neighbor], [{ x: 2, z: 0.5, k: 'shop' }, { x: 4, z: 0.5, k: 'cafe' }]);
    expect(b.shopPoints?.get(0)).toEqual([4]);
    expect(neighbor.shopPoints).toBeUndefined();
  });

  it('zakrytou výlohu neobnoví automatický parter ani silnice na mostě', () => {
    const b = house(1, A);
    b.rec.t = 'retail';
    markShopEdges([b, house(2, B)], [{ x: 11, z: 5, k: 'shop' }], [], [
      { p: [-5, -4, 30, -4], w: 4, t: 'residential', bridge: 1 },
    ]);
    expect(b.shopPoints).toBeUndefined();
    expect(b.signPois).toBeUndefined();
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

it('Francouzská – výloha nepatří na nepřesně sdílenou zeď ani do sousedního domu', () => {
  const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_2_2.bin')).buffer);
  const list: PlacedBuilding[] = tile.buildings.map((rec: BuildingRec) => ({ rec, base: 0, top: rec.h }));
  const info = (id: number) => list.find(b => b.rec.id === id)!;
  markShopEdges(list, tile.pois, [], tile.roads);
  expect([...info(31569214).shopPoints!.keys()]).toEqual([6]);
  expect(info(31569215).shopPoints).toBeUndefined();
  expect(info(31569217).shopPoints?.size).toBeGreaterThan(0);
});

it('ve dvoře vybere jediný vstup a nechá zakrytá pole bez výlohy i při volné ose', () => {
  const b = house(1, A), neighbor = house(2, [0, -4, 4.2, -4, 4.2, -0.1, 0, -0.1]);
  markShopEdges([b, neighbor], [{ x: 3, z: 0.4, k: 'shop' }, { x: 4, z: 0.3, k: 'cafe' }]);
  expect(b.shopPoints?.get(0)).toHaveLength(1);
  const plan = shopFrontsForRing(A, wallRuns(A), b.shopPoints!, [], b.coveredPassages!).walls.get(0)!;
  expect(shopPlanKinds(plan).filter(k => k === SHOP_ENTRANCE)).toHaveLength(1);
  for (const opening of shopFrontOpenings(plan)) expect(opening.u0).toBeGreaterThan(4.2);
  expect(b.signPois).toBeUndefined();
});

it('od společné zdi u rohu najde volné pole v dosahu i bez silnice', () => {
  const b = house(1, A);
  markShopEdges([b, house(2, B)], [{ x: 11.8, z: 1, k: 'shop' }]);
  expect([...b.shopEdges!]).toEqual([0]);
});

it('Radlická – čtyři body na konci stejné hrany nezduplikují vstup ani ceduli', () => {
  const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-10_8.bin')).buffer);
  const list: PlacedBuilding[] = tile.buildings.map((rec: BuildingRec) => ({ rec, base: 0, top: rec.h }));
  markShopEdges(list, tile.pois, [], tile.roads);
  const b = list.find(b => b.rec.id === 31359789)!, p = b.rec.p;
  const points = b.shopPoints!.get(14)!;
  expect(points).toHaveLength(4);
  expect(new Set(points).size).toBe(1);
  // Hrana 14 sdílí průčelí s dalšími provozovnami. Porovnej celý plán s jediným bodem.
  const runs = wallRuns(p);
  const planFor = (atEnd: number[]) => shopFrontsForRing(p, runs, new Map(b.shopPoints).set(14, atEnd), [], [], b.shopFullRuns).walls.get(14)!;
  const plan = planFor(points);
  expect(plan).toBe(planFor([points[0]]));
  expect(shopPlanKinds(plan)).toContain(SHOP_ENTRANCE);
  const openings = shopFrontOpenings(plan);
  for (let i = 1; i < openings.length; i++) expect(openings[i].u0).toBeGreaterThan(openings[i - 1].u1);
  const edgeOnly = { ...b, signPois: new Map([[14, b.signPois!.get(14)!]]) };
  expect(edgeOnly.signPois.get(14)).toHaveLength(4);
  expect(shopSigns([edgeOnly], () => false, tile.pois).length).toBeLessThanOrEqual(1);
});

it('na překrytém uličním líci zachová oba podniky na jediné viditelné stěně', () => {
  const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_2_7.bin')).buffer);
  const list: PlacedBuilding[] = tile.buildings.map((rec: BuildingRec) => ({ rec, base: 0, top: rec.h }));
  markShopEdges(list, tile.pois, [], tile.roads);
  const front = list.find(b => b.rec.id === 518568505)!;
  const inset = list.find(b => b.rec.id === 518569833)!;
  const points = front.shopPoints!.get(2)!.slice().sort((a, b) => a - b);
  expect(points).toHaveLength(2);
  expect(points[0]).toBeCloseTo(5.36, 1);
  expect(points[1]).toBeCloseTo(16.26, 1);
  expect(inset.shopEdges).toBeUndefined();
  expect(inset.signPois).toBeUndefined();
});

it('náhradní výlohu odmítnutou ručním průčelím neslučuje se sousedním parterem', () => {
  const [[ax, az], [bx, bz]] = SEIFERTOVA_FRONT;
  const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
  const at = (u: number, v: number) => [ax + u * dx - v * dz, az + u * dz + v * dx];
  const front = house(30386870, [...at(0, 0), ...at(len, 0), ...at(len, 6), ...at(0, 6)]);
  const back = house(2, [...at(0, 6), ...at(len, 6), ...at(len, 9), ...at(0, 9)]);
  const base = house(3, [...at(-4, 0), ...at(len, 0), ...at(len, 2), ...at(-4, 2)]);
  const poi = (u: number, v: number) => { const [x, z] = at(u, v); return { x, z, k: 'shop' }; };
  markShopEdges([front, back, base], [poi(len / 2, 5.8), poi(-2, 0.1)], [], [
    { p: [...at(-5, -4), ...at(len + 5, -4)], w: 4, t: 'residential' },
  ]);
  expect(front.shopPoints).toBeUndefined();
  expect(base.shopPoints?.get(0)).toHaveLength(1);
});
