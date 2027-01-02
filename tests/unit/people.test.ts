import { inStages } from '../lib/inStages';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Matrix4, Vector3 } from 'three';
import {
  FOOT, HOLD_FLAG, JOINT, JOINT_STRIDE, PALETTE_SIZE, PART, PIVOTS_PER_ARCH, POSE_GLSL, SIT_LEGS, STATE, STATE_COUNT, STATE_STRIDE, advancePhase, decodeJoint,
  limbAngles, packRGB, pivotTable, poseVertex, poseVertexAngles, poseVertexState, poseParams, gaitDip, seatHeight, selectLod, selectShadowCasters,
  stateAngle, stumbleLean, strideLength, unpackRGB, walkAngles,
  STATE_NAMES, LINK, bendDepth, linkAngle,
} from '../../src/people/rig';
import { SEAT_BACKS, seatLean } from '../../src/people/seatBack';
import { footSlide } from '../dev/gait.mjs';
import { ARCHETYPES, BODIES, CUT, HEIGHT_RANGE, HOLD_HAND, REST_HAND, handHoldOffset, shoulderHeight, PIVOTS, strideOf, archetypeIndex, cutParts, proportions, type Cut } from '../../src/people/archetypes';
import { BOUNDS_PAD, LEVEL, TRI_CAP, buildFigure, headFront, posedFigure, triangles, type Level, HANDS } from '../../src/people/figure';
import { generatePerson, lookIsConsistent, shoeSoleColor, type DressWeather, type PersonLook } from '../../src/people/generator';
import { PEOPLE_LOD, PeopleSlots } from '../../src/people/peopleSlots';
import { IDLE_RATE, LIPS, type PersonState } from '../../src/people/rig';

const LEVELS: Level[] = [0, 1, 2, 3];
const man = BODIES.findIndex((b) => b.id === 'man');
const boy = BODIES.findIndex((b) => b.id === 'boy');

describe('číselné kódy stavů postav', () => {
  it('ponechá stavy pádu a vstávání a přiřadí jízdě vlastní kód', () => {
    expect(STATE.STUMBLE).toBe(10);
    expect(STATE.FALL).toBe(13);
    expect(STATE.GETUP).toBe(14);
    expect(STATE.DRIVE).toBe(15);
    expect(STATE_NAMES[STATE.STUMBLE]).toBe('stumble');
    expect(STATE_NAMES[STATE.DRIVE]).toBe('drive');
    expect(STATE_COUNT).toBe(35);
    expect([STATE.TALK, STATE.LISTEN, STATE.FOLDED, STATE.BEND].map((v) => STATE_NAMES[v])).toEqual(['talk', 'listen', 'folded', 'bend']);
    expect(IDLE_RATE[STATE.STUMBLE]).toBe(8.5);
    expect(IDLE_RATE[STATE.DRIVE]).toBe(0.8);
    expect(STATE.SIT).toBe(4);
    expect(STATE.CLAP).toBe(5);
  });
});

describe('tabulka pivotů', () => {
  it('4 vec4 na tělo: rameno nad loktem, kyčel nad kolenem', () => {
    expect(PIVOTS.length).toBe(BODIES.length * PIVOTS_PER_ARCH * 4);
    BODIES.forEach((b, i) => {
      const o = i * PIVOTS_PER_ARCH * 4, p = proportions(b);
      for (const limb of [0, 1]) {
        expect(PIVOTS[o + limb * 4]).toBeCloseTo(p.shoulderY);
        expect(PIVOTS[o + limb * 4 + 2]).toBeCloseTo(p.elbowY);
        expect(PIVOTS[o + limb * 4]).toBeGreaterThan(PIVOTS[o + limb * 4 + 2]);
      }
      for (const limb of [2, 3]) {
        expect(PIVOTS[o + limb * 4]).toBeCloseTo(p.hipY);
        expect(PIVOTS[o + limb * 4 + 2]).toBeCloseTo(p.kneeY);
        expect(PIVOTS[o + limb * 4 + 2]).toBeGreaterThan(0);
      }
    });
    expect(pivotTable([proportions(BODIES[0])])).toEqual(PIVOTS.slice(0, PIVOTS_PER_ARCH * 4));
  });
  it('dítě má větší hlavu a kratší nohy vůči výšce, senior hlavu vpředu', () => {
    const m = proportions(BODIES[man]), b = proportions(BODIES[boy]);
    expect(b.headR / b.height).toBeGreaterThan(m.headR / m.height);
    expect(b.hipY / b.height).toBeLessThan(m.hipY / m.height);
    const s = proportions(BODIES.find((x) => x.kind === 'senior')!);
    expect(s.headZ).toBeGreaterThan(m.headZ);
  });
  it('kód kloubu: tělo × 16 + kloub', () => {
    expect(decodeJoint(3 * JOINT_STRIDE + JOINT.R_FOREARM)).toEqual({ arch: 3, joint: JOINT.R_FOREARM, limb: 1, lower: true, whole: false });
    expect(decodeJoint(JOINT.L_THIGH)).toEqual({ arch: 0, joint: JOINT.L_THIGH, limb: 2, lower: false, whole: false });
    expect(decodeJoint(2 * JOINT_STRIDE + JOINT.R_LEG)).toEqual({ arch: 2, joint: JOINT.R_LEG, limb: 3, lower: false, whole: true });
    expect(decodeJoint(JOINT.L_ARM).limb).toBe(0);
    expect(decodeJoint(5 * JOINT_STRIDE).joint).toBe(0);
  });
});

describe('chůze a CPU póza', () => {
  it('pravá strana je levá posunutá o půl kroku, paže proti noze', () => {
    for (let ph = 0; ph < 6.3; ph += 0.37) {
      const l = limbAngles(2, ph, 1), r = limbAngles(3, ph + Math.PI, 1);
      expect(l[0]).toBeCloseTo(r[0]); expect(l[1]).toBeCloseTo(r[1]);
      // noha projde pod kyčlí o chvilku jindy než paže podél těla, proti sobě jdou po celý krok
      expect(limbAngles(0, ph, 1)[0] * limbAngles(2, ph, 1)[0]).toBeLessThan(0.01);
    }
  });
  it('koleno se ohýbá jen dozadu, loket jen dopředu; ve stání nohy rovně', () => {
    for (let ph = 0; ph < 6.3; ph += 0.1) {
      expect(limbAngles(2, ph, 1)[1]).toBeGreaterThanOrEqual(0);
      expect(limbAngles(0, ph, 1)[1]).toBeLessThan(0);
    }
    expect(limbAngles(2, 1.3, 0)).toEqual([0, 0]);
  });
  it('trup se při kroku jen zhoupne, klouby zůstávají spojité', () => {
    const p = proportions(BODIES[man]);
    const v = [0.1, 1.2, 0.05], n = [0, 0, 1];
    poseVertex(PIVOTS, JOINT.NONE, 1, 1, v, n);
    expect([v[0], v[2]]).toEqual([0.1, 0.05]);
    expect(v[1]).toBeCloseTo(1.2 + gaitDip(STATE.WALK, 1, 1) * p.hipY, 6);
    for (let ph = 0; ph < 6.3; ph += 0.5) {
      const e = [p.shoulderX, p.elbowY, 0], en = [0, 0, 1];
      poseVertex(PIVOTS, JOINT.L_UPPER_ARM, ph, 1, e, en);
      // loket z nadloktí i předloktí je tentýž bod
      const e2 = [p.shoulderX, p.elbowY, 0], e2n = [0, 0, 1];
      poseVertex(PIVOTS, JOINT.L_FOREARM, ph, 1, e2, e2n);
      expect(e2[1]).toBeCloseTo(e[1], 6); expect(e2[2]).toBeCloseTo(e[2], 6);
      expect(Math.hypot(e[1] - p.shoulderY - gaitDip(STATE.WALK, ph, 1) * p.hipY, e[2])).toBeCloseTo(p.shoulderY - p.elbowY, 6);
      const w = [p.shoulderX, p.wristY, 0], wn = [0, 0, 1];
      poseVertex(PIVOTS, JOINT.L_FOREARM, ph, 1, w, wn);
      expect(Math.hypot(w[1] - e[1], w[2] - e[2])).toBeCloseTo(p.elbowY - p.wristY, 6);
      // normála se otáčí s článkem a zůstává jednotková
      expect(Math.hypot(...wn)).toBeCloseTo(1, 6);
      const a = limbAngles(0, ph, 1);
      expect(Math.atan2(wn[1], wn[2])).toBeCloseTo(-(a[0] + a[1]), 6);
    }
  });
  it('tělo vybírá řádek tabulky (dítě má kyčel níž)', () => {
    const pb = proportions(BODIES[boy]);
    const v = [0.05, pb.hipY, 0], n = [0, 0, 1];
    poseVertex(PIVOTS, boy * JOINT_STRIDE + JOINT.L_THIGH, Math.PI / 2, 1, v, n);
    expect(v[1]).toBeCloseTo(pb.hipY * (1 + gaitDip(STATE.WALK, Math.PI / 2, 1)), 6);
  });
  it('póza z úhlů chůze je shodná s pózou chůze', () => {
    const ang = poseParams(PIVOTS, 2, { phase: 2.2, amp: 0.8 }), legs = walkAngles(2.2, 0.8);
    for (let k = 0; k < legs.length; k++) expect(ang[k]).toBe(legs[k]);
    for (let j = 1; j <= 8; j++) {
      const a = [0.1, 1.0, 0.02], an = [0, 1, 0], b = [0.1, 1.0, 0.02], bn = [0, 1, 0];
      poseVertex(PIVOTS, 2 * JOINT_STRIDE + j, 2.2, 0.8, a, an);
      poseVertexAngles(PIVOTS, 2 * JOINT_STRIDE + j, ang, b, bn);
      for (let k = 0; k < 3; k++) { expect(b[k]).toBeCloseTo(a[k], 9); expect(bn[k]).toBeCloseTo(an[k], 9); }
    }
  });
  it('fáze podle dráhy: dvojkrok = 2π, dítě kratší krok', () => {
    expect(advancePhase(0, strideLength(1.75), 1.75)).toBeCloseTo(Math.PI * 2);
    expect(strideLength(1.2)).toBeLessThan(strideLength(1.8));
  });
});

/**
 * Mechanický překlad skalární podmnožiny GLSL (POSE_GLSL) do JS: typy pryč, `int()` → `Math.trunc`, vestavěné
 * funkce → `Math`. Vektory jsou objekty {x, y, z, w}; `inout` parametr se v JS předá odkazem.
 */
