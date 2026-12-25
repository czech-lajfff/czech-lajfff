import { expect, it } from 'vitest';
import { attention, passingDistance, personalSpace, type Attention } from '../../src/city/pedReactions';
const origin = { x: 0, y: 0, z: 0 };
it('zdraví krátce a až po rozchodu pozdrav obnoví', () => {
  const p = { ...origin } as typeof origin & Attention;
  expect(attention(p, origin, true, null, 1)).toBe(origin);
  expect(attention(p, origin, true, null, 2)).toBeNull();
  attention(p, { ...origin, x: 5 }, true, null, 3);
  expect(attention(p, origin, true, null, 4)).toBe(origin);
  expect(attention(p, { ...origin, y: 6 }, true, null, 4)).toBeNull();
});
it('kolo dostane prostor bez pozdravu, za sirénou se ohlédne jen krátce', () => {
  const p = { ...origin }, car = { ...origin, x: 12 };
  expect(personalSpace(true, true)).toBeGreaterThan(personalSpace(false, false));
  expect(attention(p, origin, false, car, 1)).toBe(car);
  expect(attention(p, origin, false, car, 3)).toBeNull();
  expect(attention(p, origin, false, { ...car, x: 60 }, 4)).toBeNull();
});
it('předvídá jen přijíždějící kolo, ne odjíždějící ani teleport', () => {
  expect(passingDistance(5, 1, 10, 0)).toBe(1);
  expect(passingDistance(5, 1, -10, 0)).toBeCloseTo(Math.hypot(5, 1));
  expect(passingDistance(5, 1, 200, 0)).toBeCloseTo(Math.hypot(5, 1));
});
