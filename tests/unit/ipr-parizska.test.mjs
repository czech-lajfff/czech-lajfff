import { expect, it } from 'vitest';
import { heights, naturalHeight } from '../../tools/ipr-3d/check-parizska.mjs';

it('odděluje podíl nízké kóty od výšky pixelu v S-JTSK', () => {
  const e = -742847, n = -1042805;
  const points = [[e - 1, n, 190], [e + 1, n, 210], [e, n - 1, 210], [e, n + 1, 210]];
  expect(naturalHeight(points, e, n)).toEqual({ height: 205, low: .25 });
  expect(naturalHeight(points, e - 1, n)).toEqual({ height: 190, low: 1 });
  expect(() => naturalHeight([...points, points[0]], e - 1, n)).toThrow(/Duplicitní/);
  expect(() => naturalHeight(points.slice(1), e, n)).toThrow(/okolí/);
  expect(() => naturalHeight([...points, points[0]], e, n)).toThrow(/duplicitní/);
});

it('nezakryje druhou desku maximem a nedopočítává mimo trojúhelník', () => {
  const t = [[0, 0, 0], [1, 2, 0], [0, 4, 1]];
  const roof = [t, t.map(([x, y, z]) => [x, y + 1, z]).reverse()];
  expect(heights(roof, .25, .5)).toEqual([2.5, 3.5]);
  expect(heights(roof, .75, .5)).toEqual([]);
});

it('reprodukuje sklon roviny i mimo střed a bez závislosti na pořadí bodů', () => {
  const sites = [[-1, -1], [1, -1], [1, 1], [-1, 1], [2, 0]].map(([x, y]) => [x, y, 210 + x + 2 * y]);
  for (const order of [sites, [...sites].reverse()]) {
    expect(naturalHeight(order, .6, -.2).height).toBeCloseTo(210.2, 9);
  }
});
