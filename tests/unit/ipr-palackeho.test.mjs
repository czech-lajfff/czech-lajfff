import { expect, test } from 'vitest';
import { cover, heights, triangles } from '../../tools/ipr-3d/check-palackeho.mjs';
import { asPolygon } from '../../tools/ipr-3d/geometry.mjs';

const mesh = index => triangles({
  position: Float32Array.of(0, 5, 0, 0, 5, 1, 1, 5, 1, 1, 5, 0),
  index: Uint16Array.from(index),
});
const square = asPolygon([[0, 0], [1, 0], [1, 1], [0, 1]]);

test('řez čte pořadí indexů, ne pořadí pozic; zadní líc nekryje', () => {
  expect(heights(mesh([0, 2, 3]), .6, .3)).toEqual([5]);
  expect(heights(mesh([0, 3, 2]), .6, .3)).toEqual([]);
  expect(() => mesh([0, 2, 4])).toThrow();
  expect(() => mesh([1, 1, 2])).toThrow();
});

test('překryv nevyruší stejně velkou mezeru', () => {
  expect(cover(mesh([0, 1, 2, 0, 2, 3]), square)).toEqual({ difference: 0, overlap: 0 });
  expect(cover(mesh([0, 1, 2, 0, 1, 2]), square)).toEqual({ difference: .5, overlap: .5 });
});
