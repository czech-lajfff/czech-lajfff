import { expect, it } from 'vitest';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { patchSurface } from '../../tools/ipr-3d/patch-surface.mjs';
import { alignedSurface } from '../../tools/ipr-3d/short-edge.mjs';

// Okraje protějších desek jsou jednou nad a jednou pod dlouhou
// hranou. V bodě C končí obě svislé výplně ve stejné výšce.
function wedge() {
  const a = [0, 10, 0], b = [4, 10, 0], c = [2, 10, .0006];
  return [
    [a, b, c], [a, b, [2, 10, 3]],
    [[4, 11, 0], c, [2, 10, -1]], [c, [0, 9, 0], [2, 10, -1]],
  ].map(points => ({ kind: 1, points }));
}

it('sjednotí hranu obou stupňů bez změny obvodu, kót a krytí', () => {
  const source = wedge();
  const triangles = fs => fs.map(f => f.points);
  const old = coverage(triangles(source));
  expect(old.overlap).toBeGreaterThan(0);
  expect(() => patchSurface(source)).toThrow();
  for (const input of [source, [...source].reverse()]) {
    const faces = alignedSurface(input, 1000, 10);
    const next = coverage(triangles(faces), old.shape);
    expect(next.gap + next.outside + next.overlap).toBeLessThan(1e-10);
    expect(faces).toHaveLength(4);
    expect(faces).toEqual(expect.arrayContaining(source.slice(2)));
    for (const { points } of faces) {
      expect(points).toContainEqual([2, 10, .0006]);
      expect(cross(points)[1]).toBeLessThanOrEqual(-.02);
    }
  }
  expect(source).toEqual(wedge());
});

it.each(['chybí', 'dvojí', 'kóta', 'zlom', 'šířka'])('odmítne nedoložený styk – %s', reason => {
  const source = wedge();
  if (reason === 'chybí') source.pop();
  if (reason === 'dvojí') source.push(source[2]);
  if (reason === 'kóta') source[2].points[1] = [2, 10.1, .0006];
  if (reason === 'zlom') source[0].points[2][1] += .02;
  if (reason === 'šířka') source[0].points[2][2] = .003;
  expect(() => alignedSurface(source, 1000, 10)).toThrow();
});

it('neotevře spáru mezi dvěma deskami spojenými jen ve vrcholu', () => {
  const source = wedge();
  source[2].points[2] = [3, 11, -1];
  source[3].points[2] = [1, 9, -1];
  expect(() => alignedSurface(source, 1000, 10)).toThrow(/pokrytí/);
});
