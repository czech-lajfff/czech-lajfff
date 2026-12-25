import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Avatar } from '../../src/player/Avatar';
import { BONE, rimPoint, type RideRig } from '../../src/player/avatarPose';
import { posedEye } from '../../src/vehicles/boatView';
import { DECK_Y, HELM, HELM_SEAT, helmRim } from '../../src/vehicles/ultra/boatHelm';
import { packBoat } from '../../src/vehicles/ultra/shellPack';

describe('motorový člun Ultra', () => {
  const near = packBoat('near');
  it('drží rozměry jednoduchého modelu a strop trojúhelníků', () => {
    for (const [s, max] of [[near, 60_000], [packBoat('mid'), 12_000], [packBoat('far'), 1_600]] as const) {
      expect(s.solid.index.length / 3).toBeLessThan(max);
      expect(s.solid.position.every(Number.isFinite) && s.solid.normal.every(Number.isFinite)).toBe(true);
      const b = new THREE.Box3().setFromArray(s.solid.position);
      expect(Math.max(-b.min.x, b.max.x)).toBeLessThan(1.5);
      expect(b.max.z).toBeLessThan(5.2); expect(b.min.z).toBeGreaterThan(-4.8);
      // podjezdná výška pod mosty (Vehicles.drive) počítá s 3,4 m i s houpáním
      expect(b.max.y).toBeLessThan(3.1); expect(b.min.y).toBeLessThan(-0.3);
    }
    expect(near.screen![1]).toBeCloseTo(1.18, 1);
  });

  it('kormidelník má ruce na věnci, chodidla na podlaze a oči pod střechou', () => {
    const a = new Avatar();
    const rig: RideRig = { crank: null, crankR: 0, grip: null, recline: 0.04, wheelGrip: [0.18, HELM.hub[1] - HELM_SEAT[1], HELM.hub[2] - HELM_SEAT[2]],
      wheelRim: helmRim(0), footwell: [DECK_Y - HELM_SEAT[1], HELM.hub[2] - HELM_SEAT[2] + 0.2] };
    a.root.position.set(...HELM_SEAT);
    a.animate(1 / 60, 0, 'sit', rig); a.animate(1, 0, 'sit', rig);
    a.root.updateMatrixWorld(true);
    const eye = posedEye(a.bones, a.dims, new THREE.Vector3()).multiplyScalar(a.scale).add(a.root.position);
    const at = (b: number) => a.bones[b].getWorldPosition(new THREE.Vector3());
    const palm = (b: number) => a.bones[b].localToWorld(new THREE.Vector3(0, -(a.dims.forearm + a.dims.handLen * 0.5), 0));
    [BONE.L_FOREARM, BONE.R_FOREARM].forEach((b, side) => {
      const rim = rimPoint(helmRim(0), side as 0 | 1);
      expect(palm(b).distanceTo(new THREE.Vector3(...HELM.hub).add(new THREE.Vector3(...rim)))).toBeLessThan(0.13);
    });
    expect(at(BONE.L_FOOT).y).toBeGreaterThan(DECK_Y); expect(at(BONE.L_FOOT).y).toBeLessThan(DECK_Y + 0.16);
    expect(eye.y).toBeGreaterThan(1.45); expect(eye.y).toBeLessThan(1.95);
    a.dispose();
  });
});
