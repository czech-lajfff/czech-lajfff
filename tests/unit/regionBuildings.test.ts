// Budovy okolí Prahy: kodek buildings.bin, obrys → natočený kvádr, odhad výšky a střechy, dlaždice,
// geometrie LOD0–LOD2, volba LOD podle vzdálenosti a dělení vzdálené zástavby na dávky.
import { describe, it, expect } from 'vitest';
import { encodeRegionBuildings, decodeRegionBuildings, encodeSize, decodeSize } from '../../src/data/regionBuildingsCodec.mjs';
import { buildTileLod0, buildTileLod1, buildTileLod2, gableRise, CELL2 } from '../../src/world/regionBuildingGeometry';
import { pickLod, splitChunks, RB_LOD0, RB_LOD1 } from '../../src/world/RegionBuildings';
// @ts-expect-error — sdílený JS modul pipeline
import { minAreaRect, buildingShape, extractRegionBuildings, tileBuildings, MIN_AREA } from '../../tools/lib/regionBuildings.mjs';

const toLocal = (lat: number, lon: number): [number, number] => [lon * 1000, -lat * 1000];
const way = (id: number, tags: Record<string, string>, pts: [number, number][]) => ({ type: 'way', id, tags, geometry: [...pts, pts[0]].map(([x, z]) => ({ lat: -z / 1000, lon: x / 1000 })) });
const rectPts = (x: number, z: number, l: number, w: number, a = 0): [number, number][] => {
  const c = Math.cos(a), s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + (c * u * l - s * v * w) / 2, z + (s * u * l + c * v * w) / 2] as [number, number]);
};

describe('kodek buildings.bin', () => {
  it('velikosti: jemně do 32 m, hrubě dál', () => {
    for (const v of [0.5, 7.25, 31.75]) expect(decodeSize(encodeSize(v))).toBeCloseTo(v, 5);
    expect(Math.abs(decodeSize(encodeSize(150)) - 150)).toBeLessThanOrEqual(1.5);
    expect(decodeSize(encodeSize(1000))).toBeLessThan(420);
  });
  it('zachová dlaždice, polohu (dm), rozměry, úhel, výšku a styl', () => {
    const data = { tile: 1000, x0: -20000, z0: -18000, ntx: 40, ntz: 38, tiles: [
      { tx: 3, tz: 4, b: [{ x: -16950.04, z: -13900.26, l: 12, w: 9.5, a: 0.5, h: 8.5, s: 1 }, { x: -16100, z: -13200, l: 120, w: 40, a: Math.PI + 0.25, h: 11, s: 4 }] },
      { tx: 10, tz: 0, b: [{ x: -9500, z: -17999.5, l: 20, w: 15, a: 3, h: 30, s: 2 }] },
      { tx: 11, tz: 0, b: [] },
    ] };
    const d = decodeRegionBuildings(encodeRegionBuildings(data));
    expect(d.tiles.map((t) => [t.tx, t.tz, t.start, t.count])).toEqual([[3, 4, 0, 2], [10, 0, 2, 1]]);
    expect(d.x[0]).toBeCloseTo(-16950, 1);
    expect(d.z[0]).toBeCloseTo(-13900.3, 1);
    expect(d.l[0]).toBe(12);
    expect(d.w[0]).toBe(9.5);
    expect(d.a[0]).toBeCloseTo(0.5, 1);
    expect(d.a[1]).toBeCloseTo(0.25, 1); // úhel modulo π
    expect(d.h[1]).toBe(11);
    expect(Array.from(d.s)).toEqual([1, 4, 2]);
    expect(d.z[2]).toBeCloseTo(-17999.5, 1);
  });
});

