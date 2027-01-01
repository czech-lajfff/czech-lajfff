import { describe, expect, it } from 'vitest';
import { crossedStopLine, type StopLine } from '../../src/roads/roadGeometry';

// hodnoty z větvení na severním předmostí Čechova mostu (stopčáry se křížily do X)
const wide: StopLine = { x: -343.26, z: -696.81, h: 0.308, u0: -4, u1: 4, ctrl: 1 };
const narrow: StopLine = { x: -345.34, z: -695.16, h: 0.974, u0: -3, u1: 3, ctrl: 1 };

describe('křížící se stopčáry', () => {
  it('nakreslí jen širší z dvojice', () => {
    expect(crossedStopLine(narrow, [wide, narrow])).toBe(true);
    expect(crossedStopLine(wide, [wide, narrow])).toBe(false);
  });
  it('nechá čáry jiné křižovatky, rovnoběžné i jen se dotýkající', () => {
    expect(crossedStopLine(narrow, [{ ...wide, ctrl: 2 }, narrow])).toBe(false);
    expect(crossedStopLine(narrow, [{ ...narrow, x: -350, ctrl: 1, u0: -4, u1: 4 }, narrow])).toBe(false);
  });
  it('z dvou stejně širokých vynechá právě jednu', () => {
    const other = { ...narrow, u0: -4, u1: 4 }, hidden = [wide, other].filter((s) => crossedStopLine(s, [wide, other]));
    expect(hidden).toHaveLength(1);
  });
});
