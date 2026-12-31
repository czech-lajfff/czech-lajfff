import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildRoadTile, terrainSurface } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround, streetHeights } from '../../src/world/streetLevels';

const data = (n: string) => readFileSync('public/data/' + n);

it('zídka na severu Čechova mostu začíná až za přístřeškem zastávky a neprochází jím', () => {
  const terrain = decodeTerrain(data('terrain.bin'));
  fitStartTerrain(terrain, decodeBase(data('world/base.bin')));
  levelStreetGround(terrain);
  const b = data('roads.bin'), index = RoadIndex.decode(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  const rect = { minX: -500, maxX: 0, minZ: -1000, maxZ: -500 }, tile = decodeTile(data('world/t_-1_-2.bin')), banks: number[] = [];
  const meshes = buildRoadTile({ rect, roads: tile.roads, rails: tile.rails, way: (id: number) => index.way(id), junctions: new Map(), crossings: [], stops: [],
    height: (x: number, z: number) => terrainSurface(terrain, x, z), grid: terrain, street: streetHeights(terrain, rect)!, banks, platforms: [] } as never);
  // přístřešek 4,2 × 1,7 m z dlaždice (furn) sahá na východ po x ≈ −325,9
  const shelter = tile.furn!;
  const at = Array.from({ length: shelter.length / 4 }, (_, i) => shelter.slice(4 * i, 4 * i + 4)).find((f) => Math.hypot(f[0] + 328.1, f[1] + 731.4) < 0.5)!;
  expect(at[2]).toBe(8);
  const near: number[] = [];
  for (let i = 0; i < banks.length; i += 7) {
    const [ax, az, bx] = banks.slice(i, i + 3);
    if (az > -735 && az < -726 && ax > -335 && ax < -320) near.push(Math.min(ax, bx));
  }
  expect(near.length).toBeGreaterThan(0);
  expect(Math.min(...near)).toBeGreaterThan(at[0] + 2.1);
  // dlážděný okraj má na volném konci u přístřešku uzavřený průřez: svislý trojúhelník napříč okrajem
  const closed = meshes.some((g) => {
    if (!g) return false;
    for (let k = 0; k < g.index.length; k += 3) {
      const v = [0, 1, 2].map((j) => Array.from(g.position.subarray(g.index[k + j] * 3, g.index[k + j] * 3 + 3)));
      // vrcholy leží v rovině čela: úsečka od líce (-326,263; -730,510) napříč šířkou koruny
      const d = [-326.263, -730.51], n = [-0.53, -0.848];
      if (v.every(([x, , z]) => Math.abs((x - d[0]) * n[1] - (z - d[1]) * n[0]) < 0.01 && Math.hypot(x - d[0], z - d[1]) < 1.15) &&
          Math.max(...v.map((p) => p[1])) - Math.min(...v.map((p) => p[1])) > 0.2) return true;
    }
    return false;
  });
  expect(closed).toBe(true);
});
