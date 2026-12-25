import { expect, it } from 'vitest';
import { fitIprRoof } from '../../src/world/iprRoof';
import { alternateFan, compareLayers, section, unfold } from '../../tools/ipr-3d/frantisek-origin.mjs';

const rect = (l, t, r, b) => [[l, t], [r, t], [r, b], [l, b]];
const outline = [rect(0, 0, 10, 10)];
const layer = (id, ...rings) => ({ id, rings });
const slab = (record, ring, height) => [[0, 1, 2], [0, 2, 3]].map((indices, i) => ({
  id: record + ':' + i, tile: 0, record, kind: 1,
  points: indices.map(j => [ring[j][0], height, ring[j][1]]),
}));

it('odliší přesun dvojího pokrytí i při nezměněném součtu a rozliší třetí vrstvu', () => {
  const base = layer(0, ...outline);
  const a = layer(1, rect(0, 0, 6, 10)), b = layer(2, rect(4, 0, 10, 10));
  expect(compareLayers(outline, [base, a], [base, b])).toMatchObject({
    multiple: 60, keptMultiple: 20, lostMultiple: 40, newMultiple: 40, gained: 0, lost: 0,
  });
  const result = compareLayers(outline, [], [base, a, b]);
  expect(result.histogram).toEqual({ 2: 80, 3: 20 });
  expect(result.excess).toBe(120);
});

it('rozdělí pás i ve vnitřním průsečíku, dotyk po hraně nezapočte', () => {
  const a = layer(1, [[0, 0], [10, 0], [0, 10]]);
  const b = layer(2, [[0, 0], [10, 0], [10, 10]]);
  expect(compareLayers(outline, [], [a, b])).toMatchObject({ missing: 25, multiple: 25 });
  expect(compareLayers(outline, [], slab(1, outline[0], 10))).toMatchObject({ missing: 0, multiple: 0 });
});

it('počítá paritu otvorů uvnitř jedné zdrojové plochy, dvůr a přesah zvlášť', () => {
  const hole = rect(2, 2, 8, 8);
  const cover = layer(1, rect(-1, 0, 10, 10), hole);
  const island = layer(2, rect(3, 3, 4, 4));
  expect(compareLayers([...outline, hole], [], [cover, island]))
    .toMatchObject({ covered: 64, inHoles: 1, outside: 10, multiple: 0, missing: 0 });
  expect(() => compareLayers(outline, [], [layer(1, rect(0, NaN, 1, 2))])).toThrow();
});

it('nesmaže vikýř nad krytinou, ani nevyplní dvůr v jednom z LOD', () => {
  const hole = rect(6, 6, 9, 9);
  const building = { id: 5, h: 10, p: outline[0].flat(), holes: [hole.flat()] };
  const full = [...slab(1, outline[0], 10), ...slab(2, rect(1, 1, 3, 4), 13)];
  const { result, swaps } = unfold(full);
  expect(swaps).toHaveLength(0);
  const roof = fitIprRoof(building, result, 0);
  for (const surface of [roof.near, roof.far]) {
    const layers = surface.map((points, id) => ({ points, id }));
    const audit = compareLayers([...outline, hole], [], layers);
    expect(audit.multiple).toBeCloseTo(6, 10);
    expect(audit.covered).toBeCloseTo(91, 10);
    expect(audit.inHoles).toBe(0);
    expect(audit.overlaps[0].heights.map(([, y]) => y).sort()).toEqual([10, 13]);
    expect(section(outline, layers, 2).ambiguous).toBeCloseTo(2, 10);
  }
  expect(building.holes[0]).toEqual(hole.flat());
});

it('měří obě limity v lomu hrany a nehlásí nulu pro chybějící stranu', () => {
  const left = [0, 12, 5], right = [10, 10, 5], mid = [1, 12, 5];
  const north = [[left, mid, [0, 10, 0]], [mid, right, [0, 10, 0]]];
  const south = [right, [0, 10, 10], left];
  const layers = triangles => triangles.map((points, id) => ({ points, id }));
  expect(section(outline, layers(north), 5)).toMatchObject({ ambiguous: 10, max: null });
  const cut = triangles => section(outline, layers([...north, ...triangles]), 5);
  expect(cut([south]).max).toBeCloseTo(200, 9);
  const fan = alternateFan([south, [right, left, mid]]);
  expect(cut(fan)).toMatchObject({ max: 0, ambiguous: 0 });
  expect(alternateFan([south, [right, left, [12, 12, 5]]])).toBeNull();
  expect(alternateFan(north)).toBeNull();
});

it('mění pouze prokázaný obrat téže plochy v témže dílu, nemění vstup', () => {
  const p = [0, 10, 5], q = [4, 10, 5], r = [2, 10, 4], s = [2, 10, 2];
  const a = { id: 1, kind: 1, tile: 0, record: 5, points: [p, q, r], flipped: true };
  const b = { ...a, id: 2, points: [q, p, s], flipped: false };
  const { result, swaps } = unfold([a, b]);
  expect(swaps).toEqual([{ ids: [1, 2], old: [p, q], diagonal: [r, s] }]);
  expect(a.points).toEqual([p, q, r]);
  // Lokální změna sama není důkaz zachování pokrytí celku.
  expect(compareLayers(outline, [a, b], result).lost).toBeCloseTo(2, 10);
  for (const change of [{ record: 6 }, { tile: 1 }, { kind: 2 }, { points: [[4, 12, 5], p, s] }]) {
    expect(unfold([a, { ...b, ...change }]).swaps).toHaveLength(0);
  }
  expect(unfold([{ ...a, flipped: false }, b]).swaps).toHaveLength(0);
});