describe('obrys → kvádr', () => {
  it('minimální obdélník natočeného obdélníku', () => {
    const p = rectPts(100, 50, 30, 10, 0.4).flat();
    const r = minAreaRect(p);
    expect(r.cx).toBeCloseTo(100, 6);
    expect(r.cz).toBeCloseTo(50, 6);
    expect(r.l).toBeCloseTo(30, 6);
    expect(r.w).toBeCloseTo(10, 6);
    expect(r.a).toBeCloseTo(0.4, 6);
  });
  it('výška a střecha podle tagů a plochy', () => {
    expect(buildingShape({ building: 'house' }, 120, 0)).toEqual({ cls: 0, h: 7, gable: true });
    expect(buildingShape({ building: 'yes' }, 20, 0).h).toBeLessThan(4);
    expect(buildingShape({ building: 'apartments', 'building:levels': '8' }, 900, 0)).toMatchObject({ cls: 1, h: 25 });
    expect(buildingShape({ building: 'yes', height: '42' }, 900, 0).h).toBe(42);
    expect(buildingShape({ building: 'warehouse' }, 8000, 0)).toMatchObject({ cls: 2, gable: false });
    expect(buildingShape({ building: 'house', 'roof:shape': 'flat' }, 120, 0).gable).toBe(false);
  });
  it('vynechá drobné stavby, části budov, podzemí, město a areál letiště; deterministické pořadí', () => {
    const els = [
      way(5, { building: 'house' }, rectPts(0, 0, 12, 10)),
      way(3, { building: 'shed' }, rectPts(50, 0, 3, 3)),
      way(4, { building: 'yes', 'building:part': 'yes' }, rectPts(100, 0, 12, 10)),
      way(6, { building: 'yes', location: 'underground' }, rectPts(150, 0, 12, 10)),
      way(7, { building: 'yes' }, rectPts(1000, 1000, 12, 10)), // ve městě
      way(8, { building: 'yes' }, rectPts(-500, 0, 12, 10)), // v areálu
      way(2, { building: 'industrial' }, rectPts(300, 300, 80, 40, 0.3)),
    ];
    const out = extractRegionBuildings(els, toLocal, { skipRect: { minX: 900, minZ: 900, maxX: 1100, maxZ: 1100 }, skipRings: [[-600, -100, -400, -100, -400, 100, -600, 100]] });
    expect(out.map((b: { id: number }) => b.id / 2)).toEqual([2, 5]);
    expect(MIN_AREA).toBeGreaterThan(9);
    expect(out[0].s >> 1).toBe(2);
    expect(out[0].l).toBeCloseTo(80, 0); // obrys zaokrouhlený na 0,1 m
    expect(out[1].s & 1).toBe(1);
  });
  it('dlaždice po 1 km, uvnitř řazení po řádcích', () => {
    const list = [{ id: 1, x: 1500, z: 20 }, { id: 2, x: 100, z: 900 }, { id: 3, x: 50, z: 10 }, { id: 4, x: 10, z: 10 }];
    const t = tileBuildings(list, 0, 0, 1000, 5, 5);
    expect(t.tiles.map((q: { tx: number; tz: number }) => [q.tx, q.tz])).toEqual([[0, 0], [1, 0]]);
    expect(t.tiles[0].b.map((b: { id: number }) => b.id)).toEqual([4, 3, 2]);
  });
});

