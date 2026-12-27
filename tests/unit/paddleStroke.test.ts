import { preparedTest } from '../lib/preparedTest';
// Záběr na kajaku a raftu: tempo, dráha listu vodou, ruce na žerdi a střídání stran.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Avatar } from '../../src/player/Avatar';
import { posedEye } from '../../src/vehicles/boatView';
import { kayakModel } from '../../src/vehicles/models';
import { Paddling } from '../../src/vehicles/Paddling';
import { bladeDepth, CADENCE, PaddleStroke, type PaddleKind, type Vec } from '../../src/vehicles/paddleStroke';
import { PADDLE_SPEEDS } from '../../src/vehicles/paddleCraftLogic';

const DT = 1 / 60;
const run = (s: PaddleStroke, seconds: number, thrust = 1, turn = 0, pace = 1, each?: (t: number) => void) => {
  for (let i = 0; i < seconds * 60; i++) { s.update(DT, thrust, turn, pace); each?.(i * DT); }
};
/** kolikrát za minutu se některý list zanoří */
const perMinute = (kind: PaddleKind, thrust: number, turn: number, pace: number) => {
  const s = new PaddleStroke(kind), wet = [false, false];
  let entries = 0;
  run(s, 4, thrust, turn, pace);
  run(s, 60, thrust, turn, pace, () => {
    const pose = s.pose();
    s.blades(pose).forEach((b, i) => { const now = bladeDepth(b, pose.axis) > 0; if (now && !wet[i]) entries++; wet[i] = now; });
  });
  return entries;
};

describe('tempo pádlování', () => {
  it('kajak má 60 až 80 záběrů za minutu podle úsilí a rychlosti', () => {
    const slow = perMinute('kayak', 0.3, 0, 0), start = perMinute('kayak', 1, 0, 0), full = perMinute('kayak', 1, 0, 1), turning = perMinute('kayak', 0, 1, 0);
    for (const n of [slow, start, full, turning]) { expect(n).toBeGreaterThanOrEqual(59); expect(n).toBeLessThanOrEqual(81); }
    expect(slow).toBeLessThan(start); expect(start).toBeLessThan(full);
    expect(Math.abs(full - CADENCE.kayak.full)).toBeLessThanOrEqual(1);
    expect(perMinute('kayak', -1, 0, 0.3)).toBeGreaterThanOrEqual(59);
  });
  it('raft i s přesedáním zabírá pomaleji, paddleboard a loďka v rekreačním tempu', () => {
    const raft = perMinute('raft', 1, 0, 1);
    expect(raft).toBeGreaterThan(35); expect(raft).toBeLessThanOrEqual(CADENCE.raft.full + 1);
    expect(60 / PADDLE_SPEEDS.paddleboard.strokeSeconds).toBeGreaterThan(30); expect(60 / PADDLE_SPEEDS.paddleboard.strokeSeconds).toBeLessThan(45);
    expect(60 / PADDLE_SPEEDS.rowboat.strokeSeconds).toBeGreaterThan(20); expect(60 / PADDLE_SPEEDS.rowboat.strokeSeconds).toBeLessThan(30);
  });
  it('tempo naběhne plynule a po puštění se pádlo vrátí nad palubu', () => {
    const s = new PaddleStroke('kayak');
    s.update(DT, 1, 0, 0);
    expect(s.rate * 60).toBeLessThan(35);
    let last = s.rate;
    run(s, 2, 1, 0, 0, () => { expect(s.rate - last).toBeGreaterThanOrEqual(0); expect((s.rate - last) * 60).toBeLessThan(3); last = s.rate; });
    run(s, 2, 0, 0, 0);
    expect(s.weight).toBeLessThan(0.01);
    const pose = s.pose();
    for (const b of s.blades(pose)) expect(bladeDepth(b, pose.axis)).toBeLessThan(-0.3);
  });
});

