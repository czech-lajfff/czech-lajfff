import { expect, it } from 'vitest';
import {
  alignNode, center, contacts, coverageChange, measure, otherDiagonal, overlaps, physical, trace,
} from '../../tools/ipr-3d/zitna-flip.mjs';

// Syntetický převis. C uvnitř průmětu BAD, o metr níž. Stejné polohy
// A a B mají na sousední desce vlastní indexy, pořadí není sekvenční.
const a = [0, 0, 0], b = [4, 0, 0], c = [2, -1, 1], d = [2, 0, 4];
function geometry() {
  return {
    position: Float32Array.from([c, b, d, a, b, a].flat()),
    index: Uint16Array.of(3, 1, 0, 4, 5, 2),
  };
}
const mesh = physical(geometry()), point = center([a, b, c]);
const ring = [[0, 0], [4, 0], [2, 4]];
const ids = hits => hits.map(row => row.map(h => h.face));

it('rozliší obrat ve Float32 od nulového průmětu i od zániku 3D', () => {
  const step = 2 ** -13;
  const points = [[0, 0, 1024 + .49 * step], [4, 0, 1024 + 1.49 * step], [2, 1, 1024 + .75 * step]];
  expect(measure(points).projected).toBeGreaterThan(0);
  expect(measure(points.map(p => p.map(Math.fround))).projected).toBe(-step);
  expect(measure([a, b, [2, 1, 0]])).toMatchObject({ area: 2, projected: 0 });
  expect(measure([a, b, a])).toMatchObject({ area: 0, normal: null });
});

it('čte indexy a páruje celý úsek včetně výšky a směru', () => {
  expect(mesh[0].points).toEqual([a, b, c]);
  expect(contacts(mesh, a, b)).toEqual([
    { face: 0, edge: [3, 1], forward: true },
    { face: 1, edge: [4, 5], forward: false },
  ]);
  expect(contacts(mesh, a, [4, 1e-8, 0])).toEqual([]);
  expect(contacts(mesh, a, center([a, b]))).toEqual([]);
});

it('nepřijímá dopočítané pozice místo fyzických ani neplatné odkazy', () => {
  const g = geometry();
  expect(() => physical({ ...g, position: Float64Array.from(g.position) })).toThrow(/Float32/);
  g.index[1] = 6;
  expect(() => physical(g)).toThrow(/mimo/);
});

it('u převisu odliší dvě výšky a spočte správné pořadí i zespoda', () => {
  const hits = trace(mesh, point, [0, 1, 0], 1);
  expect(ids(hits)).toEqual([[1], [0], [1, 0], [0, 1]]);
  expect(hits[0][0].offset).toBeCloseTo(1 / 3, 12);
  expect(hits[1][0].offset).toBeCloseTo(0, 12);
});

it('krátkou kolmici nezachrání druhá deska za koncem úsečky', () => {
  const axis = measure(mesh[0].points).normal;
  expect(ids(trace(mesh, point, axis, .1))).toEqual([[0], [], [0], [0]]);
  expect(ids(trace(mesh.slice(1), point, axis, .1))).toEqual([[], [], [], []]);
});

it('druhá úhlopříčka odstraní překryv, ale nechá otvor uvnitř obrysu', () => {
  const g = geometry(), next = otherDiagonal(g, 0);
  expect(g).toEqual(geometry());
  expect(next.map(t => t.points)).toEqual([[d, b, c], [c, a, d]]);
  expect(overlaps(mesh)).toEqual([{ faces: [0, 1], area: 2 }]);
  expect(overlaps(next)).toEqual([]);
  expect(coverageChange(mesh, next, ring)).toEqual({ lost: 2, lostInside: 2, added: 0 });
  expect(coverageChange(next, mesh, ring)).toEqual({ lost: 0, lostInside: 0, added: 2 });
  expect(ids(trace(next, point, [0, 1, 0], 1))).toEqual([[], [], [], []]);
});

it('nepřepojí hranu bez protějšku, se stejným směrem nebo se třetím lícem', () => {
  const g = geometry();
  for (const tail of [[], [5, 4, 2], [4, 5, 2, 4, 5, 2]]) {
    const index = Uint16Array.of(3, 1, 0, ...tail);
    expect(() => otherDiagonal({ ...g, index }, 0)).toThrow(/Nejednoznačný/);
  }
  expect(() => otherDiagonal(g, 1)).toThrow(/Nejednoznačný/);
});

it('nedovolí přesun obratu na jiný líc', () => {
  const g = geometry();
  g.position[0] = 8;
  expect(() => otherDiagonal(g, 0)).toThrow(/horní/);
});

it('před ořezem sjednotí všechny výskyty téhož uzlu bez změny zdroje', () => {
  const p = [4 + 1e-8, 3.1, 7 - 1e-8];
  const input = [{ points: [a, p, c] }, { points: [[...p], a, d] }];
  const next = alignNode(input, 4, 7);
  expect(next[0].points).toEqual([a, [4, 3.1, 7], c]);
  expect(next[1].points[0]).toBe(next[0].points[1]);
  expect(input[0].points[1][0]).toBe(4 + 1e-8);
});

it('nesloučí chybějící uzel ani dva různé body na stejném x/z Float32', () => {
  expect(() => alignNode(mesh, 5, 3)).toThrow(/uzel/);
  for (const p of [[4, 1, 0], [4 + 1e-8, 0, 0]]) {
    expect(() => alignNode([{ points: [a, b, p] }], 4, 0)).toThrow(/uzel/);
  }
});
