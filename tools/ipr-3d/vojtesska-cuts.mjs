// Pouze offline. List 57-1, datový podklad © IPR Praha, CC BY 4.0.
// Vazba © přispěvatelé OpenStreetMap, ODbL 1.0.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { asPolygon, clipTriangle, cross } from './geometry.mjs';
import { prepareObjects } from './pilot.mjs';
import { coverage } from './roof-overlap.mjs';
import { encodeTiles } from './tiles.mjs';
import { plateBatch } from './verified-roof-cuts.mjs';

const tile = 't_-1_2.bin', neighbour = 't_-1_1.bin';
const worldHash = '3f255de7ec3b51405788c8b5f09ba452161f16021ffe7ecc6357495123cb94cb';
const slot = 2853, osm = 31926749, ipr = 95144;
// Všechny faces před dělením a oba úplné IPRB jediného slotu.
// borders/t_-1_2.json připíná naopak všechny faces PO řezu před encodeTiles.
const proof = {
  slot, osm, ipr,
  input: 'deca600caa3031f1bfb04b21b86507f4fd3ab72ef3e777519453c460748091e7',
  before: '33aaf6b97e984d050dd7245bbf08f18c4ba5ef77f3c6e11c116f07f2da0d34b2',
  output: '578b9a8e27f70bfea1c468ac4a5c3cc86cd5443aa7c064e59f7f8a30d9b5b952',
};
const batch = plateBatch({ tile, worldHash, proofs: [proof] });
const sha = data => createHash('sha256').update(data).digest('hex');
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const ny = t => cross(t)[1];

// Dělit jako kodek JEŠTĚ před volbou úhlopříčky. Opačné pořadí by
// přidalo tři průsečíky na z = 1000. Detailů se změna vůbec netýká.
function half(faces, z) {
  return skin(faces).flatMap(t => clipTriangle(t, [-500, z, 0, z + 500])
    .map(points => ({ kind: 1, points })));
}

// Konvexní dvojice ABC + BAD jedné desky. Obvod i výšky jsou totožné.
// Rozdíl lineárních povrchů má maximum na průsečíku úhlopříček.
// Tam ho shora omezuje odchylka C od roviny BAD (na D je nulová).
export function flipVojtesska(faces, i, j, k) {
  const t = faces[i].points, other = faces[j].points;
  const [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
  const start = other.findIndex(p => p.every((v, n) => v === b[n]));
  assert(start >= 0);
  assert.deepEqual(other[(start + 1) % 3], a);
  const d = other[(start + 2) % 3];
  const [nx, y, nz] = cross(other);
  const delta = Math.abs(c[1] - a[1] + (nx * (c[0] - a[0]) + nz * (c[2] - a[2])) / y);
  assert(delta <= .001, 'Zlom uvnitř desky IPR 95144.');
  const u = [a, d, c], v = [c, d, b];
  assert([t, other, u, v].every(p => ny(p) < 0), 'Neplatná úhlopříčka IPR 95144.');
  faces[i] = { kind: 1, points: u };
  faces[j] = { kind: 1, points: v };
  return delta;
}

function pack(faces, expected) {
  const border = { owner: tile, neighbour, ipr, input: sha(JSON.stringify(faces)) };
  const files = encodeTiles([{ slot, id: ipr, faces }], { borders: new Map([[slot, border]]) });
  assert.equal(files.length, 1);
  const [{ bytes, tx, tz }] = files;
  assert.equal(sha(bytes), expected, 'Odlišný IPRB slotu 2853.');
  return decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(slot);
}

export function verifyVojtesskaSlot(original, result) {
  const before = pack(original, proof.before), after = pack(result, proof.output);
  const vertices = faces => new Set(faces.flatMap(f => f.points.map(p => p.join())));
  assert.deepEqual(vertices(after), vertices(before));
  // V IPRB je nejprve celý jih včetně detailů. Po kvantování na severu
  // zaniknou tři nulové trojúhelníky. Obrátí se 8, 13 a 14 (od nuly).
  const start = before.findIndex(f => f.points.some(p => p[2] < 1000));
  assert.equal(start, 62);
  assert.deepEqual(after.slice(0, start), before.slice(0, start));
  assert.deepEqual(before.slice(start).flatMap(({ kind, points }, i) =>
    kind === 1 && ny(points) > 0 ? [i] : []), [8, 13, 14]);

  // Vnitřní dvojice: shoda se sjednocením. Na vnějším okraji 83661
  // by toto sjednocení zahrnulo i obrácený klín mimo prstenec (0,04 m²).
  const rest = faces => faces.filter((_, i) => i !== start + 14 && i !== start + 15);
  batch.checkCover(rest(before), rest(after), true, { cuts: [[8, 12], [13, 11]] });
  const [b, c, a] = before[start + 14].points, d = before[start + 15].points[2];
  assert.deepEqual(before[start + 15].points, [b, a, d]);
  const rim = asPolygon([b, c, a, d].map(([x, , z]) => [x, z]));
  const { gap, outside, overlap } = coverage(skin(after.slice(start + 14, start + 16)), rim);
  assert(gap + outside + overlap < 1e-8 && skin(after).every(t => ny(t) <= -.02));
  assert(coverage(skin(after)).overlap < 1e-8);
}

export function vojtesskaCuts(file, rows, accepted, worldSha, records, datum) {
  if (file !== tile) return accepted;
  assert.equal(worldSha, worldHash);
  const matches = rows.filter(r => r.slot === slot);
  const objects = accepted.filter(o => o.slot === slot);
  const [row] = matches, [object] = objects;
  assert(matches.length === 1 && row.status === 'accepted' && row.candidates[0]?.id === ipr &&
    objects.length === 1 && object.id === ipr && object.sheet === batch.sheet && !object.invalid.length);
  assert.deepEqual(row.osmIds, [osm]);
  const { faces } = object;
  assert.equal(sha(JSON.stringify(faces)), proof.input);
  // Čísla PolygonZ od 1, indexy původních faces od 0.
  for (const [number, start, end] of [[21877, 13, 22], [83661, 26, 29]]) {
    const source = records.filter(r => r.sheet === 'Prah71' && r.record === number);
    assert(source.length === 1 && source[0].id === ipr && source[0].type === 'Strecha');
    const [panel] = prepareObjects(source, datum);
    assert.deepEqual(panel.faces, faces.slice(start, end));
  }
  const north = half(faces, 500);
  const rest = [...half(faces, 1000), ...faces.filter(f => f.kind !== 1)];
  const split = [...north, ...rest];
  const source = coverage(skin(faces));
  const clipped = coverage(skin(split), source.shape);
  assert(!source.degenerate && source.overlap < 1e-8 && clipped.gap + clipped.outside < 1e-8);

  // Indexy po ořezu severní části: 21877 (faces 15+20, 21, 21+19)
  // a 83661 (27+28). Druhá výměna je uvnitř jediného trojúhelníku.
  const cuts = [[8, 13, 0], [15, 14, 0], [14, 12, 1], [17, 18, 2]];
  const delta = cuts.reduce((sum, step) => sum + flipVojtesska(north, ...step), 0);
  assert(delta <= .002, 'Rozdíl povrchů přes 2 mm.');
  const result = [...north, ...rest];
  batch.checkCover(split, result, false, proof);
  verifyVojtesskaSlot(faces, result);
  return accepted.map(o => o === object ? { ...o, faces: result } : o);
}
