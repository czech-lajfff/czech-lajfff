import { expect, it } from 'vitest';
import { waitSnapshot } from '../dev/lib/trafficWaitSnapshot';

it('řetězec při nejdelším čekání přežije rozjezd, změnu směru i odstranění vozu', () => {
  const a = { id: 1, edge: 7, s: 14, v: 0, wait: 61, hold: 7, boxBy: 2, route: [{ edge: 8 }] };
  const b = { ...a, id: 2, edge: 8, boxBy: 1, route: [] };
  const cars = new Map([[1, a], [2, b]]);
  const chain = waitSnapshot(a, cars);
  a.route[0].edge = 9;
  Object.assign(a, { wait: 0, v: 5, boxBy: 0, hold: 0 });
  cars.delete(2);
  expect(chain).toEqual([[1, 7, 14, 0, 61, 7, 2, 8], [2, 8, 14, 0, 61, 7, 1, -1]]);
  expect(waitSnapshot(b, new Map())).toEqual([[2, 8, 14, 0, 61, 7, 1, -1]]);
});