function glslToJs(src: string): string {
  return src
    .replace(/\/\/.*$/gm, '')
    .replace(/\b(?:float|void|vec2|vec3|vec4)\s+(\w+)\s*\(([^)]*)\)\s*\{/g, (_, name: string, params: string) =>
      `function ${name}(${params.split(',').map((p) => p.trim().split(/\s+/).pop()).filter(Boolean).join(', ')}) {`)
    .replace(/\b(?:float|int|bool|vec2|vec3|vec4)\s+(\w+)\s*=/g, 'let $1 =')
    .replace(/\bint\(/g, 'Math.trunc(')
    .replace(/(?<![\w.])(sin|cos|max|min|floor|abs|sqrt|acos)\(/g, 'Math.$1(')
    .replace(/(?<![\w.])atan\(/g, 'Math.atan2(');
}

describe('shoda CPU pózy se shaderem', () => {
  const js = glslToJs(POSE_GLSL);
  const pivots = Array.from({ length: PIVOTS.length / 4 }, (_, i) => ({ x: PIVOTS[i * 4], y: PIVOTS[i * 4 + 1], z: PIVOTS[i * 4 + 2], w: PIVOTS[i * 4 + 3] }));
  type V = { x: number; y: number; z: number };
  const glslPose = new Function('uPeoplePivots', `const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));\n${js}\nreturn peoplePose;`)(pivots) as (code: number, sc: number, t: number, ph: number, amp: number, p: V, n: V) => void;
  const WALK2 = STATE.WALK * STATE_STRIDE + STATE.WALK;

  it('GLSL je ve skalární podmnožině (překlad nenechá typy ani vektorové konstruktory)', () => {
    expect(js).not.toMatch(/\b(float|vec[234]|inout)\b/);
  });
  it('vzorek vrcholů všech archetypů a úrovní: GLSL = poseVertex (chůze)', () => {
    let n = 0, maxErr = 0;
    for (let ai = 0; ai < ARCHETYPES.length; ai++) {
      for (const level of LEVELS) {
        const g = buildFigure(ai, level);
        const pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
        for (let i = ai % 7; i < pos.count; i += 7) {
          for (const [ph, amp] of [[0.3, 1], [2.1, 0.6], [4.4, 1], [5.9, 0]]) {
            const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], vn = [nor.getX(i), nor.getY(i), nor.getZ(i)];
            const p = { x: v[0], y: v[1], z: v[2] }, q = { x: vn[0], y: vn[1], z: vn[2] };
            poseVertex(PIVOTS, rig.getX(i), ph, amp, v, vn);
            glslPose(rig.getX(i), WALK2, 1, ph, amp, p, q);
            maxErr = Math.max(maxErr, Math.abs(p.x - v[0]), Math.abs(p.y - v[1]), Math.abs(p.z - v[2]), Math.abs(q.y - vn[1]), Math.abs(q.z - vn[2]));
            n++;
          }
        }
      }
    }
    expect(n).toBeGreaterThan(10000);
    expect(maxErr).toBeLessThan(1e-9);
  });
  it('postoj stojících: GLSL = CPU ve stoji, při čekání i v přechodu z chůze', () => {
    const setStance = new Function('uPeoplePivots', `const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));\n${js}\nreturn { peoplePose, peopleSetStance };`)(pivots) as { peoplePose: typeof glslPose; peopleSetStance(kind: number, arms: number, gain: number, knee: number): void };
    let maxErr = 0;
    for (let ai = 0; ai < ARCHETYPES.length; ai += 3) {
      const g = buildFigure(ai, 0), pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
      for (let i = 0; i < pos.count; i += 5) {
        for (const own of [[0, 1, 1, 1], [1, 2, 1, 1], [2, 3, 0.65, 0.35], [3, 4, 0.55, 1]]) for (const [prev, cur, t] of [[STATE.STAND, STATE.STAND, 1], [STATE.WAIT, STATE.WAIT, 1], [STATE.WALK, STATE.WAIT, 0.4], [STATE.TALK, STATE.LISTEN, 0.5], [STATE.RIDE, STATE.STAND, 0.5], [STATE.WAIT, STATE.RIDE, 0.5]]) {
          const a = [pos.getX(i), pos.getY(i), pos.getZ(i)], an = [nor.getX(i), nor.getY(i), nor.getZ(i)];
          const p = { x: a[0], y: a[1], z: a[2] }, q = { x: an[0], y: an[1], z: an[2] };
          poseVertexState(PIVOTS, rig.getX(i), prev, cur, t, 0.9, 0.5, a, an, false, false, 0, own);
          setStance.peopleSetStance(own[0], own[1], own[2], own[3]);
          setStance.peoplePose(rig.getX(i), prev * STATE_STRIDE + cur, t, 0.9, 0.5, p, q);
          maxErr = Math.max(maxErr, Math.abs(p.x - a[0]), Math.abs(p.y - a[1]), Math.abs(p.z - a[2]), Math.abs(q.x - an[0]), Math.abs(q.z - an[2]));
        }
      }
    }
    expect(maxErr).toBeLessThan(1e-9);
  });
  it('lem sukně a kabátu: GLSL = CPU i za běhu a při zastavení z chůze', () => {
    let maxErr = 0;
    for (let ai = 0; ai < ARCHETYPES.length; ai++) {
      const cut = cutParts(ARCHETYPES[ai].cut);
      if (!cut.coat && !cut.skirt) continue;
      const g = buildFigure(ai, 0), pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
      for (let i = 0; i < pos.count; i++) for (const [prev, cur, t] of [[STATE.RUN, STATE.RUN, 1], [STATE.WALK, STATE.STAND, 0.4]]) {
        const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], vn = [nor.getX(i), nor.getY(i), nor.getZ(i)];
        const p = { x: v[0], y: v[1], z: v[2] }, q = { x: vn[0], y: vn[1], z: vn[2] };
        poseVertexState(PIVOTS, rig.getX(i), prev, cur, t, 1.3, 1, v, vn);
        glslPose(rig.getX(i), prev * STATE_STRIDE + cur, t, 1.3, 1, p, q);
        maxErr = Math.max(maxErr, Math.abs(p.x - v[0]), Math.abs(p.y - v[1]), Math.abs(p.z - v[2]), Math.abs(q.z - vn[2]));
      }
    }
    expect(maxErr).toBeLessThan(1e-9);
  });
  it('chůze vrchol skutečně hýbe (test nesrovnává dvě klidové pózy)', () => {
    const p = proportions(BODIES[man]);
    const v = { x: p.hipX, y: p.ankleY, z: 0 }, n = { x: 0, y: 0, z: 1 };
    glslPose(man * JOINT_STRIDE + JOINT.L_SHIN, WALK2, 1, 1.2, 1, v, n);
    expect(Math.abs(v.z)).toBeGreaterThan(0.1);
  });
  // Každý třetí archetyp jako dosud, rozdělený střídavě mezi čtyři nezávislé případy.
  const parts = [0, 1, 2, 3];
  for (const part of parts) {
    const indices: number[] = [];
    for (let ai = part * 3; ai < ARCHETYPES.length; ai += parts.length * 3) indices.push(ai);
    // U nejpodrobnější úrovně oddělíme i jednotlivé archetypy. Počet i maximum zůstávají společné.
    const groups = LEVELS.flatMap<{ level: Level; models: number[] }>(level => level === LEVEL.LOD0
      ? indices.map(ai => ({ level, models: [ai] }))
      : [{ level, models: indices }]);
    inStages(`všechny stavy a prolnutí: GLSL = poseVertexState (pozice, normála, sezení, natočení paží), díl ${part}`, groups.length, function* () {
      let n = 0, maxErr = 0;
      const combos: [number, number, number][] = [];
      for (let a = 0; a < STATE_COUNT; a++) for (let b = 0; b < STATE_COUNT; b++) combos.push([a, b, (a * 7 + b * 3) % 5 / 4]);
      for (const [i, { level, models }] of groups.entries()) {
        if (i) yield;
        for (const ai of models) {
          const g = buildFigure(ai, level);
          const pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
          for (let i = ai % 11; i < pos.count; i += 11) {
            for (const [sa, sb, t] of combos) {
              const ph = 0.4 + sa * 1.3 + i * 0.01, amp = ((sb + 1) % 3) / 2;
              const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], vn = [nor.getX(i), nor.getY(i), nor.getZ(i)];
              const p = { x: v[0], y: v[1], z: v[2] }, q = { x: vn[0], y: vn[1], z: vn[2] };
              poseVertexState(PIVOTS, rig.getX(i), sa, sb, t, ph, amp, v, vn);
              glslPose(rig.getX(i), sa * STATE_STRIDE + sb, t, ph, amp, p, q);
              maxErr = Math.max(maxErr, Math.abs(p.x - v[0]), Math.abs(p.y - v[1]), Math.abs(p.z - v[2]), Math.abs(q.x - vn[0]), Math.abs(q.y - vn[1]), Math.abs(q.z - vn[2]));
              n++;
            }
          }
        }
      }
      expect(n).toBeGreaterThan(50000);
      expect(maxErr).toBeLessThan(1e-9);
    });
  }
  it('sed se skloněnými stehny: GLSL = CPU, trup zůstane na místě a mezi −1 a 1 se nic nezměnilo', () => {
    let maxErr = 0;
    const g = buildFigure(man, 0), pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
    const pose = (i: number, amp: number) => { const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], n = [nor.getX(i), nor.getY(i), nor.getZ(i)]; poseVertexState(PIVOTS, rig.getX(i), STATE.SIT, STATE.SIT, 1, 0.7, amp, v, n); return { v, n }; };
    for (const amp of [-SIT_LEGS - 0.15, -SIT_LEGS, -SIT_LEGS + 0.15, -0.3, 0]) for (let i = 0; i < pos.count; i += 3) {
      const { v, n } = pose(i, amp), p = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) }, q = { x: nor.getX(i), y: nor.getY(i), z: nor.getZ(i) };
      glslPose(rig.getX(i), STATE.SIT * STATE_STRIDE + STATE.SIT, 1, 0.7, amp, p, q);
      maxErr = Math.max(maxErr, ...[p.x - v[0], p.y - v[1], p.z - v[2], q.x - n[0], q.y - n[1], q.z - n[2]].map(Math.abs));
      if (amp <= -SIT_LEGS + 0.15 && decodeJoint(rig.getX(i)).joint === JOINT.NONE) expect(v).toEqual(pose(i, 0).v);
    }
    expect(maxErr).toBeLessThan(1e-9);
    for (const amp of [-1, -0.5, 0, 0.5, 1]) for (const limb of [2, 3]) expect([0, 1].map((k) => stateAngle(STATE.SIT, limb, k, 0, amp, 0))).toEqual([-1.5, 1.5]);
    for (const amp of [-1, 0, 1]) expect(stateAngle(STATE.SIT, 0, 1, 0, amp, 0)).toBe(-0.89);
    for (const amp of [-2.1, -1.9]) expect(stateAngle(STATE.DRIVE, 2, 0, 0, amp, 0)).toBe(-1.5);
  });
  it('sportovní stavy: GLSL = CPU v celém průběhu a chodidla se nepropadají', () => {
    let maxErr = 0;
    const g = buildFigure(man, 0), pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
    for (let st = STATE.KICK; st < STATE_COUNT; st++) for (const amp of [0, 0.3, 0.7, 0.98]) for (let ph = 0; ph <= 1.001; ph += 0.05) {
      let low = 0;
      for (let i = 0; i < pos.count; i += 5) {
        const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], vn = [nor.getX(i), nor.getY(i), nor.getZ(i)], p = { x: v[0], y: v[1], z: v[2] }, q = { x: vn[0], y: vn[1], z: vn[2] };
        poseVertexState(PIVOTS, rig.getX(i), st, st, 1, ph, amp, v, vn); glslPose(rig.getX(i), st * STATE_STRIDE + st, 1, ph, amp, p, q);
        maxErr = Math.max(maxErr, Math.abs(p.x - v[0]), Math.abs(p.y - v[1]), Math.abs(p.z - v[2]), Math.abs(q.x - vn[0]), Math.abs(q.y - vn[1]), Math.abs(q.z - vn[2])); low = Math.min(low, v[1]);
      }
      // jezdec na koni má počátek v sedle, nohy visí pod ním
      if ((st as number) !== STATE.RIDE) expect(low, `${STATE_NAMES[st]} ${amp} ${ph}`).toBeGreaterThan(-0.14);
    }
    expect(maxErr).toBeLessThan(1e-9);
  });
  it('pravá ruka drží předmět: GLSL = poseVertexState (příznak HOLD_FLAG ke kódu stavů)', () => {
    let n = 0, maxErr = 0, moved = 0;
    for (let ai = 0; ai < ARCHETYPES.length; ai += 2) {
      for (const level of LEVELS) {
        const g = buildFigure(ai, level);
        const pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
        for (let i = ai % 5; i < pos.count; i += 5) {
          for (const [sa, sb, t] of [[STATE.WALK, STATE.WALK, 1], [STATE.STAND, STATE.WAIT, 0.4], [STATE.WALK, STATE.STAND, 0.7], [STATE.WAVE, STATE.STARTLE, 0.5]]) {
            const ph = 0.9 + i * 0.01, amp = sb === STATE.WALK ? 1 : 0;
            const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], vn = [nor.getX(i), nor.getY(i), nor.getZ(i)];
            const p = { x: v[0], y: v[1], z: v[2] }, q = { x: vn[0], y: vn[1], z: vn[2] };
            const free = [v[0], v[1], v[2]], fn = [vn[0], vn[1], vn[2]];
            poseVertexState(PIVOTS, rig.getX(i), sa, sb, t, ph, amp, v, vn, true);
            poseVertexState(PIVOTS, rig.getX(i), sa, sb, t, ph, amp, free, fn, false);
            glslPose(rig.getX(i), sa * STATE_STRIDE + sb + HOLD_FLAG, t, ph, amp, p, q);
            maxErr = Math.max(maxErr, Math.abs(p.x - v[0]), Math.abs(p.y - v[1]), Math.abs(p.z - v[2]), Math.abs(q.x - vn[0]), Math.abs(q.y - vn[1]), Math.abs(q.z - vn[2]));
            const d = decodeJoint(rig.getX(i));
            if (Math.hypot(free[0] - v[0], free[1] - v[1], free[2] - v[2]) > 1e-6) { moved++; expect(d.limb).toBe(1); }
            n++;
          }
        }
      }
    }
    expect(n).toBeGreaterThan(10000);
    expect(moved).toBeGreaterThan(500);
    expect(maxErr).toBeLessThan(1e-9);
  });
  it('gesta, předklon a držení za ruku mají shodnou pózu na CPU a GPU', () => {
    let maxErr = 0;
    for (const [arch, level] of [[0, 0], [3, 1], [ARCHETYPES.length - 1, 2], [6, 3]] as [number, Level][]) {
      const g = buildFigure(arch, level), pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
      for (let i = 0; i < pos.count; i += 3) for (const [sa, sb, t, ph, hold, link] of [
        [19, 19, 1, 0.5, 0, 0], [0, 19, 0.4, 0.25, 0, 0], [19, 0, 0.7, 0.8, 0, 0], [16, 16, 1, 1.3, 0, 0], [16, 17, 0.5, 4.2, 0, 0], [18, 16, 0.3, 2, 0, 0],
        [1, 1, 1, 2, 0, 1], [1, 1, 1, 2, 0, 2], [0, 1, 0.5, 2, 1, 3], [0, 0, 1, 2, 0, 3], [0, 0, 1, 2, 0, 4], [1, 1, 1, 2, 1, 1], [1, 1, 1, 2, 2, 2],
      ]) {
        const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], n = [nor.getX(i), nor.getY(i), nor.getZ(i)];
        const p = { x: v[0], y: v[1], z: v[2] }, q = { x: n[0], y: n[1], z: n[2] };
        poseVertexState(PIVOTS, rig.getX(i), sa, sb, t, ph, 1, v, n, hold === 1, hold === 2, link);
        glslPose(rig.getX(i), sa * STATE_STRIDE + sb + HOLD_FLAG * (hold + 3 * link), t, ph, 1, p, q);
        maxErr = Math.max(maxErr, Math.abs(p.x - v[0]), Math.abs(p.y - v[1]), Math.abs(p.z - v[2]), Math.abs(q.x - n[0]), Math.abs(q.y - n[1]), Math.abs(q.z - n[2]));
      }
    }
    expect(maxErr).toBeLessThan(1e-9);
  });
  it('natažená ruka pro předání má shodnou pózu na CPU a GPU', () => {
    const g = buildFigure(0, 0), pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig;
    for (let i = 0; i < pos.count; i += 13) {
      const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], n = [nor.getX(i), nor.getY(i), nor.getZ(i)];
      const p = { x: v[0], y: v[1], z: v[2] }, q = { x: n[0], y: n[1], z: n[2] };
      poseVertexState(PIVOTS, rig.getX(i), STATE.STAND, STATE.WALK, 0.6, 0.8, 1, v, n, false, true);
      glslPose(rig.getX(i), STATE.STAND * STATE_STRIDE + STATE.WALK + 2 * HOLD_FLAG, 0.6, 0.8, 1, p, q);
      expect(Math.hypot(p.x - v[0], p.y - v[1], p.z - v[2])).toBeLessThan(1e-9);
      expect(Math.hypot(q.x - n[0], q.y - n[1], q.z - n[2])).toBeLessThan(1e-9);
    }
  });
  it('úchop ruky v póze „drží“ je před hrudí vpravo a sedí na dlani', () => {
    for (let body = 0; body < BODIES.length; body++) {
      const p = proportions(BODIES[body]);
      const [x, y, z] = HOLD_HAND.subarray(body * 3, body * 3 + 3);
      expect(x).toBeLessThan(0);
      expect(x).toBeGreaterThan(-p.shoulderX * 1.2);
      expect(z).toBeGreaterThan(p.height * 0.12);
      expect(y).toBeGreaterThan(p.hipY);
      expect(y).toBeLessThan(p.shoulderY);
      // nejbližší vrchol dlaně pravé ruky v LOD0 v téže póze je blízko úchopu
      const ai = ARCHETYPES.findIndex((a) => a.body === body);
      const g = posedFigure(ai, 0, { state: STATE.WALK, phase: 1, amp: 1, hold: true }, { keepRig: true });
      const pos = g.attributes.position, rig = g.attributes.aRig;
      let best = Infinity;
      for (let i = 0; i < pos.count; i++) {
        if (decodeJoint(rig.getX(i)).joint !== JOINT.R_FOREARM || Math.round(rig.getY(i)) !== PART.SKIN) continue;
        best = Math.min(best, Math.hypot(pos.getX(i) - x, pos.getY(i) - y, pos.getZ(i) - z));
      }
      expect(best).toBeLessThan(p.handLen * 0.6);
    }
  });
});

