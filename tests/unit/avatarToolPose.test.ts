import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bikeModel, cargoBikeModel } from '../../src/vehicles/models';
import { CARGO_BIKE_RIDE } from '../../src/vehicles/bikeLogic';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { Avatar } from '../../src/player/Avatar';
import { BONE, climbPose, newPose, ridePose, rimPoint, shoulderPos } from '../../src/player/avatarPose';
import { rowPose } from '../../src/player/rowPose';
import { ROWBOAT_SEAT_Y } from '../../src/vehicles/paddleCraftLogic';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { BODIES } from '../../src/people/archetypes';

const man = BODIES.findIndex((body) => body.id === 'man');

function palm(d: ReturnType<typeof bodyDims>, pose: ReturnType<typeof newPose>, side: 0 | 1): THREE.Vector3 {
  const bones = makeBones(d), root = new THREE.Group();
  root.add(bones[BONE.PELVIS]);
  bones.forEach((bone, i) => bone.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]));
  bones[BONE.PELVIS].position.y += pose.pelvisY;
  bones[BONE.PELVIS].position.z += pose.pelvisZ;
  root.updateMatrixWorld(true);
  const forearm = side ? BONE.R_FOREARM : BONE.L_FOREARM;
  const sign = side ? -1 : 1, reach = d.forearm + d.handLen * 0.5;
  return bones[forearm].localToWorld(new THREE.Vector3(sign * reach * Math.sin(d.armTilt),
    -reach * Math.cos(d.armTilt), 0));
}

function rowboatJoints(d: ReturnType<typeof bodyDims>, phase: number) {
  const pose = newPose(), bones = makeBones(d), boat = new THREE.Group(), root = new THREE.Group();
  rowPose(d, phase, null, 1, 0, pose);
  root.rotation.y = Math.PI; // the rower faces the stern and has their back toward the bow
  root.position.set(0, ROWBOAT_SEAT_Y, 0.14);
  boat.add(root);
  root.add(bones[BONE.PELVIS]);
  bones.forEach((bone, i) => bone.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]));
  bones[BONE.PELVIS].position.y += pose.pelvisY;
  bones[BONE.PELVIS].position.z += pose.pelvisZ;
  root.updateMatrixWorld(true);
  const local = (bone: THREE.Bone) => boat.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
  const feet = ([BONE.L_FOOT, BONE.R_FOOT] as const).map((id) => {
    const foot = bones[id];
    return boat.worldToLocal(foot.localToWorld(new THREE.Vector3(0, -d.ankleY, d.ballZ)));
  });
  return { pose, bones, local, feet };
}

