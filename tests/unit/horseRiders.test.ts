// Návštěvníci na koních kolotoče: jednoduchá postava sedí obkročmo, dlaně má u tyče a nohy vedle trupu koně.
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, CUT, PIVOTS, proportions } from '../../src/people/archetypes';
import { JOINT, JOINT_STRIDE, poseVertexState, ridePose, STATE } from '../../src/people/rig';
import { HORSE_RIG } from '../../src/player/horsePose';
import { horseRider, mounts } from '../../src/attractions/carouselModel';
import { fairPerson, SKIN_CLEAR, skinGap } from '../../src/attractions/fairPerson';

const HAND = (HORSE_RIG.hands[0] + HORSE_RIG.hands[1]) / 2;
describe('návštěvníci na koních', () => {
  it('všechna těla mají dlaně u tyče, kolena vně trupu a chodidla nad kopyty', () => {
    BODIES.forEach((b, body) => { for (const scale of b.scale) {
      const p = proportions(b), { phase, amp } = ridePose(PIVOTS, body, scale, HORSE_RIG.pole, HAND), at = `${b.id} ${scale}`;
      const put = (joint: number, v: number[]) => { poseVertexState(PIVOTS, body * JOINT_STRIDE + joint, STATE.RIDE, STATE.RIDE, 1, phase, amp, v, [0, 1, 0]); return v.map((x) => x * scale); };
      const drop = p.upperArm + p.forearm + p.handLen * 0.5;
      const [hx, hy, hz] = put(JOINT.L_FOREARM, [p.shoulderX + Math.sin(p.armTilt) * drop, p.shoulderY - Math.cos(p.armTilt) * drop, 0]);
      expect(Math.hypot(hx, hz - HORSE_RIG.pole), at).toBeLessThan(0.07);
      expect(Math.abs(hy - HAND), at).toBeLessThan(0.08);
      const knee = put(JOINT.L_THIGH, [p.hipX, p.kneeY, 0]), sole = put(JOINT.L_SHIN, [p.hipX, 0, 0]), hip = put(0, [0, p.hipY, 0]);
      // trup koně je v místě kolen elipsa 0,17 × 0,19 m se středem 0,25 m pod sedlem (carouselHorse.ts)
      expect(knee[0], at).toBeGreaterThan(0.17 * Math.sqrt(Math.max(0, 1 - ((knee[1] + 0.25) / 0.19) ** 2)) + 0.01);
      expect(sole[0], at).toBeLessThan(0.42);
      expect(sole[1], at).toBeGreaterThan(-0.72); expect(sole[0], at).toBeGreaterThan(0.2);
      expect(hip[1], at).toBeGreaterThan(0.05); expect(hip[1], at).toBeLessThan(0.12);
    } });
  });
  it('jede zhruba polovina koní, hlavně děti, a na vnějším kraji zbývá volný', () => {
    const all = mounts(), who = all.map((_, i) => horseRider(i)), riders = who.filter(Boolean);
    expect(riders.length / all.length).toBeGreaterThan(0.4); expect(riders.length / all.length).toBeLessThan(0.6);
    const kids = who.filter((w) => w === 'child').length;
    expect(kids).toBeGreaterThan(riders.length / 2); expect(kids).toBeLessThan(riders.length);
    expect(all.some((m, i) => m.r > 5 && !who[i])).toBe(true);
  });
  it('jezdci nemají sukni ani kabát', () => {
    for (let i = 0; i < 60; i++) for (const temp of [-6, 8, 25]) expect([CUT.SKIRT, CUT.COAT, CUT.COAT_WINTER]).not.toContain(ARCHETYPES[fairPerson(7300 + i * 19, { temp, month: 3 } as never, i % 4 ? 'child' : 'adult', true).arch].cut);
  });
  it('nikdo na pouti nemá oblečení v barvě pleti, u žádného z jejích odstínů', () => {
    const skins = new Set<number>();
    for (let i = 0; i < 3000; i++) {
      const look = fairPerson(i * 31, { temp: i % 14, month: 3 } as never, undefined, i % 2 > 0);
      skins.add(look.palette[0]);
      expect(skinGap(look), `${i}`).toBeGreaterThanOrEqual(SKIN_CLEAR);
    }
    expect(skins.size).toBe(6);
  });
});
