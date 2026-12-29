import { inStages } from '../lib/inStages';
import { planBounds } from '../lib/planBounds';
// Zeď domu s průchodem: volný je jen otvor kolem osy cesty, vedle něj zastaví postavu i vozidlo.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTile, tileFile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import type { RoadRec } from '../../src/data/types';
import { buildingGrid, markArcades, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import { markCanopies } from '../../src/world/canopyMarks';
import { isOpenCanopy } from '../../src/world/openCanopy';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { isArcade, isBuildingPassage } from '../../src/world/passageRoad';
import { passagePlanner } from '../../src/world/passagePlan';
import { arcadeCrossesBuilding } from '../../src/world/arcades';

const WORLD = 'public/data/world/', FOOT = new Set(['footway', 'path', 'steps', 'corridor', 'pedestrian', 'cycleway', 'track']);
const terrain = { bbox: { minX: -8000, minZ: -8000, maxX: 8000, maxZ: 8000 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const city = (passages: Pick<RoadRec, 'p' | 'w'>[]) => new Collision(terrain as never, { walls: [], deckAt: () => null } as never, passages.map((r) => r.p), passages.map((r) => r.w), passages.map((r) => isArcade(r as RoadRec)));
/** nejdál, kam se těleso cestou po ose odchýlí od místa, kde má být (klouže podél zdí) */
function strayed(c: Collision, p: ArrayLike<number>, r: number): number {
  let x = p[0], z = p[1], worst = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz);
    for (let s = 0; s <= l; s += 0.2) {
      const gx = p[i] + dx * s / l, gz = p[i + 1] + dz * s / l, d = Math.hypot(gx - x, gz - z) || 1, step = Math.min(0.2, d), q = c.resolve(x + (gx - x) / d * step, z + (gz - z) / d * step, r, 0);
      x = q.x; z = q.z; worst = Math.max(worst, Math.hypot(gx - x, gz - z));
    }
  }
  return worst;
}

describe('zeď domu s průchodem', () => {
  // dům 40 × 10 m, průčelí na z = 0 a z = 10
  const house = { rec: { id: 1, h: 12, p: [0, 0, 40, 0, 40, 10, 0, 10] }, base: 0, top: 12 };
  const build = (way: Pick<RoadRec, 'p' | 'w'>, roads: Partial<RoadRec>[] = []) => { const c = city([way]); c.addTile('t', [house] as never, roads as never); return c; };
  const line = (x: number) => Float32Array.of(x, -5, x, 15);

  it('pustí postavu otvorem a vedle něj ji zastaví', () => {
    const c = build({ p: line(20), w: 2.5 });
    for (const x of [18.9, 20, 21.1]) expect(strayed(c, line(x), 0.35), `x ${x}`).toBeLessThan(0.1);
    for (const x of [1, 10, 17.5, 22.5, 30, 39]) for (const z of [0, 10]) { expect(c.resolve(x, z, 0.35, 0).hit, `x ${x}, z ${z}`).toBe(true); expect(strayed(c, line(x), 0.35)).toBeGreaterThan(5); }
    expect(c.inside(20, 5, 0.5)).toBe(false); expect(c.inside(10, 5, 0.5)).toBe(true);
  });
  it('nad výškou průchodu je zeď celá', () => {
    const c = build({ p: line(20), w: 2.5 });
    expect(c.resolve(20, 0, 0.35, 0).hit).toBe(false); expect(c.resolve(20, 0, 0.35, 5).hit).toBe(true);
  });
  it('vozovce nechá volnou celou šířku, i když vede šikmo', () => {
    const wide = build({ p: line(20), w: 6.5 });
    for (const x of [18, 20, 22]) { expect(strayed(wide, line(x), 1), `x ${x}`).toBeLessThan(0.1); expect(wide.inside(x, 5, 0.5)).toBe(false); }
    expect(wide.resolve(15, 0, 1, 0).hit).toBe(true);
    const slant = Float32Array.of(8, -5, 28, 15);
    expect(strayed(build({ p: slant, w: 4 }), slant, 1)).toBeLessThan(0.1);
  });
  it('cesta z později načtené dlaždice zeď otevře taky', () => {
    const c = build({ p: line(20), w: 2.5 }); expect(strayed(c, line(32), 1)).toBeGreaterThan(5);
    const seen: number[][] = []; c.onAdded.push((x0, z0, x1, z1) => seen.push([x0, z0, x1, z1]));
    c.addTile('vedle', [], [{ id: 2, t: 'service', w: 4, p: line(32) }] as never); expect(strayed(c, line(32), 1)).toBeLessThan(0.1); expect(strayed(c, line(27), 0.35)).toBeGreaterThan(5);
    // fyzika a východy se o otevřené zdi dozvědí, i když nová dlaždice žádný dům nemá
    for (const z of [0, 10]) expect(seen.some(([x0, z0, x1, z1]) => x0 <= 32 && x1 >= 32 && z0 <= z && z1 >= z)).toBe(true);
    c.removeTile('t'); expect(strayed(c, line(27), 0.35)).toBeLessThan(0.1); expect(c.segmentCount).toBe(0);
  });
  it('cesta bez značky průchodu ve stejné stěně zůstane volná, podzemní a mostní ne', () => {
    const road = { id: 2, t: 'service', w: 4, p: line(32) } as unknown as Partial<RoadRec>;
    expect(strayed(build({ p: line(20), w: 2.5 }, [road]), line(32), 1)).toBeLessThan(0.1);
    for (const extra of [{ layer: -1 }, { bridge: 1 }, { tunnel: 1 }] as Partial<RoadRec>[]) expect(strayed(build({ p: line(20), w: 2.5 }, [{ ...road, ...extra }]), line(32), 1)).toBeGreaterThan(5);
  });
});

describe('průchody a průjezdy skutečného města', () => {
  const base = decodeBase(Uint8Array.from(readFileSync(`${WORLD}base.bin`)).buffer), passages = base.passages;
  const cuts = passages.filter(isBuildingPassage), arcades = passages.filter(isArcade), otherPassages = passages.filter((r) => !isArcade(r));
  const plan = passagePlanner(cuts, () => 0);
  const files = readdirSync(WORLD);
  const frontFiles = files.filter((f) => /^t_-?[0-3]_-?[0-3]\.bin$/.test(f));
  const drive = passages.filter((r) => !FOOT.has(r.t) && !r.layer && !r.bridge);
  const driveKeys = new Set(drive.flatMap((r) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => tileFile(Math.floor((r.p[0] + i * 60) / 500), Math.floor((r.p[1] + j * 60) / 500))))));
  const driveFiles = files.filter((f) => driveKeys.has(f));
  const tiles = new Map<string, { roads: RoadRec[]; placed: PlacedBuilding[] }>();
  for (const file of new Set([...frontFiles, ...driveFiles])) {
    const t = decodeTile(unpackWorldSync(readFileSync(WORLD + file)));
    const placed = t.buildings.map((rec) => ({ rec, base: rec.minH ?? 0, top: rec.h })) as PlacedBuilding[];
    markCanopies(t, placed, buildingGrid(placed, (b) => isOpenCanopy(b.rec)).inOther, otherPassages);
    markArcades(placed, t.roads);
    for (const b of placed) {
      if (b.arcades || b.rec.minH || b.rec.h < 4.2) continue;
      const crossing = arcades.filter((r) => arcadeCrossesBuilding(b.rec, r));
      b.passage = (crossing.length ? passagePlanner([...cuts, ...crossing], () => 0) : plan)([b.rec.p, ...(b.rec.holes ?? [])]);
    }
    tiles.set(file, { roads: t.roads, placed });
  }
  function* load(files: string[]) {
    const c = city(passages), roads: RoadRec[] = [], houses: PlacedBuilding[] = [];
    for (const [i, file] of files.entries()) {
      if (i && i % Math.ceil(files.length / 3) === 0) yield;
      const tile = tiles.get(file)!;
      // Kolize upravují podloubí ve svých záznamech. Každý průchod potřebuje vlastní.
      const placed = tile.placed.map((b) => ({ ...b }));
      c.addTile(file, placed as never, tile.roads);
      roads.push(...tile.roads);
      houses.push(...placed);
    }
    yield;
    return { c, roads, houses };
  }

  inStages('průčelími městských domů s průchodem se mimo otvory neprojde pěšky, na kole ani autem', 4, function* () {
    const { c, roads, houses } = yield* load(frontFiles);
    const paths = passages.map(r => planBounds(r.p)), ways = [...paths, ...roads.map(r => planBounds(r.p))];
    const near = (x: number, z: number) => ways.some(({ p, x0, z0, x1, z1 }) => {
      if (x < x0 - 9 || x > x1 + 9 || z < z0 - 9 || z > z1 + 9) return false;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1];
        const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t) < 9) return true;
      }
      return false;
    });
    const crosses = (a: number[], b: number[]) => paths.some(({ p, x0, z0, x1, z1 }) => {
      if (Math.max(a[0], b[0]) < x0 || Math.min(a[0], b[0]) > x1 || Math.max(a[1], b[1]) < z0 || Math.min(a[1], b[1]) > z1) return false;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const s = (q: number[]) => (p[i + 2] - p[i]) * (q[1] - p[i + 1]) - (p[i + 3] - p[i + 1]) * (q[0] - p[i]);
        const t = (x: number, z: number) => (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);
        if (s(a) * s(b) < 0 && t(p[i], p[i + 1]) * t(p[i + 2], p[i + 3]) < 0) return true;
      }
      return false;
    });
    const open: string[] = []; let fronts = 0, probes = 0;
    for (const { rec, arcades, passage } of houses) {
      if (arcades || passage || rec.minH || isHiddenBuilding(rec) || isOpenCanopy(rec)) continue; // skryté domy mají vlastní model i kolize, střecha bez stěn zeď nemá
      for (let i = 0, n = rec.p.length; i < n; i += 2) {
        const a = [rec.p[i], rec.p[i + 1]], b = [rec.p[(i + 2) % n], rec.p[(i + 3) % n]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 12 || !crosses(a, b)) continue;
        fronts++;
        const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
        for (let u = 2; u < len - 2; u += 2) {
          const x = a[0] + dx * u, z = a[1] + dz * u; if (near(x, z)) continue;
          for (const side of [-1, 1]) for (const r of [0.35, 0.5, 1]) { probes++; const from = [x - dz * side * 1.4, z + dx * side * 1.4, x + dz * side * 1.4, z - dx * side * 1.4]; if (strayed(c, from, r) < 1) open.push(`dům ${rec.id}, ${u} m, strana ${side}, poloměr ${r}`); }
        }
      }
    }
    console.log(`průčelí s průchodem: ${fronts}, sond ${probes}`);
    expect(probes).toBeGreaterThan(300); expect(open).toEqual([]);
  });
  inStages('auto projede všemi průjezdy a ulicemi v jejich dlaždicích', 4, function* () {
    const { c } = yield* load(driveFiles);
    expect(drive.length).toBeGreaterThan(150);
    const stuck = drive.filter((r) => strayed(c, r.p, 1) > 1.5).map((r) => r.id);
    // 1546224526 vede v OSM přesně po společné zdi dvou domů, neprojela ani dřív
    expect(stuck).toEqual([1546224526]);
  });
});
