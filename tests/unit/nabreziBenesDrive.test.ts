// Auto pod Čechovým mostem se nesmí přichytit k mostovce a na nábřeží E. Beneše jet po terénu pod vozovkou.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { prepareRoads } from '../../src/roads/roadsPrep';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { levelStreetGround } from '../../src/world/streetLevels';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { worldNear } from '../lib/worldNear';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { levelsFile } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const world = decodeBase(read('world/base.bin'));
const grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, world);
levelStreetGround(grid);
const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
const bridges = new Bridges(worldNear(world, { minX: -450, minZ: -900, maxX: 280, maxZ: -620 }, 250), terrain);
const collision = new Collision(terrain, bridges);
const levels = levelsFile('public/data/roads.bin');
const roadsBuf = read('roads.bin');
const prep = prepareRoads({ buf: roadsBuf.buffer.slice(roadsBuf.byteOffset, roadsBuf.byteOffset + roadsBuf.byteLength), levels: existsSync(levels) ? JSON.parse(readFileSync(levels, 'utf8')) : undefined });
const graph = new RoadGraph(prep.d);
const index = new RoadIndex(prep.d);
const loadTile = (tx: number, tz: number) => {
  const file = `public/data/world/${tileFile(tx, tz)}`;
  return existsSync(file) ? decodeTile(readFileSync(file)) : null;
};
for (let tx = -1; tx <= 1; tx++) for (let tz = -2; tz <= -1; tz++) {
  const tile = loadTile(tx, tz);
  if (!tile) continue;
  const edge = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j ? loadTile(tx + i, tz + j)?.rails ?? [] : [])));
  const cech = tx === -1 && (tz === -1 || tz === -2) ? (x: number, z: number) => bridges.cech?.deckAt(x, z) ?? null : undefined;
  const geo = index.build(tile, grid, cech, edge);
  collision.setRaisedRoads(`${tx},${tz}`, raisedOf(geo), { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 });
  collision.setBanks(`${tx},${tz}`, banksOf(geo));
}

function drive(points: number[], y0: number, offset = 0) {
  let y = y0, worst = 0;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const ax = points[i], az = points[i + 1], bx = points[i + 2], bz = points[i + 3];
    const len = Math.hypot(bx - ax, bz - az) || 1, n = Math.max(1, Math.ceil(len / 0.5));
    const nx = -(bz - az) / len, nz = (bx - ax) / len;
    for (let s = i ? 1 : 0; s <= n; s++) {
      const x = ax + (bx - ax) * s / n + nx * offset, z = az + (bz - az) * s / n + nz * offset;
      const g = collision.groundAt(x, z, y), street = collision.streetAt(x, z).y;
      worst = Math.max(worst, street - g.y);
      if (g.y - y <= 1) y = g.y;
    }
  }
  return { y, worst };
}

describe('nábřeží Edvarda Beneše', () => {
  it('z podjezdu Čechova mostu přichytí spodní vozovku a nesjede pod nábřeží', () => {
    const low = graph.nearest(-336, -708, 'car', 30, undefined, undefined, 7.2)!;
    const high = graph.nearest(-336, -708, 'car', 30, undefined, undefined, 11.4)!;
    expect(prep.d.ways.id[prep.d.edges.way[low.edge]]).toBe(52953337);
    expect(prep.d.edges.flags[high.edge] & 128).toBeTruthy();
    const route = graph.routeXZ(-336, -708, 215, -853, 'car', 400, undefined, undefined, 7.2)!;
    const ways = route.steps.map((s) => prep.d.ways.id[prep.d.edges.way[s.edge]]);
    expect(ways).toContain(52953337);
    expect(ways).toContain(1215035747);
    expect(ways).not.toContain(904197388);
    const run = drive(route.points, 7.2);
    expect(run.worst).toBeLessThan(0.35);
    expect(collision.groundAt(119, -807.1, 6.4).y).toBeGreaterThan(6.2);
    expect(collision.topAt(90, -806) - terrain.heightAt(90, -806)).toBeGreaterThan(1.5);
  });

  it('po nábřeží projede v celé šířce oběma směry', () => {
    const east = graph.routeXZ(-124, -765, 215, -853, 'car', 40, undefined, undefined, 7.3)!;
    const west = graph.routeXZ(148, -818, 28.4, -799.2, 'car', 40, undefined, undefined, 6.3)!;
    expect(drive(east.points, 7.3).worst).toBeLessThan(0.35);
    expect(drive(west.points, collision.streetAt(148, -818).y).worst).toBeLessThan(0.35);
    const across = (points: number[], label: string) => {
      let checked = 0;
      for (let i = 0; i + 3 < points.length; i += 2) {
        const ax = points[i], az = points[i + 1], bx = points[i + 2], bz = points[i + 3];
        const len = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / len, nz = (bx - ax) / len;
        const x = (ax + bx) / 2, z = (az + bz) / 2, mid = collision.streetAt(x, z).y;
        if (mid < 5.5) continue;
        for (const offset of [-2.2, -1.1, 1.1, 2.2]) {
          const px = x + nx * offset, pz = z + nz * offset, top = collision.topAt(px, pz);
          if (Math.abs(top - mid) > 0.35) continue;
          expect(collision.groundAt(px, pz, mid).y, `${label} ${px.toFixed(1)},${pz.toFixed(1)}`).toBeGreaterThan(mid - 0.2);
          checked++;
        }
      }
      expect(checked, label).toBeGreaterThan(8);
    };
    across(east.points, 'východ');
    across(west.points, 'západ');
  });

  it('nízký most a nájezd Čechova mostu zůstanou na své cestě i s výškou', () => {
    for (const [way, y] of [[24732368, 7.44], [141514472, 7.3], [172382121, 7.3]] as const) {
      let sample: { x: number; z: number } | null = null;
      for (let e = 0; e < prep.d.edges.len.length && !sample; e++) if (prep.d.ways.id[prep.d.edges.way[e]] === way) {
        sample = graph.pointAt(e, prep.d.edges.len[e] / 2);
      }
      expect(sample, String(way)).toBeTruthy();
      const plain = graph.nearest(sample!.x, sample!.z, 'car', 30)!;
      const lifted = graph.nearest(sample!.x, sample!.z, 'car', 30, undefined, undefined, y)!;
      expect(prep.d.ways.id[prep.d.edges.way[plain.edge]], String(way)).toBe(way);
      expect(prep.d.ways.id[prep.d.edges.way[lifted.edge]], String(way)).toBe(way);
    }
  });
});
