import { describe, expect, it } from 'vitest';
import { shopLitShare, windowLitShare } from '../../src/world/windowLights';

describe('rozsvícená okna podle hodiny', () => {
  it('večer svítí víc oken než po půlnoci, ve 3 h nejméně', () => {
    expect(windowLitShare(19)).toBeGreaterThan(0.45);
    expect(windowLitShare(2)).toBeLessThan(windowLitShare(23));
    expect(windowLitShare(3)).toBeLessThanOrEqual(0.1);
    expect(windowLitShare(24)).toBeCloseTo(windowLitShare(0));
  });
  it('podíl je spojitý a v mezích', () => {
    for (let h = 0; h < 24; h += 0.25) {
      const a = windowLitShare(h), b = windowLitShare(h + 0.25);
      expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThanOrEqual(1);
      expect(Math.abs(a - b)).toBeLessThan(0.05);
    }
  });
  it('výlohy: večer ano, v noci jen výjimečně', () => {
    expect(shopLitShare(18)).toBeCloseTo(0.55);
    expect(shopLitShare(2)).toBeCloseTo(0.12);
    expect(shopLitShare(22.5)).toBeCloseTo(0.12);
    expect(shopLitShare(6.5)).toBeGreaterThan(0.12);
  });
});
