// List 57-1 © IPR Praha, CC BY 4.0. Vazby © přispěvatelé OpenStreetMap, ODbL 1.0.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ByteWriter, tileFile } from '../../src/data/worldCodec.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { cuts, cutProfile, CUT_VERSION } from '../../src/data/iprPreciseCut.mjs';
import { clipTriangle, cross } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const original = new Map([
  [4344, '9e2e84ad8858a60282b3dd691e8a2851b8413e38a982b343d79a28a159d59529'],
  [201, 'dc5bb615e2f77fb649c7bcf20025b69eb7cd42027a9bacbada86f56318317e1b'],
]);

// Stejný závazný výsledek pro původní PolygonZ i zpětné zabalení.
// Nelze podstrčit pozměněnou střechu s nově spočítaným vstupním otiskem.
const published = new Map([
  [4344, '7976893079e00d3f9f44b9b7c7e9a0cca394d560f0e5f80cccd3b1912eafedaa'],
  [201, 'a7ae80582c989fc70b1feed9e029437e211f14831b48a5bda1ccfc1c71d2c19c'],
]);

// Ověřit i oba skutečně oříznuté díly. Mez 0,02 se posuzuje na celé
// nosné desce, ořez nevyrobí další samostatné desky pro fitIprRoof.
function verify(faces, segments) {
  const edges = cutProfile(faces, true);
  assert.equal(edges.length, segments);
  assert.deepEqual(edges, cutProfile(faces, false).reverse().map(([a, b]) => [b, a]));
  const skin = [], pieces = [];
  for (const { points, kind } of faces) {
    const n = cross(points);
    if (kind === 1) {
      assert(n[1] <= -.02 && cross(points.map(p => p.map(Math.fround)))[1] <= -.02);
      skin.push(points);
    }
    const parts = [-1, 0].flatMap(z => clipTriangle(points, [-500, z * 500, 0, (z + 1) * 500]));
    let sum = 0;
    for (const t of parts) {
      const m = cross(t), f = cross(t.map(p => p.map(Math.fround)));
      for (const v of [m, f]) assert(n.reduce((a, x, i) => a + x * v[i], 0) > 0);
      sum += Math.hypot(...m);
      if (kind === 1) pieces.push(t);
    }
    assert(Math.abs(sum - Math.hypot(...n)) < 1e-8);
  }
  const whole = coverage(skin);
  const split = coverage(pieces, whole.shape);
  assert(whole.overlap < 1e-8 && split.overlap + split.gap + split.outside < 1e-8);
}

// Pouze Josefov. Původní sloupce v4 přečíslujeme podle prvního
// použití. Vratná permutace D61 se při obnově znovu provede v appendPrecise.
function compactPositions(bytes, start) {
  const delta = new ByteWriter(), refs = [], heights = [], ids = [];
  const count = 344, faces = 422;
  const xz = start + 24, y = xz + count * 8, kinds = y + count * 2;
  let base = 0, cursor = kinds + faces;
  for (let h = start; h < xz; h += 6) {
    const n = bytes.readUInt16LE(h + 2), length = 3 * bytes.readUInt16LE(h + 4);
    const order = new Map(), table = new Map();
    let x = 0, z = 0;
    for (const i of bytes.subarray(cursor, cursor + length)) {
      if (!order.has(i)) {
        const j = base + i;
        order.set(i, order.size);
        heights.push(bytes[y + j * 2], bytes[y + j * 2 + 1]);
        const a = bytes.readInt32LE(xz + j * 8), b = bytes.readInt32LE(xz + j * 8 + 4);
        const key = a + ',' + b;
        refs.push(table.get(key) ?? 255);
        if (!table.has(key)) {
          table.set(key, table.size);
          for (const d of [a - x, b - z]) delta.u32((d << 1) ^ (d >> 31));
          x = a;
          z = b;
        }
      }
      ids.push(order.get(i));
    }
    assert.equal(order.size, n);
    cursor += length;
    base += n;
  }
  assert.equal(cursor, bytes.length);
  return Buffer.concat([bytes.subarray(0, xz), delta.finish(), Buffer.from(refs), Buffer.from(heights),
    bytes.subarray(kinds, kinds + faces), Buffer.from(ids)]);
}

export function appendCuts(files, objects, borders) {
  for (const { slot, vertices, faces, segments, tz, base } of cuts) {
    const obj = objects.find(o => o.slot === slot);
    if (!obj) continue;
    const proof = borders.get(slot);
    const owner = tileFile(-1, tz), other = -1 - tz;
    assert(proof?.owner === owner && proof.neighbour === tileFile(-1, other) &&
      !proof.neighbours && proof.ipr === obj.id && proof.input === sha(JSON.stringify(obj.faces)), 'Neověřený přesah IPRP.');
    const tile = files.find(f => f.file === owner);
    assert(tile && sha(tile.bytes) === original.get(slot), 'Změněný základ přesahu IPRP.');
    verify(obj.faces, segments);
    const table = new Map(), flags = [], here = [], away = [];
    const w = new ByteWriter();
    for (const { kind, points } of obj.faces) {
      let mask = kind << 3;
      points.forEach(([x, y, z], i) => {
        const a = Math.round(x * 1e5), b = Math.round(z * 1e5), h = Math.round(y * 1000);
        assert(a < 0 && a > -50000000 && b && Math.abs(b) < 50000000 && h > 0 && h <= 32767);
        const key = [a, b, h].join();
        if (!table.has(key)) {
          table.set(key, table.size);
          w.i32(a); w.i32(b); w.i16(h);
        }
        const extra = Math.floor(b / 50000000) !== tz;
        if (extra) mask |= 1 << i;
        (extra ? away : here).push(table.get(key));
      });
      flags.push(mask);
    }
    assert(table.size === vertices && flags.length === faces);
    const header = new ByteWriter();
    header.u16(slot); header.i16(-1); header.i16(other);
    header.bytes([vertices, faces, segments, here.length]);
    const old = tile.bytes;
    const prefix = tz === -1 ? compactPositions(old, 16 + base) : old;
    tile.bytes = Buffer.concat([prefix, header.finish(), w.finish(), Buffer.from([...flags, ...here, ...away])]);
    tile.bytes.writeUInt16LE(CUT_VERSION, 4);
    const decoded = decodeIprTile(Uint8Array.from(tile.bytes).buffer, -1, tz);
    verify(decoded.get(slot), segments);
    assert.equal(sha(tile.bytes), published.get(slot), 'Změněná data přesného řezu IPRP.');
    for (const [s, input] of decodeIprTile(Uint8Array.from(old).buffer, -1, tz)) assert.deepEqual(decoded.get(s), input);
    tile.slots = [...decoded.keys()];
    tile.vertices += vertices;
    tile.triangles += faces;
  }
  return files;
}
