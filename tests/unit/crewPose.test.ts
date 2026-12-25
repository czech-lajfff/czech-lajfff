import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BODIES } from '../../src/people/archetypes';
import { BONE, gaitParams } from '../../src/player/avatarPose';
import { Avatar } from '../../src/player/Avatar';
import type { AvatarState, WorkPose } from '../../src/player/Avatar';
import { isWorkState } from '../../src/player/crewPose';

/** nejnižší a nejvyšší bod sítě v póze (m) */
function bounds(a: Avatar): THREE.Box3 {
  a.root.updateMatrixWorld(true);
  const mesh = a.root.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh, box = new THREE.Box3(), v = new THREE.Vector3();
  mesh.skeleton.update();
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) box.expandByPoint(mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld));
  return box;
}
function posed(state: AvatarState, work: WorkPose | null = null, speed = 0, body = 0, scale = 1, time = 1.2): Avatar {
  const a = new Avatar({ arch: body, scale });
  a.setWork(work);
  for (let t = 0; t < time; t += 1 / 60) a.animate(1 / 60, speed, state);
  return a;
}
const at = (a: Avatar, bone: number) => { a.root.updateMatrixWorld(true); return a.bones[bone].getWorldPosition(new THREE.Vector3()); };
const people = [[0, 1], [0, 1.06], [1, 0.94]] as const;

/** náhrada podrobné postavy, která jen zapisuje úchopy a jejich váhy */
function spied(a: Avatar) {
  const log: { grips: unknown; w: number }[] = [];
  (a as unknown as { ultra: unknown }).ultra = { gear: {}, move() {}, dispose() {}, grasp: (grips: unknown, w: number) => { log.push({ grips, w }); } };
  return { frame: (state: AvatarState) => { log.length = 0; a.animate(1 / 60, 0, state); return [...log]; }, log };
}

