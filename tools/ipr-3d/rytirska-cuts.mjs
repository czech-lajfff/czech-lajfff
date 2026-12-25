// List 57-1 © IPR Praha (CC BY 4.0), vazba © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { asPolygon, cross } from './geometry.mjs';
import { iprToLocal } from './projection.mjs';
import { coverage } from './roof-overlap.mjs';
import { encodeTiles } from './tiles.mjs';

export const rytirskaTile = 't_-1_0.bin';
const slot = 4342, ipr = 79941;
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const face = (...points) => ({ kind: 1, points });

function check(triangles, ref) {
  const { gap, outside, overlap } = coverage(triangles, ref);
  assert(triangles.every(t => cross(t)[1] < 0) && gap + outside + overlap < 1e-8, 'Chybné krytí Rytířské.');
}

// U Zelené žáby. Původní vějíř přes 0–2 a 0–3 zasahuje za konkávní
// obvod. 1–3 a 1–4 zachovají i po dělení v z = 0 oba zlomy u 3 a 4.
export function rytirskaCut(objects, records, datum) {
  const rows = records.filter(r => r.sheet === 'Prah71' && r.record === 43631);
  assert(rows.length === 1 && rows[0].id === ipr && rows[0].type === 'Strecha', 'Chybí deska Rytířské.');
  const rings = rows[0].rings.map(r => r.map(p => iprToLocal(p, datum)));
  assert.equal(sha(rings), '3e631894509107aee22119342225bf737b19410e2f4f4414c11d48d7113490f2');
  const [ring] = rings, [a, b, c, d, e] = ring;
  const matches = objects.filter(o => o.slot === slot || o.id === ipr);
  const [object] = matches;
  assert(matches.length === 1 && object.id === ipr && object.slot === slot &&
    object.sheet === '57-1' && !object.invalid.length, 'Neúplný zdroj Rytířské.');
  assert.equal(sha(object.faces), '3538bfe9da6471d0b854b11b39dc24df45fdcb8a1d9cef4ad2e1afa59351bbde');
  assert.deepEqual(object.faces.slice(2, 5), [face(d, a, e), face(a, b, c), face(c, d, a)]);
  const [nx, y, nz] = cross([a, b, c]);
  assert(y < 0 && ring.every(([x, h, z]) =>
    Math.abs(h - a[1] + (nx * (x - a[0]) + nz * (z - a[2])) / y) <= .001), 'Zlom uvnitř desky.');
  const faces = object.faces.slice();
  faces.splice(2, 3, face(b, c, d), face(b, d, e), face(a, b, e));
  const result = { ...object, faces };
  const border = { owner: rytirskaTile, neighbour: 't_-1_-1.bin', ipr, input: sha(faces) };
  // Pouze ořez po nové triangulaci přidává dva vnitřní body na řezu.
  // Obě části ověřit skutečným kodekem včetně shody úseků a kót.
  const [tile] = encodeTiles([result], { borders: new Map([[slot, border]]) });
  const decoded = decodeIprTile(Uint8Array.from(tile.bytes).buffer, -1, 0).get(slot);
  assert.equal(sha(decoded), 'd2330657b6b9870ab9c2ff4c0beae34ca0149d466fec209cc75cb9453c7a8363');
  for (const project of [t => t, t => t.map(p => p.map(Math.fround))]) {
    check(skin(faces.slice(2, 5)).map(project), asPolygon(project(ring).map(([x, , z]) => [x, z])));
    check(skin(faces).map(project));
    check(skin(decoded).map(project));
  }
  return objects.map(o => o === object ? result : o);
}

// D76. Po zaokrouhlení na dm se v obou pětiúhelnících obrátí jeden
// z úzkých líců. Vějíř z b ponechá celý původní obvod a všechny kóty.
export function rytirskaFans(objects, records, datum) {
  const matches = objects.filter(o => o.slot === 4343 || o.id === 81778);
  const [object] = matches;
  assert(matches.length === 1 && object.id === 81778 && object.slot === 4343 &&
    object.sheet === '57-1' && !object.invalid.length, 'Neúplný zdroj slotu 4343.');
  assert.equal(sha(object.faces), '28a6dfd3f12215a4f61b6e700fe25e1e0c392d165abc6ede12b6ad1f5daa8446');
  const faces = object.faces.slice();
  for (const [record, start, plane] of [[3198, 5, 1], [63444, 17, 2]]) {
    const rows = records.filter(r => r.sheet === 'Prah71' && r.record === record);
    assert(rows.length === 1 && rows[0].id === object.id && rows[0].type === 'Strecha' &&
      rows[0].rings.length === 1 && rows[0].rings[0].length === 5, 'Jiný obvod desky ' + record);
    const ring = rows[0].rings[0].map(p => iprToLocal(p, datum));
    const [a, b, c, d, e] = ring;
    const original = faces.slice(start, start + 3);
    assert.deepEqual(original, [face(d, e, a), face(a, b, c), face(c, d, a)]);
    const [nx, ny, nz] = cross(original[plane].points);
    assert(ny < 0 && ring.every(([x, h, z]) =>
      Math.abs(h - a[1] + (nx * (x - a[0]) + nz * (z - a[2])) / ny) <= .001), 'Zlom uvnitř desky ' + record);
    const fan = [face(b, c, d), face(b, d, e), face(b, e, a)];
    for (const project of [t => t, t => t.map(p => p.map(Math.fround))]) {
      const ref = asPolygon(project(ring).map(([x, , z]) => [x, z]));
      check(skin(original).map(project), ref);
      check(skin(fan).map(project), ref);
    }
    faces.splice(start, 3, ...fan);
  }
  assert.equal(sha(faces), '39b342993954ecf0b6e38efcb938481c16353e1a61154ed7dfc2c53b2ada10bc');
  const result = { ...object, faces };
  const decode = o => {
    const [tile] = encodeTiles([o]);
    return decodeIprTile(Uint8Array.from(tile.bytes).buffer, -1, 0).get(o.slot);
  };
  assert.deepEqual(skin(decode(object)).flatMap((t, i) => cross(t)[1] >= 0 ? [i] : []), [7, 17]);
  const decoded = decode(result);
  assert.equal(sha(decoded), 'cc87f2ea312a96e1578785c66a8ef891737fe0fb319ab99e0e53d105798285c9');
  for (const project of [t => t, t => t.map(p => p.map(Math.fround))]) {
    check(skin(faces).map(project), coverage(skin(object.faces).map(project)).shape);
    check(skin(decoded).map(project));
  }
  return objects.map(o => o === object ? result : o);
}
