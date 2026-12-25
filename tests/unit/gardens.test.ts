import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeGardenOverview, decodeGardens, EDGE, encodeGardenOverview, encodeGardens, GARDEN_EDGES, GARDEN_KINDS, GARDEN_OVERVIEW, gardenFile, gardenTint, type GardenRec } from '../../src/data/gardenCodec.mjs';
import { GARDEN_SURFACES, gardenFences, gardenFiles, gardenGates, gardenOverview, gardenPath, gardenSurface, gardenTrees, tintColor, withGates } from '../../src/world/gardens';
import { gardenMargins } from '../../src/world/gardenMargins';
import { paintGround } from '../../src/world/groundPaint';
import { GROUND_MATERIAL, GroundMaterialMask, MATERIAL_ID } from '../../src/world/groundMaterialMask';
import { decodeFences, encodeFences, FENCE_UNKNOWN, fenceFile } from '../../src/data/fenceCodec.mjs';
import { decodeGardenTrees, encodeGardenTrees, gardenTreeFile } from '../../src/data/gardenTreeCodec.mjs';
// @ts-expect-error nástroj bez typů
import { findTrees } from '../../tools/lib/canopy.mjs';
// @ts-expect-error nástroj bez typů
import { fenceStyle, isFence, pieces } from '../../tools/build-fences.mjs';
// @ts-expect-error nástroj bez typů
import { classify, joinParcels, toOverview, toTiles } from '../../tools/lib/gardens.mjs';

const box = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];
const size = (p: ArrayLike<number>) => { let s = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(s / 2); };
const names = (e: ArrayLike<number>) => Array.from(e, (k) => GARDEN_EDGES[k]);
/** ulice na severu, dva domy se zahradami za nimi */
const street = { d: 14, use: 17, rings: [[0, -5, 40, -5, 40, 0, 20, 0, 0, 0]] };
const houses = [{ d: 13, yard: 40, rings: [box(0, 0, 20, 10)] }, { d: 13, yard: 2, rings: [box(20, 0, 40, 10)] }];
const gardens = [{ d: 5, rings: [box(0, 10, 20, 40)] }, { d: 5, rings: [box(20, 10, 40, 40)] }];

