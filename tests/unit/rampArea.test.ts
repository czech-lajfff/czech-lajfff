import { describe, expect, it } from 'vitest';
import { inRampArea, rampFloorAt, RING_RAMP_CUTS } from '../../src/roads/ringPortals';

describe('oblast sjezdů', () => {
  it('obsahuje každý výřez sjezdu a vzdálené místo vynechá', () => {
    for (const [ax, az, bx, bz] of RING_RAMP_CUTS) {
      const x = (ax + bx) / 2, z = (az + bz) / 2;
      expect(inRampArea(x, z)).toBe(true);
      expect(rampFloorAt(x, z, Infinity)).toBeDefined();
    }
    expect(inRampArea(0, 0)).toBe(false);
  });
});
