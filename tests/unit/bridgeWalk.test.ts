import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walk, walker } from '../lib/bridgeWalk';
import { worldNear } from '../lib/worldNear';

// OSM, dlaždice, vzdálenosti po cestě v metrech a směr původní sondy.
const cases = [
  ['Barrandov', 1256320418, -3, 10, 4.5, 102.5, 1],
  ['Hlávkův most', 1342128681, 2, -3, 0, Infinity, -1],
  ['Mánesův most', 195740885, -2, -1, 0, Infinity, -1],
  ['Trojský most', 262281984, 2, -6, 0, 10, 1],
  ['Štvanická lávka', 1109599005, 3, -3, 0, Infinity, -1],
  ['cesta u x = 1164', 480943687, 2, -1, 0, 11.5, -1],
  ['cesta u x = 1168', 514804459, 2, -1, 6.5, 45.5, -1],
] as const;
const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);

it.each(cases)('%s – chodec projde bez skoku a uváznutí (%i)', (_, id, tx, tz, lo, end, dir) => {
  const tile = decodeTile(read('world/' + tileFile(tx, tz)));
  const road = tile.roads.find(r => r.id === id)!;
  const line = new Polyline(Array.from(road.p)), hi = Math.min(end, line.length);
  const local = worldNear(base, { minX: tx * 500, minZ: tz * 500, maxX: (tx + 1) * 500, maxZ: (tz + 1) * 500 });
  const collision = new Collision(terrain, new Bridges(local, terrain));
  collision.addTile(`${tx},${tz}`, [], tile.roads);
  const result = walk(walker(collision), { id, line, bridge: !!road.bridge, lo, hi }, dir);
  expect(result.steps).toBeGreaterThan(0);
  expect(result.events).toEqual([]);
});