describe('zahrady z katastru', () => {
  it('určí, co je za hranou: ulice, vlastní dům, soused jen jednou', () => {
    const [yard, a, b] = classify([street, ...houses, ...gardens]);
    expect([yard.kind, a.kind, b.kind]).toEqual([1, 0, 0]);
    expect(names(yard.edges[0])).toEqual(['street', 'neighbour', 'house', 'other']);
    expect(names(a.edges[0])).toEqual(['house', 'neighbour', 'other', 'other']);
    // Dům bez dvorku v datech není, ale je to vlastní dům druhé zahrady.
    expect(names(b.edges[0])).toEqual(['house', 'other', 'other', 'neighbour_shared']);
  });

  it('ořízne zahradu na dlaždice, řez nemá plot a odstín zůstává stejný', () => {
    const tiles = toTiles([{ kind: 0, seed: 7, rings: [box(490, 100, 510, 120)], edges: [[2, 3, 5, 4]] }]);
    expect([...tiles.keys()].sort()).toEqual(['0,0', '1,0']);
    const [west] = tiles.get('0,0'), [east] = tiles.get('1,0');
    expect(west.rings[0]).toEqual([4900, 1000, 5000, 1000, 5000, 1200, 4900, 1200]);
    expect(names(west.edges[0])).toEqual(['street', 'cut', 'other', 'neighbour_shared']);
    expect(names(east.edges[0]).sort()).toEqual(['cut', 'neighbour', 'other', 'street']);
    expect([west.seed, east.seed]).toEqual([7, 7]);
  });

  it('kodek vrátí stejné zahrady i s dírou a poškozený soubor odmítne', async () => {
    const file = encodeGardens([{ kind: 1, seed: 200, rings: [[0, 0, 5000, 0, 5000, 4999], [100, 50, 200, 50, 200, 60]], edges: [[1, 2, 0], [3, 4, 5]] }]);
    const [g] = await decodeGardens(file, -2, 3);
    expect(g).toMatchObject({ k: 'yard', seed: 200 });
    [-1000, 1500, -500, 1500, -500, 1999.9].forEach((v, i) => expect(g.p[i]).toBeCloseTo(v, 3));
    [-990, 1505, -980, 1505, -980, 1506].forEach((v, i) => expect(g.holes[0][i]).toBeCloseTo(v, 3));
    expect(g.edges.map((e) => [...e])).toEqual([[1, 2, 0], [3, 4, 5]]);
    await expect(decodeGardens(file.slice(0, 11), 0, 0)).rejects.toThrow();
    await expect(decodeGardens(new TextEncoder().encode('<!doctype html>'), 0, 0)).rejects.toThrow('Neplatný');
    const longer = file.slice(); longer[8]++;
    await expect(decodeGardens(longer, 0, 0)).rejects.toThrow('délku');
  });

  it('vydané soubory odpovídají rejstříku, leží v dlaždici a nenesou žádný identifikátor', async () => {
    const dir = 'public/data/gardens', index = JSON.parse(readFileSync(`${dir}/index.json`, 'utf8'));
    expect(index.license).toBe('CC BY 4.0');
    expect(readdirSync(dir).filter((f) => f.endsWith('.bin')).sort()).toEqual([...index.tiles.map(([x, z]: number[]) => gardenFile(x, z)), GARDEN_OVERVIEW].sort());
    let count = 0, area = 0;
    for (const [tx, tz] of index.tiles) for (const g of await decodeGardens(readFileSync(`${dir}/${gardenFile(tx, tz)}`), tx, tz)) {
      if (g.k !== 'court' && (g.k !== 'green' || size(g.p) >= 400)) { count++; area += size(g.p); }
      const keys = Object.keys(g).sort().join();
      if (keys !== 'edges,holes,k,p,seed') throw Error(`${gardenFile(tx, tz)} má pole ${keys}`);
      const out = g.p.some((v, i) => v / 500 - (i % 2 ? tz : tx) < 0 || v / 500 - (i % 2 ? tz : tx) > 1);
      if (out) throw Error(`Zahrada mimo dlaždici ${gardenFile(tx, tz)}`);
    }
    // přehled pro pohled z výšky pokrývá tytéž zahrady, chybí v něm jen drobná zeleň a společné dvory
    const far = await decodeGardenOverview(readFileSync(`${dir}/${GARDEN_OVERVIEW}`));
    expect(far.length / count).toBeGreaterThan(0.95);
    expect(far.reduce((s, g) => s + size(g.p), 0) / area).toBeCloseTo(1, 1);
  });

  it('přehled: zjednodušený obrys, stejná barva jako v detailu, poškozený soubor odmítne', async () => {
    const tile = { kind: 0, seed: 7, rings: [[0, 0, 101, 4, 203, 0, 200, 300, 0, 300], box(50, 50, 80, 80)], edges: [[], []] }, bit = { ...tile, rings: [box(0, 0, 20, 20)] };
    expect(toOverview([[[0, 0], [{ ...tile, kind: 0 }, { ...tile, kind: 2 }]]]).map((g: { tint: number }) => g.tint)[0]).toBe(gardenTint('green', 0)); // zeleň pod zahradami
    // kus zeleně z ortofota leží na dlážděném dvorku, společný dvůr a malá zeleň v přehledu nejsou
    expect(toOverview([[[0, 0], [{ ...tile, kind: 2 }, { ...tile, kind: 5 }, { ...tile, kind: 3 }, { ...tile, kind: 2, rings: [box(0, 0, 190, 200)] }]]]).map((g: { tint: number }) => g.tint)).toEqual([gardenTint('yard_paved', 0), gardenTint('green', 0)]);
    const list = toOverview([[[-1, 2], [tile, bit]]]), tint = gardenTint('garden', 7);
    expect(list).toEqual([{ tint, p: [-500, 1000, -480, 1000, -480, 1030, -500, 1030] }]);
    const more = [...list, { tint: 6, p: [3000, -4000, 3010, -4000, 3005, -3990] }], file = encodeGardenOverview(more);
    expect((await decodeGardenOverview(file)).map((g) => ({ ...g, p: [...g.p] }))).toEqual(more);
    await expect(decodeGardenOverview(file.slice(0, 13))).rejects.toThrow('Neplatný');
    const longer = file.slice(); longer[10]++;
    await expect(decodeGardenOverview(longer)).rejects.toThrow('délku');
    for (const k of GARDEN_KINDS) for (let seed = 0; seed < 256; seed++) expect(gardenSurface({ ...garden(seed), k }).base).toBe(tintColor(gardenTint(k, seed)));
  });
});

