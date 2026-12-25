// Pouze offline. List 56-1, datový podklad © IPR Praha (CC BY 4.0).
// Vazba © přispěvatelé OpenStreetMap (ODbL 1.0).
import { isDeepStrictEqual as equal } from 'node:util';
import { iprToLocal } from './projection.mjs';
import { plateBatch } from './verified-roof-cuts.mjs';

export const senovazneTile = 't_1_0.bin';
const worldHash = '266f9d3a61bb3162716917aedc2aa87076e7c5914a99fc973896bb1ee755f5c4';

// Indexy faces od 0. SHA-256 všech vstupních ploch a samostatného IPR3
// ve slotu 1300 před a po výměně úhlopříčky AB za CD.
export const senovazneProof = {
  slot: 1300, osm: 274501591, ipr: 82603, pair: [24, 25],
  input: 'e1df65984c13a38676462a6ccbaafef4234beb6532f06e5c8a9e12cf98e281b9',
  before: '6cb9551f8a7ee627fe0445e3c8287ca613c04008b8b616179c7441afd954c862',
  output: '3a9af0ca34fa2b159906f572f6adf0b37f97d5f695cc11d2546113593457befd',
};

// Protější deska 68837 leží u B níž, u A výš. Oba schody dobíhají
// přesně do C a každý uzavírá samostatný trojúhelník Stena.
export function closedJoint([plate, low, high], { faces, left, right, a, b, c, grid }) {
  const [i, j] = senovazneProof.pair;
  const [start, d, end] = faces[j].points;
  if (!equal(start, a) || !equal(end, b) || !equal(plate, [[a, d, b, c]]) ||
      !equal(faces[i].points, [b, c, a])) return false;
  const meets = y => y(left.b) < y(b) && y(right.a) > y(a);
  return equal(left.a, c) && equal(right.b, c) && meets(p => p[1]) && meets(p => grid(p)[1]) &&
    equal(low, [[c, left.b, b]]) && equal(high, [[c, a, right.a]]);
}

// Čísla PolygonZ od 1 v původním okně včetně lemu, nikoliv pořadí ve výřezu.
export function senovazneCuts(records, datum) {
  function rings(number, type) {
    const rows = records.filter(r => r.sheet === 'Prah61' && r.record === number);
    if (rows.length !== 1 || rows[0].id !== senovazneProof.ipr || rows[0].type !== type) {
      throw new Error('Neověřený PolygonZ Senovážné: ' + number);
    }
    return rows[0].rings.map(r => r.map(p => iprToLocal(p, datum)));
  }
  const source = [rings(68830, 'Strecha'), rings(68833, 'Stena'), rings(68842, 'Stena')];
  const proof = { ...senovazneProof, joint: edges => closedJoint(source, edges) };
  return { ...plateBatch({ tile: senovazneTile, worldHash, proofs: [proof] }), sheet: '56-1' };
}
