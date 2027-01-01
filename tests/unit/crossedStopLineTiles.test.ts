// Dvojice křížících se stopčár, jejichž středy leží v různých dlaždicích, se nakreslí jen jednou (vítěz ze všech kandidátů).
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';

// hranice dlaždic x = 0: širší čára vlevo od ní, užší pod 45° vpravo
const pair = vi.hoisted(() => [
  { edge: 0, forward: true, node: 0, s: 0, x: -0.5, z: -700, h: 0, u0: -3, u1: 3, ctrl: 1, group: 0 },
  { edge: 1, forward: true, node: 0, s: 0, x: 0.5, z: -700, h: Math.PI / 4, u0: -2, u1: 2, ctrl: 1, group: 0 },
]);
vi.mock('../../src/roads/signals', async (original) => ({ ...await original<typeof import('../../src/roads/signals')>(), signalStops: () => pair.map((s) => ({ ...s })) }));

const read = (file: string) => readFileSync(`public/data/${file}`);

describe('křížící se stopčáry přes hranici dlaždic', () => {
  it('nakreslí jen širší', () => {
    const grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
    const index = new RoadIndex(readRoads('public/data/roads.bin'));
    const points: number[][] = [];
    for (const tile of ['t_-1_-2', 't_0_-2']) {
      for (const g of index.build(decodeTile(unpackWorldSync(read(`world/${tile}.bin`))), grid)) {
        if (g) for (let i = 0; i < g.position.length; i += 3) points.push([g.position[i], g.position[i + 2]]);
      }
    }
    // vrcholy bílé čáry leží 0,25 m po obou stranách od jejího začátku (u0); druhý konec hra zkracuje k obrubníku
    const drawn = (s: typeof pair[number]) => {
      const x = s.x - Math.cos(s.h) * s.u0, z = s.z + Math.sin(s.h) * s.u0;
      return points.some(([px, pz]) => Math.abs(Math.hypot(px - x, pz - z) - 0.25) < 0.01);
    };
    expect(drawn(pair[0])).toBe(true);
    expect(drawn(pair[1])).toBe(false);
  }, 120_000);
});
