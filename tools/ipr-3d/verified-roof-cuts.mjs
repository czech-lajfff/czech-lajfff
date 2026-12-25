// Pouze offline, po společném párování. List 57-1, datový podklad © IPR Praha
// (CC BY 4.0), vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { TILE_SIZE, tileOf } from '../../src/data/worldCodec.mjs';
import { cross } from './geometry.mjs';
import { coverage, LIMIT, proposeRoof } from './roof-overlap.mjs';
import { encodeTiles, QUANTIZATION } from './tiles.mjs';

const tile = 't_-3_0.bin';
const worldHash = '2a2a3af599602222df7caac8ec17799b890791d9ae9c12c271d769515d0de67f';
// Oba trojúhelníky jsou z JEDNOHO PolygonZ (číslo záznamu SHP od 1,
// indexy v původních faces od 0). Otisky: všechny plochy před kvantováním
// včetně detailů a celý IPR3 po převodu samotného objektu v jeho slotu.
const proofs = [
  { slot: 4015, osm: 4440722, ipr: 78837, pair: [37, 39], // 58707
    input: '5346835808365f1a3ce8f60d89d5eb22c4d67d1dc24878f1e44e5c28bb7103d2',
    output: '1760ea3767c973add67e7bf3ba659abb816f0b7a3b467a2d0cd4c4add907286e' },
  { slot: 4016, osm: 29169285, ipr: 78580, pair: [1, 3], // 58469
    input: 'c1cb33c609872828398e62f67b9c0ac4ea13439cdecd95c8cb3422eab6fa5ec4',
    output: 'bf7031b7a98219e70abc7332250814cf0a98be9c4b5bde3e6c0e19af9567e7bf' },
  { slot: 4017, osm: 30790257, ipr: 80452, pair: [8, 9], // 23291
    input: '7308dfca24eafe6d10fbd4b33d98c38edad8c4187580bfce6f5df2e7c7c78d33',
    output: '9ac7cebd977e70a5762e1114abcbac0eae7154b25bd1508de8b8dd5ef299db4e' },
];

const sha = data => createHash('sha256').update(data).digest('hex');
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const ny = t => cross(t)[1];
const same = (p, q) => p[0] === q[0] && p[2] === q[2];

function check(ok, reason) {
  if (!ok) throw new Error('Neověřený řez IPR: ' + reason);
}

// proposeRoof řeší schod s nižším protějškem na obou krátkých hranách.
// Zde alespoň jedna z nich navazuje přesně i v Y. Jiný důkaz: připnutá
// úhlopříčka jedné desky a uzavřený styk na obou stranách lomu.
// Neměnit pořadí dalších desek, obvod čtyřúhelníku ani jedinou kótu.
function sharedPlateCut(faces, [i, j], joint) {
  const triangles = skin(faces);
  const edges = triangles.flatMap(t => t.map((a, k) => ({ a, b: t[(k + 1) % 3], c: t[(k + 2) % 3], t })));
  const opposite = (a, b) => {
    const matches = edges.filter(e => same(a, e.b) && same(b, e.a));
    check(matches.length === 1, 'nejednoznačný protějšek');
    return matches[0];
  };
  const [b, c, a] = faces[i].points;
  // Převrátit se musí právě klín u této úhlopříčky, ne jiný trojúhelník.
  const [tx, tz] = tileOf(a[0], a[2]);
  const grid = ([x, y, z]) => [x - tx * TILE_SIZE, y, z - tz * TILE_SIZE].map(v => Math.round(v * QUANTIZATION));
  check(ny([a, b, c].map(grid)) > 0, 'klín se neobrátil');
  const other = opposite(a, b);
  check(faces[i].kind === 1 && other.t === faces[j].points &&
    other.a[1] === b[1] && other.b[1] === a[1], 'jiná úhlopříčka');
  const d = other.c;
  const left = opposite(b, c), right = opposite(c, a);
  if (joint) check(joint({ faces, left, right, a, b, c, grid }), 'styk v uzlu');
  else check((left.b[1] === b[1] && left.a[1] === c[1]) ||
    (right.b[1] === c[1] && right.a[1] === a[1]), 'chybí společná hrana');

  const dx = b[0] - a[0], dz = b[2] - a[2];
  const u = ((c[0] - a[0]) * dx + (c[2] - a[2]) * dz) / (dx * dx + dz * dz);
  const [nx, y, nz] = cross(other.t);
  check(u > 0 && u < 1 && Math.hypot(a[0] + u * dx - c[0], a[2] + u * dz - c[2]) <= .002 &&
    Math.abs(a[1] + u * (b[1] - a[1]) - c[1]) <= .001 &&
    Math.abs(c[1] - a[1] + (nx * (c[0] - a[0]) + nz * (c[2] - a[2])) / y) <= .001, 'zlom desky');
  const result = faces.slice();
  result[i] = { kind: 1, points: [a, d, c] };
  result[j] = { kind: 1, points: [c, d, b] };
  return result;
}