describe('paddle and oar hand IK', () => {
  const d = bodyDims(man);

  it('řidič drží věnec volantu na 9 a 3 hodinách i při zatáčení', () => {
    const d = bodyDims(man);
    for (const [radius, tilt] of [[0.164, 0.38], [0.182, 0.38], [0.218, 0.85]]) for (const turn of [0, 0.6, -0.6, 2.5]) {
      const wheelRim = { radius, tilt, turn }, y = 0.37, pose = ridePose(d, 'sit', { crank: null, crankR: 0, grip: null, wheelGrip: [0.18, y, 0.44], wheelRim }, 0, 0, newPose());
      const hands = ([0, 1] as const).map((side) => palm(d, pose, side));
      hands.forEach((hand, side) => {
        const [x, dy, dz] = rimPoint(wheelRim, side);
        expect(hand.distanceTo(new THREE.Vector3(x, y + dy, 0.44 + dz)), `${radius} ${turn} ${side}`).toBeLessThan(0.02);
      });
      // doleva = levá ruka dolů, pravá nahoru
      if (turn > 0) expect(hands[0].y).toBeLessThan(hands[1].y - 0.1);
      if (turn < 0) expect(hands[0].y).toBeGreaterThan(hands[1].y + 0.1);
    }
  });

  it('v první osobě paže nechá jen podrobná postava, a jen na vyžádání', () => {
    const a = new Avatar({ arch: 0 }), log: boolean[] = [], spine = () => a.bones[BONE.SPINE].scale.x, head = () => a.bones[BONE.HEAD].scale.x;
    a.firstPerson = true; a.firstPersonArms = true;
    expect([spine(), head()]).toEqual([1e-3, 1]);
    a.firstPerson = false;
    (a as unknown as { ultra: unknown }).ultra = { gear: {}, headScale: new THREE.Vector3(1, 1, 1), move() {}, dispose() {}, setFirstPerson: (on: boolean) => { log.push(on); } };
    a.firstPerson = true;
    expect([spine(), head(), log.at(-1)]).toEqual([1, 1e-3, true]);
    a.firstPersonArms = false;
    expect([spine(), head(), log.at(-1)]).toEqual([1e-3, 1, false]);
    a.firstPersonArms = true; a.firstPerson = false;
    expect([spine(), head(), log.at(-1)]).toEqual([1, 1, false]);
    a.dispose();
  });

  it('výstroj na trupu se v první osobě skryje a vrátí tak, jak byla', () => {
    const chest = new THREE.Bone(), bag = new THREE.Group(), part = new THREE.Mesh(), off = new THREE.Mesh(), arm = new THREE.Bone(), glove = new THREE.Mesh();
    bag.add(part); chest.add(bag, off, arm); arm.add(glove); off.layers.disableAll();
    const bones: THREE.Bone[] = []; bones[BONE.SPINE] = new THREE.Bone(); bones[BONE.CHEST] = chest;
    const figure = Object.assign(Object.create(UltraFigure.prototype) as object, { rig: { bones }, rest: bones.map(() => [0.17, 1.4, 0]).concat(Array.from({ length: 5 }, () => [0.17, 1.4, 0])), first: { value: new THREE.Vector4(0, 0, 0, 0) }, tucked: [] }) as unknown as UltraFigure;
    figure.setFirstPerson(true);
    expect([part, off, glove].map((o) => o.layers.mask)).toEqual([0, 0, 1]);
    // kurýr mezitím batoh sundá; návrat z první osoby ho nesmí ukázat
    bag.visible = false;
    figure.setFirstPerson(false);
    expect([part, off, glove].map((o) => o.layers.mask)).toEqual([1, 0, 1]);
    expect(bag.visible).toBe(false);
  });

  it('lezení po okapu: ruce i chodidla drží u osy, kolena jdou ven; bez šířky se póza nemění', () => {
    BODIES.forEach((_, body) => {
      const d = bodyDims(body), h = d.height / 1.8, z = 0.33 * h;
      for (const [lh, rh, lf, rf] of [[1.65, 1.35, 0.3, 0.6], [1.45, 1.75, 0.55, 0.25]]) {
        const t = { leftHand: [lh * h, z], rightHand: [rh * h, z], leftFoot: [lf * h, z], rightFoot: [rf * h, z] } as const;
        const pose = climbPose(d, { ...t, width: 0 }, newPose());
        expect([...pose.rot].every(Number.isFinite)).toBe(true);
        const bones = makeBones(d);
        bones.forEach((bone, i) => bone.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]));
        bones[BONE.PELVIS].position.y += pose.pelvisY; bones[BONE.PELVIS].position.z += pose.pelvisZ;
        bones[BONE.PELVIS].updateMatrixWorld(true);
        const at = (b: number) => bones[b].getWorldPosition(new THREE.Vector3());
        for (const side of [0, 1] as const) {
          const s = side ? -1 : 1, hand = side ? t.rightHand : t.leftHand, foot = side ? t.rightFoot : t.leftFoot;
          expect(palm(d, pose, side).distanceTo(new THREE.Vector3(s * 0.04, ...hand)), `${body} ruka ${side}`).toBeLessThan(0.02);
          expect(at(side ? BONE.R_FOOT : BONE.L_FOOT).distanceTo(new THREE.Vector3(s * 0.055, ...foot)), `${body} noha ${side}`).toBeLessThan(0.02);
          expect(s * at(side ? BONE.R_SHIN : BONE.L_SHIN).x).toBeGreaterThan(d.hipX);
        }
      }
    });
    const d = bodyDims(man), t = { leftHand: [1.6, 0.3], rightHand: [1.3, 0.3], leftFoot: [0.3, 0.3], rightFoot: [0.6, 0.3] } as const, pose = climbPose(d, t, newPose());
    expect(pose.rot[BONE.L_UPPER_ARM * 3 + 2]).toBeCloseTo(0.025); expect(pose.rot[BONE.L_THIGH * 3 + 1]).toBeCloseTo(0.12);
  });

  it('kola: boty drží na pedálech a dlaně na gripech po celou otáčku i se zatočenými řídítky', () => {
    for (const [name, model, seat] of [['elektrokolo', bikeModel('#0a0'), [0.95, -0.12]], ['nákladní', cargoBikeModel('#555'), [CARGO_BIKE_RIDE.seatY, CARGO_BIKE_RIDE.seatZ]]] as const) {
      const at = model.rider!;
      for (const [body, scale] of [[0, 1], [1, 0.94]]) for (let q = 0; q < 8; q++) for (const steer of [-0.6, 0, 0.35]) {
        const d = bodyDims(body), k = 1 / scale, crank = q * Math.PI / 4;
        model.ride!(crank, steer); model.root.updateMatrixWorld(true);
        const pose = ridePose(d, 'bike', { crank: [(at.crank[0] - seat[0]) * k, (at.crank[1] - seat[1]) * k], crankR: at.crankR * k,
          grip: [(at.bars[0] - seat[0]) * k, (at.bars[1] - seat[1]) * k], bar: { half: at.half * k, turn: steer, behind: at.behind * k } }, crank, 0, newPose());
        const bones = makeBones(d);
        bones.forEach((bone, i) => bone.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]));
        bones[BONE.PELVIS].position.y += pose.pelvisY; bones[BONE.PELVIS].position.z += pose.pelvisZ;
        bones[BONE.PELVIS].updateMatrixWorld(true);
        const pedals = model.root.getObjectsByProperty('name', 'pedal');
        for (const side of [0, 1] as const) {
          const ball = new THREE.Vector3(0, -d.ankleY, d.ballZ).applyMatrix4(bones[side ? BONE.R_FOOT : BONE.L_FOOT].matrixWorld).multiplyScalar(scale);
          ball.y += seat[0]; ball.z += seat[1];
          const p = pedals[side].getWorldPosition(new THREE.Vector3());
          expect(Math.hypot(ball.y - p.y, ball.z - p.z), `${name} ${body} noha ${side} ${q}`).toBeLessThan(0.02);
          expect(Math.abs(ball.x - p.x)).toBeLessThan(0.05);
          expect(new THREE.Vector3(0, 1, 0).transformDirection(pedals[side].matrixWorld).y).toBeCloseTo(1, 6);
          const hand = palm(d, pose, side).multiplyScalar(scale); hand.y += seat[0]; hand.z += seat[1];
          const grip = model.root.getObjectByName('bars')!.localToWorld(new THREE.Vector3(...model.root.getObjectByName('bars')!.userData.grip as [number, number, number]).multiply(new THREE.Vector3(side ? -1 : 1, 1, 1)));
          expect(hand.distanceTo(grip), `${name} ${body} ruka ${side}`).toBeLessThan(0.05);
        }
      }
    }
  });

  it('with a zero-length upper arm aims the remaining forearm straight at the grip', () => {
    const d = { ...bodyDims(man), upperArm: 0 };
    const halfWidth = d.shoulderX + 0.2;
    const rig = { crank: null, crankR: 0, grip: null, wheelGrip: [halfWidth, 1.2, 0.35] as const };
    const pose = ridePose(d, 'bike', rig, 0, 0, newPose());
    for (const side of [0, 1] as const) {
      const sign = side ? -1 : 1, reach = d.forearm + d.handLen * 0.5;
      const sh = shoulderPos(d, pose.pelvisY, pose.pelvisZ,
        pose.rot[BONE.PELVIS * 3], pose.rot[BONE.SPINE * 3], pose.rot[BONE.CHEST * 3]);
      const shoulder = new THREE.Vector3(sign * d.shoulderX, sh[0], sh[1]);
      const grip = new THREE.Vector3(sign * halfWidth, rig.wheelGrip[1], rig.wheelGrip[2]);
      const expected = shoulder.clone().addScaledVector(grip.clone().sub(shoulder).normalize(), reach);
      expect(palm(d, pose, side).distanceTo(expected)).toBeLessThan(1e-6);
      expect([...pose.rot].every(Number.isFinite)).toBe(true);
    }
  });

  it('keeps the pelvis on the thwart, feet on the brace and knees inside the hull through the stroke', () => {
    for (const phase of [0.18, 0.37, 0.55, 0.86]) {
      const rower = rowboatJoints(d, phase);
      const pelvis = rower.local(rower.bones[BONE.PELVIS]);
      expect(pelvis.distanceTo(new THREE.Vector3(0, 0.39, 0.14))).toBeLessThanOrEqual(0.03);
      for (const foot of rower.feet) {
        expect(Math.abs(foot.y - 0.15)).toBeLessThanOrEqual(0.04);
        expect(Math.abs(foot.z + 0.69)).toBeLessThanOrEqual(0.04);
      }
      for (const id of [BONE.L_THIGH, BONE.L_SHIN, BONE.L_FOOT, BONE.R_THIGH, BONE.R_SHIN, BONE.R_FOOT]) {
        const joint = rower.local(rower.bones[id]);
        expect(joint.y).toBeGreaterThanOrEqual(-0.34);
        expect(joint.y).toBeLessThanOrEqual(0.53);
        expect(Math.abs(joint.x)).toBeLessThanOrEqual(0.62);
      }
    }
    // na začátku záběru předklon, na konci záklon
    expect(rowboatJoints(d, 0.12).pose.rot[BONE.PELVIS * 3]).toBeGreaterThan(rowboatJoints(d, 0.6).pose.rot[BONE.PELVIS * 3] + 0.3);
  });
});
