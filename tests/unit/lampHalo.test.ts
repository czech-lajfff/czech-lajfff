import { describe, expect, it } from 'vitest';
import { LAMP_GLOW_HALF_RADIUS, lampHaloExponent } from '../../src/world/lampLight';

const { core, halo } = LAMP_GLOW_HALF_RADIUS;
const intensity = (r: number, halfRadius: number): number => 2 ** (r ** 2 * lampHaloExponent(halfRadius));

describe('Profil záře lucerny', () => {
  it('klesne na polovinu na zadaném poloměru a vně něj dál slábne', () => {
    for (const halfRadius of [core, halo]) {
      expect(intensity(0, halfRadius)).toBe(1);
      expect(intensity(halfRadius, halfRadius)).toBeCloseTo(0.5);
      expect(intensity(2 * halfRadius, halfRadius)).toBeCloseTo(1 / 16);
    }
  });

  it('měkký závoj je širší než jádro a na hraně billboardu je pod prahem vykreslení', () => {
    expect(intensity(0.4, halo)).toBeGreaterThan(0.3);
    expect(intensity(0.4, core)).toBeLessThan(0.001);
    expect(0.9 * intensity(1, halo) + 0.8 * intensity(1, core)).toBeLessThan(0.002);
  });
});
