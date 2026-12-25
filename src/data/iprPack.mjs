import { expandAppendBody } from './iprAppend.mjs';

// IPRZ (D190): přenosový obal souboru IPR. Rozbalí se na přesně ty bajty,
// které chrání otisk v katalogu (délka a SHA-256), piny IPRA i důkazy IPRP.
// Čtečka nejdřív rozbalí, pak ověří otisk a teprve potom dekóduje.
// Hlavička: magic, verze u16, počet úseků u16, délka rozbaleného souboru u32.
// Úseky (varint, ZigZag pro tx a tz) jdou za sebou až do konce souboru:
//   0 délka, bajty: doslova;
//   1 tx, tz, počet, délka, tělo: blok IPR3 v1 v proudech IPRA v2 (expandAppendBody);
//   2 tx, tz, počet, délka, tělo: totéž, pak zpět do IPRC v1 (iprCompactBlock.mjs).
export const PACK_MAGIC = 0x4950525a;
export const PACK_VERSION = 1;

export function isPackedIpr(bytes) {
  return bytes.byteLength >= 4 && new DataView(bytes).getUint32(0) === PACK_MAGIC;
}

export function unpackIprFile(bytes) {
  if (!isPackedIpr(bytes)) return bytes;
  const data = new DataView(bytes);
  const fail = () => { throw new Error('Neplatný obal IPRZ.'); };
  if (data.byteLength < 12 || data.getUint16(4, true) !== PACK_VERSION) fail();
  const count = data.getUint16(6, true), size = data.getUint32(8, true);
  const out = new Uint8Array(size);
  let at = 12, written = 0;
  const varint = () => {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      if (at >= data.byteLength) fail();
      const byte = data.getUint8(at++);
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value > 0xffffffff ? fail() : value;
    }
    return fail();
  };
  const zag = code => (code % 2 ? -(code + 1) / 2 : code / 2);
  const put = block => {
    if (written + block.byteLength > size) fail();
    out.set(new Uint8Array(block.buffer, block.byteOffset, block.byteLength), written);
    written += block.byteLength;
  };
  for (let i = 0; i < count; i++) {
    if (at >= data.byteLength) fail();
    const kind = data.getUint8(at++);
    if (kind === 0) {
      const length = varint();
      if (at + length > data.byteLength) fail();
      put(new DataView(bytes, at, length));
      at += length;
    } else if (kind === 1 || kind === 2) {
      const tx = zag(varint()), tz = zag(varint()), objects = varint(), length = varint();
      if (tx < -0x8000 || tx > 0x7fff || tz < -0x8000 || tz > 0x7fff || at + length > data.byteLength) fail();
      const v1 = expandAppendBody(new DataView(bytes, at, length), tx, tz, objects);
      put(kind === 1 ? v1 : compactV1(v1));
      at += length;
    } else fail();
  }
  if (at !== data.byteLength || written !== size) fail();
  return out.buffer;
}

// Stejné pořadí proudů jako tools/ipr-3d/compact-block.mjs: tabulka, dolní a horní
// bajty ZigZag rozdílů i16, druhy, indexy u8. expandIprBlock je přesná inverze.
function compactV1(v1) {
  const count = v1.getUint16(10, true);
  const table = [], low = [], high = [], kinds = [], indices = [];
  let p = 12;
  for (let i = 0; i < count; i++) {
    const nv = v1.getUint16(p + 2, true), nt = v1.getUint16(p + 4, true);
    for (let j = 0; j < 6; j++) table.push(v1.getUint8(p + j));
    p += 6;
    if (nv > 256) throw new Error('Neplatný obal IPRZ.');
    for (let j = 0; j < nv * 3; j++, p += 2) {
      const base = j < 3 ? 0 : v1.getInt16(p - 6, true);
      const delta = ((v1.getInt16(p, true) - base) << 16) >> 16;
      const code = ((delta << 1) ^ (delta >> 15)) & 0xffff;
      low.push(code & 255);
      high.push(code >>> 8);
    }
    for (let j = 0; j < nt; j++, p += 7) {
      for (let k = 0; k < 3; k++) indices.push(v1.getUint16(p + 2 * k, true));
      kinds.push(v1.getUint8(p + 6));
    }
  }
  const out = new Uint8Array(12 + table.length + low.length * 2 + kinds.length + indices.length);
  for (let i = 4; i < 12; i++) out[i] = v1.getUint8(i);
  new DataView(out.buffer).setUint32(0, 0x49505243);
  out.set(table, 12);
  out.set(low, 12 + table.length);
  out.set(high, 12 + table.length + low.length);
  out.set(kinds, 12 + table.length + low.length * 2);
  out.set(indices, 12 + table.length + low.length * 2 + kinds.length);
  return new DataView(out.buffer);
}
