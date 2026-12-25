import { describe, expect, it } from 'vitest';
import { Group, Quaternion, Vector3 } from 'three';
import { SWIM_SPEED, swimPace } from '../../src/city/batherLogic';
import { SWIM_DEPTH } from '../../src/city/bathers';
import { archetypeIndex, BODIES, CUT, PIVOTS } from '../../src/people/archetypes';
import { buildFigure } from '../../src/people/figure';
import { IDLE_RATE, JOINT, JOINT_STRIDE, poseVertexState, STATE, STROKE, swimBreath } from '../../src/people/rig';
import { pedPose } from '../../src/people/ultra/ultraPedPose';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { MAX_SWIMMERS, showSwimmers, swimUniforms } from '../../src/world/swimRipples';

const TAU = Math.PI * 2, STEPS = 240, ADULTS = BODIES.flatMap((b, i) => (b.kind === 'child' ? [] : [i]));

/** body plavce nad (+) a pod (−) hladinou ve fázi tempa: jednoduchá postava a kostra Ultra */
function swimmer(body: number, amp = 0) {
  const d = bodyDims(body), bones = makeBones(d), root = new Group(), out = newPose(), water = d.hipY + SWIM_DEPTH, arm = d.forearm + d.handLen * 0.6;
  root.add(bones[0]);
  for (const b of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) bones[b].rotation.order = 'YXZ';
  const simple = (joint: number, x: number, y: number, z: number, phase: number) => { const p = [x, y, z]; poseVertexState(PIVOTS, body * JOINT_STRIDE + joint, STATE.SWIM, STATE.SWIM, 1, phase, amp, p, [0, 1, 0]); return new Vector3(p[0], p[1] - water, p[2]); };
  return (u: number) => {
    const phase = u * TAU;
    pedPose(d, body, { state: STATE.SWIM, prev: STATE.SWIM, blend: 1, phase, amp, hold: 0, cycle: 1.4, time: 0 }, out);
    bones.forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
    bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ); root.updateMatrixWorld(true);
    const at = (b: number, x = 0, y = 0, z = 0) => { const v = bones[b].localToWorld(new Vector3(x, y, z)); v.y -= water; return v; };
    const s = Math.sin(d.armTilt), c = Math.cos(d.armTilt), hand = (i: number) => at(i ? BONE.R_FOREARM : BONE.L_FOREARM, (i ? -1 : 1) * s * arm, -c * arm);
    return {
      elbows: [at(BONE.L_FOREARM), at(BONE.R_FOREARM)], hands: [hand(0), hand(1)], knees: [at(BONE.L_SHIN), at(BONE.R_SHIN)], feet: [at(BONE.L_FOOT), at(BONE.R_FOOT)], shoulder: at(BONE.L_UPPER_ARM), mouth: at(BONE.HEAD, 0, d.chinY - d.neckY + 0.02 * d.height, d.lipZ),
      palm: new Vector3(-1, 0, 0).applyQuaternion(bones[BONE.L_FOREARM].getWorldQuaternion(new Quaternion())), turns: bones.map((b) => b.getWorldQuaternion(new Quaternion())),
      flatHand: simple(JOINT.L_FOREARM, d.shoulderX + s * (d.upperArm + arm), d.shoulderY - c * (d.upperArm + arm), 0, phase), flatFoot: simple(JOINT.L_SHIN, d.hipX, d.ankleY, 0, phase), flatMouth: simple(JOINT.NONE, 0, d.chinY + 0.02 * d.height, d.lipZ, phase),
    };
  };
}

