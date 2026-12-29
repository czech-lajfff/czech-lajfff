import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { terrainSurface } from '../../src/roads/roadGeometry';
import { createWater } from '../../src/world/Environment';
import { walledShore } from '../../src/world/embankment';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

it('hladina na západě Střeleckého ostrova sahá ke kreslenému břehu i po načtení schodů', () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const base = decodeBase(read('world/base.bin')), terrain = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(terrain, base);
  const river = new RiverMask(base.water, readRiver(), base.bbox);
  const floorAt = (x: number, z: number) => sampleHeight(terrain, x, z);
  const drawnHeightAt = (x: number, z: number) => terrainSurface(terrain, x, z);
  const water = createWater(base.water, () => 0, river, { floorAt, drawnHeightAt, walledAt: walledShore, deckAt: () => null });
  const tile = decodeTile(read('world/t_-2_1.bin'));
  water.trimShore({ minX: -1000, minZ: 500, maxX: -500, maxZ: 1000 }, tile.roads, tile.buildings);
  const pool = river.pool(-845, 537);
  expect(pool).toBeGreaterThan(0);
  expect(drawnHeightAt(-840, 540)).toBeLessThan(river.levels[pool]);
  for (const [x, z] of [[-835, 537], [-834.5, 537], [-835.5, 537.25]]) {
    expect(drawnHeightAt(x, z)).toBeLessThan(river.levels[pool]);
    expect(floorAt(x, z)).toBeGreaterThan(river.levels[pool]);
    expect(river.shoreAt!(x, z)).toBe(pool);
  }
  expect(river.shoreAt!(-833.7, 542.3)).toBe(0);
});
