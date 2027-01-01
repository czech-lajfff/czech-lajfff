import { describe, expect, it } from 'vitest';
import { STEFANIK_WALK, stefanikWalkRamp } from '../../src/world/streetLevels';

describe('chodník 856871032 před Štefánikovým mostem', () => {
  const { from, to, low, deck, end, tail } = STEFANIK_WALK;
  it('stoupá od úrovně ulice až na desku bez schodu a mírně', () => {
    expect(stefanikWalkRamp(from)).toBeCloseTo(low);
    expect(stefanikWalkRamp(to)).toBeCloseTo(deck);
    expect(stefanikWalkRamp(end)).toBeCloseTo(deck);
    for (let x = from; x + 0.5 <= end; x += 0.5) {
      const rise = stefanikWalkRamp(x + 0.5) - stefanikWalkRamp(x);
      expect(rise).toBeGreaterThanOrEqual(0);
      expect(rise / 0.5).toBeLessThan(0.09);
    }
  });
  it('za koncem klesá bez skoku', () => {
    for (let x = end; x + 0.5 <= end + tail; x += 0.5) expect(stefanikWalkRamp(x) - stefanikWalkRamp(x + 0.5)).toBeCloseTo(0.125);
  });
  it('jinde výšku chodníku neurčuje', () => {
    expect(stefanikWalkRamp(from - 0.1)).toBe(-Infinity);
    expect(stefanikWalkRamp(end + tail + 0.1)).toBe(-Infinity);
  });
});
