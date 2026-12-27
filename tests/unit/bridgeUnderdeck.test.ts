import { describe, expect, it } from 'vitest';
import { BRIDGE_UNDERDECK_PROFILES, bridgeUnderdeckProfile, spanIntervals } from '../../src/world/bridgeUnderdeck';

describe('bridge underdeck profiles', () => {
  it('classifies all seven audited bridges by their structural family', () => {
    expect(Object.keys(BRIDGE_UNDERDECK_PROFILES)).toHaveLength(7);
    expect(bridgeUnderdeckProfile('Hlávkův most')?.structure).toBe('concrete-arch');
    expect(bridgeUnderdeckProfile('Štefánikův most')?.structure).toBe('concrete-arch');
    expect(bridgeUnderdeckProfile('Čechův most')?.structure).toBe('steel-arch');
    expect(bridgeUnderdeckProfile('Mánesův most')?.structure).toBe('concrete-arch');
    expect(bridgeUnderdeckProfile('most Legií')?.structure).toBe('stone-arch');
    expect(bridgeUnderdeckProfile('Jiráskův most')?.spanCount).toBe(6);
    expect(bridgeUnderdeckProfile('Palackého most')?.spanCount).toBe(8);
    expect(bridgeUnderdeckProfile('unknown')).toBeNull();
  });

  it('keeps Palacký bridge span lengths and counts the seven river arches plus bank arch', () => {
    const profile = bridgeUnderdeckProfile('Palackého most')!;
    expect(profile.spans).toEqual([27.2, 28.8, 30.4, 32, 30.4, 28.8, 27.2, 27.2]);
    expect(profile.spans!.slice(0, 7).reduce((a, b) => a + b, 0)).toBeCloseTo(204.8, 6);
    expect(profile.spans!.reduce((a, b) => a + b, 0)).toBeCloseTo(profile.bridgeLength!, 6);
  });

  it('distributes documented spans symmetrically without overlap or exceeding a short field', () => {
    const spans = [27.2, 28.8, 30.4, 32, 30.4, 28.8, 27.2];
    const intervals = spanIntervals(230.7, spans, 115.35);
    expect(intervals).toHaveLength(7);
    expect(intervals[0][0]).toBeCloseTo((230.7 - 204.8) / 2, 6);
    expect(intervals.at(-1)![1]).toBeCloseTo(230.7 - (230.7 - 204.8) / 2, 6);
    for (let i = 1; i < intervals.length; i++) expect(intervals[i][0]).toBeCloseTo(intervals[i - 1][1], 9);
    expect(spanIntervals(0, spans)).toEqual([]);
    expect(spanIntervals(10, [])).toEqual([]);
  });
});
