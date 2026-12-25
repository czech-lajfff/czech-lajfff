import { expect, it } from 'vitest';
import { waterAtlas } from '../../src/world/waterDetail';

it('zelený kanál masky roste s pokrytím mostovkou, ne s mělčinou', () => {
  // 0, 1, 2, 3 a 4 buňky pod mostovkou v každém bloku atlasu.
  const mask = { labels: new Uint8Array(20).fill(1), nx: 10, nz: 2, cell: 4,
    bbox: { minX: 0, minZ: 0 }, levels: Float32Array.of(0, 1) };
  const above = (x: number, z: number) => (Math.floor(x / 4) % 2 + 2 * Math.floor(z / 4)) < Math.floor(x / 8);
  const survey = { floorAt: () => -3, deckAt: (x: number, z: number) => above(x, z) ? 5 : 1 };
  const atlas = waterAtlas(mask, survey);
  const g = [0, 1, 2, 3, 4].map(i => atlas.data[i * 2 + 1] / 255);
  expect(g).toEqual([0, 63, 126, 189, 252].map(v => v / 255));
  expect(waterAtlas(mask, { ...survey, floorAt: () => 1 }).data)
    .toEqual(Uint8Array.from(g.flatMap(cover => [252, Math.round(cover * 255)])));
});
