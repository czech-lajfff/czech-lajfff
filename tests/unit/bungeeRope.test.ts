import { describe, expect, it } from 'vitest';
import { BUNGEE_DAMPING_RATIO, BUNGEE_EXTENSION_RATIO, bungeeDamping, bungeeLoad, bungeeRig, bungeeStiffness, stepBungee } from '../../src/physics/bungeeRope';

const anchor = { x: 0, y: 52.2, z: 0 };

describe('bungee rope mechanics', () => {
  it('calibrates equivalent stiffness from mass, cord length, and target extension', () => {
    const rig = bungeeRig(75, 13);
    expect(rig.stiffness).toBeCloseTo(60.28, 1);
    expect(rig.damping).toBeCloseTo(10.8, 1);
    expect(rig.damping).toBeCloseTo(bungeeDamping(75, rig.stiffness, BUNGEE_DAMPING_RATIO), 10);
    expect(bungeeStiffness(150, 13)).toBeCloseTo(rig.stiffness * 2, 10);
    expect(BUNGEE_EXTENSION_RATIO).toBe(2.6);
  });

  it('falls freely while slack and applies an inward force only after extension', () => {
    const rig = { ...bungeeRig(75, 13), damping: 0 };
    const slack = { position: { x: 0, y: 40, z: 0 }, velocity: { x: 0, y: 0, z: 0 } };
    const free = stepBungee(slack, anchor, rig, 0.1);
    expect(free.velocity.y).toBeCloseTo(-0.981, 8);
    expect(free.position.y).toBeCloseTo(39.9019, 8);

    const stretched = { position: { x: 0, y: 37.2, z: 0 }, velocity: { x: 0, y: 0, z: 0 } };
    const load = bungeeLoad(stretched, anchor, rig);
    expect(load.extension).toBeCloseTo(2, 8);
    expect(load.tension).toBeCloseTo(rig.stiffness * 2, 8);
    expect(stepBungee(stretched, anchor, rig, 0.1).velocity.y).toBeGreaterThan(free.velocity.y);
  });

  it('cannot push when the stretched cord is contracting too quickly', () => {
    const rig = { ...bungeeRig(75, 13), damping: 100 };
    const contracting = { position: { x: 0, y: 37.2, z: 0 }, velocity: { x: 0, y: 5, z: 0 } };
    expect(bungeeLoad(contracting, anchor, rig).tension).toBe(0);
    expect(stepBungee(contracting, anchor, rig, 1 / 60).velocity.y).toBeLessThan(5);
  });

  it('keeps the jumper clear of the ground and damps the swing over several rebounds', () => {
    const rig = bungeeRig(75, 13);
    let state = { position: { x: 0, y: 51.4, z: 0 }, velocity: { x: 1.25, y: -0.25, z: 0 } };
    let lowest = state.position.y, peakG = 0;
    const energy = () => {
      const extension = Math.max(0, Math.hypot(state.position.x - anchor.x, state.position.y - anchor.y, state.position.z - anchor.z) - rig.restLength);
      return 0.5 * rig.massKg * (state.velocity.x ** 2 + state.velocity.y ** 2 + state.velocity.z ** 2)
        + rig.massKg * rig.gravity * (state.position.y - anchor.y) + 0.5 * rig.stiffness * extension ** 2;
    };
    const initialEnergy = energy();
    for (let i = 0; i < 40 * 60; i++) {
      const load = bungeeLoad(state, anchor, rig);
      peakG = Math.max(peakG, load.tension / (rig.massKg * rig.gravity));
      state = stepBungee(state, anchor, rig, 1 / 60);
      lowest = Math.min(lowest, state.position.y);
    }
    expect(lowest).toBeGreaterThan(4);
    expect(peakG).toBeGreaterThan(2.3);
    expect(peakG).toBeLessThan(2.55);
    expect(energy()).toBeLessThan(initialEnergy - 100);
    expect(Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z)).toBeLessThan(2.5);
  });
});
