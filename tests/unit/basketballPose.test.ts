import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Avatar } from '../../src/player/Avatar';
import { BONE, type BasketballPoseAction } from '../../src/player/avatarPose';
import { BASKETBALL_BALL_RADIUS as R, heldBall } from '../../src/sports/basketballRules';

const F = 1.55, DT = 1 / 60, v = new THREE.Vector3(), head = new THREE.Vector3(), elbow = new THREE.Vector3();
/** mezera mezi dlaní a povrchem míče (m); `wrap` přehraje pózu do ustálení */
function play(avatar: Avatar, action: BasketballPoseAction, phase: number, lift: number, frames = 1, speed = 0) {
  const b = heldBall(phase, F, lift);
  avatar.setBall({ at: [b.x, b.y, b.z], r: R });
  for (let i = 0; i < frames; i++) avatar.animate(DT, speed, 'basketball', undefined, action === 'gather' ? lift : phase, undefined, action);
  avatar.root.updateMatrixWorld(true);
  const gap = (side: number) => avatar.palmAt(side, v).distanceTo(new THREE.Vector3(b.x, b.y, b.z)) - R;
  return { ball: b, left: gap(0), right: gap(1), palmY: avatar.palmAt(1, v).y };
}

describe('basketbalista a míč', () => {
  it('při driblování ruka leží na míči u vrcholu, doprovodí ho dolů a nikdy do něj nezajede', () => {
    for (const scale of [0.95, 1, 1.05]) {
      const avatar = new Avatar({ scale }), palms: number[] = [];
      play(avatar, 'dribble', 0.5, 0, 40);
      for (let p = 0; p < 1; p += 0.02) {
        const q = play(avatar, 'dribble', p, 0);
        palms.push(q.palmY);
        expect(q.right, `${scale} fáze ${p}`).toBeGreaterThan(-0.005);
        if (Math.abs(p - 0.5) < 0.11) expect(q.right, `${scale} fáze ${p}`).toBeLessThan(0.04);
      }
      expect(Math.max(...palms) - Math.min(...palms)).toBeGreaterThan(0.07);
      avatar.dispose();
    }
  });

  it('při nabrání nad hlavu drží míč oběma rukama a předloktí míjí hlavu', () => {
    const avatar = new Avatar({});
    play(avatar, 'dribble', 0.5, 0, 40);
    for (let i = 0; i <= 20; i++) {
      const q = play(avatar, i ? 'gather' : 'dribble', 0.5, i / 20);
      expect(q.right, `zdvih ${i / 20}`).toBeLessThan(0.08);
      avatar.bones[BONE.HEAD].getWorldPosition(head); head.y += 0.1;
      for (const [side, bone] of [[0, BONE.L_FOREARM], [1, BONE.R_FOREARM]] as const) {
        avatar.bones[bone].getWorldPosition(elbow); avatar.palmAt(side, v);
        expect(new THREE.Line3(elbow, v).closestPointToPoint(head, true, new THREE.Vector3()).distanceTo(head)).toBeGreaterThan(0.15);
      }
      if (i === 20) { expect(q.right).toBeLessThan(0.02); expect(q.left).toBeLessThan(0.05); }
    }
    avatar.dispose();
  });

  it('při nabrání z kterékoli výšky driblingu míč neopustí ruku a ruka jím neprojde', () => {
    const avatar = new Avatar({});
    for (const phase of [0, 0.2, 0.35, 0.5, 0.65, 0.8]) {
      play(avatar, 'dribble', phase, 0, 40);
      const start = play(avatar, 'dribble', phase, 0).right;
      for (let i = 1; i <= 15; i++) {
        const q = play(avatar, 'gather', phase, i / 15), name = `fáze ${phase}, zdvih ${i}/15`;
        expect(q.right, name).toBeGreaterThan(-0.01); expect(q.left, name).toBeGreaterThan(-0.01);
        const w = i / 15; // nízký míč k dlani teprve vyletí
        expect(q.right, name).toBeLessThan(Math.max(0, start) * (1 - w * w * (3 - 2 * w)) + 0.03);
        if (i >= 10) { expect(q.right, name).toBeLessThan(0.03); expect(q.left, name).toBeLessThan(0.05); }
      }
    }
    avatar.dispose();
  });

  it('po střele a při ztrátě míče se paže přesouvají plynule', () => {
    const avatar = new Avatar({}), last = new THREE.Vector3();
    play(avatar, 'gather', 0.5, 1, 40);
    avatar.palmAt(1, last);
    for (const action of ['release', 'guard', 'dribble'] as const) for (let i = 0; i < 25; i++) {
      play(avatar, action, 0.5, 0);
      const at = avatar.palmAt(1, new THREE.Vector3());
      expect(at.distanceTo(last), `${action} snímek ${i}`).toBeLessThan(0.2);
      last.copy(at);
    }
    avatar.dispose();
  });

  it('při běhu s míčem se nohy střídají', () => {
    const avatar = new Avatar({}), knees: number[] = [];
    for (let i = 0; i < 90; i++) { play(avatar, 'dribble', (i * DT * F) % 1, 0, 1, 3.2); knees.push(avatar.bones[BONE.L_THIGH].rotation.x - avatar.bones[BONE.R_THIGH].rotation.x); }
    expect(Math.max(...knees)).toBeGreaterThan(0.4);
    expect(Math.min(...knees)).toBeLessThan(-0.4);
    avatar.dispose();
  });

  it('obránce má kolena pokrčená jen mírně a při běhu dělá krok, ne výpad', () => {
    const DEG = 180 / Math.PI;
    for (const speed of [0, 1, 2, 3.25]) {
      const avatar = new Avatar({}), flex: number[] = [], knee: number[] = [];
      play(avatar, 'guard', 0.3, 0, 60, speed);
      for (let i = 0; i < 90; i++) {
        play(avatar, 'guard', 0.3, 0, 1, speed);
        for (const b of [BONE.L_SHIN, BONE.R_SHIN]) { flex.push(avatar.bones[b].rotation.x * DEG); knee.push(avatar.bones[b].getWorldPosition(v).y); }
      }
      if (!speed) { expect(Math.min(...flex)).toBeGreaterThan(28); expect(Math.max(...flex)).toBeLessThan(46); }
      expect(Math.min(...knee), `rychlost ${speed}`).toBeGreaterThan(0.36);
      avatar.dispose();
    }
  });
});
