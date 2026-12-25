import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';
import { eyePitch, facing, hasEyeView, posedEye } from '../../src/vehicles/boatView';
import { Oars } from '../../src/vehicles/oars';
import { Paddling } from '../../src/vehicles/Paddling';

const eyeOf = (a: Avatar) => posedEye(a.bones, a.dims, new THREE.Vector3());

describe('pohled z očí na plavidlech', () => {
  it('jen na otevřených plavidlech bez kleku', () => {
    expect(['paddle', 'kayak', 'rowboat'].every(hasEyeView)).toBe(true);
    expect(['paddleboard', 'boat', 'plane', 'ebike', 'car'].some(hasEyeView)).toBe(false);
    expect(facing('rowboat')).toBe(Math.PI);
    expect(facing('kayak')).toBe(0);
  });

  for (const [state, rig, phase] of [
    ['kayak', { crank: null, crankR: 0, grip: null, paddle: new Paddling('kayak', [0, 0.02, -0.2]).rig() }, 0], ['pedalo', undefined, 0], ['rowboat', undefined, 0.37],
  ] as const) it(`${state}: oči nad rameny ve výšce sedící postavy a stejně i se staženým trupem`, () => {
    const a = new Avatar();
    a.animate(1 / 60, 1, state, rig, phase); a.animate(1, 1, state, rig, phase);
    a.root.updateMatrixWorld(true);
    const eye = eyeOf(a), head = a.bones[BONE.HEAD].getWorldPosition(new THREE.Vector3());
    expect(eye.y - head.y).toBeGreaterThan(0.12); expect(eye.y - head.y).toBeLessThan(0.3);
    expect(eye.y).toBeGreaterThan(0.65); expect(eye.y).toBeLessThan(1);
    expect(eye.z - head.z).toBeGreaterThan(0.03);
    a.firstPerson = true; a.animate(0, 1, state, rig, phase);
    expect(eyeOf(a).distanceTo(eye)).toBeLessThan(0.02);
    a.dispose();
  });

  it('veslař má ruce na rukojetích v obraze: v tahu při běžném sklonu, jindy po sklopení pohledu', () => {
    const a = new Avatar(), oars = new Oars(), camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 50);
    // kde na výšku obrazu ruka je (0 střed, 1 spodní okraj)
    const down = (phase: number, pitch: number): number => {
      const active = phase >= 0;
      oars.update(Infinity, { phase: Math.max(0, phase), count: 0, side: 0, active });
      for (let i = 0; i < 30; i++) a.animate(0.05, 0, 'rowboat', { crank: null, crankR: 0, grip: null, oars }, active ? phase : -1);
      camera.position.copy(eyeOf(a)); camera.rotation.set(-pitch, Math.PI, 0, 'YXZ'); camera.updateMatrixWorld(true);
      return Math.max(...oars.grips().map((g) => { const p = new THREE.Vector3(...g.at).project(camera); expect(p.z).toBeLessThan(1); return -p.y; }));
    };
    for (const phase of [0, 0.13, 0.25]) expect(down(phase, eyePitch('rowboat')), `fáze ${phase}`).toBeLessThan(0.85);
    for (let phase = 0; phase < 1; phase += 0.05) expect(down(phase, 0.75), `sklopený pohled, fáze ${phase.toFixed(2)}`).toBeLessThan(1);
    expect(down(-1, 0.75), 'klid').toBeLessThan(0.9);
    a.dispose();
  });
});
