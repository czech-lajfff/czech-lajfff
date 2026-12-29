import { expect, test } from 'vitest';
import { routeProgress } from '../lib/route-progress.mjs';

test('Nuselský most na jih pokračuje za 529 m dlouhým úsekem', () => {
  const route = { points: [640.4, 2171, 654.4, 2699.7, 655.2, 2726.99], cum: [29.25, 558.14, 585.44] };
  const p = routeProgress(route, 0, { x: 654.43, z: 2717.35 });
  expect(p.index).toBe(1);
  expect(p.s).toBeCloseTo(575.78, 1);
  expect(p.off).toBeLessThan(0.5);
});

test('na severu může za dlouhou přímou navázat více krátkých úseků', () => {
  const route = { points: [664.8, 2699.8, 651, 2170.6, 651.1, 2161.4, 651.5, 2154.5, 652, 2147], cum: [27.19, 556.57, 565.77, 572.68, 580.2] };
  const p = routeProgress(route, 0, { x: 651.77, z: 2153.49 });
  expect(p.index).toBe(3);
  expect(p.s).toBeCloseTo(573.71, 1);
  expect(p.off).toBeLessThan(0.3);
});

test('uprostřed dlouhého úseku nepřeskočí na blízkou vratnou větev', () => {
  const route = { points: [0, 0, 500, 0, 500, 3, 0, 3], cum: [0, 500, 503, 1003] };
  expect(routeProgress(route, 0, { x: 200, z: 2 })).toEqual({ index: 0, s: 200, off: 2 });
});
