// List 57-1, datový podklad © IPR Praha, CC BY 4.0.
// Vazba © přispěvatelé OpenStreetMap, ODbL 1.0. Jen offline převod.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { clipTriangle, cross } from './geometry.mjs';
import { kampaTile as tile } from './kampa-cuts.mjs';
import { prepareObjects } from './pilot.mjs';
import { coverage } from './roof-overlap.mjs';
import { encodeTiles } from './tiles.mjs';
import { plateBatch } from './verified-roof-cuts.mjs';

const worldHash = '71390e55051740eb2f499ed45f69758e3e975eca03d659116797f83fc13e0238';
const slot = 4125, osm = 71478, ipr = 82797, neighbour = 't_-1_0.bin';
// Všechny původní faces, pak celé samostatné IPRB před a po řezu.
// Otisk všech faces po řezu kontroluje encodeTiles podle borders/t_-2_0.json.
const proof = {
  slot, osm, ipr,
  input: 'f1ea671df072a2ae1347cc75f6a3a2ec060ca9daa27e3e513e407b66848d9416',
  before: 'b33ecb87a847e227853a6a367c1129aca732ab04796b0b5ef8a72501983cce68',
  output: 'c4e926bb7f57184c246a015d848904da880b7d5bb6328268e84997c0b18cc54b',
};
const batch = plateBatch({ tile, worldHash, proofs: [proof] });
const sha = data => createHash('sha256').update(data).digest('hex');

// Výměna AB za CD až po rozdělení podél x = −500. Na průsečíku
// úhlopříček je rozdíl výšek největší a nejvýše roven odchylce C
// od roviny DBA. Ostatní hrany včetně AD na hranici zůstávají.
export function kampaDiagonal([a, b, c], other) {
  const [d, end, start] = other;
  assert.deepEqual([start, end], [a, b]);
  assert(a[0] === -500 && d[0] === -500 && b[0] > -500 && c[0] > -500);
  const result = [[a, d, c], [c, d, b]];
  assert([[a, b, c], other, ...result].every(t => cross(t)[1] < 0), 'Neplatná úhlopříčka.');
  const [nx, y, nz] = cross(other);
  const delta = c[1] - a[1] + (nx * (c[0] - a[0]) + nz * (c[2] - a[2])) / y;
  assert(Math.abs(delta) <= .002, 'Zlom uvnitř desky 5363.');
  return result;
}

function pack(faces, expected) {
  const border = { owner: tile, neighbour, ipr, input: sha(JSON.stringify(faces)) };
  const files = encodeTiles([{ slot, id: ipr, faces }], { borders: new Map([[slot, border]]) });
  assert.equal(files.length, 1);
  const [{ bytes, tx, tz }] = files;
  assert.equal(sha(bytes), expected, 'Odlišný IPRB 4125.');
  return decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(slot);
}

export function verifyKampaBorder(original, result) {
  const before = pack(original, proof.before), after = pack(result, proof.output);
  batch.checkCover(before, after, true, proof);
  const vertices = faces => new Set(faces.flatMap(f => f.points.map(p => p.join())));
  assert.deepEqual(vertices(after), vertices(before));
  // V celém slotu se mění jen dvě plochy na východě, ne místní díl.
  assert.deepEqual(after.filter((_, i) => i !== 40 && i !== 43),
    before.filter((_, i) => i !== 40 && i !== 43));
  const edges = faces => faces.map(f => f.points.filter(p => p[0] === -500))
    .filter(e => e.length === 2).map(e => e.sort().join(';')).sort();
  const west = edges(after.slice(0, 31));
  assert.equal(west.length, 12);
  assert.deepEqual(edges(after.slice(31)), west);
}

export function kampaVerifiedCuts(file, rows, accepted, worldSha, records, datum) {
  if (file !== tile) return accepted;
  assert.equal(worldSha, worldHash);
  const matches = rows.filter(r => r.slot === slot), objects = accepted.filter(o => o.slot === slot);
  const [row] = matches, [object] = objects;
  assert(matches.length === 1 && row.status === 'accepted' && row.candidates[0]?.id === ipr &&
    objects.length === 1 && object.id === ipr && object.sheet === batch.sheet && !object.invalid.length);
  assert.deepEqual(row.osmIds, [osm]);
  const { faces } = object;
  assert.equal(sha(JSON.stringify(faces)), proof.input, 'Jiný vstup 4125.');
  const source = records.filter(r => r.sheet === 'Prah71' && r.record === 5363);
  assert(source.length === 1 && source[0].id === ipr && source[0].type === 'Strecha');
  const [panel] = prepareObjects(source, datum);
  assert(!panel.invalid.length);
  assert.deepEqual(panel.faces, faces.slice(12, 15));

  // Jen dvě plochy jedné desky. Zachovat i druhý východní díl 12,
  // jehož dvě krajní kóty na hranici splynou teprve při kvantování.
  const half = (i, x) => clipTriangle(faces[i].points, [x, 0, x + 500, 500]);
  const east = [half(12, -500), half(14, -500)];
  const replace = pair => faces.flatMap((f, i) => {
    if (i !== 12 && i !== 14) return [f];
    const k = i === 12 ? 0 : 1;
    return [...half(i, -1000), pair[k], ...east[k].slice(1)].map(points => ({ kind: 1, points }));
  });
  const pair = east.map(parts => parts[0]);
  const split = replace(pair);
  const skin = list => list.filter(f => f.kind === 1).map(f => f.points);
  const raw = coverage(skin(faces)), clipped = coverage(skin(split), raw.shape);
  assert(!raw.degenerate && raw.overlap < 1e-8 && clipped.gap + clipped.outside < 1e-8);
  const result = replace(kampaDiagonal(...pair));
  batch.checkCover(split, result, false, proof);
  verifyKampaBorder(faces, result);
  return accepted.map(o => o === object ? { ...o, faces: result } : o);
}
