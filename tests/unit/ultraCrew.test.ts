import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { crewGlance, crewSeat, crewUniform, CrewWork, wheelTurn } from '../../src/people/ultra/ultraCrew';
import { extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import { aimHand, reachArm, rimHand, RimHands } from '../../src/people/ultra/ultraReach';
import { BONE, newPose, RIM_FOLLOW, ridePose, rimAngle, rimPoint } from '../../src/player/avatarPose';
import { leverHands } from '../../src/player/crewPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { vehicleSeatY } from '../../src/people/vehiclePeopleLogic';

const rest = (id: string): number[][] => {
  const b = readFileSync(`public/people-ultra/${id}.glb`);
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones;
};
const bodies = BODIES.map((b, body) => ({ b, body })).filter(({ b }) => b.kind !== 'child');

/** posadí tělo do vozu; vrací polohy kostí vůči zemi pod středem sedadla */
function seated(body: number, spec: (typeof BODY_SPECS)[keyof typeof BODY_SPECS], role: 'driver' | 'passenger', seconds = 1, turn = 0, speed = 0) {
  const d = bodyDims(body), c = spec.cockpit, k = 1, seat = crewSeat(spec, { role, x: role === 'driver' ? c.driverX : -c.driverX, z: c.seatZ }, vehicleSeatY(spec, { body, scale: k }));
  const bones = makeBones(d), rig = extendSkeleton(bones, rest(BODIES[body].id)), root = new THREE.Group(), out = newPose();
  for (const i of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) bones[i].rotation.order = 'YXZ';
  root.add(bones[0]);
  const w = new CrewWork(seat, 1);
  for (let t = 0; t < seconds; t += 0.05) {
    w.sit(d, k, 0.05, turn * t, speed, out);
    bones.forEach((o, i) => o.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
    bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
    w.reach(rig.bones, d, k);
  }
  root.position.y = w.base(d, k);
  root.updateMatrixWorld(true);
  return { d, seat, at: (name: Parameters<typeof ultraBone>[0]) => rig.bones[ultraBone(name)].getWorldPosition(new THREE.Vector3()) };
}

describe('ruce hráče na věnci volantu', () => {
  const at = new THREE.Vector3(0, 0.42, 0.46);
  it('při zatáčení žádná ruka nejde vysoko před výhled, přehmatává po jedné a po srovnání se vrátí nad ramena volantu', () => {
    for (const way of [1, -1]) for (const speed of [1.5, 4, 9]) {
      const hands = new RimHands(), home = [-0.35, 0.35], last = home.slice();
      let turn = 0, moves = 0;
      const step = (target: number) => {
        turn += Math.max(-speed / 60, Math.min(speed / 60, target - turn));
        hands.update(turn, 1 / 60);
        const now = [0, 1].map((i) => hands.at(i, turn));
        expect(Math.min(now[0].lift, now[1].lift)).toBe(0);
        now.forEach(({ angle, lift }, i) => {
          const raised = angle * (i ? 1 : -1);
          expect(raised).toBeLessThan(0.76); expect(raised).toBeGreaterThan(-1.15);
          expect(Math.abs(angle - last[i])).toBeLessThan(0.25); // žádný skok
          last[i] = angle; if (lift > 0.99) moves++;
        });
      };
      for (let i = 0; i < 400; i++) step(way * 2.6);
      expect(moves).toBeGreaterThan(1);
      for (let i = 0; i < 400; i++) step(0);
      last.forEach((a, i) => expect(Math.abs(a - home[i])).toBeLessThan(0.21));
    }
  });
  it('prsty obemykají věnec v každém natočení a obě ruce jsou proti sobě', () => {
    for (const { b, body } of bodies) for (const [radius, tilt] of [[0.164, 0.38], [0.182, 0.38], [0.218, 0.85]]) {
      const bones = makeBones(bodyDims(body)), rig = extendSkeleton(bones, rest(BODIES[body].id)), hand = new THREE.Quaternion(), w = [new THREE.Vector3(), new THREE.Vector3()];
      const normal = new THREE.Vector3(0, -Math.sin(tilt), Math.cos(tilt));
      for (const turn of [0, 0.5, -0.5, 1.4, 3]) {
        for (let i = 0; i < 2; i++) {
          rimHand(w[i], hand, rig.bones, i, at, radius, tilt, rimAngle(turn));
          // kloub prstů leží těsně u věnce: vzdálenost od kružnice
          const p = rig.bones[ultraBone(i ? 'R_FINGERS' : 'L_FINGERS')].position.clone().applyQuaternion(hand).add(w[i]).sub(at), off = p.dot(normal);
          expect(Math.hypot(Math.sqrt(p.lengthSq() - off * off) - radius, off), `${b.id} ${turn}`).toBeLessThan(0.06);
        }
        if (turn > 0) expect(w[0].y).toBeLessThan(w[1].y);
        if (turn < 0) expect(w[0].y).toBeGreaterThan(w[1].y);
      }
      const [l, r] = [0, 1].map((side) => rimPoint({ radius, tilt, turn: 3 }, side));
      l.forEach((v, i) => expect(v).toBeCloseTo(-r[i], 9));
      expect(rimPoint({ radius, tilt, turn: 3 }, 0)).toEqual(rimPoint({ radius, tilt, turn: RIM_FOLLOW }, 0));
    }
  });
});

describe('ruce řidiče tramvaje na pultu', () => {
  // míry z pultu tramvaje vůči sedáku
  const lever = { at: [0.36, 0.16, 0.47], reach: 0.143 } as const, rest_ = [-0.25, 0.19, 0.49] as const;
  it('levá ruka jde s madlem páky, pravá zůstane na pultu a obě tam paže dosáhnou', () => {
    for (const { b, body } of bodies) {
      const d = bodyDims(body), out = newPose();
      let still: number[] | null = null;
      for (const tilt of [-0.42, 0, 0.42]) {
        const hands = leverHands({ ...lever, tilt }, rest_), bones = makeBones(d), rig = extendSkeleton(bones, rest(BODIES[body].id));
        for (const i of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) bones[i].rotation.order = 'YXZ';
        ridePose(d, 'sit', { crank: null, crankR: 0, grip: null, recline: 0.04, hands }, 0, 0, out);
        expect(out.rot.every(Number.isFinite)).toBe(true);
        bones.forEach((o, i) => o.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
        const root = new THREE.Group().add(bones[0]), knob = new THREE.Vector3(0.36, 0.16 + Math.cos(tilt) * lever.reach, 0.47 + Math.sin(tilt) * lever.reach);
        hands.forEach((g, i) => {
          const f = new THREE.Vector3(...g.fingers).normalize(), n = new THREE.Vector3(...g.palm).normalize(), q = aimHand(new THREE.Quaternion(), rig.bones, i, f, n);
          const wrist = new THREE.Vector3(...g.at).addScaledVector(f, -0.082).addScaledVector(n, -0.032);
          reachArm(rig.bones, i, wrist, q); root.updateMatrixWorld(true);
          expect(rig.bones[ultraBone(i ? 'R_HAND' : 'L_HAND')].getWorldPosition(new THREE.Vector3()).distanceTo(wrist), `${b.id} ${tilt} ${i}`).toBeLessThan(0.01);
        });
        // dlaň leží na madle shora
        expect(knob.distanceTo(new THREE.Vector3(...hands[0].at))).toBeCloseTo(0.016, 6);
        expect(hands[0].at[1]).toBeGreaterThan(knob.y);
        expect(hands[1].at).toEqual(still ?? (still = [...hands[1].at]));
      }
    }
  });
});

describe('posádka vozidla v Ultra', () => {
  it('řidič každého těla drží věnec volantu a hlavu má pod střechou', () => {
    for (const spec of Object.values(BODY_SPECS)) for (const { b, body } of bodies) {
      const { d, seat, at } = seated(body, spec, 'driver', 1), label = `${spec.body} ${b.id}`;
      for (const h of ['L_FINGERS', 'R_FINGERS'] as const) {
        const p = at(h);
        expect(Math.abs(Math.hypot(p.x - seat.wheel[0], p.y - seat.wheel[1]) - 0.187), `${label} ${h}`).toBeLessThan(0.09);
        expect(Math.abs(p.z - seat.wheel[2]), `${label} ${h}`).toBeLessThan(0.09);
      }
      const crown = at('HEAD').y + d.height - d.neckY;
      if (!['fire', 'wasteTruck'].includes(spec.body)) expect(crown, label).toBeLessThan(spec.shape.roof + 0.02);
      for (const n of ['L_FOOT', 'R_FOOT'] as const) expect(at(n).y, `${label} ${n}`).toBeGreaterThan(seat.floor + 0.03);
    }
  });
  it('při zatáčení jdou ruce s volantem a jsou plynulé, na místě se volant netočí', () => {
    expect(wheelTurn(1, 0.2)).toBe(0);
    expect(wheelTurn(0.3, 6)).toBeGreaterThan(0.5);
    const straight = seated(0, BODY_SPECS.sedan, 'driver', 1, 0, 6), left = seated(0, BODY_SPECS.sedan, 'driver', 2, 0.3, 6);
    // doleva = proti směru hodin z pohledu řidiče: levá ruka jde dolů, pravá nahoru
    expect(left.at('L_HAND').y).toBeLessThan(straight.at('L_HAND').y - 0.03);
    expect(left.at('R_HAND').y).toBeGreaterThan(straight.at('R_HAND').y + 0.03);
  });
  it('spolujezdec má ruce nad stehny, ne na volantu', () => {
    for (const { body } of bodies) {
      const { seat, at } = seated(body, BODY_SPECS.hatchback, 'passenger');
      for (const h of ['L_HAND', 'R_HAND'] as const) { expect(at(h).y).toBeGreaterThan(seat.seat + 0.05); expect(at(h).z).toBeLessThan(0.55); }
    }
  });
  it('pohled se vrací dopředu a uniformu má jen služební vůz', () => {
    for (const driver of [true, false]) for (let t = 0; t < 60; t += 0.05) {
      const g = crewGlance(t, { driver, window: 1 }, true);
      expect(Math.abs(g)).toBeLessThan(0.8);
      expect(Math.abs(crewGlance(t + 0.05, { driver, window: 1 }, true) - g)).toBeLessThan(0.15);
    }
    const pal = new Array<number>(12).fill(1);
    expect(crewUniform('sedan', pal)).toBeUndefined();
    expect(pal).toEqual(new Array(12).fill(1));
    expect(crewUniform('police', pal)?.duty).toBe('police');
    expect(pal[PART.TOP]).toBe(0x172b48);
    expect(pal[PART.SKIN]).toBe(1);
    // zásahová dodávka je také policejní
    const van = new Array<number>(12).fill(1);
    expect(crewUniform('responseVan', van)).toEqual(crewUniform('police', pal));
    expect(van).toEqual(pal);
  });
});
