// List 57-1, datový podklad © IPR Praha (CC BY 4.0).
// Vazba © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { iprToLocal } from './projection.mjs';
import { plateBatch } from './verified-roof-cuts.mjs';

export const josefovTile = 't_-1_-1.bin';
const worldHash = '12359b33e2deb170f90dedfb7616890601184f2e7809593c28bed53818c6222d';
const proof = {
  slot: 198, osm: 27820694, ipr: 79542, pair: [4, 7], neighbour: 't_-1_0.bin',
  input: 'f9557efe1f43204dae8d10899f622dfdf4a3b508afd18431773f10643113c184',
  before: 'e9b4409e7bf7c3462608d071d7d72c7dd30c6f5f5ebe9a62096fc8100ac3828a',
  corrected: '0f544ec29a1811dfeb542e7356798dc702fe47e89d7386e37f66264287cd91fe',
  output: '4557e9470cc677c1131eb8d1d59359a2829ad618d7fdb53859c256e48c0fff44',
};

// Klín 5–0–1 by se v dm obrátil. Obě plochy jsou z téhož šestibokého
// PolygonZ. Sdílený řez ověří i odchylku do 1 mm a návaznost na sousedy.
export function josefovCuts(records, datum) {
  const rows = records.filter(r => r.sheet === 'Prah71' && r.record === 43191);
  assert(rows.length === 1 && rows[0].id === proof.ipr && rows[0].type === 'Strecha', 'Chybí deska Josefova.');
  const rings = rows[0].rings.map(r => r.map(p => iprToLocal(p, datum)));
  assert.equal(createHash('sha256').update(JSON.stringify(rings)).digest('hex'),
    '65733ab1533dc294d3f7da783d496e1855bf08b0126072026406b18ab01fc738');
  const batch = plateBatch({ tile: josefovTile, worldHash, proofs: [proof] });
  const [[c, a, , d, , b]] = rings;
  return { ...batch, sheet: '57-1', cut(faces, evidence) {
    assert.deepEqual(faces[4].points, [b, c, a]);
    assert.deepEqual(faces[7].points, [b, a, d]);
    const fixed = batch.cut(faces, evidence);
    assert.deepEqual(fixed[4].points, [a, d, c]);
    assert.deepEqual(fixed[7].points, [c, d, b]);
    return fixed;
  } };
}
