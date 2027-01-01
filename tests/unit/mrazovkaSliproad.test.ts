// Sjezd 51209632 do Mrázovky: auto z mostu vjede do rozšířeného ústí a zářez pod ním nemá díru.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { decodeBase, decodeTerrain, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { fitRingTunnels, fitRingUnderpass, inRampArea, rampFloorAt, RING_PORTALS } from '../../src/roads/ringPortals';
import { applyPortalCoverProfiles, Bore, portalFloorAt } from '../../src/roads/tunnels';
import { portalCuts, tunnelMesh } from '../../src/roads/tunnelMesh';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';

const world = decodeBase(readFileSync('public/data/world/base.bin'));
const data = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
fitRingUnderpass(data);
const terrain = new Terrain(data, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
const height = (x: number, z: number) => terrain.heightAt(x, z);
const graph = new RoadGraph(readRoads());
fitRingTunnels(graph);
const tubes = [...new Set(RING_PORTALS.map((p) => p.tube))];
const insets = applyPortalCoverProfiles(graph.d, tubes.map((id) => new Bore(id, graph)), height, graph);
const bores = tubes.map((id) => { const b = new Bore(id, graph); b.portalInsets = insets.get(id)!; return b; });
const main = bores.find((b) => b.id === 792303863)!;
const bridges = new Bridges(world, terrain), cut = portalFloorAt(bores);
const ground = (x: number, z: number) => bridges.deckAt(x, z) ?? cut(x, z) ?? (inRampArea(x, z) ? rampFloorAt(x, z, height(x, z)) : undefined) ?? height(x, z);

/** konec sjezdu podle grafu, vlastní tunel OSM 792303864 a dál osa trouby */
const way = [[-1672, 1797.9], [-1668.8, 1802.8], [-1666.9, 1808.4], [-1667, 1817], [-1668.7, 1850], [-1671.7, 1864]];
function at(distance: number, right: number): [number, number] {
  for (let i = 1; ; i++) {
    const [ax, az] = way[i - 1], [bx, bz] = way[i], length = Math.hypot(bx - ax, bz - az);
    if (distance > length && i < way.length - 1) { distance -= length; continue; }
    const ux = (bx - ax) / length, uz = (bz - az) / length;
    return [ax + ux * distance - uz * right, az + uz * distance + ux * right];
  }
}

describe('sjezd do Mrázovky', () => {
  it.each([1, 1.2, 1.42])('auto o poloměru %d m vjede v šířce ±3 m bez odrazu a schodu', (radius) => {
    for (let right = -3; right <= 3; right++) {
      // od posledních metrů mostu před ústím (z ≈ 1808) po konec rozšíření a dál
      let bore: Bore | undefined, [x, z] = at(12, right), y = ground(x, z);
      for (let s = 12.25; s < 60; s += 0.25) {
        [x, z] = at(s, right);
        bore ??= bores.find((b) => b.enters({ x: at(s - 0.25, right)[0], y, z: at(s - 0.25, right)[1] }, x, z, radius));
        const contact = bore?.contact(x, z, radius);
        expect(contact?.hit ?? false, `stranou ${right}, s ${s}`).toBe(false);
        const next = contact?.y ?? ground(x, z);
        expect(Math.abs(next - y), `stranou ${right}, s ${s}`).toBeLessThan(0.1);
        y = next;
      }
      expect(bore, `stranou ${right}`).toBe(main);
    }
  });

  it('pod rozšířeným výřezem terénu je všude vozovka', () => {
    const geometry = tunnelMesh(main, height).geometry;
    const p = geometry.getAttribute('position'), index = geometry.getIndex()!;
    const covered = (x: number, z: number, floor: number) => {
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k));
        const d = (p.getZ(b) - p.getZ(c)) * (p.getX(a) - p.getX(c)) + (p.getX(c) - p.getX(b)) * (p.getZ(a) - p.getZ(c));
        if (Math.abs(d) < 1e-9) continue;
        const u = ((p.getZ(b) - p.getZ(c)) * (x - p.getX(c)) + (p.getX(c) - p.getX(b)) * (z - p.getZ(c))) / d;
        const v = ((p.getZ(c) - p.getZ(a)) * (x - p.getX(c)) + (p.getX(a) - p.getX(c)) * (z - p.getZ(c))) / d;
        if (u < -1e-4 || v < -1e-4 || u + v > 1 + 1e-4) continue;
        const y = u * p.getY(a) + v * p.getY(b) + (1 - u - v) * p.getY(c);
        if (Math.abs(y - floor) < 0.2) return true;
      }
      return false;
    };
    const widened = portalCuts(main, height).filter((c) => c[11] < -main.halfWidth + 1);
    expect(widened.length).toBeGreaterThan(1);
    for (const [ax, az, bx, bz, radius, , , ya, yb, , , shift] of widened) {
      const length = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / length, uz = (bz - az) / length;
      for (let t = 0.1; t < length; t += 0.4) for (let side = -radius + 0.05; side < radius; side += 0.3) {
        const x = ax + ux * t + uz * (shift + side), z = az + uz * t - ux * (shift + side);
        expect(covered(x, z, ya + (yb - ya) * t / length), `${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(true);
      }
    }
    geometry.dispose();
  });

  it('ostatní trouby rozšíření nemají', () => {
    for (const bore of bores) expect(bore.flares.map(Boolean)).toEqual(bore === main ? [true, false] : [false, false]);
  });
});
