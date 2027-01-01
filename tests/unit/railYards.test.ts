import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Polyline, pointInRing } from '../../src/core/util';
import { isOpenCanopy } from '../../src/world/openCanopy';
import { decodeTerrain, decodeTile, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { addRailPlatforms, type PlatformLook } from '../../src/roads/railPlatforms';
import { RAIL_YARDS, inRailYard, isRailService, levelRailYards, platformFloor, platformSections, platformWalk, railPlatformAt } from '../../src/roads/railYards';
import { curveTracks } from '../../src/roads/trackCurves';
import { joinTracks, terrainSurface } from '../../src/roads/roadGeometry';
import { trainTrack, yardTrack } from '../../src/transit/railPaths';
import { buildPlatforms } from '../../src/transit/StopPeople';
import { stopsAlong } from '../../src/transit/transitMotion';
import { mergeTransitData } from '../../src/transit/transitData';

const json = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const transit = mergeTransitData(json('public/data/transit.json'), json('public/data/transit-osm.json'));
const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
const raised = levelRailYards(terrain);
const ground = (x: number, z: number) => terrainSurface(terrain, x, z);
const yard = RAIL_YARDS[0];
const rails = [[1, 0], [2, 0], [1, 1], [2, 1]].flatMap(([i, j]) => decodeTile(readFileSync(`public/data/world/${tileFile(i, j)}`)).rails).filter((r) => r.t === 'rail');
/** koleje tak, jak se kreslí */
const drawn = curveTracks(rails.map((r) => r.p));
const railDistance = (x: number, z: number) => {
  let best = Infinity;
  for (const p of drawn) for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};
const roofs = [[1, 0], [2, 0], [1, 1], [2, 1]].flatMap(([i, j]) => decodeTile(readFileSync(`public/data/world/${tileFile(i, j)}`)).buildings).filter((b) => isOpenCanopy(b));
const trains = transit.routes.filter((r) => r.mode === 'rail').flatMap((r) => r.variants.map((v) => ({ r, v, ...trainTrack(r, v) })));

describe('hlavní nádraží', () => {
  it('koleje se v obloucích lámou nejvýš o 2,5° a drží se bodů z OSM', () => {
    const raw = rails.filter((r) => !r.bridge && !r.tunnel).map((r) => r.p);
    let worst = 0;
    for (const p of joinTracks(curveTracks(raw))) for (let i = 2; i < p.length - 2; i += 2) {
      if (!inRailYard(p[i], p[i + 1])) continue;
      const a = Math.atan2(p[i + 1] - p[i - 1], p[i] - p[i - 2]), b = Math.atan2(p[i + 3] - p[i + 1], p[i + 2] - p[i]);
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * 180 / Math.PI);
    }
    expect(worst).toBeLessThan(2.5);
    // rovinka zůstane rovná, odbočka začíná ve směru průběžné koleje
    expect(curveTracks([[0, 0, 50, 0, 100, 0]])[0].filter((_, i) => i & 1).every((z) => Math.abs(z) < 1e-9)).toBe(true);
    const [, , branch] = curveTracks([[0, 0, 50, 0], [50, 0, 100, 0], [50, 0, 80, 3]]);
    expect(Math.atan2(branch[3], branch[2] - 50)).toBeLessThan(0.03);
  });

  it('na nástupiště se chodí podchodem a osou nástupiště, služební přechody jsou bez chodců', () => {
    for (const p of yard.platforms) {
      for (const q of [...p.exits, ...p.lamps]) expect(railPlatformAt(q[0], q[1])?.ref, p.ref).toBe(p.ref);
      for (const e of p.exits) for (const l of p.lamps) for (const q of platformWalk(p, e, l)) expect(railPlatformAt(q[0], q[1])?.ref).toBe(p.ref);
      if (!/J|S/.test(p.ref)) expect(p.exits.length).toBeGreaterThanOrEqual(2);
    }
    for (const id of [906085590, 906085591, 159313977, 159313997]) expect(isRailService(id)).toBe(true);
  });

  it('zářivka visí jen pod nízkým zastřešením a stožár žádným neprochází, ani pod halou nic nevisí ve vzduchu', () => {
    let tubes = 0, masts = 0;
    for (const p of yard.platforms) for (const [x, z, roof] of p.lamps) {
      const over = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].map(([a, b]) => roofs.some((r) => pointInRing(x + a, z + b, r.p)));
      expect(roof ? over.every(Boolean) : !over.some(Boolean), `${p.ref}: ${x.toFixed(1)};${z.toFixed(1)} zářivka ${roof}`).toBe(true);
      if (roof) tubes++; else masts++;
    }
    expect(tubes).toBeGreaterThan(60); expect(masts).toBeGreaterThan(60);
  });

  it('konce nástupišť jsou jen v souboru ČÚZK, hrany z OSM vedou dál a zkrátí se podle nich', () => {
    const osm = json('src/data/railPlatforms.json'), cuzk = json('src/data/railPlatformEnds.json');
    expect(osm.source).not.toMatch(/ČÚZK/); expect(cuzk.source).toMatch(/ČÚZK, CC BY 4.0/);
    const { axis: [ox, oz, ux, uz], platforms } = osm.yards[0], along = (r: readonly number[]) => (r[0] - ox) * ux + (r[1] - oz) * uz;
    for (const p of yard.platforms) {
      const [from, to] = cuzk.yards[0].ends[p.ref], raw = platforms.find((q: { ref: string }) => q.ref === p.ref).rows;
      expect(along(p.rows[0])).toBeCloseTo(from, 1); expect(along(p.rows[p.rows.length - 1])).toBeCloseTo(to, 1);
      expect(along(raw[0])).toBeLessThanOrEqual(from + 0.05); expect(along(raw[raw.length - 1])).toBeGreaterThanOrEqual(to - 0.05);
    }
  });

  it('navazující koleje se spojí, ve výhybce ne', () => {
    expect(joinTracks([[0, 0, 10, 0], [20, 1, 10, 0]])).toEqual([[0, 0, 10, 0, 20, 1]]);
    // po spojení dvojice na estakádě zůstane další pozemní kolej pod deskou pozemní a s deskovou se nespojí
    const group = [1, 1, 0, 0];
    expect(joinTracks([[0, 0, 10, 0], [10, 0, 20, 0], [20, 0, 30, 0], [5, 3, 25, 3]], group)).toEqual([[0, 0, 10, 0, 20, 0], [20, 0, 30, 0], [5, 3, 25, 3]]);
    expect(group).toEqual([1, 0, 0]);
    // dvě větve mezi týmiž výhybkami se nesmí spojit do uzavřené smyčky
    for (const p of joinTracks([[0, 0, 10, 0], [10, 0, 5, 5], [5, 5, 0, 0]])) expect([p[0], p[1]]).not.toEqual([p[p.length - 2], p[p.length - 1]]);
    expect(joinTracks([[0, 0, 10, 0], [10, 0, 20, 0], [10, 0, 20, 5]])).toHaveLength(3);
    expect(joinTracks([[0, 0, 10, 0], [5, 5, 10, 0], [0, 9, 10, 0, 20, 9]])).toHaveLength(3);
  });

  it('nástupiště nezasahuje do průjezdu žádné koleje a hrana leží u vozu', () => {
    for (const p of yard.platforms) for (const { l, r } of platformSections(p, yard.height, ground).slice(1, -1)) {
      const edges = [p.wall === 'l' ? null : l, r].filter((q) => !!q).map((q) => railDistance(q[0], q[1]));
      for (const d of edges) { expect(d, p.ref).toBeGreaterThan(1.55); expect(d, p.ref).toBeLessThan(2.2); }
    }
  });

  it('vlaky jedou po kolejích a žádný neprojíždí nástupištěm', () => {
    const rings = yard.platforms.flatMap((p) => p.rows.slice(1).map((b, i) => { const a = p.rows[i]; return [a[0], a[1], a[2], a[3], b[2], b[3], b[0], b[1]]; }));
    let checked = 0;
    for (const { r, p } of trains) {
      const track = new Polyline(p);
      for (let s = 0; s < track.length; s += 4) {
        const [x, z] = track.sample(s);
        if (!inRailYard(x, z) || z < 170) continue; // mosty nejsou v dlaždicích
        checked++;
        expect(railDistance(x, z), r.short).toBeLessThan(0.25);
        expect(rings.some((q) => pointInRing(x, z, q)), r.short).toBe(false);
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it('vlak stojí u nástupiště', () => {
    for (const { r, v, p } of trains) {
      const stop = v.stops.find((s) => s.name === yard.name);
      if (!stop) continue;
      const track = new Polyline(p), [x, z, h] = track.sample(track.project(stop.x, stop.z).s), floor = platformFloor(ground);
      const side = [-1, 1].filter((k) => floor(x + Math.cos(h) * 2.4 * k, z - Math.sin(h) * 2.4 * k) > ground(x, z) + 0.5);
      expect(side.length, `${r.short}/${v.dir}`).toBeGreaterThan(0);
    }
  });

  it('na vlak se čeká jen na skutečném nástupišti, svah u trati jím není', () => {
    const lines = trains.map(({ r, v, p }) => { const track = new Polyline(p); return { route: r, variant: v, track, stopS: stopsAlong(track, v.stops) }; });
    const { list } = buildPlatforms(lines as unknown as Parameters<typeof buildPlatforms>[0], platformFloor(ground));
    expect(list.length).toBeGreaterThan(5);
    for (const p of list) { expect(p.yard).toBeDefined(); expect(railPlatformAt(p.x + p.nx * 4, p.z + p.nz * 4)).toBe(p.yard); }
  });
  it('povrch, po kterém se chodí, je stejný jako kreslený', () => {
    const floor = platformFloor(ground), pos: number[][] = [];
    const g = { idx: [] as number[], v: (x: number, y: number, z: number) => pos.push([x, y, z]) - 1 };
    const c: [number, number, number] = [1, 1, 1], look: PlatformLook = { paving: c, slab: c, line: c, wall: c, pavingCode: 0, plainCode: 0 };
    addRailPlatforms([g], () => 0, { minX: -1e4, minZ: -1e4, maxX: 1e4, maxZ: 1e4 }, ground, look);
    let tops = 0;
    for (let i = 0; i < g.idx.length; i += 3) {
      const [a, b, d] = [0, 1, 2].map((k) => pos[g.idx[i + k]]);
      // líc nahoru, stěny svisle
      const up = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
      if (Math.abs(up) < 0.05) continue;
      expect(up).toBeGreaterThan(0);
      const x = (a[0] + b[0] + d[0]) / 3, z = (a[2] + b[2] + d[2]) / 3;
      expect(Math.abs(floor(x, z) - (a[1] + b[1] + d[1]) / 3)).toBeLessThan(0.03);
      tops++;
    }
    expect(tops).toBeGreaterThan(500);
    expect(g.idx.length / 3).toBeLessThan(6500);
  });

  it('prohlubně pod halou se vyrovnají, okolí zůstává', () => {
    expect(raised).toBeGreaterThan(20);
    for (const p of yard.platforms) for (const { l, r, y, ramp } of platformSections(p, yard.height, ground)) if (!ramp)
      for (const q of [l, r]) { expect(y - ground(...q)).toBeGreaterThan(0.35); expect(y - ground(...q)).toBeLessThan(0.9); }
  });

  it('linka mimo nádraží se nemění a tunely se posunou s délkou trasy', () => {
    const p = [0, 0, 10, 0];
    expect(yardTrack('nic', 0, p, [[1, 2]])).toEqual({ p, tunnels: [[1, 2]] });
    const south = trains.find(({ r, v }) => r.short === 'S9' && v.dir === 1)!, raw = south.v.tunnels!;
    expect(south.tunnels).toHaveLength(raw.length);
    expect(south.tunnels![0][0] - raw[0][0]).toBeCloseTo(11.6, 0);
  });
});