describe('veřejná zeleň z katastru', () => {
  it('sousední parcely spojí do jedné plochy, díru uvnitř nechá a jiné druhy pozemku nebere', () => {
    const ring = [box(0, 0, 10, 10), box(10, 0, 20, 10), box(0, 10, 10, 20), box(10, 10, 20, 20)].map((p) => [p]);
    const [one, ...rest] = joinParcels(ring);
    expect([rest.length, one.length, size(one[0])]).toEqual([0, 1, 400]);
    // osm parcel kolem prázdného čtverce
    const around = [0, 10, 20].flatMap((x) => [0, 10, 20].filter((z) => x !== 10 || z !== 10).map((z) => [box(x, z, x + 10, z + 10)])), [frame, ...more] = joinParcels(around);
    expect([more.length, frame.map(size)]).toEqual([0, [900, 100]]);
    // dvě plochy, které se dotýkají jen rohem, zůstanou samostatné
    expect(joinParcels([[box(0, 0, 10, 10)], [box(10, 10, 20, 20)]]).map((r: number[][]) => size(r[0]))).toEqual([100, 100]);
    const use = (code: number) => ({ d: 14, use: code, rings: [box(0, 0, 10, 10)] });
    expect(classify([use(19)]).map((g: { kind: number }) => g.kind)).toEqual([2]);
    expect(classify([use(17), use(26)])).toEqual([]);
  });

  it('má všude stejnou barvu a nemá záhony, cestičku, vrátka ani plot', () => {
    const g = { ...garden(9), k: 'green' as const };
    expect(gardenSurface(g)).toEqual({ base: GARDEN_SURFACES.green, paved: false, beds: [], terraces: [] });
    expect([gardenPath(g), gardenGates([g]), gardenFences([g], { buildings: [], roads: [], mapped: [] }).length]).toEqual([null, [], 0]);
  });
});

describe('ploty z OSM', () => {
  it('druh a výška podle značek, bez značky zůstane druh neznámý', () => {
    expect(fenceStyle({ barrier: 'fence', fence_type: 'chain_link', height: '2' })).toEqual([2, 0]);
    expect(fenceStyle({ barrier: 'wall' })).toEqual([1.8, 4]);
    expect(fenceStyle({ barrier: 'fence', height: '35' })).toEqual([1.5, FENCE_UNKNOWN]);
    expect([{ barrier: 'fence' }, { barrier: 'retaining_wall' }, { barrier: 'hedge' }, { barrier: 'wall', building: 'yes' }].map((t) => isFence(t))).toEqual([true, false, false, false]);
    expect(pieces([0, 0, 20, 0, 20, 0.1])).toEqual([[0, 0, 20 / 3, 0], [20 / 3, 0, 40 / 3, 0], [40 / 3, 0, 20, 0]]);
  });

  it('kodek a vydané soubory', async () => {
    const back = await decodeFences(encodeFences([[-990, 1500, -983.4, 1501.2, 1.5, 255]], -2, 3), -2, 3);
    [-990, 1500, -983.4, 1501.2, 1.5, 255].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 3));
    await expect(decodeFences(new TextEncoder().encode('<!doctype html>'), 0, 0)).rejects.toThrow('Neplatný');
    const dir = 'public/data/fences', index = JSON.parse(readFileSync(`${dir}/index.json`, 'utf8'));
    expect(index.license).toBe('ODbL 1.0');
    expect(readdirSync(dir).filter((f) => f.endsWith('.bin')).sort()).toEqual(index.tiles.map(([x, z]: number[]) => fenceFile(x, z)).sort());
    for (const [tx, tz] of index.tiles) for (const f of fences(await decodeFences(readFileSync(`${dir}/${fenceFile(tx, tz)}`), tx, tz))) {
      expect(Math.hypot(f[2] - f[0], f[3] - f[1])).toBeLessThan(8.2);
      expect(f[4]).toBeGreaterThan(0.3);
    }
  });
});

