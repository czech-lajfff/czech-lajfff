import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { advanceGait, BONE, gaitParams, gaitPose, idlePose, newPose, blendPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { ARCHETYPES, BODIES } from '../../src/people/archetypes';
import { ULTRA_BONES, extendSkeleton } from '../../src/people/ultra/ultraRig';
import { UltraMotion, type GroundProbe } from '../../src/people/ultra/ultraMotion';
import { smoothstep } from '../../src/core/util';

/** kostra hry s pomocnými kostmi a stejný sled výpočtů jako Avatar.animate */
function figure(ground: GroundProbe | null = null, arch = 0) {
  const dims = bodyDims(ARCHETYPES[arch].body), game = makeBones(dims), root = new THREE.Group();
  root.add(game[0]);
  root.updateMatrixWorld(true);
  const rest = ULTRA_BONES.map((_, i) => (i < game.length ? game[i].getWorldPosition(new THREE.Vector3()).toArray() : [0, 1, 0]));
  const rig = extendSkeleton(game, rest), motion = new UltraMotion(rig.bones, dims, 1234);
  const faces: number[][] = [];
  let phase = 0, time = 0;
  const idle = newPose(), out = newPose();
  return {
    dims, bones: rig.bones, root, faces,
    get phase() { return phase; },
    frame(dt: number, speed: number, look: [number, number] | null = null, state: 'ground' | 'sit' | 'air' = 'ground', body = true, /** násobek délky dvojkroku */ long = 1) {
      const gp = { ...gaitParams(speed, dims.height), natural: true }, w = smoothstep(0.05, 0.6, speed);
      gp.cycle *= long;
      phase = advanceGait(phase, speed * dt, gp); time += dt;
      idlePose(dims, time, idle);
      blendPose(idle, gaitPose(dims, phase, gp, newPose()), w, out);
      game.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
      game[BONE.PELVIS].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ);
      motion.update({ look, dt, speed, state, phase, root, ground, body, arms: true }, { setFace: (...f) => { faces.push(f); } });
      root.updateMatrixWorld(true);
    },
    /** bříško chodidla ve světě */
    ball(side: 0 | 1) { return game[side ? BONE.R_FOOT : BONE.L_FOOT].localToWorld(new THREE.Vector3(0, -dims.ankleY, dims.ballZ)); },
  };
}
const finite = (bones: THREE.Bone[]) => bones.every(b => [...b.quaternion.toArray(), ...b.position.toArray()].every(Number.isFinite));

