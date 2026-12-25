import { expect, it } from 'vitest';
import { cutPanels } from '../../src/world/iprPanelCut';
import { roofNormal } from '../../src/world/iprRoof';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';

const box = (a, b, x, z) => [[a, b], [x, b], [x, z], [a, z], [a, b]];
function plate(x, z, u, v, h) {
  const [a, b, c, d] = box(x, z, u, v).map(([x, z]) => [x, h, z]);
  return [[a, b, c], [c, d, a]];
}

it('sdílí průsečík na obou stranách schodu a ponechá otvor ve skutečné síti', () => {
  const shape = [box(-1, .3, 10.5, 8.6), box(2, 1, 3, 1.7)];
  const panels = [...plate(0, 0, 5, 10, 9), ...plate(5, 0, 10, 10, 13)];
  for (const list of [panels, [...panels].reverse()]) {
    const { mesh, joins, seamWidth } = cutPanels(shape, list);
    const ends = joins.flatMap(j => [j.a, j.b]).filter(([x]) => x === 5);
    expect(ends).toHaveLength(4);
    for (const z of [.3, 8.6]) {
      expect(ends.filter(p => p[2] === z).map(p => p[1]).sort((a, b) => a - b)).toEqual([9, 13]);
    }
    expect(seamWidth).toBe(1);
    const gpu = mesh.map(t => t.map(p => p.map(Math.fround)));
    for (const ts of [mesh, gpu]) {
      expect(ts.every(t => roofNormal(t)[1] > 0)).toBe(true);
      const { gap, outside, overlap } = coverage(ts, [shape]);
      expect(gap + outside + overlap).toBeLessThan(.00001);
    }
  }
});

it('nevyplní chybějící střed, dvojí nárok ani obrácený líc', () => {
  const grid = [0, 2, 4].flatMap(x => [0, 2, 4].flatMap(z => plate(x, z, x + 2, z + 2, 10)));
  const shape = [box(.2, .4, 5.7, 5.9)];
  expect(() => cutPanels(shape, grid.filter((_, i) => i !== 8))).toThrow(/vnitřní/);
  expect(() => cutPanels(shape, [...grid, grid[0]])).toThrow(/překryv/);
  expect(() => cutPanels(shape, [[...grid[0]].reverse()])).toThrow(/vinutí/);
});

it('hlídá krytí, šířku, zánik v GPU a nejistý souběh', () => {
  const panels = plate(0, 0, 40, 4, 10);
  expect(() => cutPanels([box(-5.01, .5, 39, 3)], panels)).toThrow(/šířka/);
  expect(() => cutPanels([box(-2, .5, 4, 3)], panels)).toThrow(/krytí/);
  expect(() => cutPanels([box(0, .5, 39, 3)], panels)).toThrow(/neurčitá/);
  expect(() => cutPanels([box(-.2, .5, 40.0000001, 3)], panels)).toThrow(/kolaps/);
});