describe('geometrie budov okolí', () => {
  const data = decodeRegionBuildings(encodeRegionBuildings({ tile: 1000, x0: 0, z0: 0, ntx: 1, ntz: 1, tiles: [{ tx: 0, tz: 0, b: [
    { x: 100, z: 100, l: 14, w: 9, a: 0.3, h: 8, s: 1 }, // dům se sedlovou střechou
    { x: 300, z: 300, l: 60, w: 40, a: 0, h: 10, s: 4 }, // hala
    { x: 500, z: 500, l: 5, w: 5, a: 0, h: 3, s: 0 }, // garáž
  ] }] }));
  const base = new Float32Array([10, 12, 11]);
  it('LOD0: stěny s okny (aFac), štíty a hřeben ve výšce budovy, normály střech nahoru', () => {
    const g = buildTileLod0(data, base, 0, 3)!;
    expect(g.index.length / 3).toBe((8 + 2 + 4) + (8 + 2) + (8 + 2));
    let maxY = -Infinity;
    for (let i = 1; i < g.position.length; i += 3) maxY = Math.max(maxY, g.position[i]);
    expect(maxY).toBeCloseTo(22, 4); // hala 12 + 10
    // trojúhelníky orientované podle normál (pravidlo pravé ruky)
    for (let k = 0; k < g.index.length; k += 3) {
      const [a, b, c] = [g.index[k], g.index[k + 1], g.index[k + 2]];
      const P = (i: number) => [g.position[i * 3], g.position[i * 3 + 1], g.position[i * 3 + 2]];
      const [A, B, C] = [P(a), P(b), P(c)];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const N = [g.normal![a * 3], g.normal![a * 3 + 1], g.normal![a * 3 + 2]];
      expect(n[0] * N[0] + n[1] * N[1] + n[2] * N[2]).toBeGreaterThan(0);
    }
    // okna jen na domě (hala a garáž bez oken)
    const wl = new Set<number>();
    for (let i = 2; i < g.extra!.length; i += 3) wl.add(Math.round(g.extra![i]));
    expect([...wl].sort((a, b) => a - b)).toEqual([0, 9, 14]);
    expect(gableRise(9, 8)).toBeGreaterThan(2);
  });
  it('LOD1: kvádr s 8 vrcholy bez drobných staveb', () => {
    const g = buildTileLod1(data, base, 0, 3)!;
    expect(g.position.length / 3).toBe(16);
    expect(g.index.length / 3).toBe(20);
    expect(g.normal).toBeUndefined();
  });
  it('LOD2: velké stavby zvlášť, menší sloučené po buňkách', () => {
    const many = { tile: 1000, x0: 0, z0: 0, ntx: 1, ntz: 1, tiles: [{ tx: 0, tz: 0, b: [] as { x: number; z: number; l: number; w: number; a: number; h: number; s: number }[] }] };
    for (let i = 0; i < 6; i++) many.tiles[0].b.push({ x: 5 + i * 11, z: 10, l: 10, w: 8, a: 0, h: 8, s: 1 });
    many.tiles[0].b.push({ x: 500, z: 500, l: 60, w: 40, a: 0, h: 10, s: 4 });
    const d = decodeRegionBuildings(encodeRegionBuildings(many));
    const g = buildTileLod2(d, new Float32Array(7), 0, 7)!;
    expect(g.index.length / 3).toBe(20); // 1 shluk + 1 hala
    expect(CELL2).toBeGreaterThan(40);
  });
  it('volba LOD s hysterezí a dohledem mlhy', () => {
    expect(pickLod(100, -1, 20000)).toBe(0);
    expect(pickLod(RB_LOD0 + 40, 0, 20000)).toBe(0);
    expect(pickLod(RB_LOD0 + 40, 1, 20000)).toBe(1);
    expect(pickLod(RB_LOD1 + 500, 1, 20000)).toBe(2);
    expect(pickLod(15000, 2, 12000)).toBe(-1);
  });
  it('dávky vzdálené zástavby: souvislé skupiny s nejvýš daným počtem vrcholů', () => {
    // mřížka 10 × 10 dlaždic po 1 km, hustší zástavba uprostřed; prázdné dlaždice se vynechají
    const items: { x: number; z: number; w: number }[] = [];
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) items.push({ x: i * 1000, z: j * 1000, w: (i + j) % 7 === 0 ? 0 : 1000 + 4000 * Math.exp(-((i - 5) ** 2 + (j - 5) ** 2) / 8) });
    const max = 40000;
    const chunks = splitChunks(items, max);
    const all = chunks.flat().sort((a, b) => a - b);
    expect(all).toEqual(items.map((_, i) => i).filter((i) => items[i].w > 0));
    for (const c of chunks) {
      expect(c.length).toBeGreaterThan(0);
      expect(c.reduce((s, i) => s + items[i].w, 0)).toBeLessThanOrEqual(max);
    }
    const total = items.reduce((s, it) => s + it.w, 0);
    expect(chunks.length).toBeLessThan((2 * total) / max + 2);
    // prostorově kompaktní: rozpětí dávky menší než celá mřížka
    for (const c of chunks) {
      const xs = c.map((i) => items[i].x), zs = c.map((i) => items[i].z);
      expect(Math.max(...xs) - Math.min(...xs) + Math.max(...zs) - Math.min(...zs)).toBeLessThan(18000);
    }
    // dlaždice nad limitem zůstane sama, nic → žádná dávka
    expect(splitChunks([{ x: 0, z: 0, w: 10 }, { x: 1, z: 0, w: 1 }], 5)).toEqual([[0], [1]]);
    expect(splitChunks([{ x: 0, z: 0, w: 0 }], 5)).toEqual([]);
  });
});
