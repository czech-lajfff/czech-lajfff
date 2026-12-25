import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import { aimHand, curlHand, GRASP, palmPoint, reachArm } from '../../src/people/ultra/ultraReach';
import { BONE, newPose, skiGrips, skiPose, skiStride } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { SKI_CYCLE, skiPole } from '../../src/player/skiMotion';

const rest = (id: string): number[][] => {
  const b = readFileSync(`public/people-ultra/${id}.glb`);
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones;
};
const adults = BODIES.map((b, body) => ({ b, body })).filter(({ b }) => b.kind !== 'child');
const STATES = ['skiClassic', 'skiDouble', 'skiDownhill', 'skiPlow'] as const;
const v = () => new THREE.Vector3();

describe('nohy na lyžích', () => {
  it('na kraji cesty stojí každá bota ve výšce své lyže', () => {
    for (const { b, body } of adults) for (const state of STATES) for (const phase of [0, 0.25, 0.5, 0.75]) {
      const d = bodyDims(body), ankles = (feet: [number, number]) => {
        const bones = makeBones(d), root = new THREE.Group(), out = newPose();
        root.add(bones[0]);
        skiPose(d, state, phase, out, skiGrips(d, state, phase), feet);
        bones.forEach((o, i) => o.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
        root.updateMatrixWorld(true);
        return [BONE.L_FOOT, BONE.R_FOOT].map((f) => bones[f].getWorldPosition(v()).y);
      };
      const flat = ankles([0, 0]);
      for (const feet of [[-0.09, 0], [0, -0.09], [0.09, 0]] as [number, number][]) ankles(feet).forEach((y, i) =>
        expect(Math.abs(y - flat[i] - feet[i]), `${b.id} ${state} ${phase} ${feet}`).toBeLessThan(0.015));
    }
  });
});

describe('klasický krok', () => {
  const steps = Array.from({ length: 200 }, (_, i) => (i + 0.5) / 200);

  it('ruka a noha téže strany jdou proti sobě', () => {
    for (const { b, body } of adults) for (const phase of steps) {
      const d = bodyDims(body), bones = makeBones(d), root = new THREE.Group(), out = newPose(), grips = skiGrips(d, 'skiClassic', phase);
      root.add(bones[0]);
      skiPose(d, 'skiClassic', phase, out, grips);
      bones.forEach((o, i) => o.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
      bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
      root.updateMatrixWorld(true);
      const hand = grips[0].at[2] - grips[1].at[2], foot = bones[BONE.L_FOOT].getWorldPosition(v()).z - bones[BONE.R_FOOT].getWorldPosition(v()).z;
      if (Math.abs(hand) > 0.03 * d.height) expect(hand * foot, `${b.id} ${phase}`).toBeLessThan(0);
      for (const side of [0, 1]) expect((grips[side].at[2] - 0.24 * d.height) * skiStride(phase, side).z, `${phase} ${side}`).toBeLessThanOrEqual(1e-9);
    }
  });

  it('odráží se ze stojící lyže při zapíchnuté opačné holi, patu zvedá až vzadu', () => {
    let kick = 0;
    for (const phase of steps) for (const side of [0, 1]) {
      const at = skiStride(phase, side), next = skiStride(phase + 0.005, side), slip = ((next.z - at.z) * 1.75) / 0.005 + SKI_CYCLE.classic;
      expect(Math.abs(next.z - at.z)).toBeLessThan(0.006);
      if (at.z > 0.1) expect(at.heel, `${phase}`).toBeLessThan(0.05);
      if (Math.abs(slip) > 0.02) continue;
      kick++;
      expect(skiPole(phase * SKI_CYCLE.classic, 'classic', 1 - side).lift, `${phase} ${side}`).toBe(0);
    }
    expect(kick / 400).toBeGreaterThan(0.14);
    expect(skiStride(0.2, 0).heel).toBeGreaterThan(0.6);
  });
});

describe('ruce na holích', () => {
  it('dlaň základní i podrobné postavy leží na madle, prsty ho obemknou a jdou kolmo na hůl', () => {
    for (const { b, body } of adults) for (const state of STATES) for (const phase of [0, 0.25, 0.5, 0.75]) {
      const d = bodyDims(body), bones = makeBones(d), root = new THREE.Group(), out = newPose();
      root.add(bones[0]);
      const tips: [[number, number, number], [number, number, number]] = [[0.34, -0.05, 0.3], [-0.34, 0.05, -0.5]];
      const grips = skiGrips(d, state, phase, tips);
      skiPose(d, state, phase, out, grips);
      bones.forEach((o, i) => o.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
      bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
      root.updateMatrixWorld(true);
      const label = `${b.id} ${state} ${phase}`;
      for (let i = 0; i < 2; i++) {
        const l = d.forearm + d.handLen / 2, palm = bones[i ? BONE.R_FOREARM : BONE.L_FOREARM].localToWorld(v().set((i ? -1 : 1) * Math.sin(d.armTilt) * l, -Math.cos(d.armTilt) * l, 0));
        expect(palm.distanceTo(v().set(...grips[i].at)), label).toBeLessThan(0.01);
      }
      const rig = extendSkeleton(bones, rest(BODIES[body].id));
      for (let i = 0; i < 2; i++) {
        const g = grips[i], fingers = v().set(...g.fingers), side = v().set(...g.palm), at = v().set(...g.at), axis = at.clone().sub(v().set(...tips[i])).normalize();
        expect(Math.abs(fingers.dot(axis)), label).toBeLessThan(1e-6);
        expect(fingers.z, label).toBeGreaterThan(0.3);
        const wrist = at.clone().addScaledVector(fingers, -GRASP.along).addScaledVector(side, -GRASP.off);
        reachArm(rig.bones, i, wrist, aimHand(new THREE.Quaternion(), rig.bones, i, fingers, side));
        curlHand(rig.bones, i, g.curl);
        root.updateMatrixWorld(true);
        expect(palmPoint(v(), rig.bones, i).distanceTo(at), label).toBeLessThan(0.01);
        // klouby prstů jsou těsně u madla, zápěstí na druhé straně
        const off = (name: Parameters<typeof ultraBone>[0]) => { const p = rig.bones[ultraBone(name)].getWorldPosition(v()).sub(at); return p.addScaledVector(axis, -p.dot(axis)); };
        const knuckle = off(i ? 'R_FINGERS' : 'L_FINGERS'), tipJoint = off(i ? 'R_FINGERTIPS' : 'L_FINGERTIPS');
        expect(knuckle.length(), label).toBeLessThan(0.06);
        expect(tipJoint.length(), label).toBeLessThan(0.06);
        expect(tipJoint.dot(fingers), label).toBeGreaterThan(0);
      }
    }
  });
});
