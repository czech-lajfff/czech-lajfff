// Pouze offline. List 57-1, datový podklad © IPR Praha (CC BY 4.0).
// Vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { isDeepStrictEqual as equal } from 'node:util';
import { asPolygon, clipTriangle, cross } from './geometry.mjs';
import { prepareObjects } from './pilot.mjs';
import { iprToLocal } from './projection.mjs';
import { coverage, LIMIT } from './roof-overlap.mjs';
import { QUANTIZATION } from './tiles.mjs';
import { plateBatch } from './verified-roof-cuts.mjs';

const tile = 't_-4_0.bin';
const worldHash = 'af3afb9c7ce6da33572d74626c2bd6516c99e35fb8ea0785a9374d6989eaf134';

// record od 1, pair v původních faces od 0. input = úplné faces před řezy,
// original a output = samotný slot (včetně pokračování) před a po řezech.
// borders/*.json naopak připíná úplné faces PO řezech pro výsledný encodeTiles.
export const petrinProofs = [
  { slot: 1811, osm: 86190, ipr: 77000,
    cuts: [{ record: 55637, pair: [22, 21] }, { record: 55638, pair: [23, 25], rim: [24, 26] }],
    input: '78fa723c8999432c45f41e582ed317769c57d0d1ed77c62e08a3a9fad530a239',
    original: '4d56b0037b9f7145a7b66c93de9bb25f3e6ae1d497af31cc6ed435aec75a7967',
    output: '2e6dd4bb81338f0ff65d11a1bf372fd096ba7a66805bc63c69d7d5138952b39e' },
  { slot: 1812, osm: 86192, ipr: 76958,
    cuts: [{ record: 55595, pair: [13, 15] }, { record: 55600, pair: [25, 27] }],
    input: 'b76d81b47b0a6619a71e5a75c31a8141db88fe3096cb32f760d57ee060495125',
    original: 'e5bc5505a6ed51fbec243ecc8b1d9d0f8d372bd3a41c92a59ecff77a25c936be',
    output: '3b647c963150fbd3a07a564e4fac45cd008728b935a5fcec64bba7181c0ea722' },
  { slot: 1813, osm: 31616663, ipr: 77086,
    cuts: [{ record: 55853, pair: [4, 5], flat: true }, { record: 55855, pair: [8, 7], split: true }],
    input: '0aee4ed02600825188c906e3beb9dd6ec771ec1dd374dae5d27df711196b9d27',
    original: '98191826ef8c8ed4293cde08ca8fcd036f23f5eb992b0259aa9bf995e6f633be',
    output: 'ed145d60633923395efdb998bb02799d629307e47027ad7cfe91bbf471536474' },
  { slot: 1814, osm: 6370819, ipr: 77059,
    cuts: [{ record: 55818, pair: [3, 4], rim: [3, 4] }],
    input: '1154666ee99db94c564d81b3bbdd3a22d125f9a83abb9178fb467a58d9701599',
    original: 'cc22520a5be29cc5a9b1ddb87e4680ae06931d2c65b60838ca091c0af2e84c7c',
    output: '1710664844b6b649a4e3d7ea01528c4aaf85b7d20dd37cd22723d92377b36337' },
  { slot: 1815, osm: 30324969, ipr: 77480, local: true,
    cuts: [{ record: 56573, pair: [3, 6], flat: true, order: [0, 2, 1] },
      { record: 56575, pair: [9, 11], order: [1, 2, 0] }],
    input: '2800a278ba43acae3610cf587cf3f660a9bfe702dc57a0878aeaf4d89a17de3c',
    original: '1a6ffd724e34e76d330d71f405f291f6e99c4ac3ebd168e53aadb9b6cae0f2e7',
    output: '7e823c29ad8420d4feddbedb9199939842a094bf80568639fb7152f472702b5e' },
];

const shared = plateBatch({ tile, worldHash, proofs: petrinProofs });
const grid = p => p.map(v => Math.round(v * QUANTIZATION));
const ny = t => cross(t)[1];
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const polygon = points => asPolygon(points.map(([x, , z]) => [x, z]));

// Na vnějším obvodu není protější deska. Další dva klíny se na mřížce
// přesně narovnají vedle převráceného klínu. Důkazem je zde přímo čtveřice
// bodů téže desky, se stejnou mezí pro vzdálenost od švu i od roviny.
function ringCut(faces, { pair: [i, j], order = [0, 1, 2], flat }) {
  const [b, c, a] = order.map(k => faces[i].points[k]);
  const other = faces[j].points;
  const [d] = other.filter(p => !equal(p, a) && !equal(p, b));
  assert(d && other.some(p => equal(p, a)) && other.some(p => equal(p, b)));
  const turn = ny([a, b, c].map(grid));
  assert(ny([a, b, c]) < 0 && (flat ? turn === 0 : turn > 0), 'Jiný klín Petřína.');
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const u = ((c[0] - a[0]) * dx + (c[2] - a[2]) * dz) / (dx * dx + dz * dz);
  const [nx, y, nz] = cross(other);
  assert(u > 0 && u < 1 && Math.hypot(a[0] + u * dx - c[0], a[2] + u * dz - c[2]) <= .002 &&
    Math.abs(a[1] + u * (b[1] - a[1]) - c[1]) <= .001 &&
    Math.abs(c[1] - a[1] + (nx * (c[0] - a[0]) + nz * (c[2] - a[2])) / y) <= .001, 'Zlom desky Petřína.');
  const pair = [[a, d, c], [c, d, b]];
  for (const project of [p => p, grid]) {
    const { gap, outside, overlap } = coverage(pair.map(t => t.map(project)), polygon([a, d, b, c].map(project)));
    assert(gap + outside + overlap < 1e-8, 'Změna obvodu Petřína.');
  }
  faces[i] = { kind: 1, points: pair[0] };
  faces[j] = { kind: 1, points: pair[1] };
}

