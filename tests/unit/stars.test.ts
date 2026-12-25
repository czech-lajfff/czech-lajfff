import { describe, expect, it } from 'vitest';
import { starCount, starLimit } from '../../src/world/stars';

describe('hvězdy na noční obloze', () => {
  it('nad centrem jsou jich desítky, za městem stovky', () => {
    const half = (d: number) => starCount(starLimit(d)) / 2; // nad obzorem je polovina oblohy
    expect(half(0)).toBeGreaterThan(30);
    expect(half(0)).toBeLessThan(100);
    expect(half(9000)).toBeGreaterThan(300);
    expect(half(30000)).toBeGreaterThan(half(9000));
  });

  it('v celém centru je mez stejná a směrem ven neklesá', () => {
    expect(starLimit(2900)).toBe(starLimit(0));
    for (let d = 0; d < 40000; d += 500) expect(starLimit(d + 500)).toBeGreaterThanOrEqual(starLimit(d));
  });
});
