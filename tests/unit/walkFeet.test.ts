// Chodidla jednoduchých postav při chůzi a běhu: stojná bota leží na zemi, nepropadá se a neklouže; ostatní pózy zůstávají.
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, NARROW_STEP, PIVOTS, proportions, walkingGait } from '../../src/people/archetypes';
import { buildFigure } from '../../src/people/figure';
import { FOOT, JOINT, JOINT_STRIDE, PART, STATE, gaitDip, gaitStride, isGait, poseParams, poseVertexAngles, stateAngle, strideFromHip } from '../../src/people/rig';

const TAU = Math.PI * 2;
/** pata a špička podrážky každé nohy (levá, pravá) ve fázi `phase`: [výška, dopředu] */
function soles(body: number, state: number, phase: number, amp: number): { heel: number[]; toe: number[] }[] {
  const p = proportions(BODIES[body]), par = poseParams(PIVOTS, body, { state, phase, amp });
  return [1, -1].map((side) => {
    const at = (z: number) => { const v = [side * p.hipX, 0, z * p.footLen]; poseVertexAngles(PIVOTS, body * JOINT_STRIDE + (side > 0 ? JOINT.L_SHIN : JOINT.R_SHIN) + FOOT, par, v, [0, 1, 0]); return [v[1], v[2]]; };
    return { heel: at(-0.25), toe: at(0.79) };
  });
}
/** fáze nohy v (−π, π]: opora při chůzi |u| ≤ π/2 */
const own = (phase: number, side: number) => { const p = phase + side * Math.PI; return p - TAU * Math.floor((p + Math.PI) / TAU); };

