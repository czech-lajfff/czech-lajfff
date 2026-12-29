// Chodníky a nástupiště mimo průjezd tramvaje: nesmějí zakrýt kolejnice (i na skutečných datech celého města).
import * as footing from '../../src/roads/footingMap';
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { curveTracks } from '../../src/roads/trackCurve';
import { CROSSING_LIFT } from '../../src/roads/surfaceLevels';
import { PHOTO_ISLANDS } from '../../src/data/stopIslands';
import type { RoadRec, TileData, TransitData } from '../../src/data/types';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { landingAt, levelStreetGround } from '../../src/world/streetLevels';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { buildRoadTile, KIND, TRAM_LIFT, type RoadGeo } from '../../src/roads/roadGeometry';
import { offsetRuns, SIDEWALK_ROADS, walkerClear, walkerSpot } from '../../src/city/pedLogic';
import { bridgeWalker } from '../../src/world/bridgeWalk';
import { TramClearance, tramTileKeys } from '../../src/transit/tramClearance';
import { filterParkingTracks } from '../../src/vehicles/parkingObstacles';
import { besidePlatform, clearOfTracks, gapIsland, edgeTileKeys, PLATFORM_GAUGE, stopReach, TrackAxes, walkerOffset, walkSpan, WALK_MIN } from '../../src/roads/walkGauge';

/** dlaždice s uhlazenými osami tramvají jako ve hře */
const curvedTile = (bytes: Parameters<typeof decodeTile>[0]) => { const t = decodeTile(bytes); t.rails = curveTracks(t.rails); return t; };

