import { describe, expect, it } from 'vitest';
import { parkingBodiesOverlap } from '../../src/vehicles/parkingBodies';

describe('kolize karoserií na parkovacích místech', () => {
  const overlap = (forward: number, side: number, delta = 0) => parkingBodiesOverlap(forward, side, delta, 2.35, 0.93, 2.35, 0.93);

  it('ponechá sousední auto v příčné a 45° šikmé řadě', () => {
    expect(overlap(0, 2.5)).toBe(false);
    expect(overlap(2.5, 2.5)).toBe(false);
  });

  it('odklidí podélně i kolmo zasahující karoserii včetně malé rezervy', () => {
    expect(overlap(4.72, 0)).toBe(true);
    expect(overlap(4.76, 0)).toBe(false);
    expect(overlap(0, 3.2, Math.PI / 2)).toBe(true);
    expect(overlap(0, 3.4, Math.PI / 2)).toBe(false);
  });
});
