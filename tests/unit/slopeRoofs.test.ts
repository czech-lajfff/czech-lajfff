import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { highFoot, roofFoot } from '../../src/world/roofHeights';
import { publishedHeights, raise } from '../lib/roof-heights';

it('malé stavby ve svahu mají i v dálce střechu nad dolní patou', () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin'))), heights = publishedHeights();
  const ground = (x: number, z: number) => sampleHeight(terrain, x, z);
  const lod = decodeLod(read('world/lod.bin')).tiles.flatMap(t => t.buildings);
  for (const [id, tx, tz, asl] of [
    [26426936, -3, -1, 233], [32118956, -3, -1, 222.1], [440126187, -3, -1, 226.6], [696129004, -3, -1, 0],
    [49772007, -7, 3, 257.8], [71329353, -11, -1, 348.2], [111441151, 4, 7, 222],
  ]) {
    const tile = decodeTile(unpackWorldSync(read(`world/t_${tx}_${tz}.bin`)));
    for (const list of [tile.buildings, lod]) {
      const b = list.find(r => r.id === id)!;
      expect(b, String(id)).toBeDefined();
      raise([b], terrain, heights);
      const base = roofFoot(id, b.p, ground, heights);
      expect(base).toBeLessThan(highFoot(b.p, ground));
      expect(b.h).toBeGreaterThan(3);
      if (asl) expect(base + terrain.waterLevelAsl + b.h).toBeCloseTo(asl, 1);
      else expect(b.h).toBe(4.3);
      expect(roofFoot(id, b.p, ground, null)).toBe(highFoot(b.p, ground));
    }
  }
});
