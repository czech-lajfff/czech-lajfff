import { describe, expect, it } from 'vitest';
import { courierStats } from '../../src/save/courierStats';

describe('obnova statistik kurýra', () => {
  it.each([undefined, null, {}, ''])('bez záznamu %j začne od nuly', raw => {
    expect(courierStats(raw)).toEqual({ deliveries: 0, ratingSum: 0, earned: 0, last: null });
  });

  it.each([-1, 0.5, '4', Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'neplatný čítač %s nevynuluje ostatní statistiky', earned => {
      const last = { stars: 1, reward: 0 };
      expect(courierStats({ deliveries: 1, ratingSum: 1, earned, last }))
        .toEqual({ deliveries: 1, ratingSum: 1, earned: 0, last });
    });

  it.each([{ stars: 0, reward: 10 }, { stars: 6, reward: 10 }, { stars: 5, reward: -1 }])(
    'vadné poslední doručení %j nezahodí součty', last => {
      expect(courierStats({ deliveries: 2, ratingSum: 9, earned: 90, last }))
        .toEqual({ deliveries: 2, ratingSum: 9, earned: 90, last: null });
    });
});
