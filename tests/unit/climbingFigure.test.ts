import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Avatar } from '../../src/player/Avatar';
import { ARCHETYPES, BODIES as SHAPES } from '../../src/people/archetypes';
import { aimHand, reachArm } from '../../src/people/ultra/ultraReach';
import { extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { wallClimbPose } from '../../src/player/wallClimbPose';
import { climbFigure, movingHold, type ClimbHolds, type WallShape } from '../../src/sports/climbingFigure';
import { BOULDER_CLIMB_ROUTES, canReachClimbHold, holdScale, routeLane, wallFaceOffset, WALL_CLIMB_ROUTES, type ClimbLimb } from '../../src/sports/climbingLogic';

const LIMBS: ClimbLimb[] = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'];
const WALL: WallShape = { x: 0, z: 0, floorY: 0, height: 10, overhang: 2.1, vertical: 3.6 }, BOULDER: WallShape = { x: 0, z: 0, floorY: 0, height: 3.6, overhang: 0.65, vertical: 2.2 };
const BODIES = [new Avatar({ scale: 1 }), new Avatar({ scale: 0.92 }), new Avatar({ scale: 1.08 }), new Avatar({ arch: ARCHETYPES.findIndex((a) => a.body === 2), scale: 0.95 })];
const v = new THREE.Vector3();

describe('lezec na stěně', () => {
  it('na každý chyt všech cest dosáhne a ruce i nohy ho mají', () => {
    const slack: Record<string, number> = { hand: 0, foot: 0 }, missed: string[] = [], near: number[] = [];
    for (const [routes, wall] of [[WALL_CLIMB_ROUTES, WALL], [BOULDER_CLIMB_ROUTES, BOULDER]] as const) for (const route of routes) for (const [b, avatar] of BODIES.entries()) {
      const { dims: d, scale } = avatar;
      let holds: ClimbHolds = route.initial;
      route.moves.forEach((move, i) => {
        const next = { ...holds, [move.limb]: move.hold }, f = climbFigure(next, wall, d, scale);
        for (const limb of LIMBS) if (!canReachClimbHold(d, scale, limb, f.joints[limb], f.ends[limb])) missed.push(`${route.id} krok ${i} ${limb} tělo ${b}`);
        holds = next;
        if (i % 5) return;
        avatar.root.position.set(f.root.x, f.root.y, f.root.z); avatar.root.rotation.set(0, Math.PI, 0);
        for (let n = 0; n < 40; n++) avatar.animate(0.05, 0, 'climb', undefined, 0, undefined, undefined, f.targets);
        avatar.root.updateMatrixWorld(true);
        LIMBS.forEach((limb) => {
          const hand = limb.endsWith('Hand'), left = limb.startsWith('left'), s = left ? 1 : -1, at = hand ? f.ends[limb] : f.steps[left ? 0 : 1];
          const l = d.forearm + d.handLen / 2;
          if (hand) avatar.bones[left ? 5 : 7].localToWorld(v.set(s * Math.sin(d.armTilt) * l, -Math.cos(d.armTilt) * l, 0));
          else avatar.bones[left ? 10 : 13].localToWorld(v.set(0, -d.ankleY, d.ballZ));
          const gap = v.distanceTo(new THREE.Vector3(at.x, at.y, at.z)) / scale, key = hand ? 'hand' : 'foot';
          slack[key] = Math.max(slack[key], gap);
        });
        // klouby zůstávají před stěnou nejméně o tloušťku končetiny
        avatar.bones.forEach((bone, n) => {
          bone.getWorldPosition(v);
          near[n] = Math.min(near[n] ?? 9, v.z - wallFaceOffset(v.y, wall.height, wall.overhang, wall.vertical));
        });
      });
    }
    expect(missed).toEqual([]);
    expect(Math.min(...near)).toBeGreaterThan(0.05);
    expect(slack.hand, JSON.stringify(slack)).toBeLessThan(0.005);
    expect(slack.foot, JSON.stringify(slack)).toBeLessThan(0.005);
  });

  it('chyty jsou přišroubované na stěně a při přehmatu ruka stěnou neprojde', () => {
    for (const route of WALL_CLIMB_ROUTES) {
      let holds: ClimbHolds = route.initial;
      expect(Math.abs(routeLane(route))).toBeLessThan(2);
      for (const move of route.moves) {
        const back = (h: { y: number; z: number; size: number }) => h.z - holdScale(h.size)[2] - wallFaceOffset(h.y, 10, 2.1, 3.6);
        expect(back(move.hold)).toBeLessThan(0);
        expect(move.hold.z).toBeGreaterThan(wallFaceOffset(move.hold.y, 10, 2.1, 3.6));
        for (let p = 0; p <= 1.001; p += 0.1) {
          const h = movingHold(holds[move.limb], move.hold, p, move.limb);
          expect(h.z).toBeGreaterThan(wallFaceOffset(h.y, 10, 2.1, 3.6));
        }
        holds = { ...holds, [move.limb]: move.hold };
      }
    }
  });

  it('v Ultra jde každá paže vedle hlavy, loket ji nepřeleze a ruka drží na své straně těla', () => {
    const rest = (id: string): number[][] => { const b = readFileSync(`public/people-ultra/${id}.glb`); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones; };
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()), near = (a: THREE.Vector3, b: THREE.Vector3, p: THREE.Vector3) => new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
    let forearm = 9, upper = 9, own = 9, miss = 0;
    SHAPES.forEach((shape, body) => {
      if (shape.kind === 'child') return;
      const d = bodyDims(body), rig = extendSkeleton(makeBones(d), rest(shape.id)), out = newPose(), root = new THREE.Group().add(rig.bones[0]);
      for (const [routes, wall] of [[WALL_CLIMB_ROUTES, WALL], [BOULDER_CLIMB_ROUTES, BOULDER]] as const) for (const route of routes) {
        let holds: ClimbHolds = route.initial;
        for (const move of route.moves) {
          for (const p of [0.25, 0.5, 0.75, 1]) {
            const f = climbFigure({ ...holds, [move.limb]: movingHold(holds[move.limb], move.hold, p, move.limb) }, wall, d, 1, p < 1 ? { limb: move.limb, progress: p } : null), grips = wallClimbPose(d, f.targets, out);
            rig.bones.slice(0, out.rot.length / 3).forEach((o, n) => o.rotation.set(out.rot[n * 3], out.rot[n * 3 + 1], out.rot[n * 3 + 2], n === BONE.L_THIGH || n === BONE.R_THIGH ? 'YXZ' : 'XYZ'));
            rig.bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
            grips.forEach((g, i) => {
              // stejně jako UltraFigure.grasp
              const fingers = new THREE.Vector3(...g.fingers).normalize(), palm = new THREE.Vector3(...g.palm).normalize(), wrist = new THREE.Vector3(...g.at).addScaledVector(fingers, -0.082).addScaledVector(palm, -0.032);
              reachArm(rig.bones, i, wrist, aimHand(new THREE.Quaternion(), rig.bones, i, fingers, palm), 1, g.elbow);
              root.updateMatrixWorld(true);
              const head = rig.bones[BONE.HEAD].localToWorld(new THREE.Vector3(0, d.height - 0.12 - d.neckY, 0.02));
              const shoulder = at(rig.bones[i ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM]), elbow = at(rig.bones[i ? BONE.R_FOREARM : BONE.L_FOREARM]), hand = at(rig.bones[ultraBone(i ? 'R_HAND' : 'L_HAND')]);
              forearm = Math.min(forearm, near(elbow, hand, head)); upper = Math.min(upper, near(shoulder, elbow, head));
              own = Math.min(own, (i ? -1 : 1) * g.at[0]); miss = Math.max(miss, hand.distanceTo(wrist));
            });
          }
          holds = { ...holds, [move.limb]: move.hold };
        }
      }
    });
    expect(forearm).toBeGreaterThan(0.16);
    expect(upper).toBeGreaterThan(0.16);
    expect(own).toBeGreaterThan(0.15);
    expect(miss).toBeLessThan(0.06);
  });
});
