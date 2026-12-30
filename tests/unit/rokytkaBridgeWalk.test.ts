import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { createWater } from '../../src/world/Environment';
import { walledShore } from '../../src/world/embankment';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walk, walker } from '../lib/bridgeWalk';

const read = (file: string) => readFileSync('public/data/' + file);
const footway = 1203900446;
let collision: Collision;
let terrain: Terrain;
let line: Polyline;

beforeAll(() => {
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  collision = new Collision(terrain, new Bridges(base, terrain));
  const { roads } = decodeTile(read('world/t_6_-5.bin'));
  collision.addTile('6,-5', [], roads);
  line = new Polyline([...roads.find(r => r.id === footway)!.p, ...roads.find(r => r.id === 1203900447)!.p.slice(2)]);
}, 30_000);

it.each([-1, 1])('Spojka k Rokytce bez propadu ve směru %i', dir => {
  const drops: number[] = [];
  const player = walker(collision);
  const result = walk(player, { id: footway, bridge: false, line, lo: 0, hi: line.length }, dir, f => drops.push(f.drop));
  expect(drops).toEqual([]);
  expect(result.events).toEqual([]);
  expect(Math.abs(line.project(player.pos.x, player.pos.z).s - (dir === 1 ? line.length : 0))).toBeLessThan(.12);
});

it.each([-1, 1])('Libeňské schody přes spodní podestu na suchý břeh ve směru %i', dir => {
  const [ax, az] = line.sample(0);
  const [bx, bz] = line.sample(3.130495);
  const [cx, cz] = line.sample(line.length);
  const points = [[ax, az], [bx, bz], [cx, cz], [cx + .31, cz + .55], [3204.1, cz + .55], [3202.6, cz + .55]];
  if (dir < 0) points.reverse();
  const player = walker(collision);
  const [[sx, sz], ...destinations] = points;
  player.spawn(sx, sz, 0, collision.streetAt(sx, sz).y);
  for (const [tx, tz] of destinations) {
    for (let frame = 0; frame < 150 && Math.hypot(tx - player.pos.x, tz - player.pos.z) > .16; frame++) {
      const prev = player.pos.y;
      player.update(.05, Math.atan2(tx - player.pos.x, tz - player.pos.z));
      expect(Math.abs(player.pos.y - prev)).toBeLessThan(.35);
      expect(player.swimming).toBe(false);
    }
    expect(Math.hypot(tx - player.pos.x, tz - player.pos.z)).toBeLessThanOrEqual(.16);
    expect(player.onGround).toBe(true);
  }
  for (const x of [3207.6, 3204.1, 3202.6]) {
    const ground = collision.groundAt(x, cz, -3.4);
    expect(ground.water).toBe(false);
    const pool = terrain.water.poolNear(x, cz, 12);
    expect(ground.y).toBeGreaterThan(terrain.water.levelAt(x, cz, pool) + .3);
  }
});

it('Libeňská spojka má v boku cyklomostu otvor a vedle něj madlo', () => {
  const { bridges } = collision;
  const [x, z] = line.sample(1.05);
  const closeToRail = (a: number, b: number) => bridges.parapets.some(rail =>
    new Polyline([rail.ax, rail.az, rail.bx, rail.bz]).project(a, b).d < .22);
  expect(closeToRail(x, z)).toBe(false);
  expect(closeToRail(x - 1.65, z + .44)).toBe(true);
  expect(closeToRail(x + 1.65, z - .44)).toBe(true);
});

it('pod deskou libeňských schodů zůstane hladina až u břehu', () => {
  const { water } = terrain, { bridges } = collision;
  const base = decodeBase(read('world/base.bin'));
  const { roads, rails, buildings } = decodeTile(read('world/t_6_-5.bin'));
  const sceneWater = createWater(base.water, () => 0, water, {
    floorAt: (x, z) => terrain.charlesShoreFloorAt(x, z),
    drawnHeightAt: (x, z) => terrain.drawnHeightAt(x, z),
    shoreSurfaceAt: (x, z) => terrain.shoreSurfaceAt(x, z),
    walledAt: walledShore,
    deckAt: (x, z) => bridges.deckAt(x, z),
    stairDeckAt: (x, z, id) => bridges.deckAt(x, z, undefined, id),
  });
  sceneWater.trimShore({ minX: 3000, minZ: -2500, maxX: 3500, maxZ: -2000 },
    [...roads, ...rails.map(({ p }) => ({ p, w: 3 }))], buildings);

  const x = 3207.032, z = -2209.913;
  const pool = water.poolNear(x, z, 2), level = water.levelAt(x, z, pool);
  expect(water.pool(x, z)).toBe(0);
  expect(water.shoreAt?.(x, z)).toBe(pool);
  expect(water.wadeLevel(x, z)).toBeCloseTo(level);
  expect(collision.groundAt(x, z, -3).y).toBeGreaterThan(level);
  expect(collision.groundAt(3208.8, -2210.7, level).water).toBe(true);
});