function pack(object, tile, border) {
  const borders = border && new Map([[object.slot, border]]);
  const files = encodeTiles([object], { borders });
  check(files.length === 1 && files[0].file === tile, 'přesah');
  const [{ bytes, tx, tz }] = files;
  return { bytes, faces: decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(object.slot) };
}

function checkCover(before, after, packed, proof) {
  const src = skin(before), dst = skin(after);
  const ref = coverage(src);
  check(!ref.degenerate && (packed
    ? ref.overlap >= LIMIT && src.filter(t => ny(t) > 0).length === (proof.cuts?.length ?? 1)
    : ref.overlap < 1e-8 && src.every(t => ny(t) < 0)), 'zdroj nebo příčina překryvu');
  const { gap, outside, overlap } = coverage(dst, ref.shape);
  check(dst.length === src.length && dst.every(t => packed ? ny(t) <= -.02 : ny(t) < 0) &&
    gap + outside + overlap < 1e-8, 'změna pokrytí');
}

// Geometrická část bez výběru podle ID. I návrh z proposeRoof musí
// odpovídat ověřenému výsledku až po průchodu skutečným kodekem.
function cut(faces, { pair, joint, cuts }) {
  if (cuts) return cuts.reduce((list, step) => sharedPlateCut(list, step.pair, step.joint), faces);
  return (joint ? null : proposeRoof(faces)) ?? sharedPlateCut(faces, pair, joint);
}

export function plateBatch({ tile, worldHash, proofs }) {
  return { tile, worldHash, proofs, sheet: '57-1', cut, checkCover };
}

const trziste = plateBatch({ tile, worldHash, proofs });
export function verifyRoofCut(object, proof, batch = trziste) {
  const { input, original: originalHash = proof.before, output } = proof;
  check(sha(JSON.stringify(object.faces)) === input, 'vstup slotu ' + object.slot);
  const faces = batch.cut(object.faces, proof);
  const fixed = { ...object, faces };
  // Celý přesah v obou průchodech. Vlastník je stejný, otisk ploch se řezem mění.
  const border = proof.border ?? (proof.neighbour && {
    owner: batch.tile, neighbour: proof.neighbour, ipr: proof.ipr, input: proof.corrected,
  });
  const before = pack(object, batch.tile, border && { ...border, input });
  const after = pack(fixed, batch.tile, border);
  if (originalHash !== undefined) check(sha(before.bytes) === originalHash, 'původní IPR3 slotu ' + object.slot);
  batch.checkCover(object.faces, faces, false, proof);
  batch.checkCover(before.faces, after.faces, true, proof);
  const vertices = list => new Set(list.flatMap(f => f.points.map(p => p.join(','))));
  const original = vertices(before.faces), result = vertices(after.faces);
  check(original.size === result.size && [...original].every(p => result.has(p)), 'změna vrcholů');
  check(sha(after.bytes) === output, 'výstup slotu ' + object.slot);
  return fixed;
}

/** Pro ostatní dávky identita. Změna důkazu musí zastavit převod, ne vydat původní překryv. */
export function verifiedRoofCuts(file, rows, accepted, worldSha, batch = trziste) {
  const { tile, worldHash, proofs, sheet } = batch;
  if (file !== tile) return accepted;
  check(worldSha === worldHash, 'změněné obrysy');
  const result = accepted.slice();
  for (const proof of proofs) {
    const { slot, osm, ipr } = proof;
    const matches = rows.filter(r => r.slot === slot);
    const objects = accepted.filter(o => o.slot === slot);
    const [row] = matches, [object] = objects;
    check(matches.length === 1 && row.status === 'accepted' && row.osmIds.length === 1 &&
      row.osmIds[0] === osm && row.candidates[0]?.id === ipr && objects.length === 1 &&
      object.id === ipr && object.sheet === sheet && !object.invalid.length, 'vazba slotu ' + slot);
    result[accepted.indexOf(object)] = verifyRoofCut(object, proof, batch);
  }
  return result;
}
