// Ústí Strahovského tunelu a Mrázovky: jízda zvenku musí skončit uvnitř trouby, ne jen v zářezu.
import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { prepareRoads } from '../../src/roads/roadsPrep';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { fitRingTunnels, fitRingUnderpass, RING_PORTALS } from '../../src/roads/ringPortals';
import { applyPortalCoverProfiles, Bore, portalFloorAt } from '../../src/roads/tunnels';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { levelStreetGround } from '../../src/world/streetLevels';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { levelsFile } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const world = decodeBase(read('world/base.bin'));
const grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, world);
fitRingUnderpass(grid);
levelStreetGround(grid);
const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
const collision = new Collision(terrain, new Bridges(world, terrain));
const levels = levelsFile('public/data/roads.bin');
const roadsBuf = read('roads.bin');
const prep = prepareRoads({ buf: roadsBuf.buffer.slice(roadsBuf.byteOffset, roadsBuf.byteOffset + roadsBuf.byteLength), levels: existsSync(levels) ? JSON.parse(readFileSync(levels, 'utf8')) : undefined });
const graph = new RoadGraph(prep.d);
fitRingTunnels(graph);
const tubes = [...new Set(RING_PORTALS.map((p) => p.tube))];
const height = (x: number, z: number) => terrain.heightAt(x, z);
const insets = applyPortalCoverProfiles(prep.d, tubes.map((id) => new Bore(id, graph)), height, graph);
const bores = tubes.map((id) => { const b = new Bore(id, graph); b.portalInsets = insets.get(id) ?? [0, 0]; return b; });
collision.portalFloor = portalFloorAt(bores);

function drive(x: number, z: number, dx: number, dz: number, y0: number, distance: number) {
  let y = y0, bore: Bore | undefined, worst = 0, inside = false;
  const len = Math.hypot(dx, dz); dx /= len; dz /= len;
  for (let s = 0.5; s <= distance; s += 0.5) {
    const px = x + dx * (s - 0.5), pz = z + dz * (s - 0.5), nx = x + dx * s, nz = z + dz * s;
    if (!bore) bore = bores.find((b) => b.enters({ x: px, z: pz, y }, nx, nz, 1.1));
    const contact = bore?.contact(nx, nz, 1.1);
    if (!contact) bore = undefined;
    const gy = contact && !contact.hit ? contact.y : collision.groundAt(nx, nz, y).y;
    worst = Math.max(worst, gy - y);
    y = gy;
    inside = !!contact && !contact.hit && !bore!.open(contact);
  }
  return { y, worst, bore: bore?.id, inside };
}

it('zvenku projede ústí Strahova i Mrázovky oběma směry až do trouby', () => {
  // Napodobuje výběr trouby a výšky z Vehicles.ts (enters, contact, jinak groundAt), ale přes Vehicles nejede.
  for (const p of RING_PORTALS) {
    const len = Math.hypot(p.dx, p.dz), dx = p.dx / len, dz = p.dz / len;
    const x = p.x - dx * (p.lead + 8), z = p.z - dz * (p.lead + 8);
    const inset = bores.find((b) => b.id === p.tube)!.portalInsets[p.end];
    const run = drive(x, z, dx, dz, collision.groundAt(x, z, p.from).y, inset + 16);
    expect(run.worst, `${p.tube}/${p.end}`).toBeLessThan(1);
    expect(run.bore, `${p.tube}/${p.end}`).toBe(p.tube);
    expect(run.inside, `${p.tube}/${p.end}`).toBe(true);
    expect(Math.abs(run.y - p.y), `${p.tube}/${p.end}`).toBeLessThan(2.5);
  }
});