function checkCover(before, after, packed, proof) {
  const src = skin(before), dst = skin(after);
  if (!packed) {
    // U 56573 triangulace v dominantní rovině obrátila pořadí klínu.
    // Pokrytí obou variant ověřit přímo proti původním prstencům SHP.
    for (const tris of [src, dst]) {
      const { gap, outside, overlap, degenerate } = coverage(tris, proof.outline);
      assert(!degenerate && gap + outside + overlap < 1e-8, 'Překryv zdroje nebo jiný obvod.');
    }
    assert(src.every(t => ny(t) < 0 || (proof.slot === 1815 && t === before[3].points)) &&
      dst.every(t => ny(t) < 0), 'Jiná orientace desky.');
    if (proof.slot === 1812) {
      // Před rozdělením na dlaždice ověřit na mřížce všechny desky včetně
      // té, jejíž ořez po kvantování vytvoří svislé detaily.
      const round = list => list.map(f => ({ ...f, points: f.points.map(p => grid(p).map(n => n / QUANTIZATION)) }));
      shared.checkCover(round(before), round(after), true, proof);
    }
    return;
  }
  if (proof.slot === 1812) {
    // Ořez jiné desky na z = 0 dává po kvantování dva přesně svislé
    // detaily (stejně je třídí fitIprRoof). Musí zůstat beze změny v IPRB.
    const vertical = [24, 56];
    for (const i of vertical) {
      assert(before[i].kind === 1 && ny(before[i].points) === 0 && cross(before[i].points).some(Boolean));
      assert.deepEqual(after[i], before[i]);
    }
    const cover = list => list.filter((_, i) => !vertical.includes(i));
    return shared.checkCover(cover(before), cover(after), true, proof);
  }
  // U okraje by sjednocení vadných trojúhelníků přidalo vyčnívající
  // klín. Jako na Klárově je referencí obvod desky, zde po ořezu.
  const rim = proof.cuts.find(c => c.rim)?.rim;
  const shape = before.flatMap(({ kind, points }, i) => kind === 1 && !rim?.includes(i) ? polygon(points) : []);
  if (rim) {
    const [i, j] = rim, [b, c, a] = before[i].points;
    const d = before[j].points.find(p => !equal(p, a) && !equal(p, b));
    shape.push(...polygon([a, d, b, c]));
  }
  const turns = src.map(t => ny(t.map(grid)));
  assert(coverage(src).overlap >= LIMIT && turns.filter(n => n > 0).length === proof.cuts.filter(c => !c.flat).length &&
    turns.filter(n => n === 0).length === proof.cuts.filter(c => c.flat).length, 'Jiná příčina překryvu.');
  const { gap, outside, overlap } = coverage(dst, shape);
  assert(src.length === dst.length && dst.every(t => ny(t) <= -.02) && gap + outside + overlap < 1e-8,
    'Neúplná nebo překrytá krytina Petřína.');
}

export function petrinCuts(records, datum, borders) {
  const proofs = petrinProofs.map(proof => {
    const border = borders.find(p => p.slot === proof.slot);
    if (proof.local) assert(!border);
    else assert(border?.owner === tile && border.neighbour === 't_-4_-1.bin' && border.ipr === proof.ipr &&
      border.osm === proof.osm && border.sheet === shared.sheet && border.world === worldHash, 'Jiný přesah Petřína.');
    const outline = records.filter(r => r.sheet === 'Prah71' && r.id === proof.ipr && r.type === 'Strecha')
      .flatMap(row => {
        assert(row.rings.length === 1);
        return polygon(row.rings[0].map(p => iprToLocal(p, datum)));
      });
    return { ...proof, border, outline };
  });
  function cut(source, proof) {
    let faces = source.slice();
    for (const step of proof.cuts) {
      const { record, pair: [i, j] } = step;
      const rows = records.filter(r => r.sheet === 'Prah71' && r.record === record);
      assert(rows.length === 1 && rows[0].id === proof.ipr && rows[0].type === 'Strecha');
      const [plate] = prepareObjects(rows, datum);
      assert(!plate.invalid.length && [i, j].every(k => plate.faces.some(f => equal(f, source[k]))),
        'Jiná deska Petřína: ' + record);
      if (step.split) {
        // 55855: řez celé desky by přidal bod na hranici. Nejprve provést
        // stejný ořez jako encodeTiles, přepojit jen místní dvojici.
        const local = clipTriangle(source[j].points, [-2000, 0, -1500, 500]);
        const extra = clipTriangle(source[j].points, [-2000, -500, -1500, 0]);
        assert(local.length === 2 && extra.length === 1);
        faces[j] = { kind: 1, points: local[1] };
        faces = shared.cut(faces, { cuts: [step] });
        faces.splice(j, 1, { kind: 1, points: local[0] }, faces[j], { kind: 1, points: extra[0] });
      } else if (step.rim || step.flat || step.order) ringCut(faces, step);
      else faces = shared.cut(faces, { cuts: [step] });
    }
    return faces;
  }
  return { ...shared, proofs, cut, checkCover };
}
