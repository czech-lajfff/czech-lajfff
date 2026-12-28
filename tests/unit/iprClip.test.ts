import { describe, expect, it } from 'vitest';
import polygon, { type Pair, type Polygon } from 'polygon-clipping';
import { clipPanel, triangleInside } from '../../src/world/iprClip';

// pevné semínko: stejné případy v každém běhu
let seed = 1;
const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
const square = (x: number, z: number, size: number): Pair[] =>
  [[x, z], [x + size, z], [x + size, z + size], [x, z + size], [x, z]];
const closed = (points: Pair[]): Pair[] => [...points, [points[0][0], points[0][1]]];

/** Zkratka buď ustoupí, nebo vrátí na bit totéž co polygon-clipping. */
function compare(footprint: Polygon, points: Pair[]): boolean {
  const fast = triangleInside(footprint, points);
  if (fast) expect(fast).toStrictEqual(polygon.intersection(footprint, [closed(points)]));
  return !!fast;
}

describe('průnik plošky střechy s obrysem domu', () => {
  it('náhodné trojúhelníky v obrysu s dvorem a mimo něj', () => {
    const footprint: Polygon = [
      [[100, -250], [131, -252], [133, -230], [118, -226], [117, -215], [99, -217], [100, -250]],
      square(108, -243, 6),
    ];
    let fast = 0;
    for (let i = 0; i < 4000; i++) {
      const x = 95 + random() * 40, z = -255 + random() * 40, size = 0.05 + random() * 6;
      const points = [0, 1, 2].map((): Pair => [x + random() * size, z + random() * size]);
      if (compare(footprint, points)) fast++;
    }
    expect(fast).toBeGreaterThan(400);
  });

  it('obě orientace a každý počáteční vrchol', () => {
    const footprint: Polygon = [square(10, 10, 10)];
    const points: Pair[] = [[12, 12], [16, 13], [12, 17]];
    for (const turn of [points, [...points].reverse()]) for (let i = 0; i < 3; i++) {
      expect(compare(footprint, [...turn.slice(i), ...turn.slice(0, i)])).toBe(true);
    }
  });

  it('dotyk obrysu, díra uvnitř a splývající souřadnice jdou přes knihovnu', () => {
    const footprint: Polygon = [square(10, 10, 10)];
    expect(triangleInside(footprint, [[10, 12], [16, 13], [12, 17]])).toBeNull();
    expect(triangleInside(footprint, [[10 + 1e-9, 12], [16, 13], [12, 17]])).toBeNull();
    expect(triangleInside(footprint, [[12, 12], [16, 13], [14, 12.5]].map((p): Pair => [p[0], p[0] / 2 + 6]))).toBeNull();
    expect(triangleInside([square(10, 10, 10), square(13, 13, 1)], [[11, 11], [19, 12], [12, 19]])).toBeNull();
    expect(triangleInside(footprint, [[12, 12], [16, 13], [12 + 2e-15, 17]])).toBeNull();
    const ring = closed([[10, 12], [16, 13], [12, 17]]);
    expect(clipPanel(footprint, ring)).toStrictEqual(polygon.intersection(footprint, [ring]));
  });
});
