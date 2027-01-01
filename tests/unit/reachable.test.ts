import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walker } from '../lib/bridgeWalk';
import { reachable } from '../lib/reachable';
import { worldNear } from '../lib/worldNear';

const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
// Staroměstské náměstí bez budov: volná rovná plocha
const collision = new Collision(terrain, new Bridges(worldNear(base, { minX: -100, minZ: -100, maxX: 100, maxZ: 100 }), terrain));
const at = (x: number, z: number) => ({ x, z, y: collision.groundAt(x, z).y });

it.each([0, 1, 2, 3, 4, 5, 6, 7])('po volné ploše dojde o 1,5 m i 8 m (směr %i)', (i) => {
  for (const d of [1.5, 8]) {
    const a = i * Math.PI / 4 + 0.2, goal = at(Math.cos(a) * d, Math.sin(a) * d);
    expect(reachable(walker(collision), goal, [at(0, 0)])).toBe(true);
  }
});

it('za uzavřenou ohradu nedojde', () => {
  const x = 4, z = 0, top = at(x, z).y + 3;
  const wall = (ax: number, az: number, bx: number, bz: number) => ({ ax, az, bx, bz, base: -100, top, topB: top, id: 0 });
  collision.addSegs('test:ohrada', [wall(3, -1, 5, -1), wall(5, -1, 5, 1), wall(5, 1, 3, 1), wall(3, 1, 3, -1)]);
  expect(reachable(walker(collision), at(x, z), [at(0, 0)])).toBe(false);
  collision.addSegs('test:ohrada', []);
});
