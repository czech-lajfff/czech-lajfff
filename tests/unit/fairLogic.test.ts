import { describe, expect, it } from 'vitest';
import { coasterPose, FAIR_COASTER_PRICE, FAIR_COASTER_RIDE_SECONDS } from '../../src/attractions/fairLogic';

describe('Matějská pouť: horská dráha', () => {
  it('uses an explicitly estimated, single-ride fare and duration', () => {
    expect(FAIR_COASTER_PRICE).toBe(180);
    expect(FAIR_COASTER_RIDE_SECONDS).toBe(25);
  });

  it('closes the family-coaster loop at its low station', () => {
    const start = coasterPose(0, 100, -200, 4.5);
    const finish = coasterPose(1, 100, -200, 4.5);
    expect(start.x).toBeCloseTo(100);
    expect(start.z).toBeCloseTo(-218);
    expect(start.y).toBeCloseTo(6.7);
    expect(start.yaw).toBeCloseTo(Math.PI / 2);
    expect(finish.x).toBeCloseTo(start.x);
    expect(finish.y).toBeCloseTo(start.y);
    expect(finish.z).toBeCloseTo(start.z);
    expect(finish.yaw).toBeCloseTo(start.yaw);
  });

  it('climbs on the far side and returns finite, banked poses around the full lap', () => {
    const low = coasterPose(0, 0, 0, 0);
    const halfway = coasterPose(0.5, 0, 0, 0);
    expect(halfway.y).toBeGreaterThan(low.y + 5);
    for (let i = 0; i < 100; i++) {
      const pose = coasterPose(i / 100, 0, 0, 0);
      expect(Object.values(pose).every(Number.isFinite)).toBe(true);
      expect(Math.abs(pose.bank)).toBeLessThanOrEqual(0.18);
      expect(pose.y).toBeGreaterThanOrEqual(2.2);
      expect(pose.y).toBeLessThanOrEqual(8);
    }
    const wrapped = coasterPose(-0.25, 0, 0, 0);
    const equivalent = coasterPose(0.75, 0, 0, 0);
    expect(wrapped.x).toBeCloseTo(equivalent.x);
    expect(wrapped.y).toBeCloseTo(equivalent.y);
    expect(wrapped.z).toBeCloseTo(equivalent.z);
  });
});