describe('stromy v zahradách', () => {
  it('v modelu povrchu najde koruny, kůlnu a tyč ne', () => {
    const w = 40, g = new Float32Array(w * w), cone = (cx: number, cy: number, h: number, r: number) => { for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const d = Math.hypot(x - cx, y - cy); if (d < r) g[y * w + x] = Math.max(g[y * w + x], h * (1 - 0.5 * d / r)); } };
    cone(10, 10, 12, 4); cone(17, 10, 8, 3); cone(30, 30, 2.2, 3); g[25 * w + 5] = 9;
    const found = findTrees(g, w, w);
    expect(found.map((t: number[]) => t.slice(0, 2))).toEqual([[10, 10], [17, 10]]);
    expect(found[0][2]).toBeGreaterThan(10.5);
    expect(found[0][3]).toBeGreaterThan(5); expect(found[0][3]).toBeLessThan(8.5);
  });

  it('vynechá stromy z OSM a u domů a drží strop', () => {
    const found = [5, 5, 12, 6, 20, 20, 9, 5, 34, 5, 7, 4, 60, 5, 5, 3];
    expect([...gardenTrees(found, [7, 5], [{ p: box(30, 0, 40, 10) }])]).toEqual([20, 20, 9, 5, 60, 5, 5, 3]);
    expect([...gardenTrees(found, [], [], 1)]).toEqual([5, 5, 12, 6]);
  });

  it('kodek a vydané soubory', async () => {
    const back = await decodeGardenTrees(encodeGardenTrees([[12.3, 499.9, 11.4, 6.2]]), -2, 3);
    [-987.7, 1999.9, 11.4, 6.2].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 3));
    await expect(decodeGardenTrees(new TextEncoder().encode('<!doctype html>'), 0, 0)).rejects.toThrow('Neplatný');
    const dir = 'public/data/garden-trees', index = JSON.parse(readFileSync(`${dir}/index.json`, 'utf8'));
    expect(readdirSync(dir).filter((f) => f.endsWith('.bin')).sort()).toEqual(index.tiles.map(([x, z]: number[]) => gardenTreeFile(x, z)).sort());
    for (const [tx, tz] of index.tiles) {
      const t = await decodeGardenTrees(readFileSync(`${dir}/${gardenTreeFile(tx, tz)}`), tx, tz);
      for (let i = 4; i < t.length; i += 4) expect(t[i + 2]).toBeLessThanOrEqual(t[i - 2]);
    }
  });
});

const garden = (seed = 0, edges = [EDGE.street, EDGE.neighbour, EDGE.house, EDGE.neighbour_shared]): GardenRec =>
  ({ k: 'garden', seed, p: Float32Array.from(box(0, 0, 20, 12)), holes: [], edges: [Uint8Array.from(edges)] });
const none = { buildings: [], roads: [], mapped: [] };
const fences = (f: Float32Array) => Array.from({ length: f.length / 6 }, (_, i) => [...f.subarray(i * 6, i * 6 + 6)]);

