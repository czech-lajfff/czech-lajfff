import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, PIVOTS, proportions } from '../../src/people/archetypes';
import { LEVEL, TRI_CAP, buildFigure, triangles } from '../../src/people/figure';
import { roundFigure } from '../../src/people/limbJoints';
import { compactGeometry } from '../../src/people/peopleGeometry';
import { figureGeometries } from '../../src/people/PeopleRenderer';
import { JOINT, JOINT_STRIDE, PART, STATE, poseParams, poseVertexAngles } from '../../src/people/rig';

const jointOf = (code: number) => Math.floor(code + 0.01) % JOINT_STRIDE;

describe('zaoblené lokty a kolena chodců', () => {
  it('každý střih se vejde do stropu LOD0 a klouby stojí nejvýš 36 trojúhelníků navíc', () => {
    let more = 0;
    ARCHETYPES.forEach((a, i) => {
      const n = triangles(roundFigure(i)), before = triangles(buildFigure(i, LEVEL.LOD0));
      expect(n, a.id).toBeLessThanOrEqual(TRI_CAP[0]);
      more = Math.max(more, n - before);
    });
    // čtyři polokoule po 18 trojúhelnících minus schovaná víčka zkrácených válců
    expect(more).toBeLessThanOrEqual(36);
  });

  it('oblé rameno navazuje na rukáv vrchol na vrchol, takže u něj nezeje otvor', () => {
    ARCHETYPES.forEach((a, i) => {
      const g = buildFigure(i, LEVEL.LOD0), pos = g.attributes.position, rig = g.attributes.aRig;
      for (const joint of [JOINT.L_UPPER_ARM, JOINT.R_UPPER_ARM]) {
        const of = (part: number) => [...Array(pos.count).keys()].filter((v) => jointOf(rig.getX(v)) === joint && Math.round(rig.getY(v)) === part);
        const top = of(PART.TOP), sleeve = of(PART.SLEEVE), seam = Math.min(...top.map((v) => pos.getY(v)));
        const ring = top.filter((v) => pos.getY(v) < seam + 0.01);
        expect(ring.length, a.id).toBeGreaterThanOrEqual(6);
        for (const v of ring) expect(Math.min(...sleeve.map((w) => Math.hypot(pos.getX(v) - pos.getX(w), pos.getY(v) - pos.getY(w), pos.getZ(v) - pos.getZ(w)))), a.id).toBeLessThan(1e-5);
      }
    });
  });

  it('spodní okraj krku je schovaný v trupu a neprosvítá na hrudi', () => {
    const ray = new THREE.Ray(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), hit = new THREE.Vector3();
    ARCHETYPES.forEach((arch, i) => {
      const g = buildFigure(i, LEVEL.LOD0), pos = g.attributes.position, rig = g.attributes.aRig, index = g.index!;
      const p = proportions(BODIES[arch.body]), fixed = [...Array(pos.count).keys()].filter((v) => jointOf(rig.getX(v)) === JOINT.NONE);
      // krk je plášť z kůže pod bradou, trup jsou plochy v barvě svršku
      const neck = fixed.filter((v) => Math.round(rig.getY(v)) === PART.SKIN && pos.getY(v) < p.shoulderY + p.height * 0.03);
      expect(neck.length, arch.id).toBeGreaterThanOrEqual(8);
      const low = Math.min(...neck.map((v) => pos.getY(v))), ring = neck.filter((v) => pos.getY(v) < low + 1e-5).sort((u, v) => Math.atan2(pos.getX(u), pos.getZ(u)) - Math.atan2(pos.getX(v), pos.getZ(v)));
      for (let k = 0; k + 1 < ring.length; k++) for (const t of [0, 0.25, 0.5, 0.75]) {
        const x = pos.getX(ring[k]) * (1 - t) + pos.getX(ring[k + 1]) * t, z = pos.getZ(ring[k]) * (1 - t) + pos.getZ(ring[k + 1]) * t;
        if (z <= p.headZ * 0.5) continue; // přední polovina
        ray.set(new THREE.Vector3(x, low, z + 0.001), new THREE.Vector3(0, 0, 1));
        let covered = false;
        for (let j = 0; j < index.count && !covered; j += 3) {
          const v = [index.getX(j), index.getX(j + 1), index.getX(j + 2)];
          if (Math.round(rig.getY(v[0])) === PART.SKIN) continue;
          a.fromBufferAttribute(pos, v[0]); b.fromBufferAttribute(pos, v[1]); c.fromBufferAttribute(pos, v[2]);
          covered = !!ray.intersectTriangle(a, b, c, false, hit);
        }
        expect(covered, `${arch.id} x ${x.toFixed(3)}`).toBe(true);
      }
    });
  });

  it('vzdálené úrovně a stín zůstávají z původní sítě', () => {
    figureGeometries().forEach((levels, i) => {
      expect(triangles(levels[0])).toBe(triangles(roundFigure(i)));
      for (const l of [1, 2] as const) {
        const g = compactGeometry(buildFigure(i, l, undefined, false, l === 1));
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
