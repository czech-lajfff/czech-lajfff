import { patchSurface, triangulatePatch } from '../../tools/ipr-3d/patch-surface.mjs';
import { pairEdges } from '../../tools/ipr-3d/paired-edges.mjs';
import { expect, it } from 'vitest';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { repairSkin } from '../../tools/ipr-3d/repair-skin.mjs';

const skin = (...points) => ({ kind: 1, points });
const a = [0, 10, 0], b = [4, 10, 0], c = [0, 10, 3];
const low = [0, 9, 0], end = [4, 9, 0], mid = [1, 9, .0003];
const first = skin(mid, low, [0, 9, -1]);
const second = skin(end, mid, [3, 9, -1]);

it('rozdělí pouze delší stranu stupně, druhou výšku nepřenese na první desku', () => {
  const top = skin(a, b, c);
  const marker = { ...top, kind: 2 };
  const input = [top, first, marker, second];
  const h = [1, 10, .0003];
  expect(repairSkin(input)).toEqual([skin(a,h,c), first, marker, second, skin(h,b,c)]);
  expect(top.points).toEqual([a,b,c]);
  for (const extra of [[], [first], [second], [first, first, second],
    [first, skin(end, [1, 8, .0003], [3, 9, -1])],
    [first, skin([4, 11, 0], mid, [3, 9, -1])]]) {
    expect(repairSkin([top, ...extra])).toEqual([top, ...extra]);
  }
});

it('nahradí úhlopříčku obou líců, samostatný klín ani výškový zlom neotočí', () => {
  const p = [1, 10, -.0002];
  const wedge = skin(a,b,p), other = skin(a,b,c);
  const fixed = repairSkin([wedge, other]);
  expect(fixed).toEqual([skin(b,c,p), skin(p,c,a)]);
  expect(fixed.every(f => cross(f.points)[1] < -.02)).toBe(true);
  for (const input of [[wedge], [wedge,other,other], [skin(a,b,[1,10.002,-.0002]),other],
    [skin(a,b,[1,10,-.002]),other], [skin(a,b,[.001,10,-.0002]),other]]) {
    expect(repairSkin(input)).toEqual(input);
  }
});

it('D97 zachová rozdílné kóty obou protějšků v jednom zlomu i po zaokrouhlení', () => {
  const high = skin(a, [4, 12, 0], c);
  const lower = skin(end, [1, 8, .0003], [3, 9, -1]);
  const step = [1, 10.5, .0003];
  const input = [high, first, lower];
  expect(repairSkin(input)).toEqual(input);
  const fixed = pairEdges(input);
  expect(fixed).toEqual([skin(a, step, c), first, lower, skin(step, [4, 12, 0], c)]);
  expect(fixed.every(t => cross(t.points.map(p => p.map(Math.fround)))[1] <= -.02)).toBe(true);
  expect(pairEdges(fixed)).toEqual(fixed);
  expect(high.points).toEqual([a, [4, 12, 0], c]);
});

it('D97 nepropojí skutečnou mezeru, nepřijme duplicitu, malý líc ani křížení výšek', () => {
  const top = skin(a, b, c);
  const lowPart = (x, y, z) => skin([x, y, z], low, [0, 9, -1]);
  const open = [top, lowPart(2, 8, .002)];
  expect(pairEdges(open)).toEqual(open);
  expect(() => pairEdges([top, first, first])).toThrow(/Nejednoznačný/);
  expect(() => pairEdges([top, lowPart(.001, 9, .0002)])).toThrow(/úzká/);
  expect(() => pairEdges([top, lowPart(2, 11, .0001)])).toThrow(/Křížení/);
});

it('D98 rozdělí celý pár a ponechá hrany i po kvantování a Float32', () => {
  const peak = [2, 10.003, .003], rear = [2, 10, -3];
  const input = [skin(a, b, peak), skin(b, a, rear)];
  expect(pairEdges(input)).toEqual(input);
  const out = pairEdges(input, true);
  expect(out).toEqual([skin(a, rear, peak), skin(peak, rear, b)]);
  for (const face of out) {
    expect(cross(face.points.map(p => p.map(Math.fround)))[1]).toBeLessThanOrEqual(-.02);
  }
  for (const opposite of [[], [input[1], input[1]], [skin(b, low, rear)], [skin(a, b, rear)]]) {
    expect(() => pairEdges([input[0], ...opposite], true)).toThrow();
  }
  expect(() => pairEdges([skin(a, b, [2, 10.01, .003]), input[1]], true)).toThrow();
});

it('D98 sloučí pouze cyklické kopie téhož detailu v XYZ', () => {
  const detail = (...points) => ({ kind: 2, points });
  const original = [detail(a, b, c), detail(b, c, a), detail(a, c, b), detail(low, b, c)];
  expect(pairEdges(original, true)).toEqual([original[0], original[2], original[3]]);
  expect(pairEdges(original)).toEqual(original);
});

it('D101 přerozdělí souvislou desku přes dva úzké líce bez posunu obvodu', () => {
  const d = [1, 10, -.0002], e = [2, 10, -.0003];
  const input = [skin(a, d, e), skin(a, e, b), skin(a, b, c)];
  const output = patchSurface(input);
  const boundary = faces => {
    const edges = faces.flatMap(({ points }) => points.map((p, i) => [p, points[(i+1)%3]]));
    return edges.filter(([p, q]) => !edges.some(([r, s]) => p === s && q === r)).map(String).sort();
  };
  expect(output).toHaveLength(3);
  expect(boundary(output)).toEqual(boundary([skin(a, d, c), skin(d, e, c), skin(e, b, c)]));
  for (const { points } of output) {
    for (const mesh of [points, points.map(p => p.map(v => Math.round(v * 1000) / 1000))]) {
      expect(cross(mesh.map(p => p.map(Math.fround)))[1]).toBeLessThanOrEqual(-.02);
    }
  }
  expect(patchSurface(input)).toEqual(output);
  expect(() => patchSurface([skin(a, [1, 11, .0002], e), ...input.slice(1)])).toThrow();
});

it('D101 nedoplní chybějící plochu, dvojí hranu, křížení ani zanikající okraj', () => {
  const d = [1, 10, -.0003];
  const wedge = skin(a, b, d);
  expect(() => patchSurface([wedge])).toThrow();
  expect(() => patchSurface([wedge, skin(a, b, c), skin(a, b, c)])).toThrow();
  expect(triangulatePatch([a, [3, 10, 3], b, c], 1000)).toBeUndefined();
  expect(triangulatePatch([[2000, 10, 0], [2000.00004, 10, 0], [2000, 10, 600]], 100000)).toBeUndefined();
});