describe('chůze bez klouzání', () => {
  it('chodidlo v opoře stojí, když fáze roste podle dráhy (délka dvojkroku z kyčle těla)', () => {
    for (let body = 0; body < BODIES.length; body++) {
      const ai = ARCHETYPES.findIndex((a) => a.body === body), scale = 1.03;
      const stride = strideOf(ai, scale);
      for (const [joint, x] of [[JOINT.L_SHIN, 0.1], [JOINT.R_SHIN, -0.1]]) {
        const foot: { t: number; x: number; y: number; z: number }[] = [], trunk: typeof foot = [];
        const v = 1.3, dt = 1 / 60;
        let phase = 0, z = 0;
        for (let i = 0; i < 240; i++) {
          const p = [x, 0, 0.02], n = [0, 1, 0];
          poseVertexState(PIVOTS, body * JOINT_STRIDE + joint + FOOT, STATE.WALK, STATE.WALK, 1, phase, 1, p, n);
          foot.push({ t: i * dt, x: p[0] * scale, y: p[1] * scale, z: z + p[2] * scale });
          trunk.push({ t: i * dt, x: 0, y: 0, z });
          z += v * dt;
          phase = advancePhase(phase, v * dt, 0, stride);
        }
        // opora do 1 cm nad zemí, úměrně výšce: ve švihu letí bota jen asi 2 cm nad ní
        const r = footSlide(foot, trunk, { tol: (0.01 * BODIES[body].height * scale) / 1.75 });
        expect(r.stanceFrac).toBeGreaterThan(0.2);
        expect(r.slide).toBeLessThan(0.05);
      }
    }
  });
});

