import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { BODIES, PIVOTS, proportions } from '../../src/people/archetypes';
import { buildFigure } from '../../src/people/figure';
import { generatePerson } from '../../src/people/generator';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { pedPose } from '../../src/people/ultra/ultraPedPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { BONE, newPose, type PoseOut } from '../../src/player/avatarPose';
import { ARMS, JOINT, STANCES, STATE, poseVertexState, stancePose, stanceVariant, type Stance } from '../../src/people/rig';

const full = (v: number, arms = 0): Stance => [v, arms, 1, 1];
const pose = (stance: Stance, state: number, point: number[], joint: number = JOINT.NONE, prev = state, blend = 1) => {
  const p = [...point], n = [0, 0, 1];
  poseVertexState(PIVOTS, joint, prev, state, blend, 0.7, 0, p, n, false, false, 0, stance);
  return p;
};

describe('postoj stojících', () => {
  const H = proportions(BODIES[0]);

  it('vybírá se z neměnných rysů: stejný vstup dá stejný postoj a lidé se liší', () => {
    const seen = new Set<string>(), arms = new Set<number>();
    for (let i = 0; i < 80; i++) {
      const v = stanceVariant(0xc08060 + i * 7, 0x302010 + i * 13, 0.96 + i / 500);
      expect(stanceVariant(0xc08060 + i * 7, 0x302010 + i * 13, 0.96 + i / 500)).toEqual(v);
      seen.add(String(v[0])); arms.add(v[1]);
      expect(v[2]).toBeLessThanOrEqual(1);
    }
    expect(seen.size).toBe(STANCES.length);
    expect(arms.size).toBe(ARMS.length);
    for (const [shift, , head] of STANCES) { expect(Math.abs(shift)).toBeLessThanOrEqual(0.05); expect(Math.abs(head)).toBeLessThanOrEqual(25 * Math.PI / 180 + 0.001); }
  });

  it('chodidla skutečné postavy zůstávají na zemi, koleno odlehčené nohy jde vpřed a hlava se natočí', () => {
    const g = buildFigure(0, 0), at = g.attributes.position, rig = g.attributes.aRig;
    for (let v = 1; v < STANCES.length; v++) {
      for (const state of [STATE.STAND, STATE.WAIT]) {
        let low = 0, slip = 0, lift = 0, knee = 0;
        for (let i = 0; i < at.count; i++) {
          const point = [at.getX(i), at.getY(i), at.getZ(i)], joint = rig.getX(i), a = pose(full(v), state, point, joint), b = pose(full(0), state, point, joint);
          if (point[1] < 0.03) { low++; slip = Math.max(slip, Math.hypot(a[0] - b[0], a[2] - b[2])); lift = Math.max(lift, Math.abs(a[1] - b[1])); }
          else if (point[1] < H.hipY * 0.6) knee = Math.max(knee, a[2] - b[2]);
        }
        expect(low).toBeGreaterThan(0);
        expect(slip).toBeLessThan(0.02);
        expect(lift).toBeLessThan(0.01);
        expect(knee).toBeGreaterThan(0.05);
        const pelvis = [0, H.hipY, 0];
        expect(Math.abs(pose(full(v), state, pelvis)[0] - pose(full(0), state, pelvis)[0])).toBeGreaterThan(0.025);
        const nose = pose(full(v), state, [0, H.headY, H.headR]), nape = pose(full(v), state, [0, H.headY, -H.headR]);
        expect(Math.abs(nose[0] - nape[0])).toBeGreaterThan(0.012);
      }
    }
  });

  it('chůze, běh, sed a jízda zůstávají beze změny', () => {
    for (const state of [STATE.WALK, STATE.RUN, STATE.SIT, STATE.DRIVE, STATE.DOWN, STATE.LIE])
      for (let v = 1; v < STANCES.length; v++) expect(stancePose(full(v), state, state, 1).filter((x, i) => i !== 5 && x !== 0)).toEqual([]);
  });

  it('řeč a poslech jen přenesou váhu, pohled na protějšek nechají', () => {
    for (const state of [STATE.TALK, STATE.LISTEN]) {
      const [shift, turn, head, roll, bend, , arms] = stancePose(full(2), state, state, 1);
      expect(Math.abs(shift)).toBeGreaterThan(0);
      expect([turn, head, roll, bend, arms]).toEqual([0, 0, 0, 0, 0]);
    }
    // při čekání a poslechu je pokrčená pravá noha, váha nesmí jít na ni
    for (let v = 1; v < STANCES.length; v++) for (const state of [STATE.WAIT, STATE.LISTEN]) expect(stancePose(full(v), state, state, 1)[0]).toBeGreaterThan(0);
  });

  it('z chůze do stoje přechází plynule', () => {
    const at = [0, H.shoulderY, 0.1];
    let last: number[] | undefined, worst = 0;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const p = pose(full(1, 2), STATE.STAND, at, JOINT.NONE, STATE.WALK, Math.min(1, t));
      if (last) worst = Math.max(worst, Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]));
      last = p;
    }
    expect(worst).toBeLessThan(0.01);
  });

  it('kostra Ultra posune pánev stejně a kotníky nechá na místě', () => {
    const d = bodyDims(0), out = newPose(), base = newPose(), ankle = (o: PoseOut) => {
      const bones = makeBones(d);
      for (let i = 0; i < bones.length; i++) bones[i].rotation.set(o.rot[i * 3], o.rot[i * 3 + 1], o.rot[i * 3 + 2]);
      bones[BONE.PELVIS].position.set(o.pelvisX ?? 0, d.hipY + o.pelvisY, o.pelvisZ);
      if (o.freeDrop) bones[o.freeLeg ? BONE.R_THIGH : BONE.L_THIGH].position.y -= o.freeDrop;
      bones[BONE.PELVIS].updateMatrixWorld(true);
      return [BONE.L_FOOT, BONE.R_FOOT].map((b) => new Vector3().setFromMatrixPosition(bones[b].matrixWorld));
    };
    const ped = { state: STATE.STAND, prev: STATE.STAND, blend: 1, phase: 0, amp: 0, hold: 0, cycle: 1.4, time: 3 };
    pedPose(d, 0, ped, base);
    for (let v = 1; v < STANCES.length; v++) {
      pedPose(d, 0, { ...ped, stance: full(v) }, out);
      expect(out.pelvisX).toBeCloseTo(STANCES[v][0], 9);
      const still = ankle(base);
      ankle(out).forEach((a, i) => expect(a.distanceTo(still[i])).toBeLessThan(0.025));
    }
  });

  it('děti a senioři dají paže do polohy jen zčásti', () => {
    const weight = (gain: number) => stancePose([1, 2, gain, 1], STATE.STAND, STATE.STAND, 1)[6];
    expect(weight(1)).toBe(1);
    expect(weight(0.65)).toBe(1);
    expect(weight(0.55 * 0.65)).toBeCloseTo(0.55, 9);
    expect(weight(0.7 * 0.825)).toBeLessThan(0.9);
  });

  it('kdo něco drží, má paže beze změny; kdo o dlaň požádá, tomu zůstanou viset', () => {
    const arm = [0.2, H.shoulderY - 0.4, 0];
    for (let a = 1; a < ARMS.length; a++) for (const joint of [JOINT.L_FOREARM, JOINT.R_FOREARM]) {
      const held = [...arm], plain = [...arm];
      poseVertexState(PIVOTS, joint, STATE.STAND, STATE.STAND, 1, 0.7, 0, held, [0, 0, 1], false, true, 0, [0, a, 1, 1]);
      poseVertexState(PIVOTS, joint, STATE.STAND, STATE.STAND, 1, 0.7, 0, plain, [0, 0, 1], false, true, 0);
      expect(held).toEqual(plain);
    }
    const people = new PeopleRenderer({ capacity: 64 }), grip = new Vector3(), palm = new Vector3();
    const seen = new Set<number>();
    try {
      const first = people.add(generatePerson(1, { temp: 12, month: 4 }), 0, 0, 0, 0), stanceOfSeed = people.stanceOf(first)[1];
      people.remove(first);
      for (let i = 1; i < 60; i++) {
        const id = people.add(generatePerson(i, { temp: 12, month: 4 }), i, 0, 0, 0.3);
        seen.add(people.stanceOf(id)[1]);
        people.setState(id, STATE.WAIT, 0);
        people.setCarry(id, true);
        expect(people.carryHandPoint(id, grip).distanceTo(people.posedHandPoint(id, palm))).toBeLessThan(1e-6);
        expect(people.stanceOf(id)[1]).toBe(0);
        // přepis palety (jiný vzhled, jiná kvalita) obsazené dlaně nezruší
        people.setLook(id, generatePerson(i + 200, { temp: 12, month: 4 }));
        expect(people.stanceOf(id)[1]).toBe(0);
        people.setHold(id, true);
        people.setState(id, STATE.STAND, 0);
        expect(people.handPoint(id, grip).distanceTo(people.posedHandPoint(id, palm))).toBeLessThan(1e-6);
      }
      expect(seen.size).toBeGreaterThan(1);
      // uvolněné místo dostane nový člověk zase se svými pažemi
      people.remove(0);
      const again = people.add(generatePerson(1, { temp: 12, month: 4 }), 0, 0, 0, 0);
      expect(people.stanceOf(again)[1]).toBe(stanceOfSeed);
    } finally { people.dispose(); }
  });
});