const PAVED = new Set<number>([KIND.sidewalk, KIND.mosaic, KIND.curb]);
/** trojúhelníky chodníků a nástupišť jako body [x, z] a jejich druh */
function* pavedTriangles(geo: (RoadGeo | null)[]): Generator<{ p: [number, number, number][]; kind: number }> {
  for (const q of geo) if (q) for (let i = 0; i < q.index.length; i += 3) {
    const ids = [q.index[i], q.index[i + 1], q.index[i + 2]], kind = Math.round(q.road[ids[0] * 4 + 3]) >> 8;
    if (PAVED.has(kind)) yield { p: ids.map((v) => [q.position[3 * v], q.position[3 * v + 1], q.position[3 * v + 2]] as [number, number, number]), kind };
  }
}
const trackTriangles = (geo: (RoadGeo | null)[]): number[][] => geo.flatMap((q) => {
  const tris: number[][] = [];
  if (q) for (let i = 0; i < q.index.length; i += 3)
    if (Math.round(q.road[q.index[i] * 4 + 3]) >> 8 === KIND.tram) tris.push([0, 1, 2].flatMap((k) => [...q.position.subarray(q.index[i + k] * 3, q.index[i + k] * 3 + 3)]));
  return tris;
});
/** nejvyšší místo pásu trati v bodě */
function trackTop(tris: number[][]): (x: number, z: number) => number {
  // Pro každý vzorek boku stačí pásy kolejí v jeho buňce. Přesah 30 cm
  // odpovídá původnímu filtru obálky, přesný výpočet výšky zůstává stejný.
  const cell = (v: number) => Math.floor(v / 16);
  const cells = new Map<string, number[][]>();
  for (const t of tris) {
    const minX = cell(Math.min(t[0], t[3], t[6]) - 0.3), maxX = cell(Math.max(t[0], t[3], t[6]) + 0.3);
    const minZ = cell(Math.min(t[2], t[5], t[8]) - 0.3), maxZ = cell(Math.max(t[2], t[5], t[8]) + 0.3);
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const key = `${x},${z}`;
      let list = cells.get(key);
      if (!list) cells.set(key, list = []);
      list.push(t);
    }
  }
  return (x, z) => {
    let best = -Infinity;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of cells.get(`${cell(x)},${cell(z)}`) ?? []) {
      if (Math.min(ax, bx, cx) > x + 0.3 || Math.max(ax, bx, cx) < x - 0.3 || Math.min(az, bz, cz) > z + 0.3 || Math.max(az, bz, cz) < z - 0.3) continue;
      const d = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), u = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / d, v = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / d;
      if (u > -0.05 && v > -0.05 && u + v < 1.05) best = Math.max(best, ay + u * (by - ay) + v * (cy - ay));
    }
    return best;
  };
}
const upright = ([a, b, c]: [number, number, number][]): boolean => Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) < 0.01;
/** svislý bok nábřežní ulice, který v průjezdu tramvaje nikde nevyčnívá nad trať */
function under(axes: TrackAxes, p: [number, number, number][], top: (x: number, z: number) => number): boolean {
  const [l, r] = [...p].sort((q, w) => w[1] - q[1]);
  for (let k = 0; k <= 8; k++) {
    const t = k / 8, x = l[0] + (r[0] - l[0]) * t, z = l[2] + (r[2] - l[2]) * t;
    // předpolí Štefánikova mostu má vlastní plochu i s kolejemi (stefanikRoadSurface.ts)
    if (x > 370 && x < 400 && z > -885 && z < -855) continue;
    // hrana boku je rovná, trať se mezi vzorky prohne: u Štefánikova mostu vyjde bok o 1,1 cm výš, vůz má podlahu a podvozek nad ním
    // na konci mostu vede trať po mostovce (Bridges.ts) ve výšce ulice, v dlaždici její pás není
    const end = landingAt(x, z, 9);
    if (end !== undefined && l[1] + (r[1] - l[1]) * t < end + TRAM_LIFT) continue;
    if (axes.distance(x, z) < 1.25 && l[1] + (r[1] - l[1]) * t > top(x, z) + 0.015) return false;
  }
  return true;
}
/** Nejmenší odstup v 15 vzorcích, pokud může být pod 1,25 m. */
function gap(axes: TrackAxes, p: [number, number, number][]): number {
  // Od středu obálky se žádný vzorek nevzdálí víc než o polovinu úhlopříčky.
  // TrackAxes měří do 6 m. I při prázdném výsledku tedy víme jen to, že zbývá aspoň 6 m.
  const [a, b, c] = p;
  const x = Math.min(a[0], b[0], c[0]), z = Math.min(a[2], b[2], c[2]);
  const dx = (Math.max(a[0], b[0], c[0]) - x) / 2, dz = (Math.max(a[2], b[2], c[2]) - z) / 2;
  const radius2 = dx * dx + dz * dz;
  if (radius2 < 4.75 ** 2 && axes.distance(x + dx, z + dz) > 1.25 + Math.sqrt(radius2)) return Infinity;
  let best = Infinity;
  for (let a = 0; a <= 4; a++) for (let b = 0; a + b <= 4; b++) {
    const u = a / 4, v = b / 4, w = 1 - u - v;
    best = Math.min(best, axes.distance(p[0][0] * u + p[1][0] * v + p[2][0] * w, p[0][2] * u + p[1][2] * v + p[2][2] * w));
  }
  return best;
}