describe('dvojice a předklon', () => {
  it('předklon začíná i končí stojem, chodidla zůstanou na zemi a na místě, pravá ruka sáhne k zemi', () => {
    expect([bendDepth(0), bendDepth(1), bendDepth(7)]).toEqual([0, 0, 0]);
    expect(bendDepth(0.5)).toBe(1);
    BODIES.forEach((b, body) => {
      const p = proportions(b), at = (joint: number, v: number[], ph: number) => { poseVertexState(PIVOTS, body * JOINT_STRIDE + joint, STATE.BEND, STATE.BEND, 1, ph, 0, v, [0, 1, 0]); return v; };
      for (let ph = 0; ph <= 1.001; ph += 0.05) {
        const toe = at(JOINT.L_SHIN, [p.hipX, 0, p.footLen * 0.6], ph), heel = at(JOINT.R_SHIN, [-p.hipX, 0, 0], ph);
        for (const v of [toe, heel]) { expect(v[1]).toBeGreaterThan(-0.05); expect(v[1]).toBeLessThan(0.07); }
        expect(Math.abs(heel[2])).toBeLessThan(0.05);
      }
      const reach = p.upperArm + p.forearm + p.handLen, hand = at(JOINT.R_FOREARM, [-(p.shoulderX + reach * Math.sin(p.armTilt)), p.shoulderY - reach * Math.cos(p.armTilt), 0], 0.5);
      expect(hand[1]).toBeGreaterThan(-0.03); expect(hand[1]).toBeLessThan(0.15 * p.height); expect(hand[2]).toBeGreaterThan(0.05);
    });
  });
  it('držené dlaně jsou stejně vysoko a lidé vedle sebe se neprolínají', () => {
    const looks = ARCHETYPES.map((a, arch) => ({ arch, scale: 1, body: BODIES[a.body] })).filter((l, i, all) => all.findIndex((o) => o.body === l.body) === i);
    const adults = looks.filter((l) => l.body.kind !== 'child'), kids = looks.filter((l) => l.body.kind === 'child');
    for (const a of adults) for (const b of [...adults, ...kids]) for (const side of ['left', 'right'] as const) {
      const o = handHoldOffset(a, b, side);
      expect(Math.abs(o.gap), `${a.body.id} ${b.body.id}`).toBeLessThan(0.11);
      expect(Math.sign(o.x)).toBe(side === 'left' ? 1 : -1);
      expect(Math.abs(o.x)).toBeGreaterThan(0.45); expect(Math.abs(o.x)).toBeLessThan(0.85);
      expect(Math.abs(o.z)).toBeLessThan(0.3);
    }
  });
  it('dvojici rozdělí puštění ruky, nový partner i zánik postavy', () => {
    const s = new PeopleSlots(8), high = [1.45, 0.95, 1.4];
    for (let i = 0; i < 3; i++) s.add(i, 0, 1);
    s.join(0, 1, 'left', (i) => high[i]);
    expect([s.link[0], s.link[1]]).toEqual([LINK.L_LOW, LINK.R_HIGH]);
    s.join(2, 0, 'right', (i) => high[i]);
    expect([...s.link.subarray(0, 3)]).toEqual([LINK.L_LOW, LINK.NONE, LINK.R_LOW]);
    s.remove(2);
    expect(s.link[0]).toBe(LINK.NONE); expect(s.partner.size).toBe(0);
    expect(linkAngle(LINK.R_LOW, 0, 0)).toBeNull();
    expect(shoulderHeight(0, 2)).toBeCloseTo(2 * shoulderHeight(0, 1), 5);
  });
});

describe('stavy postavy', () => {
  const ai = archetypeIndex(man, CUT.CASUAL);
  const body = ARCHETYPES[ai].body;
  /** body postavy v póze: min/max y, chodidla, dlaně (LOD0 bez měřítka) */
  const posed = (ai: number, level: Level, pose: Parameters<typeof posedFigure>[2]) => {
    const g = posedFigure(ai, level, pose, { keepRig: true });
    const pos = g.attributes.position, rig = g.attributes.aRig, nor = g.attributes.normal;
    const pts = (pred: (j: number, part: number) => boolean) => {
      const out: number[][] = [];
      for (let i = 0; i < pos.count; i++) { const d = decodeJoint(rig.getX(i)); if (pred(d.joint, rig.getY(i))) out.push([pos.getX(i), pos.getY(i), pos.getZ(i)]); }
      return out;
    };
    let nErr = 0;
    for (let i = 0; i < nor.count; i++) nErr = Math.max(nErr, Math.abs(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)) - 1));
    return { g, pts, nErr, bb: g.boundingBox! };
  };
  const hands = (f: ReturnType<typeof posed>) => ({
    l: f.pts((j, part) => j === JOINT.L_FOREARM && Math.round(part) === PART.SKIN),
    r: f.pts((j, part) => j === JOINT.R_FOREARM && Math.round(part) === PART.SKIN),
  });
  const minX = (ps: number[][]) => Math.min(...ps.map((p) => p[0]));
  const maxX = (ps: number[][]) => Math.max(...ps.map((p) => p[0]));

  it('v tramvaji a metru se lopatky opřou a chodidla zůstanou na místě', () => {
    BODIES.forEach((b, body) => {
      const p = proportions(b);
      for (const metro of [false, true]) for (const scale of [0.9, 1, 1.1]) {
        const back = metro ? SEAT_BACKS.metro : SEAT_BACKS.coach, amp = -seatLean(body, scale, metro);
        const point = [0, p.chestY, p.chestZ - p.chestD];
        poseVertexState(PIVOTS, body * JOINT_STRIDE, STATE.SIT, STATE.SIT, 1, 0, amp, point, [0, 0, -1]);
        const y = point[1] * scale - seatHeight(PIVOTS, body, scale);
        expect(point[2] * scale + back.z + (y - back.y) * Math.tan(back.tilt)).toBeCloseTo(0.005, 5);
        const foot = (a: number) => {
          const v = [p.hipX, p.ankleY, 0.05];
          poseVertexState(PIVOTS, body * JOINT_STRIDE + JOINT.L_SHIN, STATE.SIT, STATE.SIT, 1, 0, a, v, [0, 0, 1]);
          return v;
        };
        expect(foot(amp)).toEqual(foot(0));
      }
    });
  });
  it('konec šály přiléhá k hrudi a ramenům', () => {
    const f = posed(archetypeIndex(man, CUT.COAT_WINTER), 0, { state: STATE.STAND }), p = proportions(BODIES[man]);
    const scarf = f.pts((j, part) => j === JOINT.NONE && part === PART.SPARE);
    for (const [y, w, d, z] of [[p.chestY, p.chestW, p.chestD, p.chestZ], [p.shoulderY - 0.022 * p.height, p.shoulderX, p.chestD * 0.82, 0]]) {
      const gaps = scarf.filter((v) => Math.abs(v[1] - y) < 1e-5).map((v) => v[2] - z - d * (1 - (Math.SQRT2 - 1) * v[0] / w));
      expect(Math.min(...gaps)).toBeLessThan(0);
      expect(Math.max(...gaps)).toBeGreaterThan(0);
      expect(Math.max(...gaps)).toBeLessThan(0.02);
    }
    f.g.dispose();
  });
  it('sedící položí obě ruce na stehna dlaněmi dolů', () => {
    BODIES.forEach((b, body) => {
      const d = proportions(b);
      for (const side of [-1, 1]) {
        const hand = Array.from(REST_HAND.slice(body * 3, body * 3 + 3)), palm = [-side, 0, 0];
        hand[0] *= -side;
        const joint = side > 0 ? JOINT.L_FOREARM : JOINT.R_FOREARM;
        poseVertexState(PIVOTS, body * JOINT_STRIDE + joint, STATE.SIT, STATE.SIT, 1, 0, 0, hand, palm);
        expect(hand[1] - d.kneeY, b.id).toBeGreaterThan(0.9 * d.legR);
        expect(hand[1] - d.kneeY, b.id).toBeLessThan(1.6 * d.legR);
        expect(hand[2]).toBeGreaterThan((d.hipY - d.kneeY) * 0.7);
        expect(hand[2]).toBeLessThan(d.hipY - d.kneeY);
        expect(palm[1]).toBeLessThan(-0.73);
        expect(Math.abs(hand[0] * side - d.hipX)).toBeLessThan(d.legR);
      }
    });
  });
  it('sezení: pánev ve výšce kolena (sedák), chodidla na zemi, stehna vpřed, normály jednotkové', () => {
    const p = proportions(BODIES[body]);
    const f = posed(ai, 0, { state: STATE.SIT });
    // spodek stehen na sedáku
    expect(seatHeight(PIVOTS, body)).toBeCloseTo(p.kneeY - p.legR, 1);
    expect(seatHeight(PIVOTS, body, 1.1)).toBeCloseTo(seatHeight(PIVOTS, body) * 1.1, 6);
    expect(f.bb.min.y).toBeGreaterThan(-0.03);
    expect(f.bb.min.y).toBeLessThan(0.03);
    expect(f.bb.max.y).toBeCloseTo(BODIES[body].height - (p.hipY - p.kneeY), 1);
    const knees = f.pts((j) => j === JOINT.L_THIGH);
    expect(Math.max(...knees.map((k) => k[2]))).toBeGreaterThan((p.hipY - p.kneeY) * 0.9);
    expect(f.nErr).toBeLessThan(1e-3);
    // LOD2 a statická úroveň (celá noha jedním článkem): nohy šikmo vpřed, ne pod zemí ani vodorovně
    for (const level of [2, 3] as Level[]) {
      const c = posed(ai, level, { state: STATE.SIT });
      expect(c.bb.min.y, `úroveň ${level}`).toBeGreaterThan(-0.12);
      expect(c.bb.max.z, `úroveň ${level}`).toBeGreaterThan(0.4);
    }
  });
  it('sukně a kabát vsedě i vleže leží na stehnech a nevisí pod sedák', () => {
    const w = BODIES.findIndex((b) => b.id === 'woman'), p = proportions(BODIES[w]), seat = seatHeight(PIVOTS, w);
    for (const [cut, part] of [[CUT.SKIRT, PART.BOTTOM], [CUT.COAT, PART.TOP]] as const) for (const level of [0, 1, 2] as Level[]) for (const state of [STATE.SIT, STATE.LIE]) {
      const cloth = posed(archetypeIndex(w, cut), level, { state }).pts((j, q) => j === JOINT.NONE && q === part), at = `${cut}/${level}/${state}`;
      expect(Math.min(...cloth.map((v) => v[1])), at).toBeGreaterThan(seat - 0.13);
      expect(Math.max(...cloth.map((v) => v[2])), at).toBeGreaterThan((p.hipY - p.kneeY) * 0.6);
      // okraj vpředu zakrývá stehno shora; podrobná sukně na stehně přímo leží (přesně to hlídá další test)
      if (state === STATE.SIT) expect(Math.max(...cloth.filter((v) => v[2] > (p.hipY - p.kneeY) * 0.6 && Math.abs(v[0]) < 0.15).map((v) => v[1])), at).toBeGreaterThan(p.kneeY + p.legR * (cut === CUT.SKIRT && level === 0 ? 0.7 : 0.95));
    }
  });
  it('v podrobné jednoduché postavě lem sukně vsedě přiléhá ke stehnům a mezi koleny se prověsí', () => {
    for (const [w, body] of BODIES.entries()) if (body.female) {
      const p = proportions(body), T = p.hipY - p.kneeY, f = posed(archetypeIndex(w, CUT.SKIRT), 0, { state: STATE.SIT }), at = body.id;
      const hem = f.pts((j, q) => j === JOINT.NONE && q === PART.BOTTOM).filter((v) => v[2] > T * 0.6), top = hem.filter((v) => v[1] > p.kneeY + 0.01);
      const y = (x: number) => Math.max(...top.filter((v) => Math.abs(Math.abs(v[0]) - x) < 0.02 * T).map((v) => v[1]));
      const xs = [...new Set(top.map((v) => +Math.abs(v[0]).toFixed(4)))].sort((a, b) => a - b);
      expect(Math.max(...hem.map((v) => Math.abs(v[0]))), at).toBeLessThan(p.hipX + p.legR);
      expect(y(xs[0]), at).toBeLessThan(y(xs[1]) - 0.08 * T);
      // stehno pod lemem: nejvyšší hrana mezi kyčlí a kolenem
      const thigh = f.pts((j) => j === JOINT.L_THIGH), peak = (near: boolean) => Math.max(...thigh.filter((v) => near === v[2] > T * 0.9).map((v) => v[1]));
      const z = hem[0][2] / T, under = peak(false) + (peak(true) - peak(false)) * z;
      expect(y(xs[1]) - under, at).toBeGreaterThan(-0.003);
      expect(y(xs[1]) - under, at).toBeLessThan(0.03);
    }
  });
  it('v sukni jsou vsedě i vleže kolena a kotníky u sebe, v kalhotách ne; vestoje se nic nemění', () => {
    for (const [w, body] of BODIES.entries()) if (body.female) for (const level of [0, 1, 2] as Level[]) {
      const p = proportions(body), legs = level === 2 ? [JOINT.L_LEG, JOINT.R_LEG] : [JOINT.L_SHIN, JOINT.R_SHIN];
      /** nejmenší vodorovná mezera mezi nohama v místech, která jsou před koleny */
      const gap = (cut: Cut, state: PersonState) => {
        const f = posed(archetypeIndex(w, cut), level, { state }), [l, r] = legs.map((j) => f.pts((q) => q === j));
        return Math.min(...l.map((v) => v[0])) - Math.max(...r.map((v) => v[0]));
      };
      const at = `${body.id}/${level}`;
      for (const state of [STATE.SIT, STATE.LIE]) { expect(gap(CUT.SKIRT, state), `${at}/${state}`).toBeLessThan(0.02 * p.height); expect(gap(CUT.CASUAL, state) - gap(CUT.SKIRT, state), `${at}/${state}`).toBeGreaterThan(0.02 * p.height); }
      expect(gap(CUT.SKIRT, STATE.STAND)).toBeCloseTo(gap(CUT.CASUAL, STATE.STAND), 6);
    }
  });
  it('tleskání: dlaně se v úderu dotknou (všechna těla), mezi údery jsou od sebe; ruce před hrudí', () => {
    for (let b = 0; b < BODIES.length; b++) {
      const a = archetypeIndex(b, CUT.CASUAL), P = proportions(BODIES[b]);
      const hit = hands(posed(a, 0, { state: STATE.CLAP, phase: 0 }));
      const gap = minX(hit.l) - maxX(hit.r);
      expect(gap, BODIES[b].id).toBeLessThan(0.01);
      expect(gap, BODIES[b].id).toBeGreaterThan(-0.03);
      const open = hands(posed(a, 0, { state: STATE.CLAP, phase: Math.PI }));
      expect(minX(open.l) - maxX(open.r), BODIES[b].id).toBeGreaterThan(0.08);
      const y = hit.l.reduce((s, p) => s + p[1], 0) / hit.l.length, z = hit.l.reduce((s, p) => s + p[2], 0) / hit.l.length;
      expect(y).toBeGreaterThan(P.hipY); expect(y).toBeLessThan(P.shoulderY);
      expect(z).toBeGreaterThan(0.15);
    }
  });
  it('čekání: obě ruce visí, zvedne je až předmět v ruce; běh: paže pokrčené, koleno víc než při chůzi', () => {
    const p = proportions(BODIES[body]);
    const w = hands(posed(ai, 0, { state: STATE.WAIT, phase: 0.5 }));
    const ry = Math.max(...w.r.map((q) => q[1])), ly = Math.max(...w.l.map((q) => q[1]));
    expect(ry).toBeLessThan(p.elbowY); expect(ly).toBeLessThan(p.elbowY);
    let walkKnee = 0, runKnee = 0;
    for (let ph = 0; ph < 6.3; ph += 0.1) {
      const wv = [p.hipX, p.ankleY, 0], rv = [p.hipX, p.ankleY, 0], n = [0, 0, 1];
      poseVertexState(PIVOTS, body * JOINT_STRIDE + JOINT.L_SHIN, STATE.WALK, STATE.WALK, 1, ph, 1, wv, [...n]);
      poseVertexState(PIVOTS, body * JOINT_STRIDE + JOINT.L_SHIN, STATE.RUN, STATE.RUN, 1, ph, 1, rv, [...n]);
      walkKnee = Math.max(walkKnee, wv[1]); runKnee = Math.max(runKnee, rv[1]);
    }
    expect(runKnee).toBeGreaterThan(walkKnee + 0.1);
  });
  it('zakolísání: předkloní trup, rozpaží a pokrčí koleno', () => {
    expect(stumbleLean(STATE.STUMBLE, STATE.STUMBLE, 1, 1)).toBeGreaterThan(0.25);
    expect(stateAngle(STATE.STUMBLE, 0, 0, 0.5, 0, 0)).toBeLessThan(-0.5);
    expect(stateAngle(STATE.STUMBLE, 1, 0, 0.5, 0, 0)).toBeGreaterThan(0.4);
    expect(stateAngle(STATE.STUMBLE, 2, 1, 0.5, 0, 0)).toBeGreaterThan(0.2);
  });
  it('prolnutí je spojité: polovina mezi stáním a sezením leží mezi oběma pózami', () => {
    const code = body * JOINT_STRIDE + JOINT.L_SHIN, p = proportions(BODIES[body]);
    const y = (t: number) => { const v = [p.hipX, p.ankleY, 0.05]; poseVertexState(PIVOTS, code, STATE.STAND, STATE.SIT, t, 0, 0, v, [0, 0, 1]); return v; };
    const a = y(0), b = y(1), m = y(0.5);
    expect(m[2]).toBeGreaterThan(Math.min(a[2], b[2])); expect(m[2]).toBeLessThan(Math.max(a[2], b[2]));
    y(0.9995).forEach((v, k) => expect(v).toBeCloseTo(y(1)[k], 3));
  });
  it('kloub celé končetiny na LOD2 a statické úrovni', () => {
    for (const level of [2, 3] as Level[]) {
      const rig = buildFigure(ai, level).attributes.aRig;
      const joints = new Set<number>();
      for (let k = 0; k < rig.count; k++) joints.add(decodeJoint(rig.getX(k)).joint);
      for (const j of joints) expect(j === 0 || j >= JOINT.L_ARM, `úroveň ${level} kloub ${j}`).toBe(true);
    }
  });
});

