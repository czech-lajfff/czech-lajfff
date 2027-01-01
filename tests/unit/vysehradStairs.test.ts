import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

describe('schody k lávce u stanice Vyšehrad', () => {
  let bridges: Bridges, terrain: Terrain;
  beforeAll(() => {
    const base = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin')));
    const grid = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
    fitStartTerrain(grid, base); levelStreetGround(grid);
    terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
    bridges = new Bridges(base, terrain);
  });

  it('vedou z chodníku na lávku po stupních, které hráč vyjde', () => {
    let last = terrain.heightAt(734, 2732.6);
    for (let z = 2732.7; z <= 2737; z += 0.1) {
      const y = bridges.deckAt(734, z)!;
      expect(y - last, `z ${z.toFixed(1)}`).toBeLessThan(0.25);
      expect(y - last, `z ${z.toFixed(1)}`).toBeGreaterThan(-0.05);
      last = y;
    }
  });

  it('nezasahují do vozovky', () => {
    for (const x of [733, 734, 735]) expect(bridges.deckAt(x, 2732)).toBeNull();
  });
});
