import { readPublishedIpr } from '../lib/ipr-published.mjs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { APPEND_PACKED_VERSION, APPEND_VERSION, appendedLayers, expandAppendBody } from '../../src/data/iprAppend.mjs';
import { packAppendBody } from '../../tools/ipr-3d/append-pack.mjs';

// D189: tělo vrstvy IPRA v2 je jen jiný zápis týchž bajtů IPR3 v1.
const file = (tx, tz) => Uint8Array.from(readPublishedIpr(`public/data/ipr-3d/t_${tx}_${tz}.bin`));
const split = bytes => {
  const view = new DataView(bytes.buffer), end = 16 + view.getUint32(12, true);
  return { view, end, body: bytes.subarray(end) };
};
const expand = (body, tx, tz, count) => Buffer.from(
  expandAppendBody(new DataView(body.buffer, body.byteOffset, body.byteLength), tx, tz, count).buffer);
const decoded = (bytes, tx, tz) => JSON.stringify([...decodeIprTile(bytes.buffer, tx, tz)]);

it('vydané vrstvy IPRA jsou v2 a jejich přebalení je jednoznačné', () => {
  for (const { tx, tz, slots } of appendedLayers) {
    const bytes = file(tx, tz), { view, body } = split(bytes);
    expect(view.getUint16(4, true)).toBe(APPEND_PACKED_VERSION);
    const v1 = expand(body, tx, tz, slots.length);
    expect(v1.readUInt16LE(10)).toBe(slots.length);
    expect(Buffer.from(packAppendBody(v1)).equals(Buffer.from(body))).toBe(true);
  }
});

it('IPRA v1 se stejnými sloty se dekóduje stejně jako v2', () => {
  for (const { tx, tz, slots } of appendedLayers) {
    const bytes = file(tx, tz), { end, body } = split(bytes);
    const v1 = expand(body, tx, tz, slots.length), old = new Uint8Array(end + v1.length);
    old.set(bytes.subarray(0, end));
    old.set(v1, end);
    new DataView(old.buffer).setUint16(4, APPEND_VERSION, true);
    expect(decoded(old, tx, tz)).toBe(decoded(bytes, tx, tz));
  }
});

it('IPRA v2 odmítne zkrácení, přebytek a cizí indexy', () => {
  const { tx, tz, slots } = appendedLayers.find(l => l.slots.length > 1);
  const bytes = file(tx, tz), { end, body } = split(bytes), count = slots.length;
  const v1 = expand(body, tx, tz, count);
  expect(() => expand(body.subarray(0, body.length - 1), tx, tz, count)).toThrow('Neplatné tělo IPRA v2.');
  expect(() => expand(Uint8Array.from([...body, 0]), tx, tz, count)).toThrow('Neplatné tělo IPRA v2.');
  expect(() => expand(body, tx, tz, count + 1)).toThrow('Neplatné tělo IPRA v2.');
  // Celý soubor: změněný počet slotů v hlavičce, zkrácené tělo.
  const short = bytes.slice(0, end + 4);
  expect(() => decodeIprTile(short.buffer, tx, tz)).toThrow('Neúplná vrstva IPRA.');
  // Index za posledním vrcholem: první trojúhelník odkazuje na vrchol nv.
  const nv = v1.readUInt16LE(14), table = 12 + count * 6;
  const broken = Buffer.from(v1);
  broken.writeUInt16LE(nv, table + nv * 6);
  expect(() => packAppendBody(broken)).toThrow();
  // Opakované použití bez předchozího trojúhelníku (kód 0 na začátku indexů).
  const packed = Buffer.from(body), lengths = [];
  let at = 0;
  for (let i = 0; i < 5; i++) { let v = 0, s = 0, b; do { b = packed[at++]; v += (b & 127) << s; s += 7; } while (b & 128); lengths.push(v); }
  const index = packed.length - lengths[4];
  packed[index] = 0;
  expect(() => expand(packed, tx, tz, count)).toThrow('Neplatné tělo IPRA v2.');
});

it('přebalení IPR3 v1 zachová každý bajt i u syntetické sítě', () => {
  const objects = [
    { slot: 7, v: [[0, 120, 5000], [10, -32768, 5000], [5000, 32767, 0], [4999, 0, 1]], t: [[0, 1, 2, 1], [2, 1, 3, 2], [3, 0, 2, 1]] },
    { slot: 300, v: [[1, 2, 3], [3, 2, 1], [0, 0, 0]], t: [[2, 1, 0, 2]] },
  ];
  const parts = [], head = Buffer.alloc(12);
  head.writeUInt32BE(0x49505233);
  head.writeUInt16LE(1, 4);
  head.writeInt16LE(-3, 6);
  head.writeInt16LE(2, 8);
  head.writeUInt16LE(objects.length, 10);
  for (const { slot, v, t } of objects) {
    const b = Buffer.alloc(6 + v.length * 6 + t.length * 7);
    b.writeUInt16LE(slot);
    b.writeUInt16LE(v.length, 2);
    b.writeUInt16LE(t.length, 4);
    v.flat().forEach((n, i) => b.writeInt16LE(n, 6 + 2 * i));
    t.forEach((f, i) => { const o = 6 + v.length * 6 + 7 * i; f.slice(0, 3).forEach((n, k) => b.writeUInt16LE(n, o + 2 * k)); b[o + 6] = f[3]; });
    parts.push(b);
  }
  const v1 = Buffer.concat([head, ...parts]), packed = packAppendBody(v1);
  expect(expand(packed, -3, 2, objects.length).equals(v1)).toBe(true);
  const descending = Buffer.from(v1);
  descending.writeUInt16LE(400, 12);
  expect(() => packAppendBody(descending)).toThrow('vzestupné sloty');
});