describe('pohyb postavy Ultra', () => {
  it('na druhého se dívá hlavou i očima, plynule, v mezích krku a za chůze méně', () => {
    /** průměrný směr pohledu (hlava + oko) za poslední 4 s vůči tělu */
    const seen = (yaw: number, pitch: number, speed: number) => {
      const f = figure(), eye = f.bones[ULTRA_BONES.indexOf('L_EYE')], v = new THREE.Vector3();
      let last = f.bones[BONE.HEAD].rotation.y, y = 0, x = 0, most = 0;
      for (let i = 0; i < 360; i++) {
        f.frame(1 / 60, speed, [yaw, pitch]);
        const head = f.bones[BONE.HEAD].rotation.y;
        if (i > 0) expect(Math.abs(head - last)).toBeLessThan(0.09);
        last = head; most = Math.max(most, Math.abs(head));
        v.set(0, 0, 1).applyQuaternion(eye.getWorldQuaternion(new THREE.Quaternion()));
        if (i >= 120) { y += Math.atan2(v.x, v.z) / 240; x += -Math.asin(v.y) / 240; }
      }
      return { y, x, most };
    };
    const left = seen(0.7, 0, 0), right = seen(-0.7, 0, 0), child = seen(0, 0.4, 0), wide = seen(2, 0, 0), walk = seen(2, 0, 1.4);
    expect(left.y).toBeGreaterThan(0.55); expect(left.y).toBeLessThan(0.85);
    expect(right.y).toBeLessThan(-0.55); expect(right.y).toBeGreaterThan(-0.85);
    expect(child.x).toBeGreaterThan(0.25); expect(child.x).toBeLessThan(0.5);
    expect(wide.most).toBeLessThan(1.05); expect(walk.y).toBeLessThan(wide.y - 0.3);
  });
  it.each([['sit', true], ['ground', false], ['ground', true]] as const)('začátek, konec i změna polohy hlavou necukne (%s, tělo %s)', (state, body) => {
    const f = figure(), head = f.bones[BONE.HEAD].rotation;
    let last = 0, most = 0;
    const run = (n: number, look: [number, number] | null, st: 'ground' | 'sit' | 'air' = state) => { for (let i = 0; i < n; i++) { f.frame(1 / 60, 0, look, st, body); if (last) most = Math.max(most, Math.abs(head.y - last)); last = head.y || 1e-9; } };
    run(200, null); run(120, [1.1, 0.3]); expect(head.y).toBeGreaterThan(0.6);
    run(150, null); run(90, [-1.1, 0]); expect(head.y).toBeLessThan(-0.6);
    run(60, null, 'air'); run(100, null, 'sit');
    expect(Math.abs(head.y)).toBeLessThan(0.06); // jen klidová póza
    expect(most).toBeLessThan(0.15);
  });
  it('ve stoji chodidla neklouzají a stojí na zemi', () => {
    const f = figure();
    for (let i = 0; i < 60; i++) f.frame(1 / 60, 0);
    const start = [f.ball(0), f.ball(1)];
    let far = 0, high = 0;
    for (let i = 0; i < 900; i++) {
      f.frame(1 / 60, 0);
      for (const s of [0, 1] as const) { const b = f.ball(s); far = Math.max(far, b.distanceTo(start[s])); high = Math.max(high, Math.abs(b.y)); }
    }
    expect(far).toBeLessThan(0.02);
    expect(high).toBeLessThan(0.015);
    expect(finite(f.bones)).toBe(true);
  });

  it('při otáčení na místě stojí vždy aspoň jedna noha a postava se dotočí', () => {
    const f = figure();
    for (let i = 0; i < 60; i++) f.frame(1 / 60, 0);
    let slide = 0, last = [f.ball(0), f.ball(1)];
    for (let i = 0; i < 150; i++) {
      if (i < 60) f.root.rotation.y += Math.PI / 120;
      f.frame(1 / 60, 0);
      const now = [f.ball(0), f.ball(1)];
      slide = Math.max(slide, Math.min(now[0].distanceTo(last[0]), now[1].distanceTo(last[1])));
      last = now;
    }
    expect(slide).toBeLessThan(0.004);
    const toe = new THREE.Vector3(0, 0, 1).applyQuaternion(f.bones[BONE.L_FOOT].getWorldQuaternion(new THREE.Quaternion()));
    expect(Math.abs(Math.atan2(toe.x, toe.z) - Math.PI / 2)).toBeLessThan(0.3);
  });

  it.each([1.4, 5])('při rychlosti %s m/s oporná noha neklouže a nezapadá do země', (speed) => {
    const f = figure();
    let slide = 0, low = 0, last: THREE.Vector3 | null = null;
    for (let i = 0; i < 300; i++) {
      f.root.position.z += speed / 60;
      f.frame(1 / 60, speed);
      const b = f.ball(0), stance = gaitParams(speed, f.dims.height).stance;
      low = Math.min(low, b.y, f.ball(1).y);
      if (i > 60 && f.phase > 0.12 && f.phase < stance - 0.03) { if (last) slide = Math.max(slide, Math.hypot(b.x - last.x, b.z - last.z)); last = b; } else last = null;
    }
    expect(slide).toBeLessThan(speed / 60 * 0.25);
    expect(low).toBeGreaterThan(-0.03);
    expect(finite(f.bones)).toBe(true);
  });

  // dvojkrok podle rychlosti i delší, jaký chodcům určí ten, kdo je vede
  it.each(BODIES.flatMap((b, body) => [1, 1.15, 1.3].flatMap((long) => [0, -0.06, 0.06].map((slope) => [b.id, long, slope, body] as const))))('%s, krok %s×, svah %s: přední noha dosedne na patu se zvednutou špičkou', (_, long, slope, body) => {
    const arch = ARCHETYPES.findIndex((a) => a.body === body), f = figure((_x, z) => slope * z, arch), sole = (side: 0 | 1, z: number) => { const p = f.bones[side ? BONE.R_FOOT : BONE.L_FOOT].localToWorld(new THREE.Vector3(0, -f.dims.ankleY, z)); return p.y - slope * p.z; };
    const speed = 1.35 * f.dims.height / 1.75;
    let touched = 0;
    for (let i = 0; i < 360; i++) {
      f.root.position.z += speed / 60; f.root.position.y = slope * f.root.position.z;
      f.frame(1 / 60, speed, null, 'ground', true, long);
      if (i < 60) continue;
      for (const side of [0, 1] as const) {
        const u = (f.phase + side * 0.5) % 1, tilt = Math.atan2(sole(side, f.dims.ballZ) - sole(side, f.dims.heelZ), f.dims.ballZ - f.dims.heelZ);
        // dotyk: krátce před ním i po něm je pata dole a špička zvednutá o 11 až 25°
        if (u > 0.97 || u < 0.03) { touched++; expect(tilt, `fáze ${u.toFixed(2)}`).toBeGreaterThan(0.19); expect(tilt).toBeLessThan(0.44); }
        // potom celá podrážka na zemi, u zadní nohy se zvedá pata
        if (u > 0.13 && u < 0.25) expect(Math.abs(tilt), `opora ${u.toFixed(2)}`).toBeLessThan(0.09);
        if (u > 0.5 && u < 0.55) expect(tilt).toBeLessThan(-0.5);
      }
    }
    expect(touched).toBeGreaterThan(10);
  });

  it('na schodech jsou opřená chodidla na stupních a pánev neskáče', () => {
    const stairs: GroundProbe = (_x, z) => 0.16 * Math.max(0, Math.floor(z / 0.32));
    const f = figure(stairs);
    let sunk = 0, jump = 0, last = NaN;
    for (let i = 0; i < 400; i++) {
      f.root.position.z += 1.2 / 60;
      f.root.position.y = stairs(0, f.root.position.z, 0);
      f.frame(1 / 60, 1.2);
      const pelvis = f.bones[0].getWorldPosition(new THREE.Vector3()).y;
      if (i > 60) jump = Math.max(jump, Math.abs(pelvis - last));
      last = pelvis;
      const b = f.ball(0);
      if (i > 60 && f.phase > 0.15 && f.phase < 0.45) sunk = Math.max(sunk, stairs(b.x, b.z, 0) - b.y);
    }
    expect(sunk).toBeLessThan(0.05);
    expect(jump).toBeLessThan(0.04);
    expect(finite(f.bones)).toBe(true);
  });

  it('stojí i napůl na hraně stupně a chodidlo se do něj nezaboří', () => {
    const stairs: GroundProbe = (_x, z) => 0.16 * Math.max(0, Math.floor(z / 0.32));
    const f = figure(stairs);
    f.root.position.set(0, 0.64, 1.3);
    for (let i = 0; i < 120; i++) f.frame(1 / 60, 0);
    for (const s of [0, 1] as const) { const b = f.ball(s); expect(Math.abs(b.y - stairs(b.x, b.z, 0))).toBeLessThan(0.02); }
  });

  it('mrká a oči se hýbou v mezích', () => {
    const f = figure();
    let yaw = 0;
    for (let i = 0; i < 60 * 40; i++) { f.frame(1 / 60, 0); yaw = Math.max(yaw, Math.abs(f.bones[ULTRA_BONES.indexOf('L_EYE')].rotation.y)); }
    const blinks = f.faces.filter((x, i) => i > 0 && x[0] > 0.7 && f.faces[i - 1][0] <= 0.7).length;
    expect(blinks).toBeGreaterThan(5);
    expect(blinks).toBeLessThan(40);
    expect(yaw).toBeGreaterThan(0.05);
    expect(yaw).toBeLessThan(0.5);
    expect(f.faces.flat().every(w => w >= 0 && w <= 1)).toBe(true);
  });
});
