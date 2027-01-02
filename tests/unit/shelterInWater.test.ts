import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dropWetShelters } from '../../src/city/furnitureFoot';
import { FurniturePlacer } from '../../src/city/furniturePlacer';
import { decodeBase, decodeTerrain, decodeTile, FURN_KINDS, tileFile } from '../../src/data/worldCodec.mjs';
import type { TransitData } from '../../src/data/types';
import { sampleHeight, WaterMask } from '../../src/world/heightfield';

const SHELTER = FURN_KINDS.indexOf('shelter'), BENCH = FURN_KINDS.indexOf('bench');

describe('přístřešek ve vodě', () => {
  // voda na východ od x = 0
  const water = (x: number) => x > 0;

  it('na suchu zůstává pole beze změny', () => {
    const f = Float32Array.of(-10, 0, SHELTER, 0);
    expect(dropWetShelters(f, water)).toBe(f);
  });

  it('zmizí i s jedním rohem ve vodě, ostatní mobiliář zůstává', () => {
    const f = Float32Array.of(-1, 0, SHELTER, 0, 5, 0, BENCH, 0, -10, 0, SHELTER, 0);
    expect([...dropWetShelters(f, water)!]).toEqual([5, 0, BENCH, 0, -10, 0, SHELTER, 0]);
  });

  it('na skutečných datech se přístřešek ve Vltavě nekreslí', async () => {
    const read = (f: string) => readFileSync('public/data/' + f);
    const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
    // stejný výřez jako ve workeru: base.bbox má jiné zaokrouhlení a mění buňky masky
    const mask = new WaterMask(JSON.parse(read('world/index.json').toString()).bbox, 4, base.water);
    const transit = JSON.parse(read('transit.json').toString()) as TransitData;
    const shapes = transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape));
    const tile = decodeTile(read(`world/${tileFile(-5, -7)}`));
    const there = (f: Float32Array) => [...Array(f.length / 4).keys()].filter((i) => f[4 * i + 2] === SHELTER && Math.hypot(f[4 * i] + 2020.3, f[4 * i + 1] + 3147.5) < 1);
    expect(there(tile.furn!)).toHaveLength(1);
    const placer = new FurniturePlacer(shapes, 500, () => false, async () => [],
      { height: (x, z) => sampleHeight(grid, x, z), water: (x, z) => mask.isWater(x, z) });
    expect(there((await placer.place(tile))!)).toHaveLength(0);
  });
});
