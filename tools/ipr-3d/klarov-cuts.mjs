// Pouze offline. List 57-1, datový podklad © IPR Praha (CC BY 4.0).
// Vazba © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { asPolygon, cross, triangulateFace } from './geometry.mjs';
import { coverage, LIMIT } from './roof-overlap.mjs';
import { encodeTiles } from './tiles.mjs';
import { plateBatch, verifiedRoofCuts } from './verified-roof-cuts.mjs';

const file = 't_-2_-1.bin';
const slot = 4375;
const worldHash = 'b37401d378745a1a933072e5919f8ef84a5a06c48ada11ad50e5d62c2e20bb02';
const sourceHash = '0879b9e8b7dcd858a38547e9921200d706831d105d7f1c551a79aa7b6eab1dc2';
const ringHash = '9896f8a30864463015bde5ea09b169205252b96288a66ce98e285abbde00f897';
const sha = data => createHash('sha256').update(data).digest('hex');
const ny = t => cross(t)[1];

function check(ok, reason) {
  if (!ok) throw new Error('Klárov, řez 4375: ' + reason);
}

// PolygonZ č. 40098 (od 1), jediný prstenec v pořadí SHP po iprToLocal.
// V původní triangulaci jsou jeho plochy na indexech 3–7 (od 0).
function rim(faces) {
  return [faces[3].points[1], ...faces[4].points, ...faces[5].points.slice(1), faces[6].points[0]];
}

// Na rozdíl od vnitřního styku v verified-roof-cuts jde o vnější okraj.
// Sjednocení chybných trojúhelníků by za obvod přidalo obrácené ucho.
// Referencí je proto přímo sedmiúhelník včetně lomu a všechny ostatní desky.
function checkSurface(before, after, packed) {
  const shape = points => asPolygon(points.map(([x, , z]) => [x, z]));
  const reference = shape(rim(before));
  before.forEach(({ points, kind }, i) => {
    if (kind === 1 && (i < 3 || i > 7)) reference.push(...shape(points));
  });
  const triangles = after.filter(f => f.kind === 1).map(f => f.points);
  const { gap, outside, overlap } = coverage(triangles, reference);
  check(triangles.every(t => packed ? ny(t) <= -.02 : ny(t) < 0) &&
    gap + outside + overlap < 1e-8, 'orientace nebo pokrytí obvodu');
}

function packedSlot(faces, expected, label) {
  const tiles = encodeTiles([{ slot, faces }]);
  check(tiles.length === 1 && tiles[0].file === file, 'přesah');
  const [{ bytes, tx, tz }] = tiles;
  check(sha(bytes) === expected, label);
  return decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(slot);
}

export function verifyKlarovSlot(original, result) {
  const before = packedSlot(original, '774afaab9fc830483bed8deecfd5aa8a1c8ab13f382f7c5fef5c57d1534e7073', 'původní slot');
  const after = packedSlot(result, 'aaf333983b7bf4cd9bd4e8ba29474faf0f3d735579e7ce619117306443b3d3da', 'výsledný slot');
  const src = before.filter(f => f.kind === 1).map(f => f.points);
  check(ny(src[4]) > 0 && src.every((t, i) => i === 4 || ny(t) < 0) &&
    coverage(src).overlap >= LIMIT, 'příčina překryvu');
  checkSurface(before, after, true);
}

export function klarovCuts(tile, rows, accepted, worldSha) {
  if (tile !== file) return accepted;
  check(worldSha === worldHash, 'změněné obrysy');
  const matches = rows.filter(r => r.slot === slot);
  const objects = accepted.filter(o => o.slot === slot);
  const [row] = matches, [object] = objects;
  check(matches.length === 1 && row.status === 'accepted' && row.osmIds.length === 1 &&
    row.osmIds[0] === 30872463 && row.candidates[0]?.id === 77869 && objects.length === 1 &&
    object.id === 77869 && object.sheet === '57-1' && !object.invalid.length, 'vazba');
  const { faces } = object;
  check(sha(JSON.stringify(faces)) === sourceHash, 'vstup');
  const rings = [rim(faces)];
  check(sha(JSON.stringify(rings)) === ringHash &&
    JSON.stringify(triangulateFace(rings)) === JSON.stringify(faces.slice(3, 8).map(f => f.points)), 'PolygonZ 40098');
  checkSurface(faces, faces, false);

  // Znovu triangulovat jen čtyřúhelník 4 + 6, od protějšího vrcholu.
  // Lom leží v rovině desky do 1 mm. Nepřidávat ani nepromítat body.
  const [b, c, a] = faces[4].points, [d] = faces[6].points;
  const [nx, y, nz] = cross(faces[6].points);
  check(Math.abs(c[1] - a[1] + (nx * (c[0] - a[0]) + nz * (c[2] - a[2])) / y) <= .001, 'zlom desky');
  const pair = triangulateFace([[d, b, c, a]]);
  check(pair.length === 2, 'nová úhlopříčka');
  const result = faces.slice();
  result[4] = { kind: 1, points: pair[0] };
  result[6] = { kind: 1, points: pair[1] };
  checkSurface(faces, result, false);
  verifyKlarovSlot(faces, result);
  const previous = accepted.map(o => o === object ? { ...o, faces: result } : o);
  return verifiedRoofCuts(tile, rows, previous, worldSha, klarovPlateBatch);
}

