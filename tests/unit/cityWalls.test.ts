import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildLodGeometry, buildTileQuadrants, simplifyLodList, type GeoArrays, type PlacedBuilding } from '../../src/world/buildingGeometry';
import {
  CITY_WALL, edgeParams, isCityWall, PASSAGE_HALF, PASSAGE_H, splitTriangle, WALL_STEP,
  wallOpenings, wallPassages, wallSegments, wallTop, type WallOpening,
} from '../../src/world/cityWalls';
import { Collision } from '../../src/world/Collision';
import { fitKnownBuildings } from '../../src/world/knownBuildings';
import { decodeBase, decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { ringArea } from '../../src/core/util';
import { OPUKA_WALL } from '../../src/world/opukaWall';

// zeď 200 × 2 m na svahu 30 % podél osy x (převýšení 60 m)
const slope = (x: number) => x * 0.3;
const H = 4.5;
const ring = [0, 0, 200, 0, 200, 2, 0, 2];
const rec = { id: 1, h: H, p: ring, t: 'city_wall', name: 'Hladová zeď', c: '#b9ab8c' };
const path = [90, -10, 90, 12];
const placed = (passages: number[][] = []): PlacedBuilding => ({ rec, base: 0, top: 60 + H, wall: { height: slope, passages } }) as never;

const buf = (f: string) => { const b = readFileSync(`public/data/world/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

/** trojúhelníky: vrcholy, normála z pořadí vrcholů · uložená normála, plocha */
function tris(g: GeoArrays, end = g.index.length) {
  const out: { p: number[][]; n: number[]; dot: number; area: number }[] = [];
  for (let i = 0; i < end; i += 3) {
    const v = [0, 1, 2].map((k) => Array.from(g.position.subarray(g.index[i + k] * 3, g.index[i + k] * 3 + 3)));
    const n = Array.from(g.normal.subarray(g.index[i] * 3, g.index[i] * 3 + 3));
    const u = v[1].map((c, k) => c - v[0][k]), w = v[2].map((c, k) => c - v[0][k]);
    const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    out.push({ p: v, n, dot: c[0] * n[0] + c[1] * n[1] + c[2] * n[2], area: Math.hypot(...c) / 2 });
  }
  return out;
}

describe('hradební zdi', () => {
  it('koruna: výška od paty, na straně valu aspoň metr poprsně', () => {
    expect(wallTop(() => 10, 0, 0, 5)).toBe(15);
    expect(wallTop((x) => (x > 0 ? 8 : 0), 0, 0, 6.5)).toBe(9);
  });

  it('dělení koruny končí na stejných bodech jako dělení hrany', () => {
    const pts = new Set(splitTriangle([0, 0, 50, 0, 50, 2], 6).flatMap((t) => [0, 2, 4].map((o) => `${t[o]},${t[o + 1]}`)));
    for (const t of edgeParams(50, 6)) expect(pts.has(`${50 * t},0`)).toBe(true);
    const area = splitTriangle([0, 0, 50, 0, 50, 2], 6).reduce((s, t) => s + Math.abs(ringArea(t)), 0);
    expect(area).toBeCloseTo(50, 6);
  });

  it('zblízka i v blocích na dálku sleduje svah a má líc ven', () => {
    const near = buildTileQuadrants([placed()], () => false, 1e6, 1e6)[0]!;
    const far = buildLodGeometry([{ b: rec as never, base: 0, tx: 0, tz: 0 }], slope)!;
    for (const [g, tol] of [[near, 1], [far, 1]] as const) {
      for (const t of tris(g, g.detail?.start)) {
        if (t.area > 1e-6) expect(t.dot).toBeGreaterThan(0);
        for (const [x, y] of t.p) expect(y).toBeLessThanOrEqual(slope(x) + H + tol);
      }
    }
    // cimbuří je v detailech na konci indexu a jen na jedné straně
    const merlons = tris(near).slice(near.detail!.start / 3);
    expect(merlons.length).toBeGreaterThan(300);
    expect(Math.min(...merlons.flatMap((t) => t.p.map((v) => v[2])))).toBeGreaterThan(1);
  });

  it('Hladová zeď má zdivo z opuky včetně cimbuří, ostatní hradby hladký líc', () => {
    const hunger = buildTileQuadrants([placed([path])], () => false, 1e6, 1e6)[0]!;
    for (let i = 0; i < hunger.position.length / 3; i++) expect([hunger.extra[i * 4 + 1], hunger.extra[i * 4 + 2]]).toEqual([-1, OPUKA_WALL]);
    // kvádry běží po obvodu: přední líc navazuje od 0 do 200 m, zadní pokračuje za koncem
    const u = [...Array(hunger.position.length / 3).keys()].map((i) => hunger.extra[i * 4]);
    expect(Math.max(...u)).toBeGreaterThan(400);
    const bastion = buildTileQuadrants([{ ...placed(), rec: { ...rec, name: undefined } } as never], () => false, 1e6, 1e6)[0]!;
    for (let i = 0; i < bastion.position.length / 3; i++) expect(bastion.extra[i * 4 + 2]).toBe(0);
  });

  it('průchod pěšiny je ve zdi otevřený', () => {
    expect(wallPassages(ring, [path])).toHaveLength(1);
    const g = buildTileQuadrants([placed([path])], () => false, 1e6, 1e6)[0]!;
    for (const t of tris(g, g.detail!.start)) {
      const x = t.p.reduce((s, v) => s + v[0], 0) / 3, y = t.p.reduce((s, v) => s + v[1], 0) / 3;
      if (Math.abs(t.n[2]) > 0.9 && Math.abs(x - 90) < 1) expect(y).toBeGreaterThan(slope(90) + PASSAGE_H - 0.1);
    }
  });

  it('klenák průchodu zůstává pod korunou zdi, která drží val', () => {
    const bank = (_x: number, z: number) => (z > 1 ? 4 : 0);
    const [o] = wallOpenings(ring, H, bank, [path]);
    for (const k of [0, 2, 4, 6]) expect(o.y).toBeLessThan(wallTop(bank, o.quad[k], o.quad[k + 1], H));
  });

  describe('kolize', () => {
    const world = (height: (x: number) => number) => {
      const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: height, water: { pool: () => 0, levels: [0], isWater: () => false } };
      const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never, [path]);
      c.addTile('a', [{ rec, base: 0, top: 60 + H }] as never);
      return c;
    };

    it('líce po úsecích podle terénu s mezerou v průchodu', () => {
      const segs = world(slope).segmentsNear(90, 1, 300).filter((s) => Math.abs(s.az - s.bz) < 1e-6);
      expect(segs.length).toBeGreaterThan(60);
      for (const s of segs) {
        expect(s.top - slope(Math.min(s.ax, s.bx))).toBeLessThan(H + 2.5);
        expect(Math.max(s.ax, s.bx) <= 88.41 || Math.min(s.ax, s.bx) >= 91.59).toBe(true);
      }
    });

    it('průchodem se projde, ale do duté zdi se z něj nevejde', () => {
      const c = world(() => 0);
      let z = -3;
      for (; z < 5; z += 0.1) expect(c.resolve(90, z, 0.35, 0).hit).toBe(false);
      let x = 90;
      for (let i = 0; i < 100; i++) x = c.resolve(x + 0.1, 1, 0.35, 0).x;
      expect(x).toBeLessThan(91.6);
    });

    it('bod ve zdi je uvnitř, v průchodu, nad korunou a po uvolnění dlaždice ne', () => {
      const c = world(() => 0);
      expect(c.inside(50, 1, 0)).toBe(true);
      expect(c.inside(90, 1, 0)).toBe(false);
      expect(c.inside(50, 1, H + 1)).toBe(false);
      expect(c.inside(50, 5, 0)).toBe(false);
      c.removeTile('a');
      expect(c.inside(50, 1, 0)).toBe(false);
    });
  });

  it('nejhrubší bloky zeď vynechají', () => {
    expect(simplifyLodList([{ b: rec }] as never[], 120)).toHaveLength(0);
  });

  it('obrys do U s 8 body: malý dům se zjednoduší na obdélník, velkému by narostl půdorys', () => {
    const u = (k: number) => ({ b: { ...rec, t: 'civic', p: [0, 0, 100, 0, 100, 80, 85, 80, 85, 15, 15, 15, 15, 80, 0, 80].map((v) => v * k) } });
    const [small, large] = simplifyLodList([u(0.4), u(1)] as never[], 120) as unknown as { b: typeof rec }[];
    expect(small.b.p).toHaveLength(8);
    expect(large.b.p).toHaveLength(16);
  });

  it('data: Hladová zeď ani Pražský hrad nejsou na dálku opsané obdélníky', () => {
    const all = decodeLod(buf('lod.bin')).tiles.flatMap((t) => t.buildings);
    const walls = all.filter(isCityWall);
    expect(walls.length).toBeGreaterThan(20);
    for (const w of walls) expect(Math.abs(ringArea(w.p))).toBeLessThan(2500);
    const castle = all.find((x) => x.id === 3367557)!;
    expect(Math.abs(ringArea(castle.p))).toBeLessThan(14000);
    expect(castle.p.length).toBeLessThanOrEqual(64);
  });

  it('data: trať lanovky má v Hladové zdi volný otvor 5,2 m v celé výšce, zblízka, na dálku i v kolizích', () => {
    const lists = [decodeTile(buf('t_-4_0.bin')).buildings, decodeLod(buf('lod.bin')).tiles.find((t) => t.tx === -4 && t.tz === 0)!.buildings];
    for (const list of lists) {
      const before = list.map((b) => b.id), area = Math.abs(ringArea(list.find((b) => b.id === 1132256447)!.p));
      fitKnownBuildings(list);
      expect(list.map((b) => b.id)).toEqual([...before, 1132256447]);
      const parts = list.filter((b) => b.id === 1132256447);
      // díly znají celý obrys, a zůstanou proto ve stejné čtvrtině dlaždice; jinak by z dálky zmizelo cimbuří
      const [whole, other] = parts.map((b) => (b as { whole?: typeof b.p }).whole);
      expect(Math.abs(ringArea(whole!))).toBe(area); expect(other).toBe(whole);
      // ubyl jen otvor: 5,2 m zdi silné asi 1,7 m
      const gone = area - parts.reduce((sum, b) => sum + Math.abs(ringArea(b.p)), 0);
      expect(gone).toBeGreaterThan(7); expect(gone).toBeLessThan(11);
      const ux = -0.9648, uz = 0.2631;
      for (const part of parts) {
        const near = wallSegments(part.p, 4.5, () => 0, []).flatMap((s) => [0, 0.25, 0.5, 0.75, 1].map((t) => [s.ax + (s.bx - s.ax) * t + 1724.29, s.az + (s.bz - s.az) * t - 611.37]))
          .filter(([x, z]) => Math.abs(x * ux + z * uz) < 6).map(([x, z]) => Math.abs(z * ux - x * uz));
        expect(Math.min(...near)).toBeGreaterThan(2.58); expect(Math.min(...near)).toBeLessThan(2.62);
      }
    }
  });

  it('data: všechny pěšiny přes Hladovou zeď mají otvor, i mimo dlaždici zdi', () => {
    const wall = decodeTile(buf('t_-4_0.bin')).buildings.find((x) => x.id === 1132256447)!;
    const lines = decodeBase(buf('base.bin')).passages.filter((r) => !r.arc).map((r) => r.p);
    expect(wallPassages(wall.p, lines)).toHaveLength(5);
  });
});

describe('cityWalls wallSegments', () => {
  const flat = () => 0;
  const rect = [0, 0, 20, 0, 20, 4, 0, 4];

  it('bez otvorů rozdělí každou hranu po WALL_STEP a každý kus má patu 3 m pod terénem a korunu ve výšce zdi', () => {
    const segs = wallSegments(rect, 4, flat, []);
    // Dvě dlouhé hrany po 20 m dají po čtyřech kusech, dvě krátké po 4 m po jednom.
    expect(segs).toHaveLength(10);
    for (const s of segs) {
      expect(s.base).toBe(-3);
      expect(s.top).toBe(4);
      expect(Math.hypot(s.bx - s.ax, s.bz - s.az)).toBeLessThanOrEqual(WALL_STEP + 1e-9);
    }
    expect(segs[0]).toMatchObject({ ax: 0, az: 0, bx: 5, bz: 0 });
  });

  it('otvor v hraně kusy přeruší a přidá obě boční ostění průchodu', () => {
    const open: WallOpening[] = [{
      faces: [{ edge: 0, s0: 8, s1: 12 }],
      quad: [8, 0, 12, 0, 12, 4, 8, 4],
      y0: -3, y: 2.8,
    }];
    const segs = wallSegments(rect, 4, flat, open);
    // Spodní hrana: 0–8 a 12–20 po dvou kusech; ostatní hrany 1 + 4 + 1; ostění dvě po jednom kusu.
    expect(segs).toHaveLength(12);
    for (const s of segs.filter(x => x.az === 0 && x.bz === 0)) {
      expect(s.bx <= 8 || s.ax >= 12).toBe(true);
    }
    expect(segs.some(s => s.ax === 8 && s.az === 0 && s.bx === 8 && s.bz === 4)).toBe(true);
    expect(segs.some(s => s.ax === 12 && s.az === 0 && s.bx === 12 && s.bz === 4)).toBe(true);
  });

  it('dva otvory v téže hraně, zadané obráceně, se seřadí a oba vynechají', () => {
    const open: WallOpening[] = [
      { faces: [{ edge: 0, s0: 14, s1: 16 }], quad: [14, 0, 16, 0, 16, 4, 14, 4], y0: -3, y: 2.8 },
      { faces: [{ edge: 0, s0: 2, s1: 4 }], quad: [2, 0, 4, 0, 4, 4, 2, 4], y0: -3, y: 2.8 },
    ];
    const segs = wallSegments(rect, 4, flat, open);
    // Spodek: 0–2 (1), 4–14 (2), 16–20 (1); boky a vršek 1 + 4 + 1; ostění čtyři kusy.
    expect(segs).toHaveLength(14);
    for (const s of segs.filter(x => x.az === 0 && x.bz === 0)) {
      expect(s.bx <= 2 || (s.ax >= 4 && s.bx <= 14) || s.ax >= 16).toBe(true);
    }
  });

  it('nulová hrana obrysu se přeskočí', () => {
    const degenerate = [0, 0, 0, 0, 20, 0, 20, 4];
    const segs = wallSegments(degenerate, 4, flat, []);
    // Hrany: 0 m přeskočena, 20 m čtyři kusy, 4 m jeden, šikmá zpět sqrt(20² + 4²) čtyři kusy.
    expect(segs).toHaveLength(9);
  });

  it('typ zdi a rozměry průchodu drží návrhové hodnoty', () => {
    expect(CITY_WALL).toBe('city_wall');
    expect(WALL_STEP).toBe(6);
    expect(PASSAGE_HALF).toBe(1.6);
    expect(PASSAGE_H).toBe(2.8);
  });
});
