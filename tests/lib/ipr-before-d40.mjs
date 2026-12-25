import { publishedIpr } from './ipr-published.mjs';
import { beforeD87 } from './ipr-before-d87.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { expandIprBlock } from '../../src/data/iprCompactBlock.mjs';
import { compactIprBlock } from '../../tools/ipr-3d/compact-block.mjs';

// Z vydané dlaždice odstranit jediný přesah D40 bez změny pořadí
// vrcholů IPR3 nebo serializace přesných střech za původním blokem.
export function beforeD40(bytes) {
  bytes = publishedIpr(bytes);
  const x = bytes.readInt16LE(6);
  if (x === -1 && bytes.readUInt16LE(26) === 2) bytes = beforeD55(bytes);
  const local = new DataView(bytes.buffer, bytes.byteOffset + 32, bytes.readUInt32LE(28));
  const raw = Buffer.from(expandIprBlock(local).buffer);
  const count = x === 0 ? 125 : 67;
  assert.equal(raw.readUInt16LE(10), count + 1);
  let at = 12;
  for (let i = 0; i < count; i++) {
    at += 6 + 6 * raw.readUInt16LE(at + 2) + 7 * raw.readUInt16LE(at + 4);
  }
  assert.equal(raw.readUInt16LE(at), x === 0 ? 639 : 197);
  raw.writeUInt16LE(count, 10);
  const base = compactIprBlock(raw.subarray(0, at));
  const old = Buffer.concat([bytes.subarray(0, 16), base, bytes.subarray(16 + bytes.readUInt32LE(12))]);
  old.writeUInt32LE(base.length, 12);
  assert.equal(createHash('sha256').update(old).digest('hex'), x === 0
    ? '7b430aa21e92b298bda908de4360de25feb81b0bfb7a073b77263f671265cfc2'
    : '58506605db23bc73de1c54e95e129fe22ecdca75770ddda8b7bb09a1b0c99ada');
  return old;
}

// Z Josefova odebrat jen jižní díl se slotem 198. Přesný konec IPRP
// i pokračování 197 ve směru k Týnu musí zůstat po bajtech.
export function beforeD55(bytes) {
  bytes = publishedIpr(bytes);
  bytes = beforeD61(bytes);
  assert.equal(bytes.readUInt16LE(26), 2);
  const local = new DataView(bytes.buffer, bytes.byteOffset + 32, bytes.readUInt32LE(28));
  const raw = Buffer.from(expandIprBlock(local).buffer);
  assert.equal(raw.readUInt16LE(10), 69);
  let at = 12;
  for (let i = 0; i < 68; i++) {
    assert.equal(raw.readUInt16LE(at), i === 67 ? 197 : 128 + i);
    at += 6 + 6 * raw.readUInt16LE(at + 2) + 7 * raw.readUInt16LE(at + 4);
  }
  assert.equal(raw.readUInt16LE(at), 198);
  const old = raw.subarray(0, at);
  old.writeUInt16LE(68, 10);
  assert.equal(createHash('sha256').update(old).digest('hex'),
    'd697069f309067c0936b533804e6762c4f1b8671f86294178f5d86671b0babc8');
  const block = compactIprBlock(old);
  const east = 32 + local.byteLength;
  const south = east + 10 + bytes.readUInt32LE(east + 6);
  assert.equal(bytes.readUInt16LE(south), 198);
  const result = Buffer.concat([bytes.subarray(0, 32), block, bytes.subarray(east, south),
    bytes.subarray(16 + bytes.readUInt32LE(12))]);
  result.writeUInt32LE(16 + block.length + south - east, 12);
  result.writeUInt16LE(1, 26);
  result.writeUInt32LE(block.length, 28);
  assert.equal(createHash('sha256').update(result).digest('hex'),
    '8ea351a388cc223e86ffcdff31def919b40a1dc66d46d5de276a52586f253e31');
  return result;
}

// Před D61 měly tabulky přesných vrcholů pořadí prvního použití.
// Pro rekonstrukci záměrně nečteme permutace z převodníku.
export function beforeD61(bytes) {
  bytes = publishedIpr(bytes);
  bytes = beforeD87(bytes);
  if (bytes.readUInt16LE(4) === 4) bytes = beforeD85(bytes);
  assert.equal(bytes.readUInt16LE(10), 3);
  const old = Buffer.from(bytes);
  old.writeUInt16LE(2, 10);
  let at = 16 + bytes.readUInt32LE(12);
  for (const slot of [195, 196]) {
    assert.equal(bytes.readUInt16LE(at), slot);
    const count = bytes.readUInt16LE(at + 2), faces = bytes.readUInt16LE(at + 4);
    const start = at + 6, order = new Map();
    at = start + 10 * count;
    for (let i = 0; i < faces; i++, at += 7) {
      for (let j = at; j < at + 6; j += 2) {
        const v = bytes.readUInt16LE(j);
        assert(v < count);
        if (!order.has(v)) {
          bytes.copy(old, start + order.size * 10, start + v * 10, start + v * 10 + 10);
          order.set(v, order.size);
        }
        old.writeUInt16LE(order.get(v), j);
      }
    }
    assert.equal(order.size, count);
  }
  assert.equal(bytes.readUInt16LE(at), 199);
  const prior = old.subarray(0, at);
  assert.equal(createHash('sha256').update(prior).digest('hex'),
    'f4a28bf68589f620206931db41b512f9eb424b3e9c4c8209aa0ecb581733264d');
  return prior;
}

// Nezávislá inverze sloupců v4. Při obnově D61 zachováme pořadí
// vrcholů v souboru, tedy i číslování jiné než při prvním použití.
export function beforeD85(bytes) {
  bytes = publishedIpr(bytes);
  bytes = beforeD87(bytes);
  assert.equal(bytes.readUInt16LE(4), 4);
  const start = 16 + bytes.readUInt32LE(12);
  const header = Buffer.from(bytes.subarray(0, start));
  header.writeUInt16LE(3, 4);
  header.writeUInt16LE(3, 10);
  const out = [header];
  let xz = start + 24, y = xz + 344 * 8, kind = y + 344 * 2, index = kind + 422;
  for (let i = 0; i < 3; i++) {
    const at = start + 6 * i;
    const nv = bytes.readUInt16LE(at + 2), nt = bytes.readUInt16LE(at + 4);
    const faces = Buffer.alloc(nt * 7);
    out.push(bytes.subarray(at, at + 6));
    for (let j = 0; j < nv; j++) {
      out.push(bytes.subarray(xz, xz + 4), bytes.subarray(y, y + 2), bytes.subarray(xz + 4, xz + 8));
      xz += 8;
      y += 2;
    }
    for (let j = 0; j < nt; j++) {
      for (let k = 0; k < 3; k++) faces.writeUInt16LE(bytes[index++], 7 * j + 2 * k);
      faces[7 * j + 6] = bytes[kind++];
    }
    out.push(faces);
  }
  const old = Buffer.concat(out);
  assert.equal(createHash('sha256').update(old).digest('hex'),
    '985ef9b9c09b1efc144d856c83263a261dd1095e5656e3ad9765229086757055');
  return old;
}