describe('vzhled zahrady', () => {
  it('cestička vede od středu ulice k domu a ploty nechají mezeru na vrátka', () => {
    expect(gardenPath(garden())).toEqual([10, 0, 10, 12]);
    const list = fences(gardenFences([garden()], none)), front = list.filter((f) => f[1] === 0 && f[3] === 0);
    expect(front.reduce((s, f) => s + Math.abs(f[2] - f[0]), 0)).toBeCloseTo(18.8, 3);
    expect(front.some((f) => Math.min(f[0], f[2]) < 10 && Math.max(f[0], f[2]) > 10)).toBe(false);
    // společnou hranici na západě nese soused, u domu plot není
    expect(list.every((f) => f[1] === 0 && f[3] === 0 || f[0] === 20 && f[2] === 20)).toBe(true);
    expect(Math.max(...list.map((f) => Math.hypot(f[2] - f[0], f[3] - f[1])))).toBeLessThanOrEqual(8);
  });

  it('plot nevede po zdi domu, přes cestu ani vedle skutečného plotu', () => {
    const east = (o: Partial<Parameters<typeof gardenFences>[1]>) => fences(gardenFences([garden()], { ...none, ...o })).filter((f) => f[0] === 20 && f[2] === 20).reduce((s, f) => s + Math.abs(f[3] - f[1]), 0);
    expect(east({})).toBeCloseTo(12, 3);
    expect(east({ buildings: [{ p: box(20.2, 4, 26, 8) }] })).toBeLessThan(8);
    expect(east({ roads: [{ p: [10, 6, 30, 6], w: 3 }] })).toBeCloseTo(9, 0);
    // chodník podél plotu ho nepřeruší
    expect(east({ roads: [{ p: [20.4, -5, 20.4, 20], w: 2 }] })).toBeCloseTo(12, 3);
    expect(east({ mapped: [[20.5, -1, 20.5, 13, 1.5, 0]] })).toBe(0);
  });

  it('skutečný plot podél ulice dostane vrátka v ose cestičky', () => {
    expect(gardenGates([garden()])).toEqual([[10, 0]]);
    const list = fences(withGates([4, 0.5, 12, 0.5, 1.5, 2, 4, 5, 12, 5, 1.5, 2], gardenGates([garden()])));
    expect(list.map((f) => f.slice(0, 4).map((v) => +v.toFixed(2)))).toEqual([[4, 0.5, 9.4, 0.5], [10.6, 0.5, 12, 0.5], [4, 5, 12, 5]]);
  });

  it('trávníky pozná shader jako zeleň, ale ne jako les', () => {
    const lin = (hex: string, i: number) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2;
    for (const c of GARDEN_SURFACES.lawns) {
      const [r, g, b] = [lin(c, 1), lin(c, 3), lin(c, 5)];
      expect(Math.min((g - r) * 20 - 0.4, (g - b) * 20 - 0.8), c).toBeGreaterThan(0.99);
      expect(5.7 - g * 20, c).toBeLessThanOrEqual(0);
    }
    const looks = Array.from({ length: 256 }, (_, seed) => gardenSurface(garden(seed)));
    expect(new Set(looks.map((l) => l.base)).size).toBeGreaterThan(5);
    expect(looks.filter((l) => l.paved).length).toBeLessThan(30);
    // dvorek, u kterého rozhodlo ortofoto, je vždy takový
    for (const [k, paved] of [['yard_lawn', false], ['yard_paved', 'paving'], ['court', 'paving']] as const) for (let seed = 0; seed < 256; seed++) expect(gardenSurface({ ...garden(seed), k }).paved, k).toBe(paved);
  });

  it('trávník nemá v masce materiál, aby v Ultra dostal trávu a stébla, dlažba u domu ano', () => {
    const rect = { minX: 0, minZ: 0, maxX: 20, maxZ: 20 }, canvas = new Proxy({}, { get: () => () => undefined, set: () => true });
    const at = (seed: number, x: number, z: number) => {
      const materials = new GroundMaterialMask(rect, 100);
      paintGround(canvas as unknown as OffscreenCanvasRenderingContext2D, rect, 100, { areas: [], roads: [], rails: [], buildings: [], gardens: [garden(seed)], materials });
      return materials.data[Math.floor(z * 5) * 100 + Math.floor(x * 5)] & MATERIAL_ID;
    };
    const seeds = Array.from({ length: 256 }, (_, i) => i), look = (i: number) => gardenSurface(garden(i));
    const lawn = seeds.find((i) => !look(i).paved && look(i).terraces.length)!, gravel = seeds.find((i) => look(i).paved)!;
    expect(at(lawn, 3, 6)).toBe(GROUND_MATERIAL.none);
    expect(at(lawn, 3, 11.5)).toBe(GROUND_MATERIAL.paving);
    expect(at(lawn, 3, 12.5)).toBe(GROUND_MATERIAL.ground); // za hranicí zahrady dlažba nepokračuje
    expect(at(lawn, 10, 6)).toBe(GROUND_MATERIAL.paving); // cestička
    expect(at(gravel, 3, 6)).toBe(GROUND_MATERIAL.unpaved);
    expect(at(lawn, 3, 16)).toBe(GROUND_MATERIAL.ground); // mimo zahradu
  });

  it('dvůr a zeleň z katastru přesáhnou o 0,6 m ke zdi a k sousední ploše, ne na volný chodník', () => {
    const rect = { minX: 0, minZ: 0, maxX: 20, maxZ: 20 }, canvas = new Proxy({}, { get: () => () => undefined, set: () => true });
    const none = new Uint8Array(4).fill(EDGE.neighbour), hole = Float32Array.from(box(8, 8, 14, 14));
    // dům v díře stojí 0,3 m za hranou, druhý 0,3 m na východ; soused na jihu je za mezerou 0,8 m, na severu a západě je chodník
    const buildings = [box(8.3, 8.3, 13.7, 13.7), box(18.3, 2, 20, 18)];
    for (const [k, inside] of [['court', GROUND_MATERIAL.paving], ['green', GROUND_MATERIAL.none]] as const) {
      const g: GardenRec = { k, seed: 1, p: Float32Array.from(box(2, 2, 18, 17)), holes: [hole], edges: [none, none] };
      const south: GardenRec = { k: 'garden', seed: 1, p: Float32Array.from(box(2, 17.8, 18, 20)), holes: [], edges: [none] };
      const materials = new GroundMaterialMask(rect, 100);
      paintGround(canvas as unknown as OffscreenCanvasRenderingContext2D, rect, 100, { areas: [], roads: [], rails: [], buildings, gardens: [g, south], materials });
      const at = (x: number, z: number) => materials.data[Math.floor(z * 5) * 100 + Math.floor(x * 5)] & MATERIAL_ID;
      for (const [x, z] of [[5, 5], [2.5, 10], [18.5, 10], [10, 17.3], [8.1, 11], [13.9, 11]]) expect(at(x, z), `${k} ${x}, ${z}`).toBe(inside);
      for (const [x, z] of [[1.5, 10], [10, 1.5], [18.9, 10], [9.1, 11], [11, 11]]) expect(at(x, z), `${k} ${x}, ${z}`).toBe(GROUND_MATERIAL.ground);
    }
  });

  it('zeleň, která končí pod domem u uličního průčelí, nezasáhne do bodu mapy na chodníku', () => {
    // průčelí na x = 6, zeleň z katastru sahá pod domem až 0,2 m před něj (dům č. p. 824/30, #1408)
    const rect = { minX: 0, minZ: 0, maxX: 20, maxZ: 20 }, canvas = new Proxy({}, { get: () => () => undefined, set: () => true });
    const g: GardenRec = { k: 'green', seed: 1, p: Float32Array.from(box(6.2, 0, 19, 20)), holes: [], edges: [new Uint8Array(4).fill(EDGE.other)] };
    const materials = new GroundMaterialMask(rect, 40), dum = [box(6, 0, 14, 20)];
    paintGround(canvas as unknown as OffscreenCanvasRenderingContext2D, rect, 40, { areas: [], roads: [], rails: [], buildings: dum, gardens: [g], materials });
    const at = (x: number, z: number) => materials.data[Math.floor(z * 2) * 40 + Math.floor(x * 2)] & MATERIAL_ID;
    for (const x of [5.2, 5.7, 6.2]) expect(at(x, 10), String(x)).toBe(GROUND_MATERIAL.ground);
    expect(at(16, 10)).toBe(GROUND_MATERIAL.none); // dvůr za domem zůstane trávník
    const [m] = gardenMargins([g], [g], dum);
    expect(m.spread).toEqual([]);
    const front = m.retreat.filter((l) => Math.abs(l[0] - 6.5) < 1e-3 && Math.abs(l[2] - 6.5) < 1e-3); // 0,3 m za hranou zeleně
    expect(front).toHaveLength(1);
    expect(Math.abs(front[0][3] - front[0][1])).toBeCloseTo(20);
  });

  it('dům v díře zahrady má dlažbu kolem sebe, ne pod sebou, ať je obrys díry v kterémkoli směru', () => {
    const rect = { minX: 0, minZ: 0, maxX: 20, maxZ: 20 }, canvas = new Proxy({}, { get: () => () => undefined, set: () => true });
    const seed = Array.from({ length: 256 }, (_, i) => i).find((i) => { const l = gardenSurface(garden(i)); return !l.paved && l.terraces.length; })!;
    const hole = box(8, 8, 14, 14), other = Array.from({ length: 4 }, (_, i) => hole.slice(6 - i * 2, 8 - i * 2)).flat();
    for (const h of [hole, other]) {
      const g: GardenRec = { k: 'garden', seed, p: Float32Array.from(box(0, 0, 20, 20)), holes: [Float32Array.from(h)], edges: [new Uint8Array(4).fill(EDGE.neighbour), new Uint8Array(4).fill(EDGE.house)] };
      const materials = new GroundMaterialMask(rect, 100);
      paintGround(canvas as unknown as OffscreenCanvasRenderingContext2D, rect, 100, { areas: [], roads: [], rails: [], buildings: [], gardens: [g], materials });
      const at = (x: number, z: number) => materials.data[Math.floor(z * 5) * 100 + Math.floor(x * 5)] & MATERIAL_ID;
      for (const [x, z] of [[7.3, 11], [14.7, 11], [11, 7.3], [11, 14.7]]) expect(at(x, z), `${x}, ${z}`).toBe(GROUND_MATERIAL.paving);
      for (const [x, z] of [[8.7, 11], [13.3, 11], [11, 8.7], [11, 13.3]]) expect(at(x, z), `${x}, ${z}`).toBe(GROUND_MATERIAL.ground);
      expect(at(3, 11)).toBe(GROUND_MATERIAL.none);
    }
  });
});

describe('načtení zahrad', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('chybějící rejstřík ani pomalý soubor nezdrží dlaždici', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    expect(await gardenFiles('/data/').read(0, 0)).toBeUndefined();
    await expect(gardenOverview('/data/')).rejects.toThrow('HTTP 404'); // přehled zkouší znovu overviewGardens.ts
    expect(warn).toHaveBeenCalledOnce();
    vi.stubGlobal('fetch', (url: string) => url.endsWith('index.json') ? Promise.resolve(Response.json({ tiles: [[0, 0]] })) : new Promise(() => {}));
    vi.useFakeTimers();
    const pending = gardenFiles('/data/', 20).read(0, 0);
    await vi.advanceTimersByTimeAsync(21);
    expect(await pending).toBeUndefined();
  });
});
