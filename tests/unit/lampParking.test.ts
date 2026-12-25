import { describe, expect, it } from 'vitest';
import { LampStyle, relocateLampForParking } from '../../src/city/lampLayout';
import { ParkingIndex } from '../../src/vehicles/parkingObstacles';

const lamp = { x: 0, z: 0, yaw: 0, style: LampStyle.Modern };
const slot = Float32Array.of(0, 0, Math.PI / 2);
const options = (parking: ParkingIndex) => ({ parking, tangent: [1, 0] as const, outward: [0, 1] as const, valid: () => true });

describe('parking-aware lamp relocation', () => {
  it('moves along the street within four metres and clears the whole footprint', () => {
    const parking = new ParkingIndex([slot]);
    const result = relocateLampForParking(lamp, options(parking));
    expect(result.lamp.x).toBeGreaterThan(0);
    expect(result.lamp.x).toBeLessThanOrEqual(4);
    expect(parking.conflicts(result.lamp.x, result.lamp.z, .21)).toEqual([]);
    expect(result.excluded).toEqual([]);
  });

  it('uses the sidewalk when the street candidates are blocked and retains the lamp if no candidate is valid', () => {
    const parking = new ParkingIndex([slot]);
    const result = relocateLampForParking(lamp, { ...options(parking), valid: (_x, z) => z > 0 && z < 3 });
    expect(result.lamp.z).toBeGreaterThan(0);
    expect(parking.conflicts(result.lamp.x, result.lamp.z, .21)).toEqual([]);
    expect(relocateLampForParking(lamp, { ...options(parking), valid: () => false })).toEqual({ lamp, excluded: ['0,0'] });
  });

  it('considers neighbouring tiles independent of their insertion order', () => {
    const neighbour = Float32Array.of(5, 0, Math.PI / 2);
    const a = new ParkingIndex([slot, neighbour]);
    const b = new ParkingIndex([neighbour, slot]);
    const first = relocateLampForParking(lamp, options(a));
    expect(first).toEqual(relocateLampForParking(lamp, options(b)));
    expect(a.conflicts(first.lamp.x, first.lamp.z, .21)).toEqual([]);
    expect(first.lamp.x).toBeLessThan(0);
  });

  it('leaves bridge lamps untouched', () => {
    const bridge = { ...lamp, bridge: true };
    expect(relocateLampForParking(bridge, options(new ParkingIndex([slot])))).toEqual({ lamp: bridge, excluded: [] });
  });
});

it('nevolá drahou kontrolu polohy pro kandidáty uvnitř stání', () => {
  const parking = new ParkingIndex([slot]);
  const checked: [number, number][] = [];
  const result = relocateLampForParking(lamp, { ...options(parking), valid: (x, z) => { checked.push([x, z]); return true; } });
  expect(checked.length).toBeGreaterThan(0);
  expect(checked.every(([x, z]) => parking.conflicts(x, z, .21).length === 0)).toBe(true);
  expect(result.excluded).toEqual([]);
});

it('optimalizované vyhledávání zachová přesné výsledky i vynechaná stání', () => {
  const slots = Float32Array.of(0, 0, 0, 5, 1, 1.2, -4, -2, 2.4, 8, 0, .7);
  const index = new ParkingIndex([slots]);
  for (let x = -6; x <= 10; x += .5) for (let z = -4; z <= 4; z += 1) {
    const rec = { ...lamp, x, z };
    const args = { tangent: [1, 0] as const, outward: [0, 1] as const, valid: (a: number, b: number) => a < 7 && b < 3 };
    const baseline = relocateLampForParking(rec, { ...args, parking: { conflicts: (a, b, r) => index.conflicts(a, b, r) } });
    const optimized = relocateLampForParking(rec, { ...args, parking: index });
    expect(JSON.stringify(optimized)).toBe(JSON.stringify(baseline));
  }
});