describe.each(['kayak', 'raft'] as const)('dráha listu: %s', (kind) => {
  const warm = () => { const s = new PaddleStroke(kind); run(s, 3); return s; };
  it('list vstoupí do vody u chodidel, jde podél boku dozadu a vyjde u boků', () => {
    const s = warm(), paths: { side: number; z: number; x: number }[][] = [];
    let now: { side: number; z: number; x: number }[] | null = null;
    run(s, 6, 1, 0, 1, () => {
      const pose = s.pose(), blades = s.blades(pose), i = blades.findIndex((b) => bladeDepth(b, pose.axis) > 0);
      if (kind === 'kayak' && i >= 0) expect(bladeDepth(blades[1 - i], pose.axis)).toBeLessThan(-0.35); // druhý list je vysoko
      if (i < 0) { if (now) paths.push(now); now = null; return; }
      (now ??= []).push({ side: Math.sign(blades[i][0]), x: Math.abs(blades[i][0]), z: blades[i][2] });
    });
    const whole = paths.slice(1);
    expect(whole.length).toBeGreaterThan(2);
    for (const p of whole) {
      expect(p[0].z).toBeGreaterThan(kind === 'kayak' ? 0.6 : 0.4); // chodidla
      expect(p.at(-1)!.z).toBeLessThan(kind === 'kayak' ? 0.05 : -0.15);
      for (let i = 1; i < p.length; i++) expect(p[i].z).toBeLessThan(p[i - 1].z + 0.01);
      for (const q of p) expect(q.x).toBeGreaterThan(kind === 'kayak' ? 0.38 : 0.9); // neprojde trupem (polovina šířky 0,31 a 0,88 m)
    }
    if (kind === 'kayak') for (let i = 1; i < whole.length; i++) expect(whole[i][0].side).toBe(-whole[i - 1][0].side);
  });
  it('pádlo se ani při ťukání, couvání, zatáčení a přesedání neškubne a list se nepřetočí', () => {
    const drives: Record<string, (t: number) => [number, number]> = {
      vpřed: () => [1, 0], vzad: () => [-1, 0], ťukání: (t) => [t % 0.8 < 0.4 ? 1 : 0, 0], zatáčení: (t) => [1, t % 6 < 3 ? 1 : -1], 'zatáčení vzad': (t) => [-1, t % 6 < 3 ? 1 : -1],
    };
    for (const [name, drive] of Object.entries(drives)) {
      const p = new Paddling(kind, [0, 0, 0]), shaft = new THREE.Object3D(), turn = new THREE.Quaternion();
      let last = p.stroke.blades(), fast = 0, twist = 0;
      p.apply(shaft);
      for (let i = 0; i < 1500; i++) {
        turn.copy(shaft.quaternion);
        p.stroke.update(DT, ...drive(i * DT), 1); p.apply(shaft);
        const next = p.stroke.blades();
        next.forEach((b, k) => { fast = Math.max(fast, Math.hypot(...b.map((v, j) => v - last[k][j])) / DT); });
        twist = Math.max(twist, shaft.quaternion.angleTo(turn));
        last = next;
      }
      expect(fast, name).toBeLessThan(9); // 15 cm za snímek
      expect(twist, name).toBeLessThan(0.5);
    }
  });
  it('dlaně drží žerď po celý záběr i při otáčení, couvání a přesedání', () => {
    const avatar = new Avatar(), seat: Vec = kind === 'raft' ? [0, 0.23, -0.2] : [0, 0.02, -0.2], p = new Paddling(kind, seat);
    let worst = 0;
    for (const [thrust, turn, seconds] of [[1, 0, 14], [1, 1, 5], [0, -1, 5], [-1, 0, 3], [0, 0, 2]] as const) run(p.stroke, seconds, thrust, turn, 1, () => {
      const rig = p.rig();
      avatar.animate(DT, 0, 'kayak', { crank: null, crankR: 0, grip: null, paddle: rig });
      avatar.root.updateMatrixWorld(true);
      for (const side of [0, 1] as const) worst = Math.max(worst, avatar.palmPoint(side).distanceTo(new THREE.Vector3(...rig.grips[side])));
    });
    avatar.dispose();
    expect(worst).toBeLessThan(0.03);
  });
});

it('na kajaku ruce nejdou nad oči', () => {
  const s = new PaddleStroke('kayak');
  run(s, 3);
  let high = 0, both = 0;
  run(s, 4, 1, 0, 1, () => {
    const { at, axis } = s.pose(), hands = s.grips().map((g) => at[1] + axis[1] * g);
    high = Math.max(high, ...hands); both = Math.max(both, Math.min(...hands));
  });
  // oči má vodák asi 0,77 m nad hladinou, vršek helmy asi 0,95 m
  expect(high).toBeLessThan(0.85);
  expect(both).toBeLessThan(0.75);
});

/** tempo, zatáčení, couvání a ťukání: [tah, zatáčení, rychlost] v čase t */
const KAYAK_DRIVES: Record<string, (t: number) => [number, number, number]> = {
  vpřed: () => [1, 0, 1], pomalu: () => [0.3, 0, 0.3], doleva: () => [1, 1, 1], doprava: () => [1, -1, 1], 'otáčení na místě': () => [0, 1, 0],
  vzad: () => [-1, 0, 0.5], 'vzad doleva': () => [-1, 1, 0.5], ťukání: (t) => [t % 0.8 < 0.4 ? 1 : 0, 0, 0.5],
};

