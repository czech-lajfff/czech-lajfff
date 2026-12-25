// Pouze offline. List 57-1, datový podklad © IPR Praha (CC BY 4.0).
// Vazba © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { iprToLocal } from './projection.mjs';
import { coverage } from './roof-overlap.mjs';
import { asPolygon, cross } from './geometry.mjs';
import { QUANTIZATION } from './tiles.mjs';
import { plateBatch } from './verified-roof-cuts.mjs';

// Druhý průchod po řezech D16. Oba trojúhelníky jsou z jediného
// PolygonZ 24868 (SHP od 1, indexy faces od 0). Obě kratší hrany
// klínu sdílejí i výšky s protějšky v plochách 9 a 8.
const batch = plateBatch({
  tile: 't_-3_0.bin',
  worldHash: '2a2a3af599602222df7caac8ec17799b890791d9ae9c12c271d769515d0de67f',
  proofs: [{
    slot: 4025, osm: 30092051, ipr: 83521,
    cuts: [{ pair: [2, 5] }],
    // Všechny původní faces včetně detailů, samostatný IPR3 před řezem a po něm.
    input: '799737028302f4cf35b03213df68767090024d60e47456ae76217db47aa1e110',
    before: '24e76009353c9cfb1a913e025b3132bc6c8e506d34029269434e8d4e3c791335',
    output: '606c68f4ba7cc03870353f9a1bd43a3f4236937f262e7a4c17b5bdc4d8ddff4d',
  }, {
    // PolygonZ 24604 a 24611. Převrácený klín je jen na první desce.
    slot: 4026, osm: 70486, ipr: 83134,
    cuts: [{ pair: [14, 16] }],
    input: '9d8bc21e227453ef210d32e0c992c4e97f5f8e8e3933acd00c6c96ca2e59a3ac',
    before: '7f935ec2c2786ff131be7ff0c210ca8ce6ff8bde6020516b7d5b12ba53079936',
    output: '0f84eb8759a6920a98dfb72d3d784e054c1e2108226f0098a2794e82b80c280e',
  }],
});

// U dvora by po samotném řezu 14/16 ještě zůstal klín o ploše
// 0,005 m², který fitIprRoof vyřadí z krytiny. Není převrácený.
// Ověříme přesně tento případ a oba navazující protějšky včetně Y.
function courtyard(faces) {
  const [b, c, a] = faces[28].points, [, d] = faces[27].points;
  assert([18, 19, 27, 28].every(i => faces[i].kind === 1));
  assert.deepEqual(faces[27].points, [a, d, b]);
  assert.deepEqual(faces[18].points.slice(1), [a, c]);
  assert.deepEqual(faces[19].points.slice(0, 2), [c, b]);
  const grid = p => p.map(v => Math.round(v * QUANTIZATION));
  assert.equal(cross([b, c, a].map(grid))[1], -1);

  const dx = b[0] - a[0], dz = b[2] - a[2];
  const u = ((c[0] - a[0]) * dx + (c[2] - a[2]) * dz) / (dx * dx + dz * dz);
  const [nx, y, nz] = cross(faces[27].points);
  assert(u > 0 && u < 1 && Math.hypot(a[0] + u * dx - c[0], a[2] + u * dz - c[2]) <= .002 &&
    Math.abs(a[1] + u * (b[1] - a[1]) - c[1]) <= .001 &&
    Math.abs(c[1] - a[1] + (nx * (c[0] - a[0]) + nz * (c[2] - a[2])) / y) <= .001);
  const result = faces.slice();
  result[28] = { kind: 1, points: [a, d, c] };
  result[27] = { kind: 1, points: [c, d, b] };
  return result;
}

export const trzisteCuts = {
  ...batch,
  cut(faces, proof) {
    const fixed = batch.cut(faces, proof);
    return proof.slot === 4026 ? courtyard(fixed) : fixed;
  },
};

// D80. PolygonZ 22589. U úhlopříčky 0–2 má tenký líc 0–2–1
// opačnou orientaci a po převodu do dm vzniká překryv. Použijeme 1–3.
export function trzisteCourtyard(objects, records, datum) {
  const match = objects.filter(o => o.slot === 4028 || o.id === 79008);
  const [o] = match;
  assert(match.length === 1 && o.slot === 4028 && o.id === 79008 &&
    o.sheet === '57-1' && !o.invalid.length, 'Neúplný zdroj slotu 4028.');
  const rows = records.filter(r => r.sheet === 'Prah71' && r.record === 22589);
  assert(rows.length === 1 && rows[0].id === o.id && rows[0].type === 'Strecha' &&
    rows[0].rings.length === 1 && rows[0].rings[0].length === 4, 'Jiný obvod desky 22589.');
  const ring = rows[0].rings[0].map(p => iprToLocal(p, datum));
  const [a, b, c, d] = ring;
  const sha = faces => createHash('sha256').update(JSON.stringify(faces)).digest('hex');
  assert.equal(sha(o.faces), 'a7f31a512ad689398d21bc9f362e263e702b3a189c861652e5fa6c7e10d9b33c');
  const face = (...points) => ({ kind: 1, points });
  assert.deepEqual(o.faces.slice(5, 7), [face(c, d, a), face(a, c, b)]);
  const [nx, y, nz] = cross([c, d, a]);
  assert(y < 0 && cross([a, c, b])[1] > 0 &&
    Math.abs(b[1] - a[1] + (nx * (b[0] - a[0]) + nz * (b[2] - a[2])) / y) <= .001,
    'Zlom nebo odlišná orientace desky 22589.');
  const faces = o.faces.slice();
  faces.splice(5, 2, face(a, b, d), face(b, c, d));
  for (const project of [p => p, p => p.map(Math.fround), p => p.map(v => Math.round(v * QUANTIZATION) / QUANTIZATION)]) {
    const ref = asPolygon(ring.map(project).map(([x, , z]) => [x, z]));
    const pieces = faces.slice(5, 7).map(f => f.points.map(project));
    const { gap, outside, overlap } = coverage(pieces, ref);
    assert(pieces.every(t => cross(t)[1] < 0) && gap + outside + overlap < 1e-8, 'Chybné krytí desky 22589.');
  }
  assert.equal(sha(faces), 'f8e91d4a3467b110a7c20d7912716c79bc9262d493c21e5a3ba06c36e16a4622');
  return objects.map(obj => obj === o ? { ...o, faces } : obj);
}