describe('šířka chodníku vedle koleje', () => {
  const track = (u: number) => (x: number) => Math.abs(x - u);
  it('bez koleje zůstane celá, u koleje se zúží, bez místa zmizí', () => {
    expect(walkSpan(5, 2.4, track(20))).toEqual({ u0: 5, u1: 7.4, near: false, far: false });
    const s = walkSpan(5, 2.4, track(7.4))!;
    expect(s.u0).toBe(5);
    expect(7.4 - s.u1).toBeGreaterThanOrEqual(PLATFORM_GAUGE);
    expect(s.u1 - s.u0).toBeGreaterThan(WALK_MIN);
    expect(walkSpan(5, 2.4, track(6.3))).toBeNull();
  });
  it('kolej mezi vozovkou a chodníkem nechá chodník za kolejí', () => {
    const s = walkSpan(5, 2.4, track(4.5))!;
    expect(s.u0 - 4.5).toBeGreaterThanOrEqual(PLATFORM_GAUGE - 1e-6);
    expect(s.u1).toBeCloseTo(7.4);
  });
  it('zbytek mezi dvěma kolejemi a středový pás směrově rozdělené ulice zmizí', () => {
    const pair = (u: number) => Math.min(Math.abs(u - 4.5), Math.abs(u - 7.9));
    expect(walkSpan(5, 2.4, pair)).toBeNull();
    expect(walkSpan(5, 2.4, track(7.4), { oneway: true })).toBeNull();
    expect(walkSpan(5, 2.4, track(20), { oneway: true })).not.toBeNull();
    expect(walkSpan(5, 2.4, track(7.4), { oneway: true, stop: true })).not.toBeNull();
  });
  it('ostrůvek nechá autu v krajním pruhu odstup', () => {
    expect(stopReach(5, 1.8)).toBeCloseTo(1.95);
    expect(stopReach(5, 0)).toBe(2.2);
    expect(stopReach(4, 3)).toBe(0.8);
  });
  it('chodec jde jen po chodníku, který u koleje zbyl', () => {
    expect(walkerOffset(6.1, 5, 2.4, track(20), false)).toBe(6.1);
    expect(walkerOffset(6.1, 5, 2.4, track(6.3), false)).toBeNull();
    const u = walkerOffset(6.1, 5, 2.4, track(7.4), false)!;
    expect(u).toBeGreaterThan(5.2);
    expect(7.4 - u).toBeGreaterThanOrEqual(1.55);
    expect(walkerOffset(6.1, 5, 2.4, track(7.4), true)).toBeNull();
  });
  it('u zastávky doplní ostrůvek na použitelnou šířku', () => {
    const s = walkSpan(5, 2.4, track(7), { stop: true })!;
    expect(s.u1 - s.u0).toBeGreaterThan(1.2);
    expect(s.u0).toBeGreaterThanOrEqual(4.2);
  });
  it('body nástupiště v průjezdu ustoupí na jeho hranu', () => {
    const axes = new TrackAxes([{ id: 1, p: Float32Array.of(0, 0, 100, 0), t: 'tram' }]);
    expect(clearOfTracks([20, 1, 60, 1, 60, 4, 20, 4], axes).map((v) => +v.toFixed(2))).toEqual([20, 1.32, 60, 1.32, 60, 4, 20, 4]);
  });
});