describe('pracovní pózy záchranných složek', () => {
  it('ležící pacient má záda na podložce, hlavu na −z a nohy na +z', () => {
    for (const [body, scale] of people) for (const surface of [0.65, 0]) for (const handsOn of ['sides', 'belly'] as const) {
      const a = posed('lie', { surface, handsOn }, 0, body, scale), box = bounds(a);
      expect(box.min.y).toBeGreaterThan(surface - 0.035);
      expect(box.min.y).toBeLessThan(surface + 0.02);
      expect(box.max.y).toBeLessThan(surface + 0.42);
      expect(at(a, BONE.HEAD).z).toBeLessThan(-0.4);
      expect(at(a, BONE.L_FOOT).z).toBeGreaterThan(0.6);
      a.dispose();
    }
  });

  it('pacient dýchá: hrudník se hýbe, nohy ne', () => {
    const a = posed('lie'), head = at(a, BONE.HEAD).y, foot = at(a, BONE.L_FOOT).y;
    let move = 0;
    for (let i = 0; i < 240; i++) { a.animate(1 / 60, 0, 'lie'); move = Math.max(move, Math.abs(at(a, BONE.HEAD).y - head)); expect(at(a, BONE.L_FOOT).y).toBeCloseTo(foot, 6); }
    expect(move).toBeGreaterThan(0.0005);
    expect(move).toBeLessThan(0.02);
    a.dispose();
  });

  it('klečící se dotýká země koleny a rukama dosáhne na zadaný bod', () => {
    for (const [body, scale] of people) for (const knees of [1, 2] as const) for (const [y, z] of [[0.24, 0.5], [0.1, 0.45], [0.75, 0.5]]) {
      const l = [0.1, y, z] as const, r = [-0.05, y, z - 0.03] as const;
      const a = posed('kneel', { knees, leftHand: l, rightHand: r }, 0, body, scale), box = bounds(a);
      expect(box.min.y).toBeGreaterThan(-0.03);
      expect(box.min.y).toBeLessThan(0.02);
      expect(at(a, BONE.R_SHIN).y).toBeLessThan(0.09);
      expect(at(a, BONE.L_SHIN).y).toBeGreaterThan(knees === 1 ? 0.3 : 0);
      a.root.updateMatrixWorld(true);
      expect(a.palmPoint(0).distanceTo(new THREE.Vector3(...l))).toBeLessThan(0.02);
      expect(a.palmPoint(1).distanceTo(new THREE.Vector3(...r))).toBeLessThan(0.02);
      a.dispose();
    }
  });

  it('při tlačení zůstávají ruce na madle a chodidla v opoře stojí, i při chůzi pozadu', () => {
    for (const [body, scale] of people) for (const reverse of [false, true]) for (const fine of [false, true]) {
      const speed = 1.2, dir = reverse ? -1 : 1, a = posed('push', { reverse, leftHand: [0.22, 0.95, 0.45], rightHand: [-0.22, 0.95, 0.45] }, speed, body, scale);
      if (fine) spied(a);
      const dt = 1 / 120, grip = new THREE.Vector3(), foot = new THREE.Vector3(), before = [new THREE.Vector3(), new THREE.Vector3()];
      const stance = gaitParams(speed / scale, a.dims.height).stance;
      let slide = 0, planted = 0;
      for (let i = 0; i < 240; i++) {
        a.root.position.z += dir * speed * dt;
        a.animate(dt, speed, 'push');
        for (const side of [0, 1] as const) {
          a.palmPoint(side, grip);
          expect(Math.hypot(grip.x - (side ? -0.22 : 0.22), grip.y - 0.95, grip.z - a.root.position.z - 0.45)).toBeLessThan(0.02);
          const u = ((a as unknown as { phase: number }).phase + side * 0.5) % 1;
          a.footPoint(side, foot);
          expect(foot.y).toBeGreaterThan(-0.02);
          if (i > 0 && u > 0.04 && u < stance - 0.04) { slide += Math.abs(foot.z - before[side].z); planted += dt; }
          before[side].copy(foot);
        }
      }
      expect(slide / planted).toBeLessThan(0.12);
      a.dispose();
    }
  });

  it('podrobná postava tlačí stejným krokem, jakým chodí', () => {
    for (const reverse of [false, true]) {
      // nejmenší ohyb kolena v opoře: podrobná noha dosedá téměř propnutá
      const knee = (fine: boolean) => {
        const a = posed('push', { reverse }, 1.2);
        if (fine) spied(a);
        let least = 9;
        for (let i = 0; i < 180; i++) { a.animate(1 / 120, 1.2, 'push'); least = Math.min(least, a.bones[BONE.L_SHIN].rotation.x); }
        a.dispose();
        return least;
      };
      expect(knee(true)).toBeLessThan(knee(false) - 0.05);
    }
  });

  it('proudnice míří podle azimutu a sklonu, ruce drží její osu', () => {
    const p = (yaw: number, pitch: number) => { const a = posed('hose', { yaw, pitch }), v = a.palmPoint(0).sub(a.palmPoint(1)); a.dispose(); return v; };
    const ahead = p(0, 0), left = p(0.5, 0), up = p(0, 0.6);
    expect(Math.atan2(ahead.x, ahead.z)).toBeCloseTo(0, 1);
    expect(Math.atan2(left.x, left.z)).toBeCloseTo(0.5, 1);
    expect(Math.asin(up.y / up.length())).toBeCloseTo(0.6, 1);
  });

  it('postoj s nástrojem a proudnicí stojí na zemi široce, sed u opory sedí na zemi', () => {
    for (const [body, scale] of people) for (const state of ['hose', 'tool', 'sitSupport'] as const) {
      const a = posed(state, null, 0, body, scale), box = bounds(a);
      expect(box.min.y).toBeGreaterThan(-0.045);
      expect(box.min.y).toBeLessThan(0.02);
      if (state === 'sitSupport') expect(at(a, BONE.PELVIS).y).toBeLessThan(0.16);
      else expect(at(a, BONE.L_FOOT).x - at(a, BONE.R_FOOT).x).toBeGreaterThan(0.36);
      a.dispose();
    }
  });

  it('přechod ze stoje a zpět je plynulý a bez výchozích dat', () => {
    expect(BODIES.length).toBeGreaterThan(1);
    expect(isWorkState('kneel')).toBe(true); expect(isWorkState('ground')).toBe(false); expect(isWorkState(null)).toBe(false);
    const a = posed('ground');
    let last = at(a, BONE.HEAD);
    for (const state of ['kneel', 'ground', 'lie', 'ground', 'tool', 'push'] as const) for (let i = 0; i < 60; i++) {
      a.animate(1 / 60, 0, state);
      const now = at(a, BONE.HEAD);
      expect(now.distanceTo(last)).toBeLessThan(0.12);
      last = now;
    }
    a.dispose();
  });
});

