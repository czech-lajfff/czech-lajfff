import { expect, it } from 'vitest';
import { dispatchPlan, offerDelay, recentAverage, taxiKind } from './taxiDispatch';

it('hodnocení mění počet i délku nabídek', () => {
  expect(dispatchPlan(1, null, 12)).toEqual(['short', 'short']);
  expect(dispatchPlan(2, 4, 12)).toEqual(['short', 'long', 'short']);
  expect(dispatchPlan(3, 5, 12)).toHaveLength(5);
  expect(dispatchPlan(3, 2, 12)).toEqual(['short', 'short', 'short']);
  expect(dispatchPlan(1, 1, 12)).toEqual(['short']);
  expect(offerDelay(null)).toBeLessThan(offerDelay(3));
  expect(offerDelay(3)).toBeLessThan(offerDelay(2));
});

it('v noci přibudou noční jízdy a nový řidič nemá průměr', () => {
  expect(dispatchPlan(2, 4, 23)).toEqual(['night', 'long', 'night']);
  expect(dispatchPlan(1, null, 3)).toEqual(['night', 'night']);
  expect(recentAverage([5, 1])).toBeNull();
  expect(recentAverage([5, 4, 3])).toBe(4);
});

it('všechny druhy cestujících se vyskytnou', () => {
  expect(new Set([0.1, 0.4, 0.6, 0.75, 0.99].map(taxiKind))).toEqual(new Set(['hurry', 'plain', 'family', 'tour']));
});