describe('geometrie ostrůvku', () => {
  it('stěny a čela míří ven a plocha nahoru', () => {
    for (const reverse of [false, true]) {
      const line = reverse ? [160, 100, 40, 100] : [40, 100, 160, 100], z = reverse ? 92.6 : 107.4;
      const geo = buildRoadTile({ rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads: [{ id: 1, p: Float32Array.from(line), w: 10, t: 'secondary' }],
        rails: [{ id: 9, p: Float32Array.of(80, z, 120, z), t: 'tram' }], way: () => ({ cls: 'secondary', lanes: 2, w: 10, flags: 6, surf: 0 }),
        junctions: new Map(), crossings: [], stops: [], height: () => 0, tramStops: [{ x: 100, z }] });
      let up = 0, wrong = 0;
      for (const { p } of pavedTriangles(geo)) {
        const [a, b, c] = p, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n);
        if (l < 1e-6) continue;
        if (Math.abs(n[1]) / l > 0.5) { up++; if (n[1] < 0) wrong++; }
      }
      expect(up).toBeGreaterThan(10);
      expect(wrong).toBe(0);
    }
  });

  it('ostrůvek nezasahuje do vozovky ani do průjezdu a v přechodu má snížený obrubník', () => {
    const [x, z, h] = PHOTO_ISLANDS, at = (a: number, r: number) => [x + Math.sin(h) * a - Math.cos(h) * r, z + Math.cos(h) * a + Math.sin(h) * r];
    const line = (r: number, from = -80, to = 60) => Float32Array.from([...at(from, r), ...at(to, r)]), [cx, cz] = at(-12, 7.4);
    const build = (crossings: { x: number; z: number; h: number; w: number }[], ...other: RoadRec[]) => [...pavedTriangles(buildRoadTile({
      rect: { minX: x - 250, minZ: z - 250, maxX: x + 250, maxZ: z + 250 }, roads: [{ id: 1, p: line(7.4), w: 7, t: 'secondary' }, ...other], rails: [{ id: 9, p: line(0), t: 'tram' }],
      way: () => ({ cls: 'secondary', lanes: 2, w: 7, flags: 0, surf: 0 }), junctions: new Map(), crossings, stops: [], height: () => 0, platformStops: [x, z, h] }))];
    const plain = build([]), dipped = build([{ x: cx, z: cz, h, w: 7 }]);
    const along = (p: number[]) => (p[0] - x) * Math.sin(h) + (p[2] - z) * Math.cos(h), across = (p: number[]) => -(p[0] - x) * Math.cos(h) + (p[2] - z) * Math.sin(h);
    const top = (list: typeof plain, from: number, to: number) => Math.max(...list.flatMap(({ p }) => p).filter((p) => along(p) >= from && along(p) <= to).map((p) => p[1]));
    expect(plain.length).toBeGreaterThan(4);
    for (const { p } of dipped) for (const v of p) {
      expect(across(v)).toBeGreaterThanOrEqual(PLATFORM_GAUGE - 0.01);
      expect(across(v)).toBeLessThanOrEqual(7.4 - 3.5 + 0.01);
    }
    const full = top(plain, -40, 10);
    expect(top(dipped, -13.8, -10.2)).toBeLessThan(full - 0.05);
    expect(top(dipped, -20, -14.3)).toBeCloseTo(full, 3);
    // zebra leží pod dlažbou, přes ostrůvek se nekreslí
    expect(top(dipped, -13.8, -10.2)).toBeGreaterThan(CROSSING_LIFT);
    // stejná délka, jen nižší plocha
    expect(Math.min(...dipped.flatMap(({ p }) => p.map(along)))).toBeCloseTo(Math.min(...plain.flatMap(({ p }) => p.map(along))), 3);
  });

  it('klín mezi vozovkou a kolejí užší než 1,1 m zalije vozovka, zebra leží nad pásem kolejí', () => {
    // okraj vozovky z = 105, kolej se od něj vzdaluje; terén se láme po 8 m napříč i podél
    const height = (x: number, z: number) => 0.08 * Math.abs(((x / 8) % 2) - 1) + 0.08 * Math.abs(((z / 8) % 2) - 1);
    const geo = buildRoadTile({ rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads: [{ id: 1, p: Float32Array.of(40, 100, 160, 100), w: 10, t: 'secondary' }, { id: 2, p: Float32Array.of(100, 90, 100, 100, 100, 118), w: 3, t: 'footway' }],
      rails: [{ id: 9, p: Float32Array.of(40, 106, 160, 109), t: 'tram' }], way: (id) => (id === 2 ? { cls: 'crossing', lanes: 0, w: 3, flags: 0, surf: 0 } : { cls: 'secondary', lanes: 2, w: 10, flags: 0, surf: 0 }),
      junctions: new Map(), crossings: [], stops: [], height, paved: () => true });
    /** výška plochy daného druhu v bodě, bez plochy −∞ */
    const top = (kind: number, x: number, z: number) => {
      let y = -Infinity;
      for (const q of geo) if (q) for (let t = 0; t < q.index.length; t += 3) {
        if (Math.round(q.road[q.index[t] * 4 + 3]) >> 8 !== kind) continue;
        const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((n) => q.position[q.index[t + k] * 3 + n]));
        const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
        if (u > -1e-6 && v > -1e-6 && u + v < 1 + 1e-6) y = Math.max(y, a[1] * u + b[1] * v + c[1] * (1 - u - v));
      }
      return y;
    };
    // osa koleje z = 106 + (x − 40) / 40, její pás o 1,45 m blíž: u x = 70 zbývá 0,3 m, u x = 150 už 2,3 m
    expect(top(KIND.carriage, 70, 105.15)).toBeGreaterThan(-1);
    expect(top(KIND.carriage, 150, 106.2)).toBe(-Infinity);
    let checked = 0;
    for (let x = 98.6; x < 101.5; x += 0.35) for (let z = 106.3; z < 108.7; z += 0.3) {
      const track = top(KIND.tram, x, z);
      if (track === -Infinity) continue;
      checked++;
      expect(top(KIND.zebra, x, z)).toBeGreaterThan(track);
    }
    expect(checked).toBeGreaterThan(30);
  });
});

