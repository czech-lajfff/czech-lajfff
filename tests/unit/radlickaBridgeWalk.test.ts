import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walker } from '../lib/bridgeWalk';

const read = (file: string) => readFileSync('public/data/' + file);
const footway = 135179754, road = 31734220;
let collision: Collision;
let line: Polyline;

beforeAll(() => {
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  collision = new Collision(terrain, new Bridges(base, terrain));
  const { roads } = decodeTile(read('world/t_-7_7.bin'));
  collision.addTile('-7,7', [], roads);
  line = new Polyline(Array.from(roads.find(r => r.id === footway)!.p));
}, 30_000);

it('Radlická u souběhu zachová desku u nohou i průjezd po vozovce', () => {
  const x = -3495.61, z = 3579.63;
  const { bridges } = collision;
  const lower = bridges.deckAt(x, z, undefined, footway)!;
  const upper = bridges.deckAt(x, z, undefined, road)!;
  expect(upper - lower).toBeGreaterThan(1.2);
  expect(bridges.deckAt(x, z, undefined, undefined, lower)).toBeCloseTo(lower);
  expect(bridges.deckAt(x, z, undefined, undefined, upper)).toBeCloseTo(upper);
  expect(bridges.deckAt(x, z)).toBeCloseTo(upper);
  const before = [-3496.61, 3580.27] as const;
  expect(bridges.deckAt(...before, undefined, road)).toBeNull();
  expect(bridges.deckAt(...before, undefined, undefined, lower)).toBe(bridges.deckAt(...before));
});

it.each([-1, 1])('Radlická projde překryvem po pěší desce ve směru %i', dir => {
  const east = 28, west = 46; // Zahrnuje obě uváznutí (31 a 35 m) i původní propad (42 m).
  const start = dir === 1 ? east : west, end = dir === 1 ? west : east;
  const [x0, z0, yaw] = line.sample(start);
  const height = collision.bridges.deckAt(x0, z0, undefined, footway)!;
  const player = walker(collision);
  player.spawn(x0, z0, yaw + (dir === -1 ? Math.PI : 0), height);
  for (let frame = 0; frame < 180; frame++) {
    const { x, y, z } = player.pos;
    const { s, d } = line.project(x, z);
    expect(d).toBeLessThan(.2);
    expect(y).toBeCloseTo(collision.bridges.deckAt(x, z, undefined, footway)!, 1);
    expect(player.onGround).toBe(true);
    if ((s - end) * dir >= -.1) {
      expect(Math.abs(s - end)).toBeLessThan(.35);
      return;
    }
    const [tx, tz] = line.sample(s + dir * .5);
    player.update(.05, Math.atan2(tx - x, tz - z));
  }
  throw new Error('Chodec nedošel na konec překryvu.');
});
