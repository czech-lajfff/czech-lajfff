import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  advanceGait,
  boxingPose,
  BONE,
  BONE_COUNT,
  BONE_PARENT,
  bungeePlatformPose,
  bungeePose,
  fitnessPose,
  gaitParams,
  gaitPose,
  guardPose,
  idlePose,
  landingPose,
  newPose,
  PHOTO_POSES,
  photoPose,
  policeControlPose,
  punchPose,
  RIDE_RIGS,
  ridePose,
  rotYZ,
  shoulderPos,
  sledPose,
  skiPose,
  supportLanding,
  twoBoneIK,
  type AvatarDims, type PoseOut,
} from '../../src/player/avatarPose';
import { acquireAvatarGeometry, avatarGeometryCount, bodyDims, releaseAvatarGeometry, restJoints, vertexWeights } from '../../src/player/avatarRig';
import { Avatar } from '../../src/player/Avatar';
import { paddlePose } from '../../src/player/paddlePose';
import { Paddling } from '../../src/vehicles/Paddling';
import { ARCHETYPES, BODIES, CUT, archetypeIndex, proportions, STRIDE } from '../../src/people/archetypes';
import { PART, JOINT } from '../../src/people/rig';
import { generatePerson } from '../../src/people/generator';
import { footSlide } from '../dev/gait.mjs';
import { fitnessEquipmentForSite, fitnessPlacement, type FitnessSite } from '../../src/city/outdoorFitnessLayout';

const man = BODIES.findIndex((b) => b.id === 'man');
const girl = BODIES.findIndex((b) => b.id === 'girl');

it('vrací úder do krytu a při úhybu snižuje pánev', () => {
  const d = bodyDims(man);
  const guard = boxingPose(d, 0, 'guard', newPose());
  const hit = boxingPose(d, 0, 'jab', newPose(), .13);
  const recovered = boxingPose(d, 0, 'jab', newPose(), .26);
  const slip = boxingPose(d, 0, 'slip', newPose(), .1);
  expect(hit.rot[BONE.L_FOREARM * 3]).not.toBeCloseTo(guard.rot[BONE.L_FOREARM * 3]);
  expect(recovered.rot[BONE.L_FOREARM * 3]).toBeCloseTo(guard.rot[BONE.L_FOREARM * 3]);
  expect(slip.pelvisY).toBeLessThan(guard.pelvisY);
  expect(Math.abs(slip.rot[BONE.L_SHIN * 3])).toBeGreaterThan(Math.abs(guard.rot[BONE.L_SHIN * 3]));
});

/** dopředná kinematika nohy v rovině yz: bříško chodidla a kotník vůči počátku postavy */
function legFK(d: AvatarDims, p: PoseOut, side: 0 | 1): { ball: [number, number]; ankle: [number, number] } {
  const T = side ? BONE.R_THIGH : BONE.L_THIGH;
  const pel = p.rot[BONE.PELVIS * 3];
  const th = pel + p.rot[T * 3], kn = th + p.rot[(T + 1) * 3], ft = kn + p.rot[(T + 2) * 3];
  const hy = d.hipY + p.pelvisY, hz = p.pelvisZ;
  const [ky, kz] = rotYZ(-(d.hipY - d.kneeY), 0, th);
  const [ay, az] = rotYZ(-(d.kneeY - d.ankleY), 0, kn);
  const [by, bz] = rotYZ(-d.ankleY, d.ballZ, ft);
  const ankle: [number, number] = [hy + ky + ay, hz + kz + az];
  return { ankle, ball: [ankle[0] + by, ankle[1] + bz] };
}

/** simulace chůze rychlostí v: vzorky bříška chodidel a těla ve světě (osa x = směr chůze) */
function walk(d: AvatarDims, v: number, seconds = 3, dt = 1 / 120) {
  const p = newPose();
  let phase = 0.13, x = 0;
  const body: { t: number; x: number; y: number; z: number }[] = [];
  const feet: { t: number; x: number; y: number; z: number }[][] = [[], []];
  let minY = Infinity;
  for (let t = 0; t < seconds; t += dt) {
    const gp = gaitParams(v, d.height);
    phase = advanceGait(phase, v * dt, gp);
    x += v * dt;
    gaitPose(d, phase, gp, p);
    body.push({ t, x, y: 0, z: 0 });
    for (const side of [0, 1] as const) {
      const { ball } = legFK(d, p, side);
      feet[side].push({ t, x: x + ball[1], y: ball[0], z: 0 });
      minY = Math.min(minY, ball[0]);
    }
  }
  return { body, feet, minY };
}

it('při kotoulu neopírá chodidla pod rovinou země ani po otočení těla', () => {
  const d = bodyDims(man), pose = newPose();
  for (let i = 0; i <= 30; i++) {
    landingPose(d, true, i / 30, pose);
    supportLanding(d, pose);
    expect(legFK(d, pose, 0).ball[0]).toBeGreaterThanOrEqual(-1e-8);
  }
  expect(pose.rot[BONE.PELVIS * 3]).toBeCloseTo(2 * Math.PI);
});