// Záznam PolygonZ od 1, start v původních faces od 0, indexy prstence
// v pořadí SHP. Každá změna přepojuje jen vnitřek čtyř- či pětiúhelníku.
// Všechny měněné desky leží uvnitř dlaždice i u přesahu (jiná deska).
const klarovPlates = [
  {
    slot: 4378, osm: 30872473, ipr: 78147,
    input: '418660772101294ce414b604fa3721ccaa40d1d7de65d3a5fc441e4240ff3fc7',
    before: '7d655797ae18a040dbef3192393c3f094be1f4de71f3c916a121c7bbe69f3077',
    output: '7d9b2d6d9eeed33c9c0988d67f175803d689b875121a6f44b7e0cad5e2f7d3d9',
    // Před i po: celý IPRB. Otisk pro obal je až PO výměně úhlopříček.
    border: { owner: file, neighbour: 't_-2_0.bin', ipr: 78147,
      input: '99062c2b563c00c53c517e10536135f140865664eeb48f6e5afff632d98c0edd' },
    plates: [
      { record: 40791, start: 0, original: [[6,7,0],[0,1,2],[3,4,5],[6,0,2],[2,3,5],[5,6,2]],
        changes: [{ at: [2,4,5], to: [[4,5,6],[3,4,6],[2,3,6]] }] },
      { record: 40792, start: 6, original: [[7,8,0],[0,1,2],[2,3,4],[4,5,6],[7,0,2],[2,4,6],[6,7,2]],
        changes: [{ at: [0,4], to: [[0,2,8],[2,7,8]] }, { at: [2,5], to: [[2,3,6],[3,4,6]] }] },
    ],
  },
  {
    slot: 4379, osm: 75088, ipr: 76699,
    input: '4a4eb6de2ce5a161ac53d3ec9a6737308e0736cc02d46fc4866b293880fdfcc1',
    before: 'f47eb142a259e0276cc1ce9cc488ab7f182f0742b5ce69e107a676aea8bfeb12',
    output: '5d338672f365b8ed060f317ae63bdfffb92cb6ef7016129bd179d6763ea9c80c',
    plates: [
      { record: 38116, start: 1, original: [[2,3,0],[0,1,2]],
        changes: [{ at: [0,1], to: [[1,2,3],[0,1,3]] }] },
      { record: 38124, start: 11, original: [[5,6,0],[0,2,1],[3,4,5],[0,2,3],[3,5,0]],
        changes: [{ at: [1,3], to: [[1,2,3],[0,1,3]] }] },
      { record: 38125, start: 16, original: [[3,0,4],[0,1,2],[2,3,0]],
        changes: [{ at: [0,1,2], to: [[0,1,4],[1,2,3],[1,3,4]] }] },
      { record: 38126, start: 19, original: [[4,5,0],[0,1,2],[2,3,4],[4,0,2]],
        changes: [{ at: [1,3], to: [[0,1,4],[1,2,4]] }] },
      // Vodorovná deska dvora: rozdíl přesně nula. Původní úhlopříčku
      // po ořezu nedokáže mergePlanes spojit do uzavřeného prstence.
      { record: 93389, start: 48, original: [[5,6,0],[0,1,2],[3,4,5],[0,2,3],[3,5,0]],
        changes: [{ at: [0,4], to: [[0,3,6],[3,5,6]] }] },
    ],
  },
];

function plateRing(faces, { start, original, record }) {
  const ring = [];
  original.forEach((indices, i) => {
    const face = faces[start + i];
    assert.equal(face.kind, 1);
    indices.forEach((v, j) => {
      ring[v] ??= face.points[j];
      assert.deepEqual(ring[v], face.points[j], 'Jiný vrchol PolygonZ ' + record);
    });
  });
  assert.equal(new Set(ring.map(p => p.join())).size, original.length + 2);
  return ring;
}

// Rozdíl výšek od téže roviny je na každém trojúhelníku lineární.
// Rozpětí odchylek ve společných vrcholech tedy omezuje rozdíl mezi oběma
// triangulacemi v libovolném bodě, nejen na průsečících úhlopříček.
function sameHeight(triangles) {
  const vertices = triangles.flat();
  return triangles.some(t => {
    const [nx, y, nz] = cross(t), [a] = t;
    const offsets = vertices.map(p =>
      p[1] - a[1] + (nx * (p[0] - a[0]) + nz * (p[2] - a[2])) / y);
    return Math.max(...offsets) - Math.min(...offsets) <= .002;
  });
}

