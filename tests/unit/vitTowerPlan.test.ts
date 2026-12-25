import { describe, expect, it } from 'vitest';
import {
  VIT_TOWER_GALLERY_HEIGHT, VIT_TOWER_RADIUS, VIT_TOWER_START_ANGLE, VIT_TOWER_STEP_ANGLE,
  VIT_TOWER_STEP_RISE, VIT_TOWER_STEPS, vitTowerGroundAt, vitTowerPathAngle, vitTowerStepAt,
} from '../../src/interiors/vitTowerPlan';

const atStep = (step: number) => {
  const a = VIT_TOWER_START_ANGLE + step * VIT_TOWER_STEP_ANGLE;
  return { x: Math.cos(a) * VIT_TOWER_RADIUS, z: Math.sin(a) * VIT_TOWER_RADIUS };
};

describe('Great South Tower spiral staircase', () => {
  it('has 287 ascending treads and a gallery 56 m above the base', () => {
    const bottom = atStep(0), top = atStep(VIT_TOWER_STEPS);
    expect(VIT_TOWER_STEPS).toBe(287);
    expect(VIT_TOWER_STEP_RISE * VIT_TOWER_STEPS).toBeCloseTo(VIT_TOWER_GALLERY_HEIGHT, 10);
    expect(vitTowerGroundAt(bottom.x, bottom.z, 0)).toBe(0);
    expect(vitTowerGroundAt(top.x, top.z, VIT_TOWER_GALLERY_HEIGHT)).toBeCloseTo(VIT_TOWER_GALLERY_HEIGHT, 8);
  });

  it('distinguishes overlapping turns using the player height', () => {
    const samePosition = atStep(0);
    expect(vitTowerStepAt(samePosition.x, samePosition.z, 0)).toBe(0);
    expect(vitTowerStepAt(samePosition.x, samePosition.z, 22.4)).toBe(115); // Two turns are 114.8 angles; the tread underfoot is 115 rises up.
    expect(vitTowerStepAt(samePosition.x, samePosition.z, VIT_TOWER_GALLERY_HEIGHT)).toBe(VIT_TOWER_STEPS);
  });

  it('places the walkable surface on top of each tread, one rise above its lower edge', () => {
    const angle = (rad: number) => ({ x: Math.cos(rad) * VIT_TOWER_RADIUS, z: Math.sin(rad) * VIT_TOWER_RADIUS });
    const first = angle(VIT_TOWER_START_ANGLE + 0.5 * VIT_TOWER_STEP_ANGLE);
    expect(vitTowerStepAt(first.x, first.z, VIT_TOWER_STEP_RISE)).toBe(1);
    expect(vitTowerGroundAt(first.x, first.z, VIT_TOWER_STEP_RISE)).toBeCloseTo(VIT_TOWER_STEP_RISE, 8);
    const last = angle(VIT_TOWER_START_ANGLE + (VIT_TOWER_STEPS - 0.5) * VIT_TOWER_STEP_ANGLE);
    expect(vitTowerStepAt(last.x, last.z, VIT_TOWER_GALLERY_HEIGHT)).toBe(VIT_TOWER_STEPS);
    expect(vitTowerGroundAt(last.x, last.z, VIT_TOWER_GALLERY_HEIGHT)).toBeCloseTo(VIT_TOWER_GALLERY_HEIGHT, 8);
  });

  it('clamps the player to the bottom and gallery landings', () => {
    const before = atStep(0);
    const after = atStep(VIT_TOWER_STEPS);
    const below = { x: Math.cos(VIT_TOWER_START_ANGLE - 0.1) * VIT_TOWER_RADIUS, z: Math.sin(VIT_TOWER_START_ANGLE - 0.1) * VIT_TOWER_RADIUS };
    const above = { x: Math.cos(VIT_TOWER_START_ANGLE + VIT_TOWER_STEPS * VIT_TOWER_STEP_ANGLE + 0.1) * VIT_TOWER_RADIUS,
      z: Math.sin(VIT_TOWER_START_ANGLE + VIT_TOWER_STEPS * VIT_TOWER_STEP_ANGLE + 0.1) * VIT_TOWER_RADIUS };
    expect(vitTowerPathAngle(below.x, below.z, 0)).toBeCloseTo(VIT_TOWER_START_ANGLE, 8);
    expect(vitTowerPathAngle(above.x, above.z, VIT_TOWER_GALLERY_HEIGHT)).toBeCloseTo(VIT_TOWER_START_ANGLE + VIT_TOWER_STEPS * VIT_TOWER_STEP_ANGLE, 8);
    expect(vitTowerStepAt(before.x, before.z, 0)).toBe(0);
    expect(vitTowerStepAt(after.x, after.z, VIT_TOWER_GALLERY_HEIGHT)).toBe(VIT_TOWER_STEPS);
  });
});
