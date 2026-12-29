// Kabát za chůze a běhu jde za stehny: noha z něj nesmí vystoupit. Postava se v póze rozloží do rastru z osmi stran
// a počítají se body nohy, které mají ve stejném sloupci látku nad sebou i pod sebou.
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, PIVOTS, cutParts } from '../../src/people/archetypes';
import { figureGeometries } from '../../src/people/PeopleRenderer';
import { JOINT, JOINT_STRIDE, STATE, poseParams, poseVertexAngles } from '../../src/people/rig';

const LEGS = new Set<number>([JOINT.L_THIGH, JOINT.L_SHIN, JOINT.R_THIGH, JOINT.R_SHIN]);
/** bod rastru (m) a jeho rozměry */
const S = 0.008, W = 200, H = 260;
const figures = figureGeometries();

/** průměr prosvítajících bodů nohy na jeden pohled přes osm fází kroku */
function through(i: number, state: number): number {
  const g = figures[i][0], rig = g.attributes.aRig, src = g.attributes.position, nor = g.attributes.normal, idx = g.index!;
  const joint = Array.from({ length: src.count }, (_, v) => Math.floor(rig.getX(v) + 0.01) % JOINT_STRIDE);
  const depth = new Float32Array(W * H), tri = new Int32Array(W * H);
  let bad = 0;
  for (let k = 0; k < 8; k++) {
    const par = poseParams(PIVOTS, ARCHETYPES[i].body, { state, phase: (k * Math.PI) / 4, amp: 1 });
    const posed = Array.from({ length: src.count }, (_, v) => {
      const q = [src.getX(v), src.getY(v), src.getZ(v)];
      poseVertexAngles(PIVOTS, rig.getX(v), par, q, [nor.getX(v), nor.getY(v), nor.getZ(v)]);
      return q;
    });
    for (let dir = 0; dir < 8; dir++) {
      const c = Math.cos((dir * Math.PI) / 4), s = Math.sin((dir * Math.PI) / 4);
      const at = posed.map(([x, y, z]) => [(x * c - z * s) / S + W / 2, y / S, x * s + z * c]);
      depth.fill(-1e9); tri.fill(-1);
      for (let t = 0; t < idx.count; t += 3) {
        const [a, b, d] = [at[idx.getX(t)], at[idx.getX(t + 1)], at[idx.getX(t + 2)]];
        const area = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
        if (Math.abs(area) < 1e-9) continue;
        for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]))); y < Math.min(H, Math.max(a[1], b[1], d[1])); y++) {
          for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]))); x < Math.min(W, Math.max(a[0], b[0], d[0])); x++) {
            const px = x + 0.5, py = y + 0.5;
            const u = ((b[0] - px) * (d[1] - py) - (d[0] - px) * (b[1] - py)) / area, v = ((d[0] - px) * (a[1] - py) - (a[0] - px) * (d[1] - py)) / area;
            if (u < 0 || v < 0 || u + v > 1) continue;
            const z = u * a[2] + v * b[2] + (1 - u - v) * d[2];
            if (z > depth[y * W + x]) { depth[y * W + x] = z; tri[y * W + x] = t; }
          }
        }
      }
      for (let x = 0; x < W; x++) {
        let cloth = false, run = 0;
        for (let y = H - 1; y >= 0; y--) {
          const t = tri[y * W + x], j = t < 0 ? -1 : joint[idx.getX(t)];
          if (LEGS.has(j)) { if (cloth) run++; }
          else if (j === JOINT.NONE) { bad += run; run = 0; cloth = true; }
          else { run = 0; if (t < 0) cloth = false; }
        }
      }
    }
  }
  return bad / 64;
}

describe('lem kabátu při kroku', () => {
  const coats = ARCHETYPES.map(({ id }, i) => ({ id, i })).filter(({ id, i }) => cutParts(ARCHETYPES[i].cut).coat && id.endsWith('/coat'));
  const skirts = ARCHETYPES.map(({ id }, i) => ({ id, i })).filter(({ id }) => id.endsWith('/skirt'));

  it.each(coats)('noha neprochází kabátem za chůze ani za běhu ($id)', ({ id, i }) => {
    // tuhá trubka měla za chůze 5 až 21 a za běhu 35 až 72 bodů; zbytek je hlavně pohled pod zvednutý lem
    expect(through(i, STATE.WALK), `${id}: chůze`).toBeLessThan(4);
    expect(through(i, STATE.RUN), `${id}: běh`).toBeLessThan(15);
  });

  it('obsahuje alespoň tři typy sukní', () => {
    expect(skirts.length).toBeGreaterThan(2);
  });
  it.each(skirts)('noha neprochází ani sukní ($id)', ({ id, i }) => {
    expect(through(i, STATE.WALK), `${id}: chůze`).toBeLessThan(5);
    expect(through(i, STATE.RUN), `${id}: běh`).toBeLessThan(17);
  });
});