describe('skutečná data Prahy', () => {
  // Obě kontroly čtou stejné silnice a uhlazené koleje.
  const tiles = new Map<string, TileData>();
  let roadData: ReturnType<typeof readRoads> | undefined;
  const cityRoads = () => roadData ??= readRoads();
  function cityTiles() {
    if (tiles.size) return tiles;
    for (const f of readdirSync('public/data/world')) {
      const m = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(f);
      if (m) tiles.set(`${m[1]},${m[2]}`, curvedTile(readFileSync(`public/data/world/${f}`)));
    }
    return tiles;
  }

  it('žádný chodník ani nástupiště nezasahuje do průjezdu tramvaje', async ({ onTestFinished }) => {
    // Mapa výšek pro nohy chodců je samostatný výstup až z hotové geometrie. Tady měříme jen její průmět do x,z.
    const map = vi.spyOn(footing, 'footingMap').mockReturnValue(null);
    onTestFinished(() => { map.mockRestore(); });
    const terrain = decodeTerrain(readFileSync('public/data/terrain.bin')), index = new RoadIndex(cityRoads());
    fitStartTerrain(terrain, decodeBase(readFileSync('public/data/world/base.bin'))); levelStreetGround(terrain); // zem jako ve hře
    const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
    index.busStops = transit.routes.filter((r) => r.mode === 'bus').flatMap((r) => r.variants.flatMap((v) => v.stops));
    index.tramStops = transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.flatMap((v) => v.stops));
    const tram = new Set(tramTileKeys(transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape))));
    await setImmediate();
    const tiles = cityTiles();
    let paved = 0, over = 0, own = 0, cars = 0, blocked = 0, left = 0;
    const where: string[] = [], tracks = new Map<string, number[][]>(), walls: { key: string; axes: TrackAxes; p: [number, number, number][] }[] = [];
    for (const [key, t] of tiles) {
      // Mezi dlaždicemi necháme worker převzít odpovědi na onTaskUpdate.
      // Časová mez i součty včetně sousedních tratí platí dál pro celé město.
      await setImmediate();
      const [tx, tz] = key.split(',').map(Number), around = [];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) around.push(...tiles.get(`${tx + dx},${tz + dz}`)?.rails ?? []);
      // stejný výběr sousedů, jaký dělá worker světa
      const edge = edgeTileKeys(t.roads, tx, tz, 500).filter((k) => tram.has(k)).flatMap((k) => tiles.get(k)?.rails ?? []);
      const axes = new TrackAxes(around);
      if (axes.empty) continue;
      if (t.cars) {
        // stejný odběr jako ve workeru, kontrola proti všem okolním kolejím
        const near = new TrackAxes([...t.rails, ...edge]), kept = filterParkingTracks(t.cars, (x, z) => near.distance(x, z));
        cars += t.cars.length / 3; blocked += (t.cars.length - kept.length) / 3;
        left += (kept.length - filterParkingTracks(kept, (x, z) => axes.distance(x, z)).length) / 3;
      }
      const mine = new TrackAxes(t.rails);
      const geo = index.build(t, terrain, undefined, edge); tracks.set(key, trackTriangles(geo));
      for (const { p, kind } of pavedTriangles(geo)) {
        paved++;
        const d = gap(axes, p);
        if (d >= 1.25) continue;
        if (upright(p)) { walls.push({ key, axes, p }); continue; }
        over++;
        if (gap(mine, p) < 1.25) own++;
        if (where.length < 60) where.push(`${key} druh ${kind} ${p[0][0].toFixed(1)},${p[0][2].toFixed(1)} ${d.toFixed(2)} m`);
      }
    }
    // bok nábřežní ulice smí vést pod tratí (i sousední dlaždice), nesmí z ní vyčnívat
    for (const key of new Set(walls.map((w) => w.key))) {
      const [tx, tz] = key.split(',').map(Number), top = trackTop([-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dz) => tracks.get(`${tx + dx},${tz + dz}`) ?? [])));
      for (const w of walls) if (w.key === key && !under(w.axes, w.p, top)) { over++; where.push(`${key} bok ${w.p[0].map((v) => v.toFixed(1)).join(',')}`); }
    }
    console.log('chodníky v průjezdu:', over, 'z', paved, 'trojúhelníků, ve vlastní dlaždici', own, '\n' + where.join('\n'));
    console.log('zaparkovaná místa', cars, 'odebraná z průjezdu', blocked, 'zbylá v průjezdu', left);
    expect(left).toBe(0);
    expect(paved).toBeGreaterThan(10000);
    expect(over).toBe(0);
  }, 240_000);

  it('trasy chodců podél silnic i plochy chodníků na mostech jsou mimo průjezd', async () => {
    const buf = readFileSync('public/data/world/base.bin'), base = decodeBase(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) as ArrayBuffer);
    const tram = new TramClearance([]), ways = cityRoads().ways, flags = new Map([...ways.id].map((id, i) => [id, ways.flags[i]]));
    const roads = [...base.bridges], rails: TileData['rails'] = [...base.bridgeRails];
    for (const [key, t] of cityTiles()) {
      await setImmediate();
      tram.addTile(key, t.rails);
      rails.push(...t.rails.filter((r) => !r.bridge)); roads.push(...t.roads.filter((r) => !r.bridge));
    }
    const ground = new TrackAxes(rails), deck = new TrackAxes(rails.filter((r) => r.bridge).map((r) => ({ ...r, bridge: undefined })));
    let walked = 0, bad = 0, before = 0;
    const spots: string[] = [];
    let sections = 0;
    for (const r of roads) if (SIDEWALK_ROADS.has(r.t) && !r.tunnel) {
      if (++sections % 256 === 0) await setImmediate();
      const bridge = !!r.bridge, axes = bridge ? deck : ground, want = bridge ? bridgeWalker(r.w).walk : r.w / 2 + 1.1;
      // jen ulice u kolejí
      let near = false;
      for (let i = 2; !near && i < r.p.length; i += 2) for (let t = 0, n = Math.ceil(Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]) / 5); t <= n; t++) {
        if (axes.distance(r.p[i - 2] + (r.p[i] - r.p[i - 2]) * t / (n || 1), r.p[i - 1] + (r.p[i + 1] - r.p[i - 1]) * t / (n || 1)) < 5.9 || want > 4) { near = true; break; }
      }
      if (!near) continue;
      const hits = (runs: number[][], log?: string[]) => {
        let n = 0;
        for (const p of runs) for (let i = 2; i < p.length; i += 2) for (const t of [0, 0.5]) {
          const x = p[i - 2] + (p[i] - p[i - 2]) * t, z = p[i - 1] + (p[i + 1] - p[i - 1]) * t;
          if (tram.railDistance(x, z, bridge, [p[i] - p[i - 2], p[i + 1] - p[i - 1]].map((v, _, q) => v / Math.hypot(q[0], q[1])) as [number, number]) < 1.4) { n++; log?.push(`${r.id} ${r.t} ${x.toFixed(1)},${z.toFixed(1)}`); }
        }
        return n;
      };
      for (const side of [1, -1] as const) {
        const runs = offsetRuns(r.p, side, 5, (cx, cz, nx, nz) => walkerSpot(tram, r, bridge, !!((flags.get(r.id) ?? 0) & 1), want, cx, cz, nx, nz), 10, (ax, az, bx, bz) => walkerClear(tram, bridge, ax, az, bx, bz));
        before += hits(offsetRuns(r.p, side, 5, () => want)); bad += hits(runs, spots);
        for (const p of runs) walked += p.length / 2;
      }
    }
    // chodník na mostě je vlastní cesta z OSM; příčné přechody přes koleje se nepočítají
    const bridgeRails = rails.filter((q) => q.bridge);
    const crosses = (r: { p: ArrayLike<number> }) => bridgeRails.some((q) => {
      const side = (ax: number, az: number, bx: number, bz: number, x: number, z: number) => Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax));
      for (let i = 2; i < r.p.length; i += 2) for (let k = 2; k < q.p.length; k += 2) {
        const a = [r.p[i - 2], r.p[i - 1], r.p[i], r.p[i + 1]] as const, b = [q.p[k - 2], q.p[k - 1], q.p[k], q.p[k + 1]] as const;
        if (side(...a, b[0], b[1]) !== side(...a, b[2], b[3]) && side(...b, a[0], a[1]) !== side(...b, a[2], a[3])) return true;
      }
      return false;
    });
    /** krátký díl přechodu, který v koleji končí (Čechův most, 904197373) */
    const stub = (r: { p: ArrayLike<number> }) => {
      let l = 0;
      for (let i = 2; i < r.p.length; i += 2) l += Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]);
      return l < 5 && Math.min(deck.distance(r.p[0], r.p[1]), deck.distance(r.p[r.p.length - 2], r.p[r.p.length - 1])) < 1;
    };
    const over: string[] = [];
    for (const r of base.bridges) if (/^(footway|path|cycleway|pedestrian)$/.test(r.t) && !crosses(r) && !stub(r)) for (let i = 2; i < r.p.length; i += 2) {
      const ax = r.p[i - 2], az = r.p[i - 1], dx = r.p[i] - ax, dz = r.p[i + 1] - az, l = Math.hypot(dx, dz);
      for (let s = 1; s < l; s += 2) for (const o of [-r.w / 2, 0, r.w / 2]) {
        const x = ax + dx * s / l - dz / l * o, z = az + dz * s / l + dx / l * o, n = deck.nearest(x, z);
        // rovnoběžně s kolejí: vzdálenost se o 2 m dál skoro nezmění
        if (n && n.d < 1.25 && Math.abs(deck.distance(x + dx / l * 2, z + dz / l * 2) - n.d) < 0.6) over.push(`${r.id} ${x.toFixed(0)},${z.toFixed(0)} ${n.d.toFixed(2)}`);
      }
    }
    console.log('body tras chodců', walked, 'v průjezdu dřív', before, 'teď', bad, spots.slice(0, 30).join(' | '), 'chodníky na mostech', over.length, over.slice(0, 20).join(' | '));
    expect(walked).toBeGreaterThan(20_000);
    expect(bad).toBe(0);
    expect(over).toEqual([]);
  }, 120_000);
});

