import { describe, expect, it } from 'vitest';
import { DRONE_BATTERY, droneBatteryAction, droneBatteryDrain, droneReturnCharge, stepDroneBattery } from '../../src/vehicles/droneBattery';

const still = { velocity: { x: 0, y: 0, z: 0 }, wind: { x: 0, y: 0, z: 0 } };
describe('drone battery', () => {
  it('lasts twenty minutes hovering in calm conditions', () => {
    expect(stepDroneBattery(1, still, 600)).toBeCloseTo(0.5);
    expect(stepDroneBattery(1, still, 1200)).toBe(0);
  });
  it('drains faster in wind and while climbing or moving', () => {
    expect(stepDroneBattery(1, { ...still, wind: { x: 5, y: 0, z: 0 } }, 600)).toBeLessThan(stepDroneBattery(1, still, 600));
    expect(stepDroneBattery(1, { ...still, velocity: { x: 8, y: 3, z: 0 } }, 600)).toBeLessThan(stepDroneBattery(1, still, 600));
  });
  it('returns earlier from farther away and accounts for headwind', () => {
    const near = droneReturnCharge(100, 0), far = droneReturnCharge(1000, 0);
    expect(far).toBeGreaterThan(near);
    expect(droneBatteryAction((near + far) / 2, 1000, 0)).toBe('return');
    expect(droneBatteryAction((near + far) / 2, 100, 0)).not.toBe('return');
    expect(droneReturnCharge(100, 4)).toBeGreaterThan(near);
    expect(droneReturnCharge(100, 8)).toBe(Infinity);
  });
  it('offers return at 20 percent and lands at 5 percent', () => {
    expect(droneBatteryAction(0.2, 0, 0)).toBe('offer-return');
    expect(droneBatteryAction(0.05, 100, 0)).toBe('land');
  });
});

describe('droneBatteryDrain', () => {
  it('hovering calm drains the baseline fraction and battery constants hold design values', () => {
    expect(DRONE_BATTERY).toMatchObject({
      hoverSeconds: 1200, speedCost: 0.35, climbCost: 0.5, windCost: 0.03, returnOffer: 0.2, landingReserve: 0.05,
    });
    expect(droneBatteryDrain(still)).toBeCloseTo(1 / 1200, 15);
  });

  it('horizontal speed adds cost scaled by speed against the horizontal limit', () => {
    // Plná horizontální rychlost (8 m/s) přidává speedCost celou: (1 + 0,35) / 1200.
    expect(droneBatteryDrain({ velocity: { x: 8, y: 0, z: 0 }, wind: { x: 0, y: 0, z: 0 } }))
      .toBeCloseTo(1.35 / 1200, 15);
    // Diagonála 4+3 počítá rychlost 5 m/s z obou vodorovných složek.
    expect(droneBatteryDrain({ velocity: { x: 4, y: 0, z: 3 }, wind: { x: 0, y: 0, z: 0 } }))
      .toBeCloseTo((1 + 0.35 * 5 / 8) / 1200, 15);
  });

  it('climbing costs extra while descending is free', () => {
    // Stoupání plnou rychlostí (3 m/s) přidává climbCost celou: (1 + 0,5) / 1200.
    expect(droneBatteryDrain({ velocity: { x: 0, y: 3, z: 0 }, wind: { x: 0, y: 0, z: 0 } }))
      .toBeCloseTo(1.5 / 1200, 15);
    expect(droneBatteryDrain({ velocity: { x: 0, y: -3, z: 0 }, wind: { x: 0, y: 0, z: 0 } }))
      .toBeCloseTo(1 / 1200, 15);
  });

  it('wind adds cost in a hover, but its vertical component is ignored', () => {
    expect(droneBatteryDrain({ ...still, wind: { x: 5, y: 0, z: 0 } })).toBeCloseTo(1.15 / 1200, 15);
    expect(droneBatteryDrain({ ...still, wind: { x: 0, y: 50, z: 0 } })).toBeCloseTo(1 / 1200, 15);
  });

  it('non-finite velocity and wind components are treated as zero', () => {
    const junk = {
      velocity: { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: 0 },
      wind: { x: Number.POSITIVE_INFINITY, y: 3, z: Number.NaN },
    };
    expect(droneBatteryDrain(junk)).toBeCloseTo(1 / 1200, 15);
  });
});