describe('inverzní kinematika', () => {
  it('dvoučlánková IK trefí dosažitelný cíl (koleno dozadu, loket dopředu)', () => {
    for (const [ty, tz] of [[-0.8, 0.2], [-0.5, -0.3], [-0.3, 0.4], [0.1, 0.5]]) {
      for (const back of [true, false]) {
        const [a, b] = twoBoneIK(0, 0, ty, tz, 0.45, 0.42, back);
        const [y1, z1] = rotYZ(-0.45, 0, a), [y2, z2] = rotYZ(-0.42, 0, a + b);
        expect(y1 + y2).toBeCloseTo(ty, 5);
        expect(z1 + z2).toBeCloseTo(tz, 5);
        expect(back ? b : -b).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it('nedosažitelný cíl: končetina natažená směrem k němu', () => {
    const [a, b] = twoBoneIK(0, 0, -2, 0, 0.45, 0.42, true);
    expect(Math.abs(a)).toBeLessThan(0.02);
    expect(Math.abs(b)).toBeLessThan(0.02);
  });
});

describe('běžkařské pózy', () => {
  it('klasika, soupaž, sjezd i pluh drží obě ruce u holí a nechají nohy v podřepu', () => {
    const d = bodyDims(man);
    for (const state of ['skiClassic', 'skiDouble', 'skiDownhill', 'skiPlow'] as const) {
      const pose = skiPose(d, state, 0.27, newPose());
      expect(pose.pelvisY).toBeLessThan(0);
      for (const upper of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) {
        expect(Math.abs(pose.rot[upper * 3])).toBeGreaterThan(0.08);
        expect(Math.abs(pose.rot[(upper + 1) * 3])).toBeLessThan(2.5);
      }
      expect([...pose.rot].every(Number.isFinite)).toBe(true);
    }
    const plow = skiPose(d, 'skiPlow', 0, newPose()).rot;
    expect(plow[BONE.L_THIGH * 3 + 1]).not.toBe(plow[BONE.R_THIGH * 3 + 1]);
  });
});

describe('chůze a běh bez klouzání chodidel', () => {
  for (const [name, body] of [['muž', man], ['dívka', girl]] as const) {
    const d = bodyDims(body);
    for (const v of [1.2, 2.4, 4, 6.2]) {
      it(`${name} ${v} m/s: chodidlo v opoře stojí, nepropadá se pod zem`, () => {
        const { body: b, feet, minY } = walk(d, v);
        for (const f of feet) {
          const s = footSlide(f, b, { tol: 0.005 });
          expect(s.slide).toBeLessThan(0.05);
          expect(s.stanceFrac).toBeGreaterThan(v > 4 ? 0.12 : 0.3);
        }
        expect(minY).toBeGreaterThan(-0.002);
      });
    }
  }
  it('dvojkrok roste s rychlostí, opora se zkracuje, kadence chůze a běhu v reálném rozsahu', () => {
    const w = gaitParams(2.4, 1.75), r = gaitParams(6.2, 1.75);
    expect(r.cycle).toBeGreaterThan(w.cycle);
    expect(r.stance).toBeLessThan(0.4);
    expect(w.stance).toBeGreaterThan(0.5);
    // kroky za minutu = 2 × v / dvojkrok × 60
    expect((2 * 2.4 * 60) / w.cycle).toBeGreaterThan(150);
    expect((2 * 2.4 * 60) / w.cycle).toBeLessThan(190);
    expect((2 * 6.2 * 60) / r.cycle).toBeLessThan(250);
  });
  it('kyčel se při chůzi propadá nejvýš o 8 % výšky', () => {
    const d = bodyDims(man), p = newPose();
    for (let ph = 0; ph < 1; ph += 0.01) {
      gaitPose(d, ph, gaitParams(2.4, d.height), p);
      expect(p.pelvisY).toBeGreaterThan(-0.08 * d.height);
      expect(p.pelvisY).toBeLessThanOrEqual(0);
    }
  });
});

describe('stání a jízda', () => {
  const d = bodyDims(man);
  it('stání: chodidla na zemi pod kyčlemi', () => {
    const p = idlePose(d, 1.3, newPose());
    for (const side of [0, 1] as const) {
      const { ankle } = legFK(d, p, side);
      expect(ankle[0]).toBeCloseTo(d.ankleY, 3);
      expect(Math.abs(ankle[1])).toBeLessThan(0.05);
    }
  });
  it('police signals extend both arms and raise the right arm for Caution', () => {
    const stop = policeControlPose(d, 'stop', 0, newPose());
    const go = policeControlPose(d, 'go', 1, newPose());
    const caution = policeControlPose(d, 'caution', 2, newPose());
    expect(stop.rot[BONE.L_UPPER_ARM * 3 + 2]).toBeGreaterThan(1);
    expect(stop.rot[BONE.R_UPPER_ARM * 3 + 2]).toBeLessThan(-1);
    expect(go.rot[BONE.L_UPPER_ARM * 3 + 2]).toBe(stop.rot[BONE.L_UPPER_ARM * 3 + 2]);
    expect(caution.rot[BONE.R_UPPER_ARM * 3 + 2]).toBeLessThan(-2.5);
    expect(Math.abs(caution.rot[BONE.L_UPPER_ARM * 3 + 2])).toBeLessThan(0.1);
  });
  it('úder pěstí má krátký nápřah, dosah a návrat do krytu', () => {
    const windup = punchPose(d, 0, newPose()), impact = punchPose(d, 0.52, newPose()), recovery = punchPose(d, 1, newPose());
    expect(impact.rot[BONE.R_UPPER_ARM * 3]).toBeLessThan(windup.rot[BONE.R_UPPER_ARM * 3]);
    expect(impact.rot[BONE.R_FOREARM * 3]).toBeGreaterThan(windup.rot[BONE.R_FOREARM * 3]);
    expect(recovery.rot[BONE.R_UPPER_ARM * 3]).toBeCloseTo(windup.rot[BONE.R_UPPER_ARM * 3]);
    const guard = guardPose(d, newPose());
    expect(guard.rot[BONE.L_UPPER_ARM * 3]).toBeLessThan(-0.4);
    expect(guard.rot[BONE.R_UPPER_ARM * 3]).toBeLessThan(-0.4);
  });
  it('kolo: chodidla na pedálech po celou otáčku, ruce na řídítkách', () => {
    const rig = RIDE_RIGS.bike;
    for (let c = 0; c < Math.PI * 2; c += 0.3) {
      const p = ridePose(d, 'bike', rig, c, 0, newPose());
      for (const side of [0, 1] as const) {
        const a = c + side * Math.PI;
        const { ball } = legFK(d, p, side);
        expect(Math.hypot(ball[0] - (rig.crank![0] + Math.sin(a) * rig.crankR), ball[1] - (rig.crank![1] + Math.cos(a) * rig.crankR))).toBeLessThan(0.01);
      }
      // zápěstí nadloktím a předloktím z ramene
      const tor = p.rot[BONE.PELVIS * 3] + p.rot[BONE.SPINE * 3] + p.rot[BONE.CHEST * 3];
      const sh = shoulderPos(d, p.pelvisY, p.pelvisZ, p.rot[BONE.PELVIS * 3], p.rot[BONE.SPINE * 3], p.rot[BONE.CHEST * 3]);
      const ua = tor + p.rot[BONE.L_UPPER_ARM * 3], fa = ua + p.rot[BONE.L_FOREARM * 3];
      const [y1, z1] = rotYZ(-d.upperArm, 0, ua), [y2, z2] = rotYZ(-d.forearm, 0, fa);
      const wrist = [sh[0] + y1 + y2, sh[1] + z1 + z2];
      expect(Math.hypot(wrist[0] - rig.grip![0], wrist[1] - rig.grip![1])).toBeLessThan(0.1);
    }
  });
  it('v kajaku má nohy pod palubou, ať pádlo táhne kterýmkoli listem', () => {
    const p = new Paddling('kayak', [0, 0.02, -0.2]);
    for (let i = 0; i < 180; i++) {
      p.stroke.update(1 / 60, 1, 0, 1);
      const pose = paddlePose(d, p.rig(), 0.7, newPose());
      for (const side of [0, 1] as const) {
        const ankle = legFK(d, pose, side).ankle;
        expect(ankle[1]).toBeGreaterThan(0.2);
        // koleno i s tloušťkou stehna zůstane pod palubou (0,24 m nad sedákem)
        const thigh = pose.rot[BONE.PELVIS * 3] + pose.rot[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3];
        expect(d.hipY + pose.pelvisY + rotYZ(-(d.hipY - d.kneeY), 0, thigh)[0]).toBeLessThan(0.19);
        expect(ankle[0]).toBeGreaterThan(-0.02);
      }
    }
  });
  it('na saních sedí nízko a má obě chodidla před sedákem u lyžin', () => {
    const p = sledPose(d, newPose());
    expect(d.hipY + p.pelvisY).toBeCloseTo(0.06 * d.height);
    for (const side of [0, 1] as const) {
      const { ankle, ball } = legFK(d, p, side);
      expect(ankle[1]).toBeCloseTo(0.57 * d.height / 1.75);
      expect(ball[0]).toBeCloseTo(-0.19, 1);
    }
  });
  it('uses a braced platform pose and open-arm pose during the bungee swing', () => {
    const platform = bungeePlatformPose(d, 1.2, newPose());
    const swing = bungeePose(d, { stand: 0, crouch: 0, push: 0, fly: 0, stretch: 0, hang: 1 }, 2.4, newPose());
    for (const pose of [platform, swing]) {
      expect(Number.isFinite(pose.pelvisY + pose.pelvisZ)).toBe(true);
      expect([...pose.rot].every(Number.isFinite)).toBe(true);
    }
    expect(Math.sign(swing.rot[BONE.L_UPPER_ARM * 3 + 2])).toBe(1);
    expect(Math.sign(swing.rot[BONE.R_UPPER_ARM * 3 + 2])).toBe(-1);
    expect(swing.rot[BONE.L_SHIN * 3]).toBeGreaterThan(0);
  });
  it('sedačka a šlapadlo: kyčel nad sedákem, stehna vpřed', () => {
    for (const st of ['sit', 'pedalo'] as const) {
      const p = ridePose(d, st, RIDE_RIGS[st], 0, 0, newPose());
      expect(d.hipY + p.pelvisY).toBeGreaterThan(0.05);
      expect(d.hipY + p.pelvisY).toBeLessThan(0.15);
      expect(p.rot[BONE.PELVIS * 3] + p.rot[BONE.L_THIGH * 3]).toBeLessThan(-0.9);
    }
  });
  it('na šlapadle zůstávají kolena pod hrudí a chodidla na pedálech po celou otáčku', () => {
    const base = RIDE_RIGS.pedalo;
    BODIES.forEach((b, body) => {
      if (b.kind === 'child') return;
      const d = bodyDims(body), k = d.height / 1.78;
      const crank: [number, number] = [base.crank![0] * k, base.crank![1] * k], crankR = base.crankR * k;
      for (let i = 0; i < 48; i++) {
        const a = i * Math.PI / 24, p = ridePose(d, 'pedalo', { ...base, crank, crankR }, a, 0, newPose());
        for (const side of [0, 1] as const) {
          const th = p.rot[BONE.PELVIS * 3] + p.rot[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3];
          expect(-(d.hipY - d.kneeY) * Math.cos(th), b.id).toBeLessThan(0.13 * d.height);
          const { ball } = legFK(d, p, side);
          expect(ball[0]).toBeCloseTo(crank[0] + Math.sin(a + side * Math.PI) * crankR, 5);
          expect(ball[1]).toBeCloseTo(crank[1] + Math.cos(a + side * Math.PI) * crankR, 5);
        }
      }
    });
  });
  it('středy obou pedálů při jízdě sledují chodidla a po vystoupení zmizí', () => {
    for (const scale of [0.88, 1, 1.12]) {
      const av = new Avatar({ arch: archetypeIndex(man, CUT.CASUAL), scale });
      for (let i = 0; i < 80; i++) av.animate(1 / 60, 2.2, 'pedalo');
      const drive = av.root.getObjectByName('pedalo-drive') as THREE.InstancedMesh, m = new THREE.Matrix4();
      for (let i = 0; i < 60; i++) {
        av.animate(1 / 60, 2.2, 'pedalo');
        for (const side of [0, 1] as const) {
          drive.getMatrixAt(side, m);
          const top = drive.localToWorld(new THREE.Vector3(0, 0.5, 0).applyMatrix4(m));
          expect(top.distanceTo(av.footPoint(side))).toBeLessThan(0.001);
        }
      }
      av.animate(1 / 60, 0, 'ground');
      expect(drive.visible).toBe(false);
      av.dispose();
    }
  });
  it('koloběžka: obě chodidla na stupátku', () => {
    const p = ridePose(d, 'scooter', RIDE_RIGS.scooter, 0, 0, newPose());
    for (const side of [0, 1] as const) expect(legFK(d, p, side).ankle[0]).toBeCloseTo(d.ankleY, 2);
  });
});

it('venkovní hrazda, bradla a lavice mají odlišnou pracovní pózu a skutečné proporce opakování', () => {
  const d = bodyDims(man), p = newPose();
  fitnessPose(d, 'pullup', 0, p);
  const down = p.rot[BONE.L_FOREARM * 3];
  fitnessPose(d, 'pullup', 0.5, p);
  expect(p.rot[BONE.L_FOREARM * 3]).toBeLessThan(down);
  fitnessPose(d, 'dip', 0, p);
  const dipBottom = p.pelvisY;
  fitnessPose(d, 'dip', 0.5, p);
  expect(p.pelvisY).toBeGreaterThan(dipBottom);
  fitnessPose(d, 'bench', 0.5, p);
  expect(d.hipY + p.pelvisY).toBeCloseTo(0.5625 + 0.12);
  expect(Math.abs(p.rot[BONE.PELVIS * 3])).toBeGreaterThan(1);
});

function elbowAngle(avatar: Avatar, side: 0 | 1): number {
  const upper = avatar.bones[side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM];
  const fore = avatar.bones[side ? BONE.R_FOREARM : BONE.L_FOREARM];
  upper.updateWorldMatrix(true, false); fore.updateWorldMatrix(true, false);
  const shoulder = upper.getWorldPosition(new THREE.Vector3()), elbow = fore.getWorldPosition(new THREE.Vector3());
  const wrist = avatar.wristPoint(side), a = shoulder.sub(elbow), b = wrist.sub(elbow);
  return Math.acos(Math.max(-1, Math.min(1, a.dot(b) / (a.length() * b.length())))) * 180 / Math.PI;
}

function avoidsPosts(avatar: Avatar, posts: { x: number; z: number; yTop: number; radius: number }[], ground: number): boolean {
  avatar.root.updateMatrixWorld(true);
  avatar.mesh.skeleton.update();
  const geometry = avatar.mesh.geometry, n = geometry.getAttribute('position').count;
  const local = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    avatar.mesh.getVertexPosition(i, local);
    avatar.mesh.localToWorld(local);
    for (const post of posts) {
      if (local.y < ground || local.y > ground + post.yTop) continue;
      if (Math.hypot(local.x - post.x, local.z - post.z) < post.radius) return false;
    }
  }
  return true;
}

it('IK drží obě dlaně na každé fázi shybu a bradel; visí nad zemí a brada se dostane nad hrazdu', () => {
  const d = bodyDims(man), avatar = new Avatar({ arch: archetypeIndex(man, CUT.CASUAL) });
  const site: FitnessSite = { id: 'test', x: 0, z: 0, heading: 0, equipment: ['pullupBars', 'parallelBars'] };
  const items = fitnessEquipmentForSite(site);
  const bar = items.find(e => e.kind === 'pullupBars' && e.barHeight === 2.22)!;
  const lowBar = items.find(e => e.kind === 'pullupBars' && e.barHeight === 1.12)!;
  const bars = items.find(e => e.kind === 'parallelBars')!;
  try {
    for (const [equipment, kind, postList] of [
      [bar, 'pullup', [-0.64, 0.64].map(x => ({ x, z: bar.z, yTop: 2.28, radius: 0.065 }))],
      [bars, 'dip', [-0.5, 0.5].flatMap(x => [-0.78, 0.78].map(z => ({ x, z, yTop: 1.2, radius: 0.065 })))],
    ] as const) {
      const placement = fitnessPlacement(equipment, 0, d, 1);
      avatar.root.position.set(placement.x, placement.y, placement.z);
      avatar.root.rotation.set(0, placement.heading, 0);
      for (let i = 0; i < 20; i++) {
        const phase = i / 20;
        avatar.animate(i ? 1 / 60 : 1, 0, kind, undefined, phase, placement.poseRig);
        avatar.root.updateMatrixWorld(true);
        const target = new THREE.Vector3();
        for (const side of [0, 1] as const) {
          const sign = side ? -1 : 1;
          target.set(sign * (placement.poseRig.gripHalfWidth ?? 0.5), placement.poseRig.barY!, placement.poseRig.gripZ ?? 0);
          avatar.root.localToWorld(target);
          expect(avatar.palmPoint(side).distanceTo(target), `${kind} fáze ${phase} ruka ${side}`).toBeLessThan(0.04);
          expect(avatar.footPoint(side).y, `${kind} fáze ${phase} chodidlo ${side}`).toBeGreaterThan(0.04);
        }
        expect(avoidsPosts(avatar, [...postList], 0), `${kind} fáze ${phase} průnik sloupkem`).toBe(true);
        if (kind === 'pullup' && phase === 0.5) expect(avatar.chinPoint().y).toBeGreaterThan(placement.poseRig.barY! + placement.y);
        if (kind === 'dip' && phase === 0) {
          expect(elbowAngle(avatar, 0)).toBeCloseTo(90, 0);
          expect(elbowAngle(avatar, 1)).toBeCloseTo(90, 0);
        }
      }
    }
    const lowPlacement = fitnessPlacement(lowBar, 0, d, 1);
    avatar.root.position.set(lowPlacement.x, lowPlacement.y, lowPlacement.z);
    avatar.root.rotation.set(0, lowPlacement.heading, 0);
    avatar.animate(1, 0, 'pullup', undefined, 0, lowPlacement.poseRig);
    const lowKneeBend = Math.abs(avatar.bones[BONE.L_SHIN].rotation.x);
    const highPlacement = fitnessPlacement(bar, 0, d, 1);
    avatar.root.position.set(highPlacement.x, highPlacement.y, highPlacement.z);
    avatar.root.rotation.set(0, highPlacement.heading, 0);
    avatar.animate(1 / 60, 0, 'pullup', undefined, 0, highPlacement.poseRig);
    expect(lowKneeBend).toBeGreaterThan(Math.abs(avatar.bones[BONE.L_SHIN].rotation.x) + 0.2);
  } finally { avatar.dispose(); }
});

it('leh na lavici odpovídá výšce desky a chodidla zůstávají na zemi mimo stojky', () => {
  const d = bodyDims(man), avatar = new Avatar({ arch: archetypeIndex(man, CUT.CASUAL) });
  const [bench] = fitnessEquipmentForSite({ id: 'bench', x: 0, z: 0, heading: 0, equipment: ['fitnessBench'] });
  const placement = fitnessPlacement(bench, 0, d);
  try {
    avatar.root.position.set(placement.x, placement.y, placement.z);
    avatar.root.rotation.set(0, placement.heading, 0);
    avatar.animate(1, 0, 'bench', undefined, 0, placement.poseRig);
    avatar.root.updateMatrixWorld(true);
    const pelvis = avatar.bones[BONE.PELVIS].getWorldPosition(new THREE.Vector3());
    expect(pelvis.y - 0.12).toBeCloseTo(placement.poseRig.surfaceY!, 5);
    const supports = [-0.3, 0.3].flatMap(x => [-0.58, 0.58].map(z => ({ x, z, yTop: 0.65, radius: 0.07 })));
    expect(avoidsPosts(avatar, supports, 0)).toBe(true);
    const back = avatar.bones[BONE.SPINE].getWorldPosition(new THREE.Vector3());
    expect(back.y).toBeGreaterThan(placement.poseRig.surfaceY!);
    expect(back.y).toBeLessThan(placement.poseRig.surfaceY! + 0.16);
    for (const phase of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      avatar.animate(1 / 60, 0, 'bench', undefined, phase, placement.poseRig);
      for (const side of [0, 1] as const) {
        expect(avatar.footPoint(side).y).toBeGreaterThanOrEqual(-0.005);
        expect(avatar.footPoint(side).y).toBeLessThan(0.04);
      }
    }
    avatar.animate(1 / 60, 0, 'bench', undefined, 0.5, placement.poseRig);
    const raised = avatar.bones[BONE.HEAD].getWorldPosition(new THREE.Vector3()).y;
    avatar.animate(1 / 60, 0, 'bench', undefined, 0, placement.poseRig);
    expect(raised).toBeGreaterThan(avatar.bones[BONE.HEAD].getWorldPosition(new THREE.Vector3()).y);
  } finally { avatar.dispose(); }
});

describe('kostra a sdílená geometrie', () => {
  it('14 kostí, rodiče před potomky, klouby v klidové póze nad sebou', () => {
    expect(BONE_COUNT).toBe(14);
    BONE_PARENT.forEach((p, i) => expect(p).toBeLessThan(i));
    const j = restJoints(bodyDims(man));
    expect(j[BONE.HEAD][1]).toBeGreaterThan(j[BONE.CHEST][1]);
    expect(j[BONE.L_SHIN][1]).toBeGreaterThan(j[BONE.L_FOOT][1]);
    expect(j[BONE.L_THIGH][0]).toBeGreaterThan(0); // levá strana +x
  });
  it('váhy: součet 1, bota i podrážka na chodidle, vlasy na hlavě, kolena plynule', () => {
    const d = bodyDims(man);
    expect(vertexWeights(d, JOINT.L_SHIN, PART.SHOES, 0.05)[0]).toBe(BONE.L_FOOT);
    expect(vertexWeights(d, JOINT.L_SHIN, PART.SOLE, 0.01)[0]).toBe(BONE.L_FOOT);
    expect(vertexWeights(d, JOINT.NONE, PART.HAIR, d.shoulderY)[0]).toBe(BONE.HEAD);
    const knee = vertexWeights(d, JOINT.L_THIGH, PART.BOTTOM, d.kneeY);
    expect(knee[2]).toBeCloseTo(0.5, 1);
    expect(vertexWeights(d, JOINT.NONE, PART.TOP, d.chestY)[2]).toBeCloseTo(1, 5);
  });
  it('loket a koleno se v ohybu neprotáhnou do cípů', () => {
    for (let body = 0; body < BODIES.length; body++) {
      const arch = archetypeIndex(body, CUT.CASUAL), g = acquireAvatarGeometry(arch), d = bodyDims(body), rest = restJoints(d), size = proportions(BODIES[body]);
      const { position: pos, skinIndex, skinWeight, aPart } = g.attributes, used = new Set<number>(Array.from(g.index!.array)), balls = new Map<number, number>();
      for (const i of used) for (const lower of [BONE.L_FOREARM, BONE.R_FOREARM, BONE.L_SHIN, BONE.R_SHIN]) {
        const bones = [skinIndex.getX(i), skinIndex.getY(i)], arm = lower === BONE.L_FOREARM || lower === BONE.R_FOREARM;
        if (!bones.some((b, k) => (k ? skinWeight.getY(i) : skinWeight.getX(i)) > 0 && (b === lower || b === lower - 1)) || aPart.getX(i) === PART.SKIN) continue;
        const [x, y, z] = [pos.getX(i) - rest[lower][0], pos.getY(i) - rest[lower][1], pos.getZ(i) - rest[lower][2]];
        // vrchol drží jen jednu kost a za kloub sousední kosti sahá nejvýš koule s poloměrem končetiny
        expect(skinWeight.getX(i), `tělo ${body}, kost ${lower}`).toBe(1);
        const tilt = arm ? Math.sign(rest[lower][0]) * d.armTilt : 0, s = x * Math.sin(tilt) - y * Math.cos(tilt);
        if (bones[0] === lower - 1) expect(s, `tělo ${body}, kost ${lower}`).toBeLessThan(1e-4);
        else if (s < 1e-4) { expect(Math.hypot(x, y, z)).toBeLessThan(arm ? size.armR : size.legR); balls.set(lower, (balls.get(lower) ?? 0) + 1); }
      }
      expect(balls.size).toBe(4);
      releaseAvatarGeometry(arch);
    }
  });
  it('loket a koleno drží v ohybu 0–130° tloušťku končetiny', () => {
    for (let body = 0; body < BODIES.length; body++) {
      const arch = archetypeIndex(body, CUT.CASUAL), g = acquireAvatarGeometry(arch), d = bodyDims(body), rest = restJoints(d), size = proportions(BODIES[body]);
      const { position: pos, skinIndex, aPart } = g.attributes, used = [...new Set<number>(Array.from(g.index!.array))];
      for (const lower of [BONE.L_FOREARM, BONE.R_FOREARM, BONE.L_SHIN, BONE.R_SHIN]) {
        const arm = lower === BONE.L_FOREARM || lower === BONE.R_FOREARM, r = arm ? size.armR * 0.9 : size.legR * 0.76, o = rest[lower];
        for (const deg of [0, 60, 90, 130]) {
          // vnější strana kloubu leží na ose úhlu mezi oběma díly; předloktí se ohýbá dopředu, lýtko dozadu
          const a = (arm ? -1 : 1) * deg * Math.PI / 180, out = arm ? -1 : 1, uy = -Math.sin(Math.abs(a) / 2), uz = out * Math.cos(a / 2);
          let far = 0;
          for (const i of used) {
            const bone = skinIndex.getX(i);
            if ((bone !== lower && bone !== lower - 1) || aPart.getX(i) === PART.SKIN) continue;
            let y = pos.getY(i) - o[1], z = pos.getZ(i) - o[2];
            if (Math.hypot(pos.getX(i) - o[0], y, z) > r * 1.3) continue;
            if (bone === lower) [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
            far = Math.max(far, y * uy + z * uz);
          }
          const name = `tělo ${body}, kost ${lower}, ${deg}°`;
          // pětiboká paže má plochou stranu blíž ose než hranu
          expect(far / r, name).toBeGreaterThan(arm ? 0.78 : 0.84); expect(far / r, name).toBeLessThan(1.05);
        }
      }
      releaseAvatarGeometry(arch);
    }
  });
  it('žádný archetyp nepřekročí 800 trojúhelníků (ruce s prsty mají vlastní mez v simpleHand.test.ts)', () => {
    for (let arch = 0; arch < ARCHETYPES.length; arch++) {
      expect(acquireAvatarGeometry(arch, undefined, undefined, false).index!.count / 3, ARCHETYPES[arch].id).toBeLessThanOrEqual(800);
      releaseAvatarGeometry(arch, undefined, undefined, false);
    }
  });
  it('hráči v kabátu ani v sukni nechybí dno trupu, zdola není vidět dovnitř', () => {
    for (let body = 0; body < BODIES.length; body++) for (const cut of BODIES[body].cuts) {
      const arch = archetypeIndex(body, cut), g = acquireAvatarGeometry(arch), p = g.attributes.position, index = g.index!, y = proportions(BODIES[body]).crotchY, v = [0, 1, 2].map(() => new THREE.Vector3());
      let area = 0;
      for (let i = 0; i < index.count; i += 3) {
        v.forEach((q, k) => q.fromBufferAttribute(p, index.getX(i + k)));
        if (v.every((q) => Math.abs(q.y - y) < 1e-4)) area += v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).y / -2;
      }
      const { hipW, hipD } = proportions(BODIES[body]);
      expect(area, ARCHETYPES[arch].id).toBeGreaterThan(hipW * hipD * 0.6);
      releaseAvatarGeometry(arch);
    }
  });
  it('geometrie LOD0 se sdílí mezi postavami a po uvolnění všech referencí zmizí', () => {
    const arch = archetypeIndex(man, CUT.JACKET);
    const before = avatarGeometryCount();
    const a = acquireAvatarGeometry(arch), b = acquireAvatarGeometry(arch);
    expect(a).toBe(b);
    expect(a.userData.shared).toBe(true);
    expect(a.index!.count / 3).toBeLessThanOrEqual(908);
    for (const name of ['skinIndex', 'skinWeight', 'aPart']) expect(a.attributes[name]).toBeDefined();
    const sw = a.attributes.skinWeight;
    for (let i = 0; i < sw.count; i += 7) expect(sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i)).toBeCloseTo(1, 5);
    releaseAvatarGeometry(arch);
    expect(avatarGeometryCount()).toBe(before + 1);
    releaseAvatarGeometry(arch);
    expect(avatarGeometryCount()).toBe(before);
  });
  it('20 zákazníků taxi: po dispose nezůstane geometrie ani kosti ve scéně', () => {
    const scene = new THREE.Scene();
    const player = new Avatar();
    const before = avatarGeometryCount();
    let disposed = 0;
    for (let i = 0; i < 20; i++) {
      const av = Avatar.fromLook(generatePerson(i, { temp: 3, month: 12 }));
      av.mesh.geometry.addEventListener('dispose', () => disposed++);
      scene.add(av.root);
      av.animate(0.1, 0);
      av.dispose();
      expect(av.root.parent).toBeNull();
    }
    expect(avatarGeometryCount()).toBe(before);
    expect(scene.children.length).toBe(0);
    expect(disposed).toBeGreaterThan(0);
    player.dispose();
  });
  it('tričko z obchodu přebarví vršek i rukávy přes paletu (bez změny geometrie)', () => {
    const av = new Avatar();
    const geo = av.mesh.geometry;
    av.setShirt(new THREE.Color(0, 1, 0));
    expect(av.shirtColor.g).toBe(1);
    expect(av.mesh.geometry).toBe(geo);
    av.dispose();
  });
  it('temporary high-visibility duty colours do not change the saved civilian outfit', () => {
    const av = new Avatar();
    const geo = av.mesh.geometry, shirt = av.shirtColor.clone();
    av.setTrafficUniform(true);
    expect(av.shirtColor.getHex()).not.toBe(shirt.getHex());
    expect(av.mesh.geometry).toBe(geo);
    av.setTrafficUniform(false);
    expect(av.shirtColor.getHex()).toBe(shirt.getHex());
    av.dispose();
  });
  it('všechny archetypy jdou postavit a rozpohybovat', () => {
    for (let arch = 0; arch < ARCHETYPES.length; arch++) {
      const av = new Avatar({ arch });
      for (const st of ['ground', 'air', 'swim', 'sit', 'bike', 'scooter', 'pedalo', 'kayak', 'bungee', 'bungeePlatform', 'basketball'] as const) av.animate(0.05, 2, st);
      for (const b of av.bones) expect(Number.isFinite(b.rotation.x)).toBe(true);
      av.dispose();
    }
  });
});

it('fotografické pózy jsou různé a nepřepisují původní animaci', () => {
  const base = idlePose(bodyDims(man), 1, newPose()), before = base.rot.slice();
  const poses = PHOTO_POSES.map(p => photoPose(base, p, bodyDims(man)));
  expect(new Set(poses.map(p => p.rot.join(','))).size).toBe(PHOTO_POSES.length);
  for (const gesture of ['point', 'wave', 'cheer'] as const) {
    expect(poses[PHOTO_POSES.indexOf(gesture)].rot.slice(3 * BONE.L_THIGH)).toEqual(before.slice(3 * BONE.L_THIGH));
  }
  const seated = poses[PHOTO_POSES.indexOf('sit')];
  expect(seated.pelvisY).toBeLessThan(-.2);
  expect(legFK(bodyDims(man), seated, 0).ball[0]).toBeCloseTo(0, 1);
  expect(base.rot).toEqual(before);
});

it('boxerské údery a obranné přechody nemají velké skoky mezi snímky', () => {
  const avatar = new Avatar({ arch: archetypeIndex(man, CUT.CASUAL) });
  const angle = () => avatar.bones.map(b => b.quaternion.clone());
  const step = (move: Parameters<Avatar['animateBoxing']>[1], frames: number) => {
    for (let i = 0; i < frames; i++) {
      const before = angle();
      avatar.animate(1 / 60, 0, 'ground');
      avatar.animateBoxing(1 / 60, move);
      for (let j = 0; j < before.length; j++) expect(before[j].angleTo(avatar.bones[j].quaternion)).toBeLessThan(.8);
    }
  };
  avatar.animateBoxing(0, 'guard');
  for (const move of ['jab', 'cross', 'hook', 'uppercut'] as const) { step(move, 17); step('guard', 8); }
  for (const move of ['slip', 'guard', 'guardBody', 'guard'] as const) step(move, 12);
  avatar.dispose();
});

it('běžná animace nepřepíše boxerský kryt ani zásah jabu', () => {
  const avatar = new Avatar({ arch: archetypeIndex(man, CUT.CASUAL) });
  for (let i = 0; i < 12; i++) { avatar.animate(1 / 60, 0, 'ground'); avatar.animateBoxing(1 / 60, 'guard'); }
  avatar.animate(1 / 60, 0, 'ground'); avatar.animateBoxing(0, 'jab');
  for (let i = 0; i < 8; i++) { avatar.animate(1 / 60, 0, 'ground'); avatar.animateBoxing(1 / 60, 'jab'); }
  let pose = boxingPose(avatar.dims, 0, 'jab', newPose(), 8 / 60);
  expect(avatar.bones[BONE.L_FOREARM].rotation.x).toBeCloseTo(pose.rot[BONE.L_FOREARM * 3], 1);
  for (let i = 0; i < 17; i++) { avatar.animate(1 / 60, 0, 'ground'); avatar.animateBoxing(1 / 60, 'guard'); }
  pose = boxingPose(avatar.dims, 0, 'guard', newPose());
  expect(avatar.bones[BONE.L_FOREARM].rotation.x).toBeCloseTo(pose.rot[BONE.L_FOREARM * 3], 1);
  avatar.dispose();
});

it('po skončení boxu přechází do běžného postoje postupně', () => {
  const avatar = new Avatar({ arch: archetypeIndex(man, CUT.CASUAL) });
  for (let i = 0; i < 12; i++) { avatar.animate(1 / 60, 0, 'ground'); avatar.animateBoxing(1 / 60, 'guard'); }
  const before = avatar.bones[BONE.L_FOREARM].quaternion.clone();
  avatar.animate(1 / 60, 0, 'ground');
  expect(before.angleTo(avatar.bones[BONE.L_FOREARM].quaternion)).toBeLessThan(.3);
  for (let i = 0; i < 15; i++) avatar.animate(1 / 60, 0, 'ground');
  expect(before.angleTo(avatar.bones[BONE.L_FOREARM].quaternion)).toBeGreaterThan(.1);
  avatar.dispose();
});

it('plynule přechází do boxu a mezi krytem, úderem a krytem těla', () => {
  const avatar = new Avatar({ arch: archetypeIndex(man, CUT.CASUAL) });
  for (let i = 0; i < 20; i++) avatar.animate(1 / 60, 0, 'ground');
  let before = avatar.bones.map(b => b.quaternion.clone());
  for (const [move, frames] of [['guard', 12], ['jab', 17], ['guardBody', 12]] as const) {
    for (let i = 0; i < frames; i++) {
      avatar.animate(1 / 60, 0, 'ground');
      avatar.animateBoxing(1 / 60, move);
      for (const bone of [BONE.L_UPPER_ARM, BONE.L_FOREARM, BONE.R_UPPER_ARM, BONE.R_FOREARM])
        expect(before[bone].angleTo(avatar.bones[bone].quaternion)).toBeLessThan(move === 'jab' ? .9 : .6);
      before = avatar.bones.map(b => b.quaternion.clone());
    }
  }
  avatar.dispose();
});

it('rukavice a lapy zakrývají konec ruky nejmenší i největší postavy', () => {
  const ranked = ARCHETYPES.map((a, i) => ({ i, height: bodyDims(a.body).height })).sort((a, b) => a.height - b.height);
  for (const arch of [ranked[0].i, ranked[ranked.length - 1].i]) {
    const avatar = new Avatar({ arch });
    avatar.setBoxingGloves('#f00'); avatar.setFocusMitts('#00f');
    for (const [bone, sign] of [[BONE.L_FOREARM, 1], [BONE.R_FOREARM, -1]] as const) {
      const d = avatar.dims, length = d.forearm + d.handLen;
      const handEnd = new THREE.Vector3(sign * Math.sin(d.armTilt) * length, -Math.cos(d.armTilt) * length, 0);
      for (const [name, radius] of [['boxing-glove', .115], ['boxing-mitt', .12]] as const) {
        const mesh = avatar.bones[bone].getObjectByName(name)!;
        const local = handEnd.clone().sub(mesh.position).applyEuler(new THREE.Euler(0, 0, -mesh.rotation.z));
        expect((local.x / (radius * mesh.scale.x)) ** 2 + (local.y / (radius * mesh.scale.y)) ** 2 + (local.z / (radius * mesh.scale.z)) ** 2).toBeLessThan(1);
      }
    }
    avatar.dispose();
  }
});

it('3D boxerský kryt drží středy dlaní před bradou a mimo trup', () => {
  const ranked = ARCHETYPES.map((a, i) => ({ i, height: bodyDims(a.body).height })).sort((a, b) => a.height - b.height);
  for (const arch of [ranked[0].i, ranked[ranked.length - 1].i]) {
    const avatar = new Avatar({ arch });
    const d = avatar.dims;
    for (let i = 0; i < 20; i++) { avatar.animate(1 / 60, 0, 'ground'); avatar.animateBoxing(1 / 60, 'guard'); }
    avatar.root.updateMatrixWorld(true);
    for (const side of [0, 1] as const) {
      const p = avatar.root.worldToLocal(avatar.palmPoint(side));
      expect((side ? -1 : 1) * p.x / d.height).toBeGreaterThan(.03);
      expect(Math.abs(p.x) / d.height).toBeLessThan(.14);
      expect(p.y / d.height).toBeGreaterThan((d.shoulderY / d.height) - .12);
      expect(p.y / d.height).toBeLessThan((d.shoulderY / d.height) + .09);
      expect(p.z / d.height).toBeGreaterThan(.08);
    }
    avatar.dispose();
  }
});

describe('výstroj vodáka', () => {
  it('po změně účesu i těla v kajaku zůstane výstroj vidět ještě před dalším snímkem', () => {
    const arch = archetypeIndex(man, CUT.CASUAL);
    const av = new Avatar({ arch, hairStyle: 'short' });
    const check = (vest: boolean, helmet: boolean) => {
      expect(av.bones[BONE.CHEST].getObjectByName('kayak-life-vest')?.visible).toBe(vest);
      expect(av.bones[BONE.HEAD].getObjectByName('kayak-helmet')?.visible).toBe(helmet);
    };
    av.animate(0.05, 0, 'kayak');
    check(true, true);
    av.setLook({ arch, hairStyle: 'bob' });
    check(true, true);
    av.setLook({ arch: archetypeIndex(BODIES.findIndex((b) => b.id === 'woman'), CUT.CASUAL), hairStyle: 'bob' });
    check(true, true);
    av.animate(0.05, 0, 'ground');
    check(false, false);
    av.setHelmet(true);
    av.setLook({ arch, hairStyle: 'crop' });
    check(false, true);
    av.dispose();
  });
  it('helma zakryje vlasy na temeni a vesta trup každého těla', () => {
    for (let body = 0; body < BODIES.length; body++) for (const hairStyle of ['short', 'crop', 'bob', 'ponytail'] as const) {
      const av = new Avatar({ arch: archetypeIndex(body, CUT.CASUAL), hairStyle }), ray = new THREE.Raycaster(), g = av.mesh.geometry, p = g.attributes.position, d = av.dims;
      av.animate(0.05, 0, 'kayak');
      const helmet = av.bones[BONE.HEAD].getObjectByName('kayak-helmet') as THREE.Mesh, vest = av.bones[BONE.CHEST].getObjectByName('kayak-life-vest') as THREE.Mesh;
      const rest = (m: THREE.Mesh, y: number) => { const o = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); o.position.y = y; o.updateMatrixWorld(true); return o; };
      const dome = rest(helmet, restJoints(d)[BONE.HEAD][1]), shell = rest(vest, d.chestY), at = new THREE.Vector3(), from = new THREE.Vector3();
      // Z každého vrcholu očí musí být vidět vpřed i mírně vzhůru.
      const face = proportions(BODIES[body]);
      let eyes = 0;
      for (let i = 0; i < p.count; i++) if (g.attributes.aPart.getX(i) === PART.FACE && p.getY(i) > face.headY) {
        eyes++;
        ray.set(at.fromBufferAttribute(p, i), new THREE.Vector3(0, 0.2, 1).normalize());
        expect(ray.intersectObject(dome), `oči ${body} ${hairStyle}`).toHaveLength(0);
      }
      expect(eyes).toBeGreaterThan(0);
      const outside = (o: THREE.Mesh, origin: THREE.Vector3) => { const v = at.clone().sub(origin); ray.set(origin, v.clone().normalize()); ray.far = v.length(); return ray.intersectObject(o).length > 0; };
      for (let i = 0; i < p.count; i++) {
        at.fromBufferAttribute(p, i);
        const bone = g.attributes.skinIndex.getX(i);
        if (g.attributes.aPart.getX(i) === PART.HAIR && at.y > dome.position.y + 0.2) expect(outside(dome, from.set(0, dome.position.y + 0.19, 0)), `vlasy ${body} ${hairStyle} ${at.toArray()}`).toBe(false);
        if ((bone === BONE.CHEST || bone === BONE.SPINE) && at.y > d.chestY - 0.18 && at.y < d.chestY + 0.08) expect(outside(shell, from.set(0, at.y, 0)), `trup ${body} ${at.toArray()}`).toBe(false);
      }
      av.dispose();
    }
  });
});

describe('chůze podrobné postavy', () => {
  it('stojná noha je uprostřed opory skoro propnutá a chodidlo zůstává na zemi, u každého těla a délky kroku', () => {
    const deg = 180 / Math.PI;
    for (let body = 0; body < BODIES.length; body++) for (const k of [0.6, 0.8, 1, 1.15, 1.3]) {
      const d = bodyDims(body), p = newPose(), gp = { cycle: STRIDE[body] * k, stance: 0.58, run: 0, natural: true }, name = `tělo ${body}, krok ${k}`;
      for (let ph = 0; ph < 0.575; ph += 0.02) {
        gaitPose(d, ph, gp, p);
        const [hip, knee, foot] = [BONE.L_THIGH, BONE.L_SHIN, BONE.L_FOOT].map((b) => p.rot[b * 3]), all = hip + knee + foot;
        // při dosednutí noha pruží, před odrazem se láme v koleni; mezi tím nese tělo skoro rovná
        expect(knee * deg, `${name}, fáze ${ph.toFixed(2)}`).toBeLessThan(ph < 0.2 ? 31 : ph < 0.35 ? 18 : 50);
        const ankle = d.hipY + p.pelvisY - (d.hipY - d.kneeY) * Math.cos(hip) - (d.kneeY - d.ankleY) * Math.cos(hip + knee);
        const low = Math.min(...[d.ballZ, d.heelZ].map((z) => ankle - d.ankleY * Math.cos(all) - z * Math.sin(all)));
        expect(Math.abs(low), `${name}, fáze ${ph.toFixed(2)}`).toBeLessThan(0.009 * d.height);
      }
    }
  });
  it('dosedá na patu s propnutou nohou, ve švihu ohne koleno a nezapadá do země', () => {
    for (let body = 0; body < BODIES.length; body++) for (const v of [0.8, 1.5, 2.2]) {
      const d = bodyDims(body), p = newPose(), gp = { ...gaitParams(v, d.height), natural: true }, knee = BONE.L_SHIN * 3;
      const pitch = () => p.rot[BONE.L_THIGH * 3] + p.rot[knee] + p.rot[BONE.L_FOOT * 3];
      gaitPose(d, 0, gp, p);
      expect(p.rot[knee]).toBeLessThan(0.35); expect(pitch()).toBeLessThan(-0.2);
      let most = 0, low = 0;
      for (let ph = 0; ph < 1; ph += 0.02) {
        gaitPose(d, ph, gp, p); most = Math.max(most, p.rot[knee]); low = Math.min(low, p.pelvisY);
        expect(p.rot.every(Number.isFinite)).toBe(true);
      }
      expect(most).toBeGreaterThan(0.7); expect(most).toBeLessThan(1.25); expect(low).toBeGreaterThan(-0.05 * d.height);
    }
  });
});

it('síť hráče nese u rtů příznak `aLips` a `aPart` má celá čísla, i s rukama a služebním oděvem', () => {
  for (const [duty, hands] of [[undefined, true], [undefined, false], ['firefighter', true]] as const) {
    const g = acquireAvatarGeometry(0, undefined, duty, hands), { aPart, aLips } = g.attributes;
    let lips = 0;
    for (let i = 0; i < aPart.count; i++) {
      expect(Number.isInteger(aPart.getX(i))).toBe(true);
      if (aLips.getX(i)) { lips++; expect(aPart.getX(i)).toBe(PART.FACE); }
    }
    expect(lips).toBe(4);
    releaseAvatarGeometry(0, undefined, duty, hands);
  }
});
