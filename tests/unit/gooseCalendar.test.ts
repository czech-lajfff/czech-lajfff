import { expect, it } from 'vitest';
import { goosePass } from '../../src/city/gooseCalendar';

it('přelet prochází centrem jednou v krátkém okně tahu, v létě ani den poté ne', () => {
  const t = (10 * 60 + 29 * 17 % 240) * 60;
  for (const month of [2, 9, 10]) {
    expect(goosePass(month, 29, t)).toBe(0);
    expect(goosePass(month, 29, t + 10)).toBe(160);
    expect(goosePass(month, 29, t - 361)).toBeNull();
    expect(goosePass(month, 29, t + 361)).toBeNull();
    expect(goosePass(month, 30, t)).toBeNull();
  }
  for (const m of [0, 3, 5, 8, 11]) expect(goosePass(m, 29, t)).toBeNull();
  expect(goosePass(1, 21, (600 + 21 * 17 % 240) * 60)).toBe(0);
  expect(goosePass(1, 17, (600 + 17 * 17 % 240) * 60)).toBeNull();
});