describe('nástupiště vedle ulice bez chodníku', () => {
  // ulice na sever osou x = 0, kolej vlevo ve vzdálenosti 6 m
  const at = (u: number) => Math.abs(6 - u);
  it('vyplní mezeru mezi vozovkou a průjezdem koleje, do pruhu nesahá', () => {
    const s = gapIsland(2.5, at)!;
    expect(s.u0).toBe(2.5);
    expect(s.far).toBe(true);
    expect(at(s.u1)).toBeGreaterThanOrEqual(PLATFORM_GAUGE - 1e-6);
    expect(at(s.u1)).toBeLessThan(PLATFORM_GAUGE + 0.1);
  });
  it('v úzké mezeře ani daleko od koleje nevznikne', () => {
    expect(gapIsland(6 - PLATFORM_GAUGE - 0.4, at)).toBeNull();
    expect(gapIsland(2.5, () => 9)).toBeNull();
  });
  it('leží vpravo ve směru jízdy a od čela zastávky dozadu', () => {
    // tramvaj jede na sever (−z), zastávka v počátku, ulice vpravo (východ)
    const north = Math.PI;
    expect(besidePlatform(0, 0, north, 7, 15, 4, 15)).toBe(true);
    expect(besidePlatform(0, 0, north, 7, -15, 4, -15)).toBe(false);
    expect(besidePlatform(0, 0, north, -7, 15, -4, 15)).toBe(false);
    expect(besidePlatform(0, 0, north, 7, 45, 4, 45)).toBe(false);
  });
});
