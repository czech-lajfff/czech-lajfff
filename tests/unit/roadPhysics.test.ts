import { describe, expect, it } from 'vitest';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import {
  brakingDecelerationMps2, brakingDistanceM, brakingPitchRad, centreOfGravityHeightM, coastAccelerationMps2, cornerRollRad,
  driveAccelerationMps2, lateralLimitMps2, pedalAccelerationMps2, roadFriction, roadSpeedAfterStep, steeringAngleRad,
  turningRadiusM, vehicleMassKg,
} from '../../src/vehicles/roadPhysics';

describe('vehicle road physics', () => {
  it('uses representative measured grip for asphalt, snow, cobblestones and paving', () => {
    expect(roadFriction('asphalt')).toBe(0.8);
    expect(roadFriction('asphalt', 1)).toBe(0.55);
    expect(roadFriction('asphalt', 0, 1)).toBeCloseTo(0.2);
    expect(roadFriction('sett', 1)).toBeCloseTo(0.35);
    expect(roadFriction('paving', 1)).toBeCloseTo(0.35);
    expect(roadFriction('concrete', 1)).toBeCloseTo(0.7);
    expect(roadFriction('asphalt', -1, 2)).toBeCloseTo(0.2);
  });

  it('adds a fire tender water load to its mass and raises its centre of gravity', () => {
    const truck = BODY_SPECS.fire;
    expect(vehicleMassKg(truck, 4000)).toBe(15500);
    expect(vehicleMassKg(truck, -10)).toBe(11500);
    expect(vehicleMassKg(truck, Infinity)).toBe(11500);
    expect(centreOfGravityHeightM(truck, 4000)).toBeGreaterThan(truck.cgHeightM);
    expect(centreOfGravityHeightM(truck, 4000)).toBeCloseTo(1.316, 2);
  });

  it('derives acceleration from power and mass, with a smooth throttle and speed cap', () => {
    const car = BODY_SPECS.hatchback, truck = BODY_SPECS.fire;
    const carAccel = driveAccelerationMps2(car, 0, 0, 38, 0.8);
    expect(carAccel).toBeGreaterThan(driveAccelerationMps2(truck, 4000, 0, 26, 0.8));
    expect(driveAccelerationMps2(truck, 4000, 0, 26, 0.8))
      .toBeLessThan(driveAccelerationMps2(truck, 0, 0, 26, 0.8));
    expect(driveAccelerationMps2(car, 0, 38, 38, 0.8)).toBe(0);
    expect(pedalAccelerationMps2(car, 0, 0, 0.5, 38, 0.8)).toBeCloseTo(carAccel * 0.5);
    expect(pedalAccelerationMps2(car, 0, 20, -0.5, 38, 0.8)).toBeLessThan(0);
  });

  it('coasts to a stop from 50 and 130 km/h with consistent time and distance at 30 and 120 FPS', () => {
    const car = BODY_SPECS.hatchback;
    const coast = (kmh: number, fps: number) => {
      let v = kmh / 3.6, distance = 0, time = 0;
      for (let i = 0; i < fps * 120 && v !== 0; i++) {
        const next = roadSpeedAfterStep(car, 0, v, 0, 50, 0.8, 1 / fps);
        distance += Math.abs(v + next) / (2 * fps); time += 1 / fps; v = next;
      }
      expect(v).toBe(0);
      return { distance, time };
    };
    const slow = coast(50, 120), fast = coast(130, 120);
    // Plausible model ranges for a level road and the documented representative engine drag.
    expect(slow.time).toBeGreaterThan(20); expect(slow.time).toBeLessThan(32);
    expect(slow.distance).toBeGreaterThan(110); expect(slow.distance).toBeLessThan(220);
    expect(fast.time).toBeGreaterThan(45); expect(fast.time).toBeLessThan(80);
    expect(fast.distance).toBeGreaterThan(650); expect(fast.distance).toBeLessThan(1500);
    for (const [speed, reference] of [[50, slow], [-50, slow], [130, fast]] as const) {
      const coarse = coast(speed, 30);
      expect(Math.abs(coarse.time / reference.time - 1)).toBeLessThan(0.02);
      expect(Math.abs(coarse.distance / reference.distance - 1)).toBeLessThan(0.02);
    }
  });

  it('applies smooth resistance in both directions without crossing zero or changing full throttle', () => {
    const car = BODY_SPECS.hatchback, speed = 50 / 3.6;
    const coast = coastAccelerationMps2(car, 0, speed);
    expect(-coast).toBeGreaterThan(0.5); expect(-coast).toBeLessThan(0.8);
    expect(coastAccelerationMps2(car, 0, -speed)).toBeCloseTo(-coast);
    expect(coastAccelerationMps2(car, 0, 0)).toBe(0);
    const emptyFire = -coastAccelerationMps2(BODY_SPECS.fire, 0, speed);
    const loadedFire = -coastAccelerationMps2(BODY_SPECS.fire, 4000, speed);
    expect(emptyFire).toBeGreaterThan(0.5); expect(emptyFire).toBeLessThan(0.6);
    expect(loadedFire).toBeGreaterThan(0.4); expect(loadedFire).toBeLessThan(emptyFire);
    expect(roadSpeedAfterStep(car, 0, 0.01, 0, 50, 0.8, 1)).toBe(0);
    expect(roadSpeedAfterStep(car, 0, -0.01, 0, 50, 0.8, 1)).toBe(0);
    expect(roadSpeedAfterStep(car, 0, 0.01, -1, 50, 0.8, 1)).toBe(0);
    expect(roadSpeedAfterStep(car, 0, -0.01, 1, 50, 0.8, 1)).toBe(0);
    expect(roadSpeedAfterStep(car, 0, 0, -1, 50, 0.8, 0.1)).toBeLessThan(0);
    const full = driveAccelerationMps2(car, 0, speed, 50, 0.8);
    expect(pedalAccelerationMps2(car, 0, speed, 1, 50, 0.8)).toBe(full);
    expect(pedalAccelerationMps2(car, 0, speed, 0.5, 50, 0.8)).toBeCloseTo(full * 0.5 + coast * 0.5);
    expect(pedalAccelerationMps2(car, 0, -speed, -0.5, 50, 0.8))
      .toBeCloseTo(-full * 0.6 * 0.5 - coast * 0.5);
    expect(pedalAccelerationMps2(car, 0, 50, 1, 50, 0.8)).toBe(0);
  });

  it('uses friction and gross-rated brake force for stopping distance, not an arbitrary vehicle constant', () => {
    const car = BODY_SPECS.hatchback, speed = 20;
    const dry = brakingDecelerationMps2(car, 0, roadFriction('asphalt'));
    const wet = brakingDecelerationMps2(car, 0, roadFriction('asphalt', 1));
    const snow = brakingDecelerationMps2(car, 0, roadFriction('asphalt', 0, 1));
    const paving = brakingDecelerationMps2(car, 0, roadFriction('paving', 1));
    expect(dry).toBeGreaterThan(wet);
    expect(wet).toBeGreaterThan(snow);
    expect(paving).toBeLessThan(wet);
    expect(brakingDistanceM(speed, dry)).toBeLessThan(brakingDistanceM(speed, wet));
    expect(brakingDistanceM(speed, wet)).toBeLessThan(brakingDistanceM(speed, snow));
    expect(brakingDistanceM(speed, 0)).toBe(Infinity);

    const tanker = BODY_SPECS.fire;
    expect(brakingDecelerationMps2(tanker, 4000, 0.8)).toBeLessThan(brakingDecelerationMps2(tanker, 0, 0.8));
    // On packed snow the tyres, not the brake hardware, set the limit, so load cannot violate μg.
    expect(brakingDecelerationMps2(tanker, 4000, 0.2)).toBeCloseTo(0.2 * 9.80665);
  });

  it('limits steering by speed, wheelbase, grip and the load-dependent rollover margin', () => {
    const van = BODY_SPECS.van;
    const slowAngle = steeringAngleRad(van, 0, 2, 1, 0.8, van.wheelbase, van.track);
    const fastAngle = steeringAngleRad(van, 0, 20, 1, 0.8, van.wheelbase, van.track);
    expect(Math.abs(fastAngle)).toBeLessThan(Math.abs(slowAngle));
    const slowRadius = turningRadiusM(van, 0, 2, slowAngle, 0.8, van.wheelbase, van.track);
    const fastRadius = turningRadiusM(van, 0, 20, fastAngle, 0.8, van.wheelbase, van.track);
    expect(fastRadius).toBeGreaterThan(slowRadius);

    const truck = BODY_SPECS.fire;
    expect(lateralLimitMps2(0.8, truck.track, centreOfGravityHeightM(truck, 4000)))
      .toBeLessThan(lateralLimitMps2(0.8, truck.track, truck.cgHeightM));
    expect(steeringAngleRad(truck, 4000, 20, 1, 0.2, truck.wheelbase, truck.track))
      .toBeLessThan(steeringAngleRad(truck, 4000, 20, 1, 0.8, truck.wheelbase, truck.track));
  });

  it('shows heavier body roll and nose dive without rotating the collision position', () => {
    const tanker = BODY_SPECS.fire;
    const emptyRoll = cornerRollRad(tanker, 0, 3, tanker.track);
    const fullRoll = cornerRollRad(tanker, 4000, 3, tanker.track);
    expect(Math.abs(fullRoll)).toBeGreaterThan(Math.abs(emptyRoll));
    expect(brakingPitchRad(tanker, 4000, -5, tanker.wheelbase)).toBeGreaterThan(0);
    expect(brakingPitchRad(tanker, 4000, 5, tanker.wheelbase)).toBeLessThan(0);
    expect(brakingPitchRad(tanker, 4000, 0, tanker.wheelbase)).toBe(0);
  });
});
