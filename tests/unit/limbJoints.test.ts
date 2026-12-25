import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, PIVOTS, proportions } from '../../src/people/archetypes';
import { LEVEL, TRI_CAP, buildFigure, triangles } from '../../src/people/figure';
import { roundFigure } from '../../src/people/limbJoints';
import { figureGeometries } from '../../src/people/PeopleRenderer';
import { JOINT, JOINT_STRIDE, PART, STATE, poseParams, poseVertexAngles } from '../../src/people/rig';

const jointOf = (code: number) => Math.floor(code + 0.01) % JOINT_STRIDE;

describe('zaoblené lokty a kolena chodců', () => {
  it('každý střih se vejde do stropu LOD0 a dav je nejvýš o 190 trojúhelníků dražší', () => {
    let more = 0;
    ARCHETYPES.forEach((a, i) => {
      const n = triangles(roundFigure(i)), before = triangles(buildFigure(i, LEVEL.LOD0));
      expect(n, a.id).toBeLessThanOrEqual(TRI_CAP[0]);
      more = Math.max(more, n - before);
    });
    expect(more * 24).toBeLessThanOrEqual(192); // nejvýš 24 podrobných postav najednou
  });

  it('vzdálené úrovně a stín zůstávají z původní sítě', () => {
    figureGeometries().forEach((levels, i) => {
      expect(triangles(levels[0])).toBe(triangles(roundFigure(i)));
      for (const l of [1, 2] as const) {
        const g = buildFigure(i, l);
        expect([...levels[l].attributes.position.array]).toEqual([...g.attributes.position.array]);
        expect([...levels[l].index!.array]).toEqual([...g.index!.array]);
      }
    });
  });

  it('polokoule sedí v kloubu a při chůzi ani vsedě nic nevyčnívá', () => {
    ARCHETYPES.forEach((a, i) => {
      const g = roundFigure(i), p = proportions(BODIES[a.body]), pos = g.attributes.position, nor = g.attributes.normal, rig = g.attributes.aRig, drawn = new Set(g.index!.array);
      expect(pos.count).toBe(rig.count); expect(nor.count).toBe(rig.count);
      for (const pose of [{ state: STATE.WALK, phase: 1.9, amp: 1 }, { state: STATE.WALK, phase: 4.2, amp: 1 }, { state: STATE.SIT, phase: 0, amp: 0 }]) {
        const ang = poseParams(PIVOTS, a.body, pose);
        for (const v of drawn) {
          const code = rig.getX(v), joint = jointOf(code), part = Math.round(rig.getY(v));
          // vrcholy stehna a lýtka v rovině kolene (bez roucha): po ohybu zůstanou do poloměru nohy od kloubu
          if ((joint !== JOINT.L_THIGH && joint !== JOINT.L_SHIN) || part === PART.SHOES || part === PART.SOLE) continue;
          if (joint === JOINT.L_SHIN && part === PART.BOTTOM || Math.abs(pos.getY(v) - p.kneeY) > 1e-4) continue;
          const at = [pos.getX(v), pos.getY(v), pos.getZ(v)], knee = [p.hipX, p.kneeY, 0];
          poseVertexAngles(PIVOTS, code, ang, at, [0, 0, 1]);
          poseVertexAngles(PIVOTS, code, ang, knee, [0, 0, 1]);
          expect(Math.hypot(at[0] - knee[0], at[1] - knee[1], at[2] - knee[2]), a.id).toBeLessThanOrEqual(p.legR * 0.76 + 1e-3);
        }
      }
    });
  });
});