describe('výběr LOD', () => {
  const T = [12, 60];
  it('nové postavy podle prahů, hystereze drží úroveň', () => {
    const lod = new Uint8Array([255, 255, 255]);
    selectLod([10, 30, 100], 3, lod, T, 2, 24);
    expect([...lod]).toEqual([0, 1, 2]);
    selectLod([14, 61, 59], 3, lod, T, 2, 24);
    expect([...lod]).toEqual([0, 1, 2]);
    selectLod([15, 63, 57], 3, lod, T, 2, 24);
    expect([...lod]).toEqual([1, 2, 1]);
  });
  it('nejvýš maxLod0 nejbližších v LOD0', () => {
    const d = Array.from({ length: 40 }, (_, i) => 12 - i * 0.25);
    const lod = new Uint8Array(40).fill(255);
    expect(selectLod(d, 40, lod, T, 2, 24)).toBe(24);
    expect(lod[39]).toBe(0); expect(lod[0]).toBe(1);
  });
  it('na hraně stropu zůstává podrobný ten, kdo už byl, dokud druhý není o hysterezi blíž', () => {
    const lod = new Uint8Array([255, 255]);
    selectLod([5, 5.1], 2, lod, T, 2, 1);
    expect([...lod]).toEqual([0, 1]);
    // pořadí vzdáleností se prohodí o pár centimetrů: nic se nemění
    for (const d of [[5.1, 5], [5, 5.1], [6.9, 5]]) {
      selectLod(d, 2, lod, T, 2, 1);
      expect([...lod]).toEqual([0, 1]);
    }
    selectLod([7.1, 5], 2, lod, T, 2, 1);
    expect([...lod]).toEqual([1, 0]);
  });
});

describe('vrhače stínu', () => {
  it('jen do vzdálenosti a nejvýš N nejbližších', () => {
    const d = [5, 70, 30, 10, 59, 61], out = new Uint8Array(6);
    expect(selectShadowCasters(d, 6, 60, 10, out)).toBe(4);
    expect([...out]).toEqual([1, 0, 1, 1, 1, 0]);
    expect(selectShadowCasters(d, 6, 60, 2, out)).toBe(2);
    expect([...out]).toEqual([1, 0, 0, 1, 0, 0]);
  });
});

