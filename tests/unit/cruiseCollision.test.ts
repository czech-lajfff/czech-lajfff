import { expect, it } from 'vitest';
import { cruiseOutline, cruiseSegments } from '../../src/transit/cruiseCollision';

it('obrys se uzavírá kolem zúžených konců a nejširšího místa u kolesnic', () => {
  const points = cruiseOutline({ length: 60, beam: 6, overallBeam: 10, wheel: 1.5 });
  expect(Math.max(...points.map(([x]) => x))).toBe(5);
  expect(points.filter(([x]) => x === 5).map(([, z]) => z)).toEqual([-2.2 * 1.5, 2.2 * 1.5]);
  expect(points.filter(([, z]) => z === 30).every(([x]) => Math.abs(x) < .1)).toBe(true);
  const segs = cruiseSegments(points, 100, 2, 200, Math.PI / 2);
  expect(Math.max(...segs.map(s => s.ax))).toBe(130);
  for (const [i, s] of segs.entries()) {
    const next = segs[(i + 1) % segs.length];
    expect([s.bx, s.bz]).toEqual([next.ax, next.az]);
    expect(s.base).toBeLessThan(2 - .5);
    expect(s.top).toBeGreaterThan(2 + 1.8);
    expect(s.id).toBe(-1);
  }
  expect(segs.some(({ ax, az }) => ax > 100 && az === 195)).toBe(true);
});

it('moderní loď nemá kolesnice ani záď zúženou na špičku', () => {
  const points = cruiseOutline({ length: 34, beam: 7.4 });
  expect(Math.max(...points.map(([x]) => x))).toBeCloseTo(7.4 * .51);
  expect(points[0]).toEqual([7.4 * .51 * .58, -17]);
});
