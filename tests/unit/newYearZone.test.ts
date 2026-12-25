import { expect, it } from 'vitest';
import { newYearZone } from '../../src/attractions/newYearZone';

it('chrání náměstí i most s nástupy, jen v hodinách oslav', () => {
  const clock = { today:{ y:2026, m:12, d:31, wd:4 }, hours:23.5 };
  for (const pos of [{ x:75,z:0 }, { x:-710,z:115 }]) {
    expect(newYearZone(clock, pos)).toBe(true);
    expect(newYearZone({ ...clock, hours:21.9 }, pos)).toBe(false);
    expect(newYearZone({ today:{ ...clock.today,m:1,d:1 }, hours:0.2 }, pos)).toBe(true);
  }
  expect(newYearZone(clock, { x:2500,z:1000 })).toBe(false);
});