describe('stav postav vykreslovače (PeopleSlots)', () => {
  /** postavy v řadě na ose x ve vzdálenostech `d` od kamery v počátku (výška kamery = pas postavy) */
  const line = (d: number[], cap = 8) => {
    const s = new PeopleSlots(cap);
    d.forEach((x, id) => { s.add(id, id % ARCHETYPES.length, 1); s.x[id] = x; });
    return s;
  };
  it('LOD podle 3D vzdálenosti s hysterezí při pohybu kamery', () => {
    const s = line([10, 40, 100]);
    s.step(0, 0, 1, 0);
    expect([0, 1, 2].map((id) => s.lodOf(id))).toEqual([0, 1, 2]);
    // Hranice detailu 12 m: LOD0 drží do 14 m, LOD1 se vrátí až pod 10 m.
    for (const [cx, want] of [[-2, 0], [-4.5, 1], [-2.9, 1], [0.1, 0]] as const) {
      s.step(0, cx, 1, 0);
      expect(s.lodOf(0), `kamera x = ${cx}`).toBe(want);
    }
    // výška kamery se počítá: 150 m nad postavou je i nejbližší v LOD2
    s.step(0, 10, 151, 0);
    expect([0, 1, 2].map((id) => s.lodOf(id))).toEqual([2, 2, 2]);
  });
  it('nejvýš maxLod0 postav v LOD0 (nejbližší)', () => {
    const s = line(Array.from({ length: 40 }, (_, i) => 2 + i * 0.2));
    s.step(0, 0, 1, 0);
    const l0 = Array.from({ length: 40 }, (_, id) => s.lodOf(id)).filter((l) => l === 0).length;
    expect(l0).toBe(PEOPLE_LOD.maxLod0);
    expect(s.lodOf(0)).toBe(0); expect(s.lodOf(39)).toBe(1);
  });
  it('vrhače stínu: jen do shadowDist a nejvýš maxShadow nejbližších', () => {
    const d = Array.from({ length: 200 }, (_, i) => 100 - i * 0.5);
    const s = line(d);
    s.step(0, 0, 1, 0);
    const casters = d.map((_, id) => id).filter((id) => s.isCaster(id));
    expect(casters.length).toBe(PEOPLE_LOD.maxShadow);
    const far = Math.max(...casters.map((id) => d[id])), nearNon = Math.min(...d.map((x, id) => (s.isCaster(id) ? Infinity : x)));
    expect(far).toBeLessThan(nearNon);
    const few = line([5, 59, 61, 300]);
    few.step(0, 0, 1, 0);
    expect([0, 1, 2, 3].map((id) => few.isCaster(id))).toEqual([true, true, false, false]);
    // kratší hranice podrobného stínu nemění, kdo ho vrhá
    const outline = () => Array.from({ length: few.n }, (_, i) => few.shadowLod(i)), wide = outline(), casts = Array.from(few.caster);
    few.shadowDetail = 0; expect(outline().every((l) => l === 2)).toBe(true); expect(Array.from(few.caster)).toEqual(casts);
    few.shadowDetail = Infinity; expect(outline()).toEqual(wide);
    // prodavač pod střechou stínu nevrhá; po odebrání id dostane jiná postava a stín má
    few.shadowless.add(0); few.step(0, 0, 0, 0);
    expect(few.isCaster(0)).toBe(false);
    few.remove(0); few.add(0, 0, 1); few.step(0, 0, 0, 0);
    expect(few.isCaster(0)).toBe(true);
    // blízcí prodavači neuberou stín chodcům za nimi, podrobnost postav se nezmění
    const many = line(Array.from({ length: PEOPLE_LOD.maxShadow + 40 }, (_, i) => 3 + i * 0.3)), ids = Array.from({ length: PEOPLE_LOD.maxShadow + 40 }, (_, id) => id);
    many.step(0, 0, 1, 0);
    const lods = ids.map((id) => many.lodOf(id));
    for (let id = 0; id < 30; id++) many.shadowless.add(id);
    many.step(0, 0, 1, 0);
    expect(ids.filter((id) => many.isCaster(id))).toEqual(ids.slice(30, 30 + PEOPLE_LOD.maxShadow));
    expect(ids.map((id) => many.lodOf(id))).toEqual(lods);
  });
  it('stín zblízka kreslí LOD1, od shadowDetailDist LOD2', () => {
    const near = PEOPLE_LOD.shadowDetailDist - 1, s = line([5, near, near + 2, 59]);
    s.step(0, 0, 1, 0);
    expect([0, 1, 2, 3].map((i) => s.shadowLod(i))).toEqual([1, 1, 2, 2]);
  });
  it('dohled s hysterezí', () => {
    const s = line([PEOPLE_LOD.maxDist - 1]);
    s.step(0, 0, 1, 0); expect(s.isVisible(0)).toBe(true);
    s.step(0, -PEOPLE_LOD.hyst * 0.5 - 1, 1, 0); expect(s.isVisible(0)).toBe(true);
    s.step(0, -PEOPLE_LOD.hyst - 2, 1, 0); expect(s.isVisible(0)).toBe(false);
    s.step(0, -1.5, 1, 0); expect(s.isVisible(0)).toBe(false);
    s.step(0, 0, 1, 0); expect(s.isVisible(0)).toBe(true);
  });
  it('zánik souseda: ostatní si drží data podle id i úroveň LOD, hustý seznam zůstává konzistentní', () => {
    const s = line([5, 30, 80, 12, 45], 2);
    for (let id = 0; id < 5; id++) { s.phase[id] = id + 0.5; s.setState(id, id % 2 ? STATE.WALK : STATE.CLAP, 0); }
    s.step(0, 0, 1, 0);
    const before = [0, 1, 2, 3, 4].map((id) => ({ arch: s.arch[id], lod: s.lodOf(id), state: s.state[id] }));
    s.remove(1);
    s.remove(1);
    expect(s.n).toBe(4);
    for (let i = 0; i < s.n; i++) expect(s.slot[s.ids[i]]).toBe(i);
    for (const id of [0, 2, 3, 4]) {
      expect({ arch: s.arch[id], lod: s.lodOf(id), state: s.state[id] }).toEqual(before[id]);
    }
    expect(s.lodOf(1)).toBe(255);
    // znovu použité id je nová postava (bez hystereze, výchozí stav)
    s.add(1, 3, 1);
    s.x[1] = 50; s.step(0, 0, 1, 0);
    expect(s.lodOf(1)).toBe(1); expect(s.state[1]).toBe(STATE.STAND); expect(s.arch[1]).toBe(3);
    expect(s.cap).toBeGreaterThanOrEqual(5);
    expect(() => s.add(0, 0, 1)).toThrow();
  });
  it('fáze klidových stavů podle času, chůze ji nechá volajícímu; prolnutí stavů za fade', () => {
    const s = line([5, 6]);
    s.setState(0, STATE.CLAP, 0.5); s.setState(1, STATE.WALK, 0);
    s.phase[1] = 3;
    expect(s.prev[0]).toBe(STATE.STAND); expect(s.blend[0]).toBe(0); expect(s.blend[1]).toBe(1);
    s.step(0.25, 0, 1, 0);
    expect(s.phase[0]).toBeCloseTo(0.25 * IDLE_RATE[STATE.CLAP], 5);
    expect(s.phase[1]).toBe(3);
    expect(s.blend[0]).toBeCloseTo(0.5, 5);
    s.step(0.5, 0, 1, 0);
    expect(s.blend[0]).toBe(1);
    for (let k = 0; k < 20; k++) s.step(0.1, 0, 1, 0);
    expect(s.phase[0]).toBeLessThan(Math.PI * 2);
    s.setState(0, STATE.CLAP, 0.5);
    expect(s.blend[0]).toBe(1);
  });
});

describe('archetypy', () => {
  it('8 těl, každé s vlastním střihem; sukně jen ženská těla, kabát ne děti', () => {
    expect(BODIES.length).toBe(8);
    expect(new Set(ARCHETYPES.map((a) => a.id)).size).toBe(ARCHETYPES.length);
    for (const [i, b] of BODIES.entries()) {
      expect(archetypeIndex(i, CUT.CASUAL)).toBeGreaterThanOrEqual(0);
      expect(archetypeIndex(i, CUT.SKIRT) >= 0).toBe(b.female);
      if (b.kind === 'child') expect(archetypeIndex(i, CUT.COAT)).toBe(-1);
    }
    for (const kind of ['adult', 'child', 'senior']) for (const f of [true, false]) expect(BODIES.some((b) => b.kind === kind && b.female === f)).toBe(true);
  });
  it('rozsahy výšky pokrývají 1,10–1,95 m a nepřekračují je', () => {
    const lo = Math.min(...BODIES.map((b) => b.height * b.scale[0])), hi = Math.max(...BODIES.map((b) => b.height * b.scale[1]));
    expect(lo).toBeGreaterThanOrEqual(HEIGHT_RANGE[0]); expect(lo).toBeLessThan(1.12);
    expect(hi).toBeLessThanOrEqual(HEIGHT_RANGE[1]); expect(hi).toBeGreaterThan(1.93);
  });
});

