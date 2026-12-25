import { PACK_MAGIC, PACK_VERSION, unpackIprFile } from '../../src/data/iprPack.mjs';
import { expandIprBlock } from '../../src/data/iprCompactBlock.mjs';
import { packAppendBody } from './append-pack.mjs';
import { compactIprBlock } from './compact-block.mjs';

// IPRZ (D190, src/data/iprPack.mjs): přenosový obal hotového souboru IPR. Bloky IPR3 v1
// a IPRC v1 uvnitř souboru (základy, místní části, pokračování) se uloží v proudech IPRA v2,
// ostatní bajty doslova. Soubor bez takového bloku zůstává beze změny. Otisky v katalogu,
// piny i důkazy se počítají z rozbalených bajtů; výsledek se proto hned rozbalí a porovná.
const IPR3 = 0x49505233, IPRC = 0x49505243;

function v1Length(b, o) {
  if (o + 12 > b.length || b.readUInt32BE(o) !== IPR3 || b.readUInt16LE(o + 4) !== 1) return 0;
  const n = b.readUInt16LE(o + 10);
  if (!n || n > 128) return 0;
  let p = o + 12, last = 0;
  for (let i = 0; i < n; i++) {
    if (p + 6 > b.length) return 0;
    const slot = b.readUInt16LE(p), nv = b.readUInt16LE(p + 2), nt = b.readUInt16LE(p + 4);
    if (slot <= last || nv < 3 || !nt) return 0;
    last = slot;
    p += 6 + nv * 6 + nt * 7;
    if (p > b.length) return 0;
  }
  return p - o;
}

// Blok IPRC v1 jen tehdy, když se rozbalí na IPR3 v1 a zpět na tytéž bajty.
function compactBlock(b, o) {
  if (o + 12 > b.length || b.readUInt32BE(o) !== IPRC || b.readUInt16LE(o + 4) !== 1) return null;
  const n = b.readUInt16LE(o + 10), tableEnd = o + 12 + n * 6;
  if (!n || n > 128 || tableEnd > b.length) return null;
  let coords = 0, faces = 0;
  for (let p = o + 12; p < tableEnd; p += 6) {
    coords += b.readUInt16LE(p + 2) * 3;
    faces += b.readUInt16LE(p + 4);
  }
  const length = tableEnd - o + coords * 2 + faces * 4;
  if (o + length > b.length) return null;
  const block = b.subarray(o, o + length);
  try {
    const v1 = Buffer.from(expandIprBlock(new DataView(block.buffer, block.byteOffset, length)).buffer);
    return compactIprBlock(v1).equals(block) && v1Length(v1, 0) === v1.length ? { length, v1 } : null;
  } catch {
    return null;
  }
}

export function packIprFile(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  let at = 0, count = 0;
  const varint = value => {
    for (; value >= 128; value = Math.floor(value / 128)) out.push((value % 128) | 128);
    out.push(value);
  };
  const zig = n => (n < 0 ? -2 * n - 1 : 2 * n);
  const flush = end => {
    if (end > at) {
      out.push(0);
      varint(end - at);
      for (let i = at; i < end; i++) out.push(b[i]);
      count++;
    }
  };
  const block = (kind, o, length, v1) => {
    flush(o);
    const body = packAppendBody(new Uint8Array(v1.buffer, v1.byteOffset, v1.length));
    out.push(kind);
    varint(zig(v1.readInt16LE(6)));
    varint(zig(v1.readInt16LE(8)));
    varint(v1.readUInt16LE(10));
    varint(body.length);
    for (const byte of body) out.push(byte);
    count++;
    at = o + length;
  };
  let blocks = 0;
  for (let o = 0; o + 12 <= b.length; o++) {
    if (b[o] !== 0x49) continue;
    const length = v1Length(b, o);
    if (length) {
      block(1, o, length, b.subarray(o, o + length));
      blocks++;
      o += length - 1;
      continue;
    }
    const compact = compactBlock(b, o);
    if (compact) {
      block(2, o, compact.length, compact.v1);
      blocks++;
      o += compact.length - 1;
    }
  }
  if (!blocks) return b;
  flush(b.length);
  if (count > 0xffff) throw new Error('Příliš mnoho úseků IPRZ.');
  const head = Buffer.alloc(12);
  head.writeUInt32BE(PACK_MAGIC);
  head.writeUInt16LE(PACK_VERSION, 4);
  head.writeUInt16LE(count, 6);
  head.writeUInt32LE(b.length, 8);
  const packed = Buffer.concat([head, Buffer.from(out)]);
  const restored = Buffer.from(unpackIprFile(Uint8Array.from(packed).buffer));
  if (!restored.equals(b)) throw new Error('Neshoda rekonstrukce IPRZ.');
  return packed;
}
