// Strahov 75437, list 58-1, datový podklad © IPR Praha, CC BY 4.0.
// Obrys a vazba © přispěvatelé OpenStreetMap, ODbL 1.0.
// Pouze offline: přesah je čistý i po kvantování. Neměnit triangulaci.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import polygon from 'polygon-clipping';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { asPolygon, cross } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';
import { encodeTiles } from './tiles.mjs';
import { plateBatch } from './verified-roof-cuts.mjs';

const slot = 4627, ipr = 75437, owner = 't_-5_0.bin', neighbour = 't_-5_-1.bin';
const sha = data => createHash('sha256').update(data).digest('hex');
const decode = ({ bytes, tx, tz }) => decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(slot);

// Včetně svislých hran detailů. Porovnat celé úseky, nikoliv množinu bodů.
function edges(faces) {
  return faces.flatMap(({ kind, points }) => {
    const ends = points.filter(p => p[2] === 0);
    return ends.length === 2 ? [kind + ':' + ends.map(p => p.join()).sort().join(';')] : [];
  }).sort();
}

// Otisky z encodeTiles nad původními 28 plochami před osazením.
// Z vydaného slotu musí jít beze změny obnovit oba IPR3 i celý IPRB.
export function verifyStrahovSlot(faces) {
  const objects = [{ slot, id: ipr, faces }];
  const parts = encodeTiles(objects);
  assert.deepEqual(parts.map(p => [p.file, sha(p.bytes)]), [
    [neighbour, '157e3d9f29756ed4009183a6e36ff5c30b4891844caa7a8a103b9eea7e5271f8'],
    [owner, 'b5a57bb8dbf06ed8056369313be7d762e320a60f2b1036183f84e6a63491a996'],
  ], 'Jiný díl střechy 75437.');
  const [north, south] = parts.map(decode);
  const cut = edges(north);
  assert.deepEqual(cut, edges(south));
  assert.equal(cut.length, 10);
  // Zde vstup pro opakované kódování; původní nekvantovaný zdroj
  // nadále ověřuje převodník proti borders/t_-5_0.json.
  const border = { owner, neighbour, ipr,
    input: '84995b88e378b54d3723793299d334b4669cdd4e55b33cc1c12d4a8166907d88' };
  const files = encodeTiles(objects, { borders: new Map([[slot, border]]) });
  assert.equal(files.length, 1);
  assert.equal(sha(files[0].bytes), '2a5fc3017a864fa7794ca13864e59f6e79698690261a8fe2f80dda23ccac7191');
  const joined = decode(files[0]);
  assert.deepEqual(joined, faces);
  // Obě strany jsou platné, nejde o opravovaný převrácený klín.
  plateBatch({ tile: owner }).checkCover([...south, ...north], joined, false);
}

// Každou měřenou plochu uvnitř obrysu musí pokrýt právě její rovina.
// Rozdíl výšek je lineární, stačí ověřit vrcholy. Výplně mimo měření
// kontroluje celkové pokrytí včetně zákazu překryvů.
export function verifyStrahovFit(faces, surface, footprint) {
  const { gap, outside, overlap, degenerate } = coverage(surface, footprint);
  assert(!degenerate && gap + outside + overlap < 1e-8, 'Chybné pokrytí obrysu 34686710.');
  for (const { kind, points } of faces) {
    if (kind !== 1) continue;
    const [nx, ny, nz] = cross(points);
    const [x, y, z] = points[0];
    const onPlane = ([u, v, w]) => Math.abs(v - y + (nx * (u - x) + nz * (w - z)) / ny) < 1e-8;
    const projected = asPolygon(points.map(([u, , w]) => [u, w]));
    const cut = polygon.intersection(footprint, projected);
    assert(coverage(surface.filter(t => t.every(onPlane)), cut).gap < 1e-8, 'Jiná výška po ořezu 75437.');
  }
}