describe('prsa', () => {
  it('ruce jsou celou dobu aspoň 5 cm pod hladinou, při záběru 8 cm, a paty z vody nevyčnívají', () => {
    for (const body of ADULTS) {
      const at = swimmer(body);
      for (let i = 0; i < STEPS; i++) {
        const u = i / STEPS, p = at(u), pulling = u > STROKE.out[0] && u < STROKE.reach[0];
        for (const h of [...p.hands, p.flatHand]) expect(h.y).toBeLessThan(pulling ? -0.08 : -0.05);
        for (const f of [...p.feet, p.flatFoot]) expect(f.y).toBeLessThan(-0.08);
      }
    }
  });
  it('paže se vytáhnou před hlavu, rozevřou do stran a sejdou pod hrudí; nohy se skrčí, roznoží a srazí', () => {
    for (const body of ADULTS) {
      const at = swimmer(body), glide = at(0.95), wide = at(STROKE.out[1]), under = at(STROKE.pull[1]), bent = at(STROKE.kick[0]), kick = at(0.68);
      expect(glide.hands[0].z - glide.mouth.z).toBeGreaterThan(0.3);
      expect(glide.hands[0].x).toBeLessThan(0.12);
      expect(wide.hands[0].x).toBeGreaterThan(0.35);
      expect(under.hands[0].x).toBeLessThan(0.2);
      expect(under.hands[0].z).toBeLessThan(glide.hands[0].z - 0.2);
      expect(under.hands[0].z).toBeGreaterThan(under.shoulder.z); // ruce nejdou za ramena
      expect(glide.palm.y).toBeLessThan(-0.6); // dlaně dolů
      for (const p of [glide, wide, under, bent, kick]) { expect(p.hands[1].x).toBeCloseTo(-p.hands[0].x, 5); expect(p.feet[1].x).toBeCloseTo(-p.feet[0].x, 5); }
      expect(bent.feet[0].z).toBeGreaterThan(glide.feet[0].z + 0.2);
      expect(bent.knees[0].x).toBeGreaterThan(0.15);
      expect(kick.feet[0].x).toBeGreaterThan(0.35);
      expect(glide.feet[0].x).toBeLessThan(0.2);
    }
  });
  it('tělo leží u hladiny a při záběru se zvedne ústy k nádechu; obě podoby postavy se shodují', () => {
    for (const body of ADULTS) {
      const at = swimmer(body), glide = at(0.95), breath = at(0.44);
      expect(swimBreath(0.44 * TAU)).toBeGreaterThan(0.95);
      expect(Math.abs(glide.shoulder.y)).toBeLessThan(0.08);
      expect(breath.shoulder.y).toBeLessThan(0.1);
      expect(glide.mouth.y).toBeLessThan(0.03);
      expect(breath.mouth.y).toBeGreaterThan(0.07);
      for (let u = 0; u < 1; u += 0.05) { const p = at(u); expect(p.flatHand.distanceTo(p.hands[0])).toBeLessThan(0.05); expect(p.flatFoot.distanceTo(p.feet[0])).toBeLessThan(0.05); expect(p.flatMouth.distanceTo(p.mouth)).toBeLessThan(0.05); }
    }
  });
  it('rekreační styl: brada je po celé tempo nad hladinou, hlava se zvedá jen mírně a ruce zůstávají pod hladinou', () => {
    for (const body of ADULTS) {
      const at = swimmer(body, 1), mouths: number[] = [];
      for (let i = 0; i < STEPS; i++) {
        const u = i / STEPS, p = at(u);
        mouths.push(p.mouth.y);
        expect(p.flatMouth.distanceTo(p.mouth)).toBeLessThan(0.05); expect(p.flatHand.distanceTo(p.hands[0])).toBeLessThan(0.05);
        expect(Math.min(p.hands[0].x, p.flatHand.x)).toBeGreaterThan(0.005); // paže se před hlavou nekříží
        for (const h of [...p.hands, p.flatHand]) expect(h.y).toBeLessThan(u > 0.28 && u < 0.5 ? -0.1 : -0.05);
        for (const k of [...p.feet, p.flatFoot]) expect(k.y).toBeLessThan(-0.08);
      }
      expect(Math.min(...mouths)).toBeGreaterThan(0.05);
      expect(Math.max(...mouths) - Math.min(...mouths)).toBeLessThan(0.09);
      expect(at(0.95).hands[0].y).toBeGreaterThan(-0.3);
      expect(at(0.95).shoulder.y).toBeLessThan(0.05);
    }
  });
  it('při splývání není nad hladinou nic od lokte dál a rekreační plavec má ruce asi 20 cm hluboko', () => {
    for (const body of ADULTS) for (const level of [0, 1] as const) {
      const water = bodyDims(body).hipY + SWIM_DEPTH, g = buildFigure(archetypeIndex(body, CUT.CASUAL), level), pos = g.getAttribute('position'), rig = g.getAttribute('aRig');
      const arms = Array.from({ length: pos.count }, (_, i) => i).filter((i) => [JOINT.L_FOREARM, JOINT.R_FOREARM].some((j) => j === Math.round(rig.getX(i)) % JOINT_STRIDE));
      expect(arms.length).toBeGreaterThan(20);
      for (const amp of [0, 1]) {
        const at = swimmer(body, amp);
        for (const u of [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0, 0.03, 0.06]) {
          const p = at(u);
          for (const e of p.elbows) expect(e.y).toBeLessThan(-0.08); // předloktí Ultra má u lokte poloměr do 5 cm
          for (const h of p.hands) expect(h.y).toBeLessThan(amp ? -0.18 : -0.12);
          let top = -1;
          for (const i of arms) { const v = [pos.getX(i), pos.getY(i), pos.getZ(i)]; poseVertexState(PIVOTS, rig.getX(i), STATE.SWIM, STATE.SWIM, 1, u * TAU, amp, v, [0, 1, 0]); top = Math.max(top, v[1] - water); }
          expect(top).toBeLessThan(-0.015);
        }
      }
    }
  });
  it('póza je plynulá i přes konec cyklu', () => {
    for (const amp of [0, 1]) {
      const at = swimmer(ADULTS[0], amp);
      for (let i = 0; i < STEPS; i++) {
        const p = at(i / STEPS), q = at(((i + 1) % STEPS) / STEPS);
        p.turns.forEach((t, b) => expect(t.angleTo(q.turns[b])).toBeLessThan(0.12)); // krok je 8 ms
        for (const k of ['hands', 'feet', 'knees'] as const) p[k].forEach((v, j) => expect(v.distanceTo(q[k][j])).toBeLessThan(0.04));
      }
      const a = at(0), b = at(1 - 1e-9);
      a.turns.forEach((t, i) => expect(t.angleTo(b.turns[i])).toBeLessThan(1e-4));
    }
  });
  it('30 až 40 temp za minutu, průměrná rychlost drží a nejrychleji se jede po kopu', () => {
    const rate = (IDLE_RATE[STATE.SWIM] / TAU) * 60, v = Array.from({ length: 360 }, (_, i) => swimPace((i / 360) * TAU)), top = v.indexOf(Math.max(...v)) / 360, low = v.indexOf(Math.min(...v)) / 360;
    expect(rate).toBeGreaterThan(30); expect(rate).toBeLessThan(40);
    expect(v.reduce((a, b) => a + b) / 360).toBeCloseTo(1, 6);
    expect(Math.min(...v)).toBeGreaterThan(0.4);
    expect(top).toBeGreaterThan(STROKE.kick[1]); expect(top).toBeLessThan(STROKE.close[1]);
    expect(low === 0 || v[Math.round(0.5 * 360)] < 0.7).toBe(true);
    expect((SWIM_SPEED * 60) / rate).toBeCloseTo(1, 1); // asi metr na tempo
  });
});

describe('vlnky kolem plavců', () => {
  it('zapíše nejvýš sedm plavců a prázdnou řeku přeskočí', () => {
    showSwimmers(Array.from({ length: 9 }, (_, i) => ({ x: i, z: -i, heading: 1, phase: 0.5 * i })));
    expect(swimUniforms.uSwim.value).toHaveLength(MAX_SWIMMERS);
    expect(swimUniforms.uSwim.value[6].toArray()).toEqual([6, -6, 1, 3]);
    const r = swimUniforms.uSwimRect.value;
    expect(r.x).toBeLessThan(-2); expect(r.z).toBeGreaterThan(8);
    showSwimmers([]);
    expect(swimUniforms.uSwim.value.every((s) => s.w < 0)).toBe(true);
    expect(r.x).toBeGreaterThan(r.z);
  });
});
