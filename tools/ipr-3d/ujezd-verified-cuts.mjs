// Újezd, pouze offline po společném párování. List 57-1, datový podklad
// © IPR Praha (CC BY 4.0), vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import { deepStrictEqual, ok } from 'node:assert/strict';
import { asPolygon, cross, triangulateFace } from './geometry.mjs';
import { coverage, LIMIT } from './roof-overlap.mjs';

// record = PolygonZ od 1, start a pair ve faces od 0, packed po řezu
// dlaždic. indices indexují jediný prstenec v původním pořadí SHP.
// input/corrected: celé faces v plné přesnosti. original/output: celý
// samostatný slot IPRB (včetně pokračování), resp. IPR3, před a po řezu.
const proofs = [
  { slot: 420, osm: 30475385, ipr: 85490, neighbour: 't_-3_0.bin',
    plates: [
      { record: 25662, start: 4, pair: [5, 10], packed: [5, 11],
        indices: [[7, 8, 0], [0, 1, 2], [2, 3, 4], [6, 7, 0], [2, 4, 5], [5, 6, 0], [0, 2, 5]] },
      { record: 25668, start: 18, pair: [19, 20], packed: [17, 18],
        indices: [[3, 4, 0], [0, 1, 2], [2, 3, 0]] },
    ],
    input: 'd426cd5681f2cfb56f1b8c40c7d7ef8428f166958ce556086ad6d42685f71136',
    corrected: '7ffc27ae6fa9cf99237e0f5c75b934c6e438257e00564856f73d93e040aca86a',
    original: '990fd84ef9c9ae2b96c4d42daf99b453120a08f87700551bfb5ead8b25f0865a',
    output: 'f60705b7e6629b3eef3beccdbade926b5c56851877e8fbd77c90d0fa4801627d' },
  { slot: 421, osm: 622317796, ipr: 85491,
    plates: [
      { record: 25686, start: 0, pair: [0, 1], packed: [0, 1], indices: [[2, 3, 0], [0, 1, 2]] },
    ],
    input: 'd0cb7009fd2a0c2f7f49eff8ad0dfa528b1c007216151786f9afee983851fde4',
    original: 'fed1eae46542f2617ba5cbb807197f41441a955ef660465f216c299ae54f5e5a',
    output: '8bcb6a1fdde57560c972274b8f589c878183c35dbe905cdcf75280771ad23e4b' },
];

function verifyPlate(faces, { record, start, indices, pair }) {
  const ring = [];
  const plate = faces.slice(start, start + indices.length);
  ok(pair.every(i => i >= start && i < start + indices.length), 'Cizí deska ' + record);
  indices.forEach((ids, i) => {
    ok(plate[i].kind === 1);
    ids.forEach((id, j) => {
      ring[id] ??= plate[i].points[j];
      deepStrictEqual(ring[id], plate[i].points[j]);
    });
  });
  deepStrictEqual(triangulateFace([ring]), plate.map(f => f.points), 'Jiný PolygonZ ' + record);
}

const ny = t => cross(t)[1];

// U obou rozkladů je výška po částech lineární. Rozdíl je nulový
// po obvodu, maxima tedy může dosáhnout jen v průsečíku úhlopříček.
function crossingHeight(a, c, b, d) {
  const u = ny([b, d, a]), v = ny([b, d, c]);
  ok(u * v < 0, 'Nekonvexní deska ve zdroji');
  return a[1] + (c[1] - a[1]) * u / (u - v);
}

function cut(faces, { plates }) {
  for (const plate of plates) verifyPlate(faces, plate);
  return flipPairs(faces, plates.map(p => p.pair), false);
}

function flipPairs(faces, pairs, inverted) {
  const result = faces.slice();
  for (const [i, j] of pairs) {
    const [a, b, c] = faces[i].points;
    const t = faces[j].points;
    const k = t.findIndex(p => p.every((v, n) => v === a[n]));
    ok(k >= 0);
    deepStrictEqual(t[(k + 1) % 3], c, 'Jiná úhlopříčka');
    const d = t[(k + 2) % 3];
    if (inverted) {
      ok(ny([a, b, c]) > 0, 'Chybí převrácení po kvantování');
    } else {
      const delta = crossingHeight(a, c, b, d) - crossingHeight(b, d, a, c);
      ok(Math.abs(delta) <= .002, 'Zlom desky');
    }
    result[i] = { kind: 1, points: [a, b, d] };
    result[j] = { kind: 1, points: [b, c, d] };
  }
  return result;
}

function checkCover(before, after, packed, proof) {
  const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
  const src = skin(before), dst = skin(after);
  const original = coverage(src);
  const inverted = packed && proof.slot === 420;
  ok(!original.degenerate && (inverted
    ? original.overlap >= LIMIT && src.filter(t => ny(t) > 0).length === proof.plates.length
    : original.overlap < 1e-8 && src.every(t => ny(t) < 0)), 'Příčina překryvu');
  const pairs = proof.plates.map(p => packed ? p.packed : p.pair);
  deepStrictEqual(after, flipPairs(before, pairs, inverted), 'Změna mimo řez');

  // U 420 přesahuje převrácené ucho vnější obvod. Nezapočítávat je
  // do reference. U 421 selhává až sjednocení po ořezu na půdorys:
  // na mřížce jde o jedinou rovinu, musí zůstat táž i po změně řezu.
  for (const [i, j] of pairs) {
    const [a, b, d] = after[i].points, c = after[j].points[1];
    if (packed && !inverted) {
      ok(Math.abs(crossingHeight(a, c, b, d) - crossingHeight(b, d, a, c)) < 1e-10, 'Jiná rovina');
    }
    const rim = asPolygon([a, b, c, d].map(([x, , z]) => [x, z]));
    const { gap, outside, overlap } = coverage([after[i].points, after[j].points], rim);
    ok(gap + outside + overlap < 1e-8, 'Změněný obvod');
  }
  ok(dst.every(t => packed ? ny(t) <= -.02 : ny(t) < 0) && coverage(dst).overlap < 1e-8, 'Vadná krytina');
}

export const ujezdCuts = {
  tile: 't_-3_1.bin', sheet: '57-1',
  worldHash: '64306dabb459dcd89e9e227196513e112ecab5d638d8ffa0946d950dd743768c',
  proofs, cut, checkCover,
};