describe('geometrie postav', () => {
  it('všechny archetypy ve stropech úrovní (800 / 250 / 60 / 48)', () => {
    expect(TRI_CAP).toEqual({ 0: 800, 1: 250, 2: 60, 3: 48 });
    for (let ai = 0; ai < ARCHETYPES.length; ai++) {
      const t = LEVELS.map((l) => triangles(buildFigure(ai, l)));
      LEVELS.forEach((l) => expect(t[l], `${ARCHETYPES[ai].id} úroveň ${l}`).toBeLessThanOrEqual(TRI_CAP[l]));
      // hrubší úroveň má méně trojúhelníků
      expect(t[0]).toBeGreaterThan(t[1] * 2); expect(t[1]).toBeGreaterThan(t[2] * 3); expect(t[2]).toBeGreaterThanOrEqual(t[3]);
    }
  });
  it('sukně, bunda ani kabát nepropouštějí v bocích nohy a kalhoty', () => {
    const mat = new THREE.MeshBasicMaterial(), ray = new THREE.Raycaster(), from = new THREE.Vector3(), way = new THREE.Vector3();
    ARCHETYPES.forEach((a, i) => {
      const c = cutParts(a.cut), p = proportions(BODIES[a.body]);
      if (!(c.skirt || c.jacket || c.coat) || c.tall || c.cap) return;
      const want = c.skirt ? PART.BOTTOM : PART.TOP, low = c.jacket ? p.hipY : p.kneeY + p.height * 0.08, high = p.hipY + p.height * 0.04;
      for (const level of [LEVEL.LOD0, LEVEL.LOD1]) {
        const g = buildFigure(i, level), rig = g.attributes.aRig, mesh = new THREE.Mesh(g, mat);
        for (let k = 0; k < 12; k++) for (const y of [low, (low + high) / 2, high]) for (const off of [-0.05, 0, 0.05]) {
          const q = (k + 0.3) / 12 * Math.PI * 2;
          ray.set(from.set(Math.sin(q) * 2 + Math.cos(q) * off, y, Math.cos(q) * 2 - Math.sin(q) * off), way.set(-Math.sin(q), 0, -Math.cos(q)));
          // paže před tělem nevadí
          const hit = ray.intersectObject(mesh).find((h) => ![JOINT.L_UPPER_ARM, JOINT.R_UPPER_ARM, JOINT.L_FOREARM, JOINT.R_FOREARM, JOINT.L_ARM, JOINT.R_ARM].includes(Math.round(rig.getX(h.face!.a)) % JOINT_STRIDE as never));
          if (hit) expect(Math.round(rig.getY(hit.face!.a)), `${a.id} úroveň ${level}, ${k}, ${y.toFixed(2)}, ${off}`).toBe(want);
        }
      }
    });
  });
  it('zaoblená podoba pro Ultra: vlasy kryjí týl i pod čepicí, obličej zůstává volný a trojúhelníky nepřibyly', () => {
    for (let ai = 0; ai < ARCHETYPES.length; ai++) for (const level of [LEVEL.LOD0, LEVEL.LOD1]) {
      const { id, body, cut } = ARCHETYPES[ai], p = proportions(BODIES[body]), g = buildFigure(ai, level, undefined, true), pos = g.attributes.position, rig = g.attributes.aRig, name = `${id} úroveň ${level}`;
      if (cutParts(cut).tall) continue;
      expect(triangles(g), name).toBeLessThanOrEqual(level === LEVEL.LOD0 ? 942 : 400);
      // první stěna, na kterou narazí pohled ve výšce `y` zepředu (z = 1) nebo zezadu (−1)
      const seen = (y: number, x: number, from: 1 | -1) => {
        let part = -1, best = -Infinity;
        for (let i = 0; i < g.index!.count; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => g.index!.getX(i + k)), ax = pos.getX(a), ay = pos.getY(a), ux = pos.getX(b) - ax, uy = pos.getY(b) - ay, vx = pos.getX(c) - ax, vy = pos.getY(c) - ay, d = ux * vy - uy * vx;
          if (d * from <= 1e-12) continue;
          const s = ((x - ax) * vy - (y - ay) * vx) / d, t = (ux * (y - ay) - uy * (x - ax)) / d;
          if (s < 0 || t < 0 || s + t > 1) continue;
          const z = (pos.getZ(a) + s * (pos.getZ(b) - pos.getZ(a)) + t * (pos.getZ(c) - pos.getZ(a))) * from;
          if (z > best) { best = z; part = Math.round(rig.getY(a)); }
        }
        return part;
      };
      const cap = cutParts(cut).cap;
      for (const x of [-0.3, 0, 0.3]) {
        for (const y of [-0.3, -0.1, 0.1, ...(cap ? [] : [0.3, 0.6, 0.85])]) expect(seen(p.headY + y * p.headR, x * p.headR, -1), `${name} týl ${x} ${y}`).toBe(PART.HAIR);
        expect(seen(p.headY - p.headR * 0.15, x * p.headR, 1), `${name} tvář ${x}`).not.toBe(PART.HAIR);
      }
    }
  });
  it('v dálce je hlava užší u brady a zezadu celá v barvě vlasů', () => {
    for (let ai = 0; ai < ARCHETYPES.length; ai++) {
      const p = proportions(BODIES[ARCHETYPES[ai].body]), g = buildFigure(ai, LEVEL.LOD2), pos = g.attributes.position, rig = g.attributes.aRig;
      const skin = Array.from({ length: pos.count }, (_, i) => i).filter((i) => Math.round(rig.getY(i)) === PART.SKIN && pos.getY(i) > p.shoulderY), wide = (top: boolean) => Math.max(...skin.filter((i) => pos.getY(i) > p.headY - p.headR * 0.5 === top).map((i) => pos.getX(i)));
      expect(wide(false), ARCHETYPES[ai].id).toBeLessThan(wide(true) * 0.7);
      const nor = g.attributes.normal;
      for (const i of skin) expect(nor.getZ(i), ARCHETYPES[ai].id).toBeGreaterThan(-0.7);
    }
  });
  it('v dálce jsou paže vidět ze všech stran a temeno se stíní oble', () => {
    for (let ai = 0; ai < ARCHETYPES.length; ai++) {
      const p = proportions(BODIES[ARCHETYPES[ai].body]), g = buildFigure(ai, LEVEL.LOD2), pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig, idx = g.index!, sides = [0, 0];
      for (let i = 0; i < idx.count; i += 3) {
        const v = [0, 1, 2].map((k) => idx.getX(i + k)), x = v.reduce((s, k) => s + pos.getX(k), 0) / 3;
        if (Math.round(rig.getY(v[0])) !== PART.SLEEVE) continue;
        const a = new Vector3().fromBufferAttribute(pos, v[0]), n = new Vector3().fromBufferAttribute(pos, v[1]).sub(a).cross(new Vector3().fromBufferAttribute(pos, v[2]).sub(a)).normalize();
        if (n.x * Math.sign(x) < -0.8) sides[x > 0 ? 1 : 0]++;
      }
      expect(sides, ARCHETYPES[ai].id).toEqual([2, 2]);
      // spodní okraj vlasů má stejný směr jako tvář pod ním
      for (let i = 0; i < pos.count; i++) if ([PART.HAIR, PART.ACCENT].includes(Math.round(rig.getY(i)) as 1) && Math.abs(pos.getY(i) - p.headY - p.headR * 0.5) < 1e-5) expect(Math.abs(nor.getY(i)), ARCHETYPES[ai].id).toBeLessThan(0.35);
    }
  });
  it('duhovka i obě poloviny víčka míří ven a neleží pod tváří', () => {
    for (let body = 0; body < BODIES.length; body++) {
      const g = buildFigure(archetypeIndex(body, CUT.CASUAL), LEVEL.LOD0);
      const { position: pos, aRig: rig } = g.attributes, p = proportions(BODIES[body]);
      const eyes = [0, 0];
      for (let i = 0; i < g.index!.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => g.index!.getX(i + k));
        if (rig.getY(a) !== PART.FACE) continue;
        const x = pos.getX(a), y = pos.getY(a);
        expect((pos.getX(b) - x) * (pos.getY(c) - y) - (pos.getY(b) - y) * (pos.getX(c) - x)).toBeGreaterThan(0);
        for (const v of [a, b, c]) expect(pos.getZ(v)).toBeGreaterThan(headFront(p, pos.getX(v), pos.getY(v)));
        eyes[Number(x > 0)]++;
      }
      expect(eyes).toEqual([4, 4]);
      g.dispose();
    }
  });
  it('detaily tváře, látky a podrážek jsou jen v LOD0', () => {
    for (let ai = 0; ai < ARCHETYPES.length; ai++) {
      const parts = (level: Level) => {
        const rig = buildFigure(ai, level).attributes.aRig;
        return new Set(Array.from({ length: rig.count }, (_, i) => Math.round(rig.getY(i))));
      };
      const near = parts(LEVEL.LOD0), far = parts(LEVEL.LOD1);
      for (const part of [PART.FACE, PART.DETAIL, PART.SOLE]) expect(near.has(part), `${ARCHETYPES[ai].id} část ${part}`).toBe(true);
      // čert má i zdálky kožich barvou detailu, tedy obarvený trup, ne díly navíc
      const devil = cutParts(ARCHETYPES[ai].cut).tall === 'horns';
      for (const part of [PART.FACE, PART.DETAIL, PART.SOLE]) expect(far.has(part), `${ARCHETYPES[ai].id} LOD1 část ${part}`).toBe(devil && part === PART.DETAIL);
    }
  });
  it('čert má obličej v barvě pleti a saze jen na tvářích a čele', () => {
    const ai = ARCHETYPES.findIndex((a) => cutParts(a.cut).tall === 'horns'), p = proportions(BODIES[ARCHETYPES[ai].body]);
    const g = buildFigure(ai, LEVEL.LOD0), pos = g.attributes.position, rig = g.attributes.aRig, seen = { skin: 0, soot: 0 };
    for (let i = 0; i < g.index!.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.index!.getX(i + k)), y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3, z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      if (Math.abs(y - p.headY) > p.headR || z < p.headZ + p.headR * 0.5) continue;
      const area = Math.abs((pos.getX(b) - pos.getX(a)) * (pos.getY(c) - pos.getY(a)) - (pos.getX(c) - pos.getX(a)) * (pos.getY(b) - pos.getY(a))) / 2, part = Math.round(rig.getY(a));
      if (part === PART.SKIN) seen.skin += area; else if (part === PART.DETAIL) {
        seen.soot += area;
        // skvrna je otočená ven, jinak by nebyla vidět
        expect((pos.getX(b) - pos.getX(a)) * (pos.getY(c) - pos.getY(a)) - (pos.getX(c) - pos.getX(a)) * (pos.getY(b) - pos.getY(a))).toBeGreaterThan(0);
      }
    }
    expect(seen.soot).toBeGreaterThan(0); expect(seen.soot).toBeLessThan(seen.skin * 0.4);
  });
  it('rozměry: výška podle těla na všech úrovních, šířka a hloubka lidské, nohy na zemi', () => {
    for (let ai = 0; ai < ARCHETYPES.length; ai++) {
      const a = ARCHETYPES[ai], B = BODIES[a.body], p = proportions(B);
      for (const level of LEVELS) {
        const bb = buildFigure(ai, level).boundingBox!;
        expect(bb.min.y, `${a.id} L${level}`).toBeCloseTo(0, 2);
        expect(bb.max.y, `${a.id} L${level}`).toBeGreaterThan(B.height * 0.98);
        // klobouk čarodějnice a mitra hlavu převyšují, zdálky se nekreslí
        const tall = cutParts(a.cut).tall && level <= 1;
        expect(bb.max.y, `${a.id} L${level}`).toBeLessThan(B.height * (tall ? B.kind === 'child' ? 1.22 : 1.16 : 1.03));
        const w = bb.max.x - bb.min.x, d = bb.max.z - bb.min.z;
        expect(w).toBeGreaterThan(B.height * 0.22); expect(w).toBeLessThan(B.height * 0.38);
        expect(d).toBeGreaterThan(B.height * 0.1); expect(d).toBeLessThan(B.height * (tall ? 0.36 : 0.26));
        // levo-pravě souměrná
        expect(bb.max.x + bb.min.x).toBeCloseTo(0, 2);
      }
      // ramena širší než pánev u mužů, hlava dítěte poměrně větší
      if (!B.female && B.kind !== 'child') expect(p.shoulderX).toBeGreaterThan(p.hipW);
    }
  });
  it('kódy kloubů z řádku těla, díly palety 0–11, končetiny mají kloub', () => {
    for (let ai = 0; ai < ARCHETYPES.length; ai++) {
      const g = buildFigure(ai, 0), rig = g.attributes.aRig, pos = g.attributes.position;
      const joints = new Set<number>(), parts = new Set<number>(), archs = new Set<number>(), extra = new Set<number>(), below = new Set<number>();
      const knee = proportions(BODIES[ARCHETYPES[ai].body]).kneeY;
      for (let k = 0; k < rig.count; k++) {
        const d = decodeJoint(rig.getX(k));
        archs.add(d.arch); joints.add(d.joint); parts.add(rig.getY(k)); extra.add(rig.getZ(k));
        if (pos.getY(k) < knee * 0.6) below.add(d.joint);
      }
      expect([...archs]).toEqual([ARCHETYPES[ai].body]);
      expect([...extra]).toEqual([0]);
      expect(joints.size).toBe(9);
      // pod kolenem jen holeň a bota
      expect([...below].sort()).toEqual([JOINT.L_SHIN, JOINT.R_SHIN]);
      for (const pt of parts) { expect(pt).toBeGreaterThanOrEqual(0); expect(pt).toBeLessThan(PALETTE_SIZE); }
      const c = cutParts(ARCHETYPES[ai].cut);
      expect(parts.has(PART.ACCENT)).toBe(c.cap || c.scarf || c.tall === 'halo');
    }
  });
  it('normály jednotkové, indexy v rozsahu, obalová koule zvětšená', () => {
    for (let ai = 0; ai < ARCHETYPES.length; ai += 3) {
      for (const level of LEVELS) {
        const g = buildFigure(ai, level), n = g.attributes.normal, idx = g.index!;
        let err = 0, maxIdx = 0;
        for (let k = 0; k < n.count; k++) err = Math.max(err, Math.abs(Math.hypot(n.getX(k), n.getY(k), n.getZ(k)) - 1));
        for (let k = 0; k < idx.count; k++) maxIdx = Math.max(maxIdx, idx.getX(k));
        expect(err).toBeLessThan(1e-3);
        expect(maxIdx).toBeLessThan(n.count);
        const raw = g.clone(); raw.computeBoundingSphere();
        expect(g.boundingSphere!.radius - raw.boundingSphere!.radius).toBeCloseTo(BOUNDS_PAD, 6);
      }
    }
  });
  it('deterministická stavba', () => {
    const a = buildFigure(17, 0), b = buildFigure(17, 0);
    expect([...a.attributes.position.array]).toEqual([...b.attributes.position.array]);
    expect([...a.index!.array]).toEqual([...b.index!.array]);
  });
  it('kabát a sukně sahají ke kolenům, čepice nad temeno', () => {
    const w = BODIES.findIndex((b) => b.id === 'woman');
    const casual = buildFigure(archetypeIndex(w, CUT.CASUAL), 0).boundingBox!;
    const skirt = buildFigure(archetypeIndex(w, CUT.SKIRT), 0).boundingBox!;
    const winter = buildFigure(archetypeIndex(w, CUT.COAT_WINTER), 0).boundingBox!;
    expect(skirt.max.z - skirt.min.z).toBeGreaterThan(casual.max.z - casual.min.z);
    expect(winter.max.y).toBeGreaterThan(casual.max.y);
  });
});

