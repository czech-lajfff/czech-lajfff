import { expect, it, vi } from 'vitest';
import { waterAtlas } from '../../src/world/waterDetail';

it('atlas hladiny počítá jen u vody, dál od ní se na dno neptá', () => {
  const nx = 80, nz = 20, labels = new Uint8Array(nx * nz);
  labels[0] = 1; labels[nx * nz - 1] = 1; // voda ve dvou protilehlých rozích
  const floorAt = vi.fn(() => -3), deckAt = vi.fn(() => null);
  const atlas = waterAtlas({ labels, nx, nz, cell: 4, bbox: { minX: 0, minZ: 0 }, levels: new Float32Array([0, 0]) },
    { floorAt, deckAt });
  expect([atlas.width, atlas.height]).toEqual([40, 10]);
  const shallow = (i: number, j: number) => atlas.data[(j * atlas.width + i) * 2];
  expect(shallow(0, 0)).toBe(189); // jedna buňka vody hluboká 3 m, tři suché doběhnou mělčinou
  expect(shallow(2, 2)).toBe(252); // suchý texel v dosahu filtru zůstává jako dřív
  expect(shallow(20, 5)).toBe(0);
  expect(floorAt).toHaveBeenCalledTimes(2);
});
