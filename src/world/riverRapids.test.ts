import { describe, expect, it } from 'vitest';
import { TROJA_CHANNEL_AXIS, TROJA_CHANNEL_DROP_M, TROJA_CHANNEL_LENGTH_M, TROJA_CHANNEL_WIDTH_M, trojaCurrentSpeed, trojaWaveHeight } from './river';

describe('Troja slalom current profile', () => {
  it('records the sourced channel dimensions and a continuous centreline', () => {
    expect(TROJA_CHANNEL_WIDTH_M).toBe(12);
    expect(TROJA_CHANNEL_LENGTH_M).toBe(410);
    expect(TROJA_CHANNEL_DROP_M).toBe(3.6);
    expect(TROJA_CHANNEL_AXIS.length).toBeGreaterThan(5);
    expect(TROJA_CHANNEL_AXIS.every((p, i) => i === 0 || Math.hypot(p[0] - TROJA_CHANNEL_AXIS[i - 1][0], p[1] - TROJA_CHANNEL_AXIS[i - 1][1]) > 0)).toBe(true);
  });

  it('increases downstream without extrapolating beyond the course', () => {
    const start = trojaCurrentSpeed(0), mid = trojaCurrentSpeed(0.5), end = trojaCurrentSpeed(1);
    expect(start).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(start);
    expect(end).toBeGreaterThan(mid);
    expect(trojaCurrentSpeed(-2)).toBe(start);
    expect(trojaCurrentSpeed(4)).toBe(end);
  });

  it('keeps animated wave amplitude small and finite', () => {
    const h = trojaWaveHeight(155, 2);
    expect(Number.isFinite(h)).toBe(true);
    expect(Math.abs(h)).toBeLessThan(0.25);
    expect(trojaWaveHeight(NaN, 0)).toBe(0);
  });
});
