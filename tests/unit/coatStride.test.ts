// Kabát a sukně za chůze a běhu jdou za stehny: noha z nich nesmí vystoupit.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, PIVOTS, proportions, cutParts } from '../../src/people/archetypes';
import { figureGeometries } from '../../src/people/PeopleRenderer';
import { JOINT, JOINT_STRIDE, STATE, poseParams, poseVertexAngles } from '../../src/people/rig';

const THIGHS = new Set<number>([JOINT.L_THIGH, JOINT.R_THIGH]);
/** barycentrické váhy vzorků uvnitř trojúhelníku */
const SAMPLES = [[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4], [2, 2, 1], [1, 2, 2], [2, 1, 2]].map((w) => w.map((q) => q / (w[0] + w[1] + w[2])));

describe('lem kabátu a sukně při kroku', () => {
  it('stehna nad lemem zůstávají uvnitř látky', () => {
    const ray = new THREE.Ray(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), hit = new THREE.Vector3();
    const geos = figureGeometries();
    ARCHETYPES.forEach((arch, i) => {
      const cut = cutParts(arch.cut);
      if (!cut.coat && !cut.skirt) return;
      const g = geos[i][0], rig = g.attributes.aRig, pos = g.attributes.position, nor = g.attributes.normal, idx = g.index!, p = proportions(BODIES[arch.body]);
      const jointOf = (v: number) => Math.floor(rig.getX(v) + 0.01) % JOINT_STRIDE;
      for (const state of [STATE.WALK, STATE.RUN]) for (let k = 0; k < 8; k++) {
        const par = poseParams(PIVOTS, arch.body, { state, phase: (k * Math.PI) / 4, amp: 1 });
        const posed = Array.from({ length: pos.count }, (_, v) => {
          const q = [pos.getX(v), pos.getY(v), pos.getZ(v)];
          poseVertexAngles(PIVOTS, rig.getX(v), par, q, [nor.getX(v), nor.getY(v), nor.getZ(v)]);
          return new THREE.Vector3(q[0], q[1], q[2]);
        });
        const cloth: number[] = [];
        for (let t = 0; t < idx.count; t += 3) if (jointOf(idx.getX(t)) === JOINT.NONE) cloth.push(t);
        let out = 0, all = 0;
        // body na plochách stehen mezi kyčlí a kolenem, nad lemem (stehno má vrcholy jen na koncích)
        const from = new THREE.Vector3(), rest = new THREE.Vector3();
        for (let t = 0; t < idx.count; t += 3) {
          const v = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
          if (!v.every((q) => THIGHS.has(jointOf(q)))) continue;
          for (const w of SAMPLES) {
            from.set(0, 0, 0); let y = 0;
            v.forEach((q, n) => { from.addScaledVector(posed[q], w[n]); y += pos.getY(q) * w[n]; });
            if (y > p.hipY - (p.hipY - p.kneeY) * 0.35 || y < p.kneeY + p.height * 0.06) continue;
            all++;
            // prošlo látkou: úsečka od osy těla k bodu ji protne (noha pod zvednutým lemem se nepočítá)
            rest.set(from.x, 0, from.z);
            const reach = rest.length();
            ray.set(rest.set(0, from.y, 0), new THREE.Vector3(from.x, 0, from.z).normalize());
            if (cloth.some((u) => !!ray.intersectTriangle(a.copy(posed[idx.getX(u)]), b.copy(posed[idx.getX(u + 1)]), c.copy(posed[idx.getX(u + 2)]), false, hit) && hit.distanceTo(ray.origin) < reach - 0.002)) out++;
          }
        }
        expect(all, arch.id).toBeGreaterThan(20);
        // v běhu s nohou 47° vpředu smí přední stehno nahoře vyčnívat o centimetr
        expect(out, `${arch.id} stav ${state} fáze ${k} (${out} z ${all})`).toBeLessThanOrEqual(state === STATE.RUN ? 4 : 0);
      }
    });
  });
});