describe('statická póza na CPU', () => {
  const ai = archetypeIndex(man, CUT.CASUAL);
  it('shodná s poseVertex, barvy z palety, bez aRig', () => {
    const pal = [0xe0ac86, 0x3a2a1c, 0x2f6fb0, 0x22283a, 0x1a1a1a, 0xb02a2a, 0xe0ac86, 0x22283a,
      0x30231d, 0x6d655b, 0x2f6fb0, 0x111111];
    const g = posedFigure(ai, LEVEL.LOD1, { phase: 1.1, amp: 1 }, { palette: pal });
    const raw = buildFigure(ai, LEVEL.LOD1), rp = raw.attributes.position, rig = raw.attributes.aRig;
    expect(g.attributes.aRig).toBeUndefined();
    expect(g.attributes.color.count).toBe(rp.count);
    for (let i = 0; i < rp.count; i += 5) {
      const v = [rp.getX(i), rp.getY(i), rp.getZ(i)], n = [0, 1, 0];
      poseVertex(PIVOTS, rig.getX(i), 1.1, 1, v, n);
      expect(g.attributes.position.getX(i)).toBeCloseTo(v[0], 6);
      expect(g.attributes.position.getY(i)).toBeCloseTo(v[1], 6);
      expect(g.attributes.position.getZ(i)).toBeCloseTo(v[2], 6);
    }
  });
  it('pevné úhly: paže nahoru (divák, socha) zvednou ruce nad hlavu', () => {
    const up = new Array(8).fill(0); up[0] = up[2] = -Math.PI * 0.95;
    const g = posedFigure(ai, LEVEL.STATIC, { angles: up });
    expect(g.boundingBox!.max.y).toBeGreaterThan(BODIES[man].height + 0.3);
    const m = posedFigure(ai, LEVEL.STATIC, { phase: 0, amp: 0 }, { matrix: new Matrix4().makeScale(1.05, 1.05, 1.05) });
    expect(m.boundingBox!.max.y).toBeCloseTo(BODIES[man].height * 1.05, 1);
  });
});

describe('generátor postav', () => {
  const W = (temp: number, o: Partial<DressWeather> = {}): DressWeather => ({ temp, month: 7, ...o });
  const many = (w: DressWeather, n = 3000): PersonLook[] => Array.from({ length: n }, (_, i) => generatePerson(i, w));
  const share = (ls: PersonLook[], f: (l: PersonLook) => boolean) => ls.filter(f).length / ls.length;

  it('deterministický: stejný seed a počasí = stejná postava, jiný seed jiná', () => {
    expect(generatePerson(42, W(12))).toEqual(generatePerson(42, W(12)));
    const ids = new Set(Array.from({ length: 50 }, (_, i) => JSON.stringify(generatePerson(i, W(12)))));
    expect(ids.size).toBeGreaterThan(45);
  });
  it('konzistentní archetyp, paleta 12 barev, výška 1,10–1,95 m', () => {
    for (const w of [W(28), W(14, { rain: 0.8 }), W(-6, { snow: 1, month: 1 })]) {
      const ls = many(w, 2000);
      expect(ls.every(lookIsConsistent)).toBe(true);
      const h = ls.map((l) => l.height);
      expect(Math.min(...h)).toBeGreaterThanOrEqual(1.1); expect(Math.max(...h)).toBeLessThanOrEqual(1.95);
      expect(ls.every((l) => l.palette.every((c) => Number.isInteger(c) && c >= 0 && c < 1 << 24))).toBe(true);
    }
  });
  it('detaily palety jsou deterministické: oči a tmavší podrážka', () => {
    expect(shoeSoleColor(0xd0c0a0)).toBeLessThan(0xd0c0a0);
    for (let seed = 0; seed < 80; seed++) {
      const a = generatePerson(seed, W(24)), b = generatePerson(seed, W(24));
      expect(a.palette).toEqual(b.palette);
      expect(a.palette[PART.FACE]).toBeGreaterThan(0);
      expect(a.palette[PART.SOLE]).toBe(shoeSoleColor(a.palette[PART.SHOES]));
    }
  });
  it('všechna těla a všechny archetypy se během roku objeví', () => {
    const seen = new Set<number>();
    for (const w of [W(30), W(18), W(12, { rain: 0.6 }), W(5, { month: 11 }), W(-5, { snow: 1, month: 1 })]) for (const l of many(w)) seen.add(l.arch);
    // masky má jen člověk, který v nich vyšel (festive.test.ts)
    expect(seen.size).toBe(ARCHETYPES.filter((a) => !cutParts(a.cut).tall).length);
  });
  it('léto: trička, kraťasy a sukně, žádná bunda ani kabát', () => {
    const ls = many(W(29));
    expect(share(ls, (l) => l.outfit.top === 'jacket' || l.outfit.top === 'coat')).toBe(0);
    expect(share(ls, (l) => l.outfit.top === 'tshirt')).toBeGreaterThan(0.5);
    expect(share(ls, (l) => l.outfit.bottom === 'shorts')).toBeGreaterThan(0.2);
    expect(share(ls, (l) => l.outfit.bottom === 'skirt' || l.outfit.bottom === 'dress')).toBeGreaterThan(0.1);
    // tričko: rukáv v barvě kůže; kraťasy: holé holeně
    for (const l of ls) {
      if (l.outfit.top === 'tshirt' && l.outfit.bottom !== 'dress') expect(l.palette[PART.SLEEVE]).toBe(l.palette[PART.SKIN]);
      if (l.outfit.bottom === 'shorts') expect(l.palette[PART.SHIN]).toBe(l.palette[PART.SKIN]);
      if (l.outfit.bottom === 'trousers') expect(l.palette[PART.SHIN]).toBe(l.palette[PART.BOTTOM]);
    }
  });
  it('zima se sněhem: bundy a kabáty, čepice a šály, žádná trička ani kraťasy', () => {
    const ls = many(W(-6, { snow: 1, month: 1 }));
    expect(share(ls, (l) => l.outfit.top === 'jacket' || l.outfit.top === 'coat')).toBe(1);
    expect(share(ls, (l) => l.outfit.winter)).toBeGreaterThan(0.6);
    expect(share(ls, (l) => l.outfit.bottom === 'shorts')).toBe(0);
    expect(share(ls, (l) => cutParts(l.cut).cap)).toBe(share(ls, (l) => l.outfit.winter));
  });
  it('déšť: víc bund než za sucha při stejné teplotě; jaro mezi létem a zimou', () => {
    const jackets = (w: DressWeather) => share(many(w), (l) => l.outfit.top === 'jacket');
    expect(jackets(W(17, { rain: 0.8 }))).toBeGreaterThan(jackets(W(17)) + 0.2);
    const coats = (w: DressWeather) => share(many(w), (l) => l.outfit.top === 'coat');
    expect(coats(W(11, { month: 4 }))).toBeGreaterThan(coats(W(25)));
    expect(coats(W(11, { month: 4 }))).toBeLessThan(coats(W(-3, { month: 1 })));
  });
  it('děti bez kabátu, muži bez sukně, senioři v chladu oblečení tepleji', () => {
    for (const l of many(W(-3, { month: 1 }))) {
      const B = BODIES[l.body];
      if (B.kind === 'child') expect(l.outfit.top).not.toBe('coat');
      if (!B.female) expect(['trousers', 'shorts']).toContain(l.outfit.bottom);
    }
    const ls = many(W(10, { month: 10 }), 6000);
    const warm = (k: string) => share(ls.filter((l) => BODIES[l.body].kind === k), (l) => l.outfit.top === 'coat' || l.outfit.top === 'jacket');
    expect(warm('senior')).toBeGreaterThan(warm('adult'));
  });
  it('rozložení těl podle vah', () => {
    const ls = many(W(15), 8000);
    const total = BODIES.reduce((s, b) => s + b.weight, 0);
    BODIES.forEach((b, i) => expect(share(ls, (l) => l.body === i)).toBeCloseTo(b.weight / total, 1));
  });
});

describe('balení barev', () => {
  it('sRGB do float32 a zpět', () => {
    expect(unpackRGB(packRGB(0x12ab7f))).toEqual([0x12, 0xab, 0x7f]);
    expect(Math.fround(packRGB(0xffffff))).toBe(0xffffff);
  });
});


it('ústa mají díl očí se zlomkem, podle kterého shadery berou tón rtů z kůže; dlaně díl kůže se zlomkem', () => {
  const g = buildFigure(0, 0), rig = g.attributes.aRig, odd: number[] = [];
  for (let i = 0; i < rig.count; i++) if (rig.getY(i) % 1 !== 0) odd.push(rig.getY(i));
  expect(new Set(odd)).toEqual(new Set([LIPS, HANDS]));
  expect(Math.round(LIPS)).toBe(PART.FACE);
  expect(Math.round(HANDS)).toBe(PART.SKIN);
});
