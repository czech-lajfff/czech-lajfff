import { describe, expect, it } from 'vitest';
import { shouldPlayHourlyBell } from '../../src/audio/titleAmbienceLogic';

describe('title panorama hourly bell', () => {
  it('rings once when continuous Prague time crosses a full hour', () => {
    const before = Date.UTC(2026, 5, 14, 9, 59, 59) / 1000;
    expect(shouldPlayHourlyBell(before, before + 2)).toBe(true);
  });

  it('does not ring on activation, within an hour, or for backwards time', () => {
    expect(shouldPlayHourlyBell(null, 3600)).toBe(false);
    expect(shouldPlayHourlyBell(3600, 3600.1)).toBe(false);
    expect(shouldPlayHourlyBell(3601, 3600)).toBe(false);
  });

  it('does not replay a missed bell after a hidden-tab or long-pause gap', () => {
    expect(shouldPlayHourlyBell(3599, 3601, 120)).toBe(true);
    expect(shouldPlayHourlyBell(3479, 3601, 120)).toBe(false);
    expect(shouldPlayHourlyBell(3599, 3601, 0)).toBe(false);
  });

  it('ignores invalid clock values', () => {
    expect(shouldPlayHourlyBell(Number.NaN, 3600)).toBe(false);
    expect(shouldPlayHourlyBell(3599, Number.POSITIVE_INFINITY)).toBe(false);
  });
});
