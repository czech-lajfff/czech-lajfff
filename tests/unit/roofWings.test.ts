import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, encodeLod } from '../../src/data/worldCodec.mjs';
import { facadeRoofHeight, simplifyLodList } from '../../src/world/buildingGeometry';
import { publishedHeights, raise, roofAsl } from '../lib/roof-heights';

const cases = new Map([
  [31927555, 201.4], [27627640, 203], [30746270, 203.5], [30158151, 204.1], [158484392, 200.3], [36737328, 195.8],
  [32072653, 211.0],
  [31715114, 252.8],
  [29121760, 209.9],
  [45073694, 296.2],
  [45071334, 324.1],
  [45071283, 325.3],
  [44385206, 293.6],
  [49832838, 273.3],
  [49733489, 319.2],
  [49366671, 327.5],
  [26346389, 298.7],
  [45100285, 352.8],
  [49357761, 363.5],
  [34730534, 284.6],
  [62139979, 263.0],
  [49872523, 237.4],
  [61396120, 243.8],
  [316862035, 275.4],
  [126176265, 253.9],
  [62009211, 274.3],
  [62008997, 270.4],
  [149100062, 281.2],
]);
const read = (file: string) => readFileSync('public/data/' + file);

it('dvorní křídla mají vlastní okap v detailu i po opětovném načtení vzdálených bloků', () => {
  const terrain = decodeTerrain(read('terrain.bin')), heights = publishedHeights();
  const near = readdirSync('public/data/world').filter(f => f.startsWith('t_'))
    .flatMap(f => decodeTile(read('world/' + f)).buildings.filter(b => cases.has(b.id)));
  const far = decodeLod(read('world/lod.bin')).tiles.flatMap(t => t.buildings.filter(b => cases.has(b.id)));
  for (const [id, asl] of cases) {
    const parts = raise(near.filter(b => b.id === id), terrain, heights);
    expect(parts, String(id)).toHaveLength(2);
    const lod = raise(far.filter(b => b.id === id), terrain, heights);
    const back = raise(decodeLod(encodeLod({ tiles: [{ tx: 0, tz: 0, buildings: lod }] })).tiles[0].buildings, terrain, heights);
    for (const list of [parts, lod, back]) {
      expect(list).toHaveLength(2);
      expect(roofAsl(list[0], terrain)).toBeCloseTo(asl, 1);
      expect(roofAsl(list[1], terrain)).toBeCloseTo(heights.get(id)![0], 1);
      for (const b of list) expect(facadeRoofHeight(b)).toBe(0);
    }
    for (const limit of [120, 400]) {
      const farParts = simplifyLodList(back.map(b => ({ b })), limit);
      expect(farParts).toHaveLength(2);
      farParts.forEach(({ b }, i) => expect(b.p).toBe(back[i].p));
    }
  }
});
