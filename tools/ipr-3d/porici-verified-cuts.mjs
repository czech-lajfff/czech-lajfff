// Pouze offline po borderRoofs. List 56-1, datový podklad © IPR Praha
// (CC BY 4.0), vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { triangulateFace } from './geometry.mjs';
import { encodeTiles } from './tiles.mjs';
import { plateBatch } from './verified-roof-cuts.mjs';

const slot = 2192, owner = 't_2_-1.bin', neighbour = 't_1_-1.bin', ipr = 76440;
const sha = data => createHash('sha256').update(data).digest('hex');
const input = '4c26b19cbb02ad474cb0c1bc388b0a8086afe0010a77885b75b7c659b1f8e71e';
const output = 'e37ad655e8e07d3e85a58871a42f41c0465d663a242f31f6e9f74192b530491b';

// Deska 53576 je vodorovná. V uzlu C ji protne sklon desky 6416:
// oba konce stupně se setkají právě v C, na opačných stranách je
// jednou výše a jednou níže. Kontrola i na mřížce skutečného kodeku.
function joint({ faces, left, right, a, b, c, grid }) {
  if (left.t !== faces[9].points || right.t !== faces[11].points) return false;
  const meets = y => [left.a, left.b, right.a, right.b].every(p => y(p) === y(c)) &&
    y(b) > y(c) && y(a) < y(c);
  return meets(p => p[1]) && meets(p => grid(p)[1]);
}

const proof = { cuts: [{ pair: [4, 6], joint }] };
const { cut, checkCover } = plateBatch({});

// Běžný verifyRoofCut očekává jeden IPR3 bez přesahu. Zde ověřit před
// i po řezu celý IPRB včetně pokračování a všech hran v x = 1000.
function packed(object, hash, expected) {
  const borders = new Map([[slot, { owner, neighbour, ipr, input: hash }]]);
  const tiles = encodeTiles([object], { borders });
  assert.deepEqual(tiles.map(t => t.file), [owner]);
  const [{ bytes, tx, tz }] = tiles;
  assert.equal(sha(bytes), expected, 'Jiný IPRB Poříčí');
  return decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(slot);
}

export function poriciVerifiedCuts(objects, borders) {
  assert.deepEqual(borders.get(slot), { owner, neighbour, ipr, input }, 'Jiný přesah Poříčí');
  const matches = objects.filter(o => o.slot === slot || o.id === ipr);
  const [object] = matches;
  assert(matches.length === 1 && object.slot === slot && object.id === ipr &&
    object.sheet === '56-1' && !object.invalid.length, 'Neúplný zdroj Poříčí');
  const { faces } = object;
  assert.equal(sha(JSON.stringify(faces)), input, 'Jiný vstup Poříčí');

  // Jediný prstenec PolygonZ 6416 (od 1) v pořadí SHP po iprToLocal.
  const ring = [...faces[4].points, ...faces[5].points.slice(1), faces[3].points[1]];
  assert.equal(sha(JSON.stringify(ring)), '77352f082fcbd2f21fecd1b1e8e57b1048b8f2825a0c42a7ab9c9fe84d56ea65');
  assert.deepEqual(triangulateFace([ring]), faces.slice(3, 7).map(f => f.points));
  const result = { ...object, faces: cut(faces, proof) };
  checkCover(faces, result.faces, false, proof);
  const before = packed(object, input, 'fe740c633f53d1c72acd7cb718dabe8b255df6e80cc05ab8527e9777e6210b55');
  const after = packed(result, output, '9fdf0c687a6494e41ee26116141b9c610e92472154677a89be1a75dfe3c0e9ca');
  checkCover(before, after, true, proof);
  const vertices = list => new Set(list.flatMap(f => f.points.map(p => p.join(','))));
  assert.deepEqual(vertices(after), vertices(before));

  // Původní důkaz v borders zůstává beze změny. Teprve pro zápis
  // předat připnutý otisk celé nové triangulace, nikoli odvozenou výjimku.
  const verified = new Map(borders);
  verified.set(slot, { owner, neighbour, ipr, input: output });
  return { objects: objects.map(o => o === object ? result : o), borders: verified };
}
