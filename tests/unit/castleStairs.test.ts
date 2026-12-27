import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { buildRoadTile, terrainSurface } from '../../src/roads/roadGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { buildTileQuadrants } from '../../src/world/buildingGeometry';
import { rowAngle, vineGeometry, vineyardRows } from '../../src/world/vineyards';
import { Collision } from '../../src/world/Collision';
import { buildCastleStairs, CASTLE_STAIR_WAY, castlePath as path } from '../../src/world/castleStairs';

const data = (name: string) => readFileSync('public/data/' + name);
const terrain = decodeTerrain(data('terrain.bin'));
const height = (x: number, z: number) => sampleHeight(terrain, x, z);
const profile = buildCastleStairs(height);
const tiles = [[-2, -2], [-3, -2], [-3, -1]].map(([tx, tz]) => {
  const tile = decodeTile(data('world/t_' + tx + '_' + tz + '.bin'));
  const r = tile.roads.find(r => r.id === CASTLE_STAIR_WAY && r.t === 'steps')!;
  return { tx, tz, r, range: path.tileSpan(r.p)! };
});

it('Staré zámecké schody mají 121 stupňů a podesty nad terénem po celé šířce', () => {
  expect(profile.surfaces.filter(s => s.kind === 'tread')).toHaveLength(121);
  let min = Infinity;
  for (const [i, span] of profile.surfaces.entries()) {
    if (span.kind !== 'approach') expect(span.low).toBe(span.high);
    if (span.kind === 'tread') {
      const rise = span.low - profile.surfaces[i - 1].high;
      expect(rise).toBeGreaterThan(.06);
      expect(rise).toBeLessThan(.2);
    }
    for (let s = span.start; s < span.end; s += .06) for (const f of [-1, -.5, 0, .5, 1]) {
      const [x, z] = path.point(s, f * path.halfWidth(s));
      min = Math.min(min, path.floorAt(profile, x, z)! - terrainSurface(terrain, x, z));
    }
  }
  expect(min).toBeGreaterThan(.01);
});

it('hráč i chodci přecházejí mezi všemi třemi díly a po odebrání dílu zmizí i jeho kolize', () => {
  const collision = new Collision({ bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt: height,
    water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
  tiles.forEach(({r}, i) => collision.addTile(String(i), [], [r]));
  for (let s = .1; s < path.length; s += .2) {
    const [x, z] = path.point(s);
    const y = path.floorAt(profile, x, z)!;
    expect(collision.groundAt(x, z).y).toBeCloseTo(y, 5);
    expect(collision.feetAt(x, z, height(x, z)+.5)).toBeCloseTo(y, 5);
  }
  collision.removeTile('1');
  expect(collision.groundAt(...path.point(120)).y).toBeCloseTo(height(...path.point(120)), 5);
});

it('zůstává v původních dávkách cesty a pod 6000 přidanými trojúhelníky', () => {
  let extra = 0;
  for (const {tx, tz, r} of tiles) {
    const input = {
      rect: { minX: tx*500, maxX: (tx+1)*500, minZ: tz*500, maxZ: (tz+1)*500 },
      roads: [r], rails: [], way: () => undefined, junctions: new Map(), crossings: [], stops: [],
      height: (x: number, z: number) => terrainSurface(terrain, x, z), grid: terrain, platforms: [],
    };
    const count = (meshes: ReturnType<typeof buildRoadTile>) => meshes.map(g => (g?.index.length ?? 0) / 3);
    const before = count(buildRoadTile({ ...input, roads: [{ ...r, id: -1 }] }));
    const after = count(buildRoadTile(input));
    expect(after.map(Boolean)).toEqual(before.map(Boolean));
    extra += after.reduce((sum, n, i) => sum + n - before[i], 0);
  }
  expect(extra).toBeGreaterThan(0);
  expect(extra).toBeLessThanOrEqual(6000);
});

it('pěší navigace vede po schodech oběma směry', () => {
  const graph = new RoadGraph(readRoads());
  const a = path.point(1), b = path.point(path.length - 1);
  for (const [from, to] of [[a, b], [b, a]]) {
    const route = graph.routeXZ(...from, ...to, 'foot', 2);
    expect(route?.length).toBeCloseTo(path.length - 2, 0);
  }
});

it('střecha pod schody ani svatováclavská réva nezasahují do zdí', () => {
  const rec = decodeTile(data('world/t_-2_-1.bin')).buildings.find(b => b.id === 31931083)!;
  const levels = Array.from({ length: rec.p.length/2 }, (_,i) => height(rec.p[2*i], rec.p[2*i+1]));
  const house = buildTileQuadrants([{ rec, base: Math.min(...levels), top: Math.max(...levels) + rec.h }], () => false, -750, -250).find(Boolean)!;
  const ring = decodeTile(data('world/t_-3_-1.bin')).areas.find(a => a.id === 164859126)!.p;
  const vines = vineGeometry(vineyardRows(ring, rowAngle(ring, height)), height);
  for (const p of [house.position, vines.getAttribute('position').array]) {
    expect(p.length).toBeGreaterThan(0);
    for (let i=0; i<p.length; i+=3) {
      expect(path.locate(p[i], p[i+2], .395), [p[i], p[i+2]].join(', ')).toBeUndefined();
    }
  }
  vines.dispose();
});
