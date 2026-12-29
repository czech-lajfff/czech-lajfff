import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walk, walker } from '../lib/bridgeWalk';

it('sonda na Záběhlické vyjde od stejného uzlu jako při příchodu pod železnicí', () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const collision = new Collision(terrain, new Bridges(base, terrain), []);
  const tile = decodeTile(read('world/t_8_6.bin'));
  const axis = (id: number) => Array.from<number>(tile.roads.find((r: { id: number }) => r.id === id)!.p);
  const approach = axis(141873952), bridge = axis(143766529);
  expect(approach.slice(-2)).toEqual(bridge.slice(0, 2));
  const [x, z] = bridge;
  expect(collision.groundAt(x, z).y - collision.streetAt(x, z).y).toBeGreaterThan(5);
  for (const fromStreet of [true, false]) {
    const line = new Polyline(fromStreet ? [...approach.slice(0, -2), ...bridge] : bridge);
    const path = { id: 143766529, line, bridge: !fromStreet, lo: 0, hi: line.length };
    expect(walk(walker(collision), path, 1).events, fromStreet ? 'příchod' : 'start na mostě').toEqual([]);
  }
}, 30000);