function cut(faces, { plates }) {
  const result = faces.slice();
  for (const plate of plates) {
    const { start, original, record, changes } = plate;
    const ring = plateRing(faces, plate);
    assert.deepEqual(triangulateFace([ring]), faces.slice(start, start + original.length).map(f => f.points),
      'Jiná triangulace PolygonZ ' + record);
    for (const { at, to } of changes) {
      assert.deepEqual(new Set(to.flat()), new Set(at.flatMap(i => original[i])));
      const triangles = to.map(indices => indices.map(v => ring[v]));
      const previous = at.map(i => faces[start + i].points);
      const { gap, outside, overlap } = coverage(triangles, coverage(previous).shape);
      assert(gap + outside + overlap < 1e-8 && sameHeight(triangles), 'Zlom desky ' + record);
      at.forEach((i, j) => { result[start + i] = { kind: 1, points: triangles[j] }; });
    }
  }
  return result;
}

const common = plateBatch({ tile: file, worldHash, proofs: klarovPlates });
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
function checkCover(src, dst, packed, proof) {
  const ordered = src.slice();
  for (const plate of proof.plates) {
    const { start, original, record } = plate;
    const ring = plateRing(src, plate);
    const result = original.slice();
    for (const { at, to } of plate.changes) at.forEach((v, i) => { result[v] = to[i]; });
    assert.deepEqual(plateRing(dst, { ...plate, original: result }), ring, 'Změna vrcholů nebo výšek ' + record);
    const outline = asPolygon(ring.map(([x, , z]) => [x, z]));
    // U téměř přímých hran 38124/5 převodník orientuje podle normály
    // v 3D. Pro znaménko průmětu platí pořadí prstence jako na Strahově.
    original.forEach((indices, i) => {
      ordered[start + i] = { kind: 1, points: [...indices].sort((a, b) => a - b).map(v => ring[v]) };
    });
    for (const list of packed ? [dst] : [src, dst]) {
      const t = skin(list.slice(start, start + original.length));
      const { gap, outside, overlap, degenerate } = coverage(t, outline);
      assert(!degenerate && gap + outside + overlap < 1e-8, 'Změna obvodu PolygonZ ' + record);
    }
  }
  if (!packed) return common.checkCover(ordered, dst, false, proof);
  // Sjednocení vadných uší by zvětšovalo vnější obrys. Ten se výše
  // kontroluje proti každému prstenci; navíc ověřit celou krytinu.
  const before = skin(ordered), after = skin(dst);
  assert(coverage(before).overlap >= LIMIT && before.some(t => ny(t) > 0), 'Chybí obrácený klín');
  assert(after.length === before.length && after.every(t => ny(t) <= -.02) &&
    coverage(after).overlap < 1e-8, 'Překryv po řezu');
}

export const klarovPlateBatch = { ...common, cut, checkCover };

// Roh 4380: na milimetrové mřížce by se obrátil klín u hřebene.
// Stejně jako u Poříčí zůstává v borders otisk všech původních ploch.
// Po kontrole vazby a původního vstupu přepojit jen jednu úhlopříčku
// uvnitř místního dílu, bez změny vrcholů, kót nebo pořadí dalších desek.
export function klarovCornerCut(objects, borders) {
  const slot = 4380, proof = borders.get(slot);
  const object = objects.find(o => o.slot === slot);
  const input = '375bf086a099586cc6fbcb13a39749aba50f6a47e6ab214495e696f4c175b3f3';
  const output = 'bb0ba348c29d83bb9e79e4fb26cf3e2be999a678912802e067f9d435bf12fcf0';
  assert(proof?.owner === file && proof.ipr === 78904 && proof.sheet === '57-1' &&
    object?.id === proof.ipr && object.sheet === proof.sheet && !object.invalid.length &&
    proof.input === input && sha(JSON.stringify(object.faces)) === input, 'Jiný vstup rohu 4380.');
  assert.deepEqual(proof.neighbours, ['t_-2_0.bin', 't_-1_-1.bin']);
  const faces = cut(object.faces, { plates: [
    { record: 42371, start: 20, original: [[2,3,0],[0,1,2]],
      changes: [{ at: [0,1], to: [[1,2,3],[3,0,1]] }] },
  ] });
  assert.equal(sha(JSON.stringify(faces)), output, 'Jiný řez rohu 4380.');
  const verified = new Map(borders);
  verified.set(slot, { ...proof, input: output });
  return { objects: objects.map(o => o === object ? { ...o, faces } : o), borders: verified };
}
