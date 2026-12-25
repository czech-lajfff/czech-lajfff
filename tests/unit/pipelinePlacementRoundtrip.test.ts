// Kulatý převod výstupů furniture.mjs, parking.mjs a cafes.mjs přes binární kodek dlaždice.
import { describe, expect, it } from 'vitest';
import { decodeTile, encodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { placeFurniture, placeShelter, SegIndex } from '../../tools/lib/furniture.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { parkingSides, parkingSlots } from '../../tools/lib/parking.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { placeGarden, fillGarden } from '../../tools/lib/cafes.mjs';

const TAU = Math.PI * 2;
const qdm = (v: number) => Math.round(v * 10);
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
const expectAngle = (got: number, want: number) => {
  const diff = Math.abs(wrap(got) - wrap(want));
  expect(Math.min(diff, TAU - diff)).toBeLessThan(0.03);
};
const K = (kind: string) => FURN_KINDS.indexOf(kind);
const emptyTile = () => ({
  tx: 0, tz: 0, buildings: [], roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [],
});

describe('kulatý převod: mobiliář přes kodek dlaždice', () => {
  it('placeFurniture dá druh, polohu a úhel, které přežijí encodeTile → decodeTile', () => {
    const roads = new SegIndex();
    roads.add([0, 0, 100, 0], 4, true);
    const bench = placeFurniture(50, 10, K('bench'), {}, roads) as number[];
    const directed = placeFurniture(20, 7, K('bench'), { direction: '90' }, roads) as number[];
    const bollard = placeFurniture(30, -2, K('bollard'), {}, roads) as number[];
    const furn = [
      bench[0], bench[1], K('bench'), bench[2],
      directed[0], directed[1], K('bench'), directed[2],
      bollard[0], bollard[1], K('bollard'), bollard[2],
    ];
    const tile = decodeTile(encodeTile({ ...emptyTile(), furn }));
    const f = tile.furn!;
    expect(f).toHaveLength(12);
    expect(f[2]).toBe(K('bench'));
    expect(f[6]).toBe(K('bench'));
    expect(f[10]).toBe(K('bollard'));
    expect(qdm(f[0])).toBe(qdm(50));
    expect(qdm(f[1])).toBe(qdm(10));
    expect(qdm(f[4])).toBe(qdm(20));
    expect(qdm(f[5])).toBe(qdm(7));
    expect(qdm(f[8])).toBe(qdm(30));
    expect(qdm(f[9])).toBe(qdm(-2)); // sloupek na vozovce zůstane
    expectAngle(f[3], Math.PI);
    expectAngle(f[7], Math.PI / 2);
    expectAngle(f[11], 0);
  });

  it('placeShelter vrátí polohu za chodníkem a úhel, které přežijí kodek', () => {
    const roads = new SegIndex();
    roads.add([0, 0, 100, 0], 4, true);
    const shelter = placeShelter(50, 5, roads, () => false) as number[];
    expect(shelter[1]).toBeGreaterThan(6.5);
    const tile = decodeTile(encodeTile({
      ...emptyTile(),
      furn: [shelter[0], shelter[1], K('shelter'), shelter[2]],
    }));
    const f = tile.furn!;
    expect(f).toHaveLength(4);
    expect(qdm(f[0])).toBe(qdm(shelter[0]));
    expect(qdm(f[1])).toBe(qdm(shelter[1]));
    expect(f[2]).toBe(K('shelter'));
    expectAngle(f[3], shelter[2]);
    expect(Math.cos(f[3])).toBeCloseTo(-1, 1);
  });
});

describe('kulatý převod: parkování přes kodek dlaždice', () => {
  it('parkingSlots na straně ulice přejde do cars a zpět se stejnými místy', () => {
    const slots = parkingSlots([0, 0, 60, 0], 1, 4, () => false) as number[];
    expect(slots.length).toBeGreaterThan(0);
    const tile = decodeTile(encodeTile({ ...emptyTile(), cars: slots }));
    const cars = tile.cars!;
    expect(cars).toHaveLength(slots.length);
    for (let i = 0; i < slots.length; i += 3) {
      expect(qdm(cars[i])).toBe(qdm(slots[i]));
      expect(qdm(cars[i + 1])).toBe(qdm(slots[i + 1]));
      expectAngle(cars[i + 2], slots[i + 2]);
      expect(qdm(cars[i + 1])).toBe(-40);
    }
  });

  it('parkingSides se promítne do příznaků cesty pkL/pkR a kodek je zachová', () => {
    const sides = parkingSides({ 'parking:left': 'lane', 'parking:right': 'no' }, 'residential');
    expect(sides).toEqual({ left: true, right: false });
    const tile = decodeTile(encodeTile({
      ...emptyTile(),
      roads: [{
        id: 1, p: [0, 0, 50, 0], w: 6, t: 'residential',
        ...(sides.left ? { pkL: 1 as const } : {}),
        ...(sides.right ? { pkR: 1 as const } : {}),
      }],
    }));
    expect(tile.roads[0].pkL).toBe(1);
    expect(tile.roads[0].pkR).toBeUndefined();
  });
});

describe('kulatý převod: zahrádky přes kodek dlaždice', () => {
  it('placeGarden předá stolky, slunečníky a truhlíky kodekem beze ztráty druhu a polohy', () => {
    const roads = new SegIndex();
    roads.add([-100, 0, 100, 0], 5, true);
    const pieces = placeGarden(0, -15, roads, (_x: number, z: number) => z < -12) as number[];
    expect(pieces.length).toBeGreaterThan(0);
    const tile = decodeTile(encodeTile({ ...emptyTile(), furn: pieces }));
    const f = tile.furn!;
    expect(f).toHaveLength(pieces.length);
    for (let i = 0; i < pieces.length; i += 4) {
      expect(qdm(f[i])).toBe(qdm(pieces[i]));
      expect(qdm(f[i + 1])).toBe(qdm(pieces[i + 1]));
      expect(f[i + 2]).toBe(pieces[i + 2]);
      expectAngle(f[i + 3], pieces[i + 3]);
    }
    let tables = 0, parasols = 0, planters = 0;
    for (let i = 2; i < f.length; i += 4) {
      if (f[i] === K('cafe_table')) tables++;
      else if (f[i] === K('parasol')) parasols++;
      else if (f[i] === K('planter')) planters++;
    }
    expect(tables).toBeGreaterThanOrEqual(3);
    expect(parasols).toBeGreaterThan(0);
    expect(planters).toBe(2);
  });

  it('fillGarden zakreslené plochy projde kodekem se všemi stolky i slunečníky', () => {
    const roads = new SegIndex();
    roads.add([-100, 20, 100, 20], 3, true);
    const ring = [0, 0, 8, 0, 8, 5, 0, 5, 0, 0];
    const pieces = fillGarden(ring, roads, () => false) as number[];
    const tile = decodeTile(encodeTile({ ...emptyTile(), furn: pieces }));
    const f = tile.furn!;
    expect(f).toHaveLength(pieces.length);
    for (let i = 0; i < pieces.length; i += 4) {
      expect(qdm(f[i])).toBe(qdm(pieces[i]));
      expect(qdm(f[i + 1])).toBe(qdm(pieces[i + 1]));
      expect(f[i + 2]).toBe(pieces[i + 2]);
      expectAngle(f[i + 3], pieces[i + 3]);
    }
  });
});