describe('chodidla při chůzi', () => {
  it.each(BODIES.map((b, body) => [b.id, body] as const))('%s: vždy je jedna bota na zemi, žádná se nepropadá a stojná neklouže', (_, body) => {
    const p = proportions(BODIES[body]);
    for (const amp of [0.72, 0.82, 1]) {
      const stride = strideFromHip(p.hipY, amp), slip = [0, 1].map(() => ({ lo: Infinity, hi: -Infinity }));
      for (let i = 0; i < 360; i++) {
        const phase = i / 360 * TAU, feet = soles(body, STATE.WALK, phase, amp), low = feet.map((f) => Math.min(f.heel[0], f.toe[0]));
        expect(Math.min(...low), `fáze ${i}`).toBeLessThan(0.015);
        expect(Math.min(...low), `fáze ${i}`).toBeGreaterThan(-0.015);
        feet.forEach((f, side) => {
          const u = own(phase, side);
          if (Math.abs(u) > Math.PI / 2 - 0.01) return;
          // bod dotyku ve světě: pata nebo špička podle toho, co je níž; plná podrážka má obě stejně
          const heel = f.heel[0] <= f.toe[0], z = (heel ? f.heel[1] + 0.25 * p.footLen : f.toe[1] - 0.79 * p.footLen) + stride * u / TAU;
          slip[side].lo = Math.min(slip[side].lo, z); slip[side].hi = Math.max(slip[side].hi, z);
        });
      }
      for (const s of slip) expect(s.hi - s.lo).toBeLessThan(0.02);
    }
  });

  it('noha dosedne na patu, položí celou podrážku a odrazí se ze špičky', () => {
    const tilt = (u: number) => { const [f] = soles(0, STATE.WALK, u, 1); return f.heel[0] - f.toe[0]; };
    expect(tilt(-Math.PI / 2 + 0.02)).toBeLessThan(-0.05);
    for (const u of [-0.7, -0.4, 0, 0.3]) expect(Math.abs(tilt(u)), `opora ${u}`).toBeLessThan(0.005);
    expect(tilt(Math.PI / 2 - 0.02)).toBeGreaterThan(0.1);
    expect(tilt(Math.PI - 0.1)).toBeLessThan(0.02);
    expect(tilt(Math.PI + 0.9)).toBeLessThan(0);
  });

  it('póza je spojitá v celém cyklu i při běhu', () => {
    for (const state of [STATE.WALK, STATE.RUN]) for (const amp of [0.8, 1]) for (const k of [0, 1, 3]) for (let i = 0; i < 2000; i++) {
      const a = stateAngle(state, 2, k, i / 2000 * TAU, amp, 0), b = stateAngle(state, 2, k, (i + 1) / 2000 * TAU, amp, 0);
      expect(Math.abs(a - b), `stav ${state}, kloub ${k}, ${i}`).toBeLessThan(0.05);
    }
  });

  it('při běhu se boty nepropadají, stojná leží na zemi a neklouže', () => {
    for (const body of BODIES.keys()) {
      const p = proportions(BODIES[body]), stride = strideFromHip(p.hipY) * gaitStride(STATE.RUN), z: number[] = [];
      for (let i = 0; i < 360; i++) {
        const phase = i / 360 * TAU, feet = soles(body, STATE.RUN, phase, 1);
        for (const f of feet) expect(Math.min(f.heel[0], f.toe[0])).toBeGreaterThan(-0.015);
        const u = own(phase, 0), f = feet[0];
        if (Math.abs(u) > 0.85) continue;
        expect(Math.min(f.heel[0], f.toe[0])).toBeLessThan(0.015);
        z.push((f.heel[0] <= f.toe[0] ? f.heel[1] + 0.25 * p.footLen : f.toe[1] - 0.79 * p.footLen) + stride * u / TAU);
      }
      expect(Math.max(...z) - Math.min(...z)).toBeLessThan(0.02);
    }
  });

  it('mimo chůzi a běh se kotník neohýbá (kromě plavce, který propíná špičky) a tělo neklesá', () => {
    for (const state of Object.values(STATE)) if (!isGait(state) || state === STATE.SKATE) for (const phase of [0, 0.4, 2]) {
      expect(gaitDip(state, phase, 1)).toBe(0);
      if (state !== STATE.SWIM) for (const limb of [2, 3]) expect(stateAngle(state, limb, 3, phase, 1, 0)).toBe(0);
    }
    expect([0, 1, 3].map((k) => Math.abs(stateAngle(STATE.WALK, 2, k, 1.2, 0, 0)))).toEqual([0, 0, 0]);
  });

  it('v kotníku se ohýbá jen bota a holeň do ní pořád sahá', () => {
    for (const level of [0, 1] as const) {
      const g = buildFigure(0, level), rig = g.attributes.aRig;
      for (let i = 0; i < rig.count; i++) {
        const shoe = [PART.SHOES, PART.SOLE].includes(Math.round(rig.getY(i)) as never), extra = (rig.getX(i) - Math.round(rig.getX(i))) % 0.25;
        expect(extra === FOOT).toBe(shoe);
      }
    }
    const p = proportions(BODIES[0]);
    for (let i = 0; i < 60; i++) {
      const par = poseParams(PIVOTS, 0, { state: STATE.WALK, phase: i / 60 * TAU, amp: 1 }), shin = [p.hipX, p.ankleY, 0], shoe = [p.hipX, p.ankleY, 0];
      poseVertexAngles(PIVOTS, JOINT.L_SHIN, par, shin, [0, 1, 0]); poseVertexAngles(PIVOTS, JOINT.L_SHIN + FOOT, par, shoe, [0, 1, 0]);
      expect(Math.hypot(...shin.map((v, k) => v - shoe[k]))).toBeLessThan(0.004);
    }
  });

  it('v úzké sukni je krok o 8 % kratší a chodidlo dál odpovídá dráze', () => {
    for (const seed of [1, 7, 42]) {
      const arch = ARCHETYPES.findIndex((a) => BODIES[a.body].female), wide = walkingGait(seed, arch, 1), narrow = walkingGait(seed, arch, 1, true);
      expect(narrow.stride / wide.stride).toBeCloseTo(NARROW_STEP, 6);
      expect(narrow.stride).toBeCloseTo(strideFromHip(proportions(BODIES[ARCHETYPES[arch].body]).hipY, narrow.amp), 6);
      expect(narrow.phase).toBe(wide.phase);
    }
  });
});
