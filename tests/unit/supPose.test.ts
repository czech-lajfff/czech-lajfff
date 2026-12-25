import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { supPose } from '../../src/player/supPose';
import { advanceStroke, type StrokeState } from '../../src/vehicles/paddleCraftLogic';
import { SUP_DECK, SUP_SHAFT, SupPaddle } from '../../src/vehicles/supPaddle';

const DT = 1 / 60;
const bodies = ['man', 'woman'].map((id) => BODIES.findIndex((body) => body.id === id));

/** projede pádlování (osm záběrů, tedy obě výměny stran) snímek po snímku */
function paddleRun(kneeling: boolean, seconds: number, frame: (paddle: SupPaddle, stroke: StrokeState, t: number) => void): void {
  const paddle = new SupPaddle();
  let stroke: StrokeState = { phase: 0, count: 0, side: -1, active: false };
  for (let t = 0; t < seconds; t += DT) {
    stroke = advanceStroke(stroke, DT, t > 0.5 && t < seconds - 1, 'paddleboard');
    paddle.update(DT, stroke, kneeling);
    frame(paddle, stroke, t);
  }
}

describe('paddleboard', () => {
  it('pádlo přechází z jedné strany na druhou plynule a nad prknem', () => {
    let last: number[] | null = null, step = 0;
    const sides = new Set<number>();
    paddleRun(false, 24, (paddle, stroke) => {
      const [x, y, z] = paddle.blade, top = [0, 1, 2].map((i) => paddle.blade[i] + paddle.shaft[i] * SUP_SHAFT), now = [x, y, z, ...top];
      if (last) step = Math.max(step, Math.hypot(now[0] - last[0], now[1] - last[1], now[2] - last[2]), Math.hypot(now[3] - last[3], now[4] - last[4], now[5] - last[5]));
      last = now;
      sides.add(stroke.side);
      // list s výškou 0,29 m nesmí projít palubou širokou 0,8 m
      if (Math.abs(x) < 0.42) expect(y - 0.27).toBeGreaterThan(SUP_DECK * 0.5);
    });
    expect([...sides].sort()).toEqual([-1, 1]);
    expect(step).toBeLessThan(0.12); // hlavice i list nejvýš 7 m/s, žádný skok
  });

  it('obě ruce drží pádlo po celý záběr i při výměně stran a chodidla stojí na palubě', () => {
    for (const man of bodies) for (const kneeling of [false, true]) {
      const d = bodyDims(man), bones = makeBones(d), root = new THREE.Group(), k = 1, p = new THREE.Vector3();
      root.add(bones[BONE.PELVIS]);
      const rest = bones[BONE.PELVIS].position.clone();
      let worst = 0, when = '', foot = 0, turned = 0, sole = 0;
      paddleRun(kneeling, 24, (paddle, stroke, t) => {
        if (t < 0.6) return;
        const grip = paddle.grip(), pose = newPose();
        supPose(d, kneeling, grip, k, pose);
        bones.forEach((bone, i) => bone.rotation.set(pose.rot[i * 3], pose.rot[i * 3 + 1], pose.rot[i * 3 + 2]));
        bones[BONE.PELVIS].position.set(rest.x, rest.y + pose.pelvisY, rest.z + pose.pelvisZ);
        root.updateMatrixWorld(true);
        turned = Math.max(turned, Math.abs(pose.rot[BONE.SPINE * 3 + 1]) * 2);
        for (const side of [0, 1] as const) {
          const reach = d.forearm + d.handLen * 0.5, s = side ? -1 : 1;
          bones[side ? BONE.R_FOREARM : BONE.L_FOREARM].localToWorld(p.set(s * reach * Math.sin(d.armTilt), -reach * Math.cos(d.armTilt), 0));
          const miss = p.distanceTo(new THREE.Vector3(...grip.hands[side]));
          if (miss > worst) { worst = miss; when = `čas ${t.toFixed(2)}, strana ${paddle.cross.toFixed(2)}, fáze ${stroke.phase.toFixed(2)}, ruka ${side}, ${grip.hands[side].map((v) => v.toFixed(2))}`; }
          bones[side ? BONE.R_FOOT : BONE.L_FOOT].getWorldPosition(p);
          foot = Math.max(foot, kneeling ? 0 : Math.abs(p.y - d.ankleY)); sole = Math.min(sole, p.y);
        }
      });
      const label = `${man} ${kneeling ? 'vkleče' : 'vstoje'}`;
      expect(worst, `${label}: ${when}`).toBeLessThan(0.03);
      expect(foot, label).toBeLessThan(0.02);
      expect(sole, label).toBeGreaterThan(-0.02);
      expect(turned, label).toBeGreaterThan(0.25);
    }
  });
});