it('na kajaku je ruka od očí dál než okraj obrazu', () => {
  const avatar = new Avatar(), eye = new THREE.Vector3();
  for (const [name, drive] of Object.entries(KAYAK_DRIVES)) {
    const p = new Paddling('kayak', [0, 0.02, -0.2]);
    let near = Infinity;
    for (let i = 0; i < 300; i++) {
      p.stroke.update(DT, ...drive(i * DT));
      const rig = p.rig();
      avatar.animate(DT, 0, 'kayak', { crank: null, crankR: 0, grip: null, paddle: rig });
      if (i < 30) continue;
      avatar.root.updateMatrixWorld(true);
      posedEye(avatar.bones, avatar.dims, eye);
      for (const g of rig.grips) near = Math.min(near, eye.distanceTo(new THREE.Vector3(...g)));
    }
    // roh blízké roviny (0,1 m) je při nejširším zorném úhlu 90° od oka 0,2 m, pěst má poloměr asi 6 cm
    expect(near, name).toBeGreaterThan(0.26);
  }
  avatar.dispose();
});

preparedTest('žerď ani ruce na kajaku neprojdou trupem, límcem ani šprajdou', 2, function* () {
  const { root, paddle } = kayakModel();
  paddle!.removeFromParent(); root.updateMatrixWorld(true);
  // výšky lodi v mřížce po 1 cm
  const STEP = 0.01, NX = 81, NZ = 161, tops = new Float32Array(NX * NZ).fill(-Infinity), ray = new THREE.Raycaster(), from = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
  for (let i = 0; i < NX; i++) {
    if (i === Math.floor(NX / 2)) yield;
    for (let j = 0; j < NZ; j++) {
      ray.set(from.set((i - 40) * STEP, 2, (j - 80) * STEP), down);
      tops[i + j * NX] = ray.intersectObject(root, true)[0]?.point.y ?? -Infinity;
    }
  }
  yield;
  const top = (x: number, z: number) => { const i = Math.round(x / STEP) + 40, j = Math.round(z / STEP) + 80; return i < 0 || j < 0 || i >= NX || j >= NZ ? -Infinity : tops[i + j * NX]; };
  expect(top(0, 0.6)).toBeGreaterThan(0.2);
  for (const [name, drive] of Object.entries(KAYAK_DRIVES)) {
    const s = new PaddleStroke('kayak');
    let shaft = Infinity, hand = Infinity;
    for (let i = 0; i < 420; i++) {
      s.update(DT, ...(i < 360 ? drive(i * DT) : ([0, 0, 0] as [number, number, number]))); // nakonec i návrat do klidu
      const { at, axis } = s.pose(), point = (d: number): Vec => [at[0] + axis[0] * d, at[1] + axis[1] * d, at[2] + axis[2] * d];
      for (let d = -0.74; d <= 0.74; d += 0.02) { const [x, y, z] = point(d); shaft = Math.min(shaft, y - 0.016 - top(x, z)); }
      for (const g of s.grips()) { const [x, y, z] = point(g); hand = Math.min(hand, y - top(x, z)); }
    }
    expect(shaft, `${name}: žerď`).toBeGreaterThan(0);
    expect(hand, `${name}: dlaň`).toBeGreaterThan(0.06);
  }
});

it('na raftu se po několika záběrech vystřídá bok a zatáčí se listem vně oblouku', () => {
  const s = new PaddleStroke('raft'), sides = new Set<number>();
  run(s, 30, 1, 0, 1, () => sides.add(Math.sign(s.seat)));
  expect(sides.has(1) && sides.has(-1)).toBe(true);
  run(s, 4, 1, 1, 1); expect(s.seat).toBe(-1); // doleva zabírá vpravo
  run(s, 4, 1, -1, 1); expect(s.seat).toBe(1);
});

it('po puštění kláves v kterékoli chvíli se list na raftu vrátí ven, ne skrz člun, a při přesedání je nad vodou', () => {
  for (const turn of [1, -1]) for (let k = 0; k < 90; k++) {
    const s = new PaddleStroke('raft');
    run(s, 6 + k / 60, 1, turn, 1);
    run(s, 1.5, 0, 0, 1, () => { const [x, y] = s.blades()[0]; if (Math.abs(x) < 0.9) expect(y).toBeGreaterThan(0.45); });
    expect(s.blades()[0][0] * s.seat).toBeGreaterThan(1.2);
  }
  for (const thrust of [1, -1]) {
    const s = new PaddleStroke('raft');
    run(s, 40, thrust, 0, 1, () => { if (Math.abs(s.seat) < 1) { const p = s.pose(); expect(bladeDepth(s.blades(p)[0], p.axis)).toBeLessThan(0); } });
  }
});