describe('začátek a konec pracovní pózy', () => {
  it('nová postava je v póze už v prvním snímku', () => {
    for (const [body, scale] of people) for (const state of ['lie', 'sitSupport', 'kneel', 'push', 'hose', 'tool'] as const) {
      const first = posed(state, null, 0, body, scale, 1 / 120), settled = posed(state, null, 0, body, scale);
      for (const bone of [BONE.HEAD, BONE.L_FOOT, BONE.R_FOREARM]) expect(at(first, bone).distanceTo(at(settled, bone)), `${state} ${bone}`).toBeLessThan(0.02);
      // totéž, když ji volající nejdřív jen umístí bez času
      const placed = new Avatar({ arch: body, scale });
      placed.animate(0, 0, state); placed.animate(1 / 60, 0, state);
      expect(at(placed, BONE.HEAD).distanceTo(at(settled, BONE.HEAD)), state).toBeLessThan(0.02);
      for (const a of [first, settled, placed]) a.dispose();
    }
  });
  it('kdo už stál, do pózy se skládá postupně', () => {
    const a = posed('ground', null, 0, 0, 1, 0.5), up = at(a, BONE.HEAD).y;
    a.animate(1 / 60, 0, 'lie');
    expect(at(a, BONE.HEAD).y).toBeGreaterThan(up - 0.05);
    a.dispose();
  });
  it('při odchodu ruce úchop pouštějí plynule a po prolnutí už ho nedrží', () => {
    const a = posed('push'), { frame } = spied(a), last = frame('push').at(-1)!;
    expect(last.w).toBe(1);
    let before = 1;
    for (let i = 0; i < 40; i++) {
      const [g, ...more] = frame('ground');
      expect(more).toHaveLength(0);
      const w = g?.w ?? 0;
      if (g) expect(g.grips).toBe(last.grips);
      expect(w).toBeLessThanOrEqual(before); expect(before - w).toBeLessThan(0.06);
      before = w;
    }
    expect(frame('ground')).toHaveLength(0);
    a.dispose();
  });
  it('přechod mezi pracovními pózami a návrat uprostřed odchodu necuknou', () => {
    const a = posed('kneel'), { frame } = spied(a);
    const [old, next] = frame('tool');
    expect(old.w).toBeGreaterThan(0.95); expect(next.w).toBeLessThan(0.05);
    for (let i = 0; i < 60; i++) frame('tool');
    for (let i = 0; i < 16; i++) frame('ground');
    const half = frame('ground')[0].w;
    expect(half).toBeGreaterThan(0.2); expect(half).toBeLessThan(0.8);
    expect(Math.abs(frame('sit')[0].w - half)).toBeLessThan(0.06);
    a.dispose();
  });
  it('box pustí úchop hned, ani po něm se starý nevrátí', () => {
    const a = posed('hose'), { log, frame } = spied(a);
    frame('hose');
    for (let i = 0; i < 5; i++) { log.length = 0; a.animateBoxing(1 / 60); expect(log).toHaveLength(0); }
    expect(frame('ground')).toHaveLength(0);
    a.dispose();
  });
});
