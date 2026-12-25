// Offline po párování. List 58-1 © IPR Praha (CC BY 4.0), vazby
// © přispěvatelé OpenStreetMap (ODbL 1.0). Žádné nové souřadnice.
// record = řádek PolygonZ od 1, start = první face desky od 0.
// Obě triangulace indexují jediný prstenec v pořadí SHP od 0.
// Otisky jako na Tržišti; original je navíc IPR3 slotu BEZ opravy.
import { deepStrictEqual, ok } from 'node:assert/strict';
import { asPolygon, cross, triangulateFace } from './geometry.mjs';
import { coverage, LIMIT } from './roof-overlap.mjs';

const proofs = [
  { slot: 4617, osm: 34686208, ipr: 76825, record: 20709, start: 5,
    before: [[2, 3, 0], [0, 1, 2]],
    after:  [[1, 2, 3], [1, 3, 0]],
    input: '573fa1435c4627f1bc750ae1e6e577fd33e1dccead253230c7a9f23f7f671988',
    original: 'c57ee7fc1ec4f24040176bec7d202117d4b8af9cc0233c09d854f19757e0a9f2',
    output: '16cff35ffd107ce28faed5b0994a745957cd26c1d82facd87817d9e5e35cdb3f' },
  { slot: 4618, osm: 34686213, ipr: 76231, record: 20249, start: 0,
    before: [[7, 0, 1], [1, 2, 3], [3, 4, 5], [5, 6, 7], [7, 1, 3], [3, 5, 7]],
    after:  [[7, 0, 1], [1, 2, 3], [7, 3, 4], [5, 6, 7], [7, 1, 3], [7, 4, 5]],
    input: '7245f44ca485f259816a5635ed0ae08de385bc84d85e1ff53c6d2725d719394e',
    original: 'c7f771ac90df94a6bb5000c12587ae321561c68fb0376fa9b28f76acf4fabf22',
    output: '18680fc1218934f71db6f256ff47b8d1cf9908de68e56cb0182fb1ed8f325b7e' },
  { slot: 4619, osm: 34686459, ipr: 77075, record: 20864, start: 0,
    before: [[6, 7, 0], [0, 2, 1], [2, 3, 4], [4, 5, 6], [6, 0, 2], [2, 4, 6]],
    after:  [[6, 7, 0], [6, 0, 1], [6, 1, 2], [4, 5, 6], [6, 2, 3], [6, 3, 4]],
    input: '63ae0fb707d968cd0733426498d95e71355c1d4667f88d645cc5787558ba3c36',
    original: 'a4877a8038c3e3ff49cd8f24c1897bfb8166d3041dba4faa66c21dd27ca9671d',
    output: '6e2be83a9e6083893ec5d0ae9d778f6d66757cd14c3419d34ea3d4adfb5cfb9f' },
  { slot: 4620, osm: 34686221, ipr: 75554, record: 19815, start: 0,
    before: [[4, 5, 0], [0, 1, 2], [2, 3, 4], [4, 0, 2]],
    after:  [[1, 2, 3], [1, 3, 4], [1, 4, 5], [1, 5, 0]],
    input: 'eefc5bb8d34b7686b84a32c29beb8c12a1a9492cd3f851b3688f7e9df845afc5',
    original: 'b80605da4514ade7261b8d32ea1c4c2df4f5e62a369ad63e412d3df0795b70bd',
    output: '641d1c154fd32c5c60200f887142ce71b4b81be1beaee5c50f6022ba3844b802' },
];

function ringOf(faces, { start, record }, indicesByFace) {
  const ring = [];
  for (const [i, indices] of indicesByFace.entries()) {
    const face = faces[start + i];
    ok(face.kind === 1, 'Jiný druh plochy ' + record);
    indices.forEach((v, j) => {
      ring[v] ??= face.points[j];
      deepStrictEqual(ring[v], face.points[j], 'Jiný vrchol desky ' + record);
    });
  }
  ok(new Set(ring.map(p => p.join(','))).size === indicesByFace.length + 2, 'Neúplný prstenec');
  return ring;
}

function cut(faces, proof) {
  const ring = ringOf(faces, proof, proof.before);
  const { start, before, after, record } = proof;
  deepStrictEqual(triangulateFace([ring]), faces.slice(start, start + before.length).map(f => f.points),
    'Jiná triangulace PolygonZ ' + record);
  const result = faces.slice();
  after.forEach((indices, i) => {
    result[start + i] = { kind: 1, points: indices.map(v => ring[v]) };
  });
  return result;
}

// Na vnějším okraji (20709, 20249) zahrnuje sjednocení vadných
// trojúhelníků i vyčnívající klín. Referencí je skutečný prstenec,
// a to v obou přesnostech. Vnitřní styky hlídá navíc celá krytina.
function checkCover(src, dst, packed, proof) {
  const { start, before, record } = proof;
  const ring = ringOf(src, proof, before);
  const outputRing = ringOf(dst, proof, proof.after);
  deepStrictEqual(outputRing, ring, 'Změna obvodu nebo výšky ' + record);
  const outline = asPolygon(ring.map(([x, , z]) => [x, z]));
  const plate = faces => faces.slice(start, start + before.length).map(f => f.points);
  const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
  const matches = triangles => {
    const { gap, outside, overlap, degenerate } = coverage(triangles, outline);
    return !degenerate && gap + outside + overlap < 1e-8;
  };
  // Orientace v půdorysu podle pořadí obvodu, nikoli normály v 3D:
  // triangulateFace otočí 021 u 20864 podle skalárního součinu normál.
  const inverted = before.filter(indices => {
    const ordered = [...indices].sort((a, b) => a - b);
    return cross(ordered.map(v => ring[v]))[1] > 0;
  });
  const original = coverage(skin(src));
  ok(!original.degenerate && (packed
    ? inverted.length > 0 && original.overlap >= LIMIT
    : !inverted.length && original.overlap < 1e-8 && matches(plate(src))), 'Příčina překryvu ' + record);
  ok(matches(plate(dst)) && skin(dst).every(t => packed ? cross(t)[1] <= -.02 : cross(t)[1] < 0) &&
    coverage(skin(dst)).overlap < 1e-8, 'Neplatný řez ' + record);
}

export const strahovCuts = {
  tile: 't_-5_0.bin', sheet: '58-1',
  worldHash: '8fe0ff6a62b74ccffced25f839682f046664fd214bf0985bd4ab74128a2d35c8',
  proofs, cut, checkCover,
};
