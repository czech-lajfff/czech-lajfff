import { expect, it } from 'vitest';
import { projectedOverlap, roofAt, upper } from '../../tools/ipr-3d/check-truhlarska.mjs';

const mesh = x => ({
  position: Float32Array.of(x, 0, 0, x, 2, 2, x+2, 0, 0, x, 20, 0, x, 20, 2, x+2, 20, 0),
  index: Uint16Array.of(0, 1, 2, 3, 5, 4, 3, 4, 5),
  detail: { start: 6 },
});

it('čte sklon z indexu a nepočítá rub, římsu ani obálku', () => {
  const triangles = upper(mesh(1));
  expect(roofAt(triangles, 1.5, 1)).toBe(1);
  expect(roofAt(triangles, 1, 0)).toBe(0);
  expect(roofAt(triangles, 2.5, 1)).toBeNull();
  expect(roofAt([...triangles, [[1, 7, 0], [1, 7, 2], [3, 7, 0]]], 1.5, 1)).toBe(7);
});

it('odliší dotyk od překryvu průmětů, společnou plochu nesčítá dvakrát', () => {
  const a = mesh(0);
  a.detail.start = 9;
  expect(projectedOverlap(a, mesh(2))).toBe(0);
  expect(projectedOverlap(a, mesh(1))).toBeCloseTo(.5, 8);
  expect(projectedOverlap(mesh(1), a)).toBeCloseTo(.5, 8);
});
