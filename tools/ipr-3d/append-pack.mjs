import { expandAppendBody } from '../../src/data/iprAppend.mjs';

// IPRA v2 (D189): přebalí nové sloty IPR3 v1 do proudů podle expandAppendBody.
// Bezeztrátově: výsledek se ihned rozbalí a musí dát tytéž bajty IPR3 v1.
export function packAppendBody(v1) {
  const bytes = Buffer.from(v1.buffer, v1.byteOffset, v1.byteLength);
  if (bytes.length < 12 || bytes.readUInt32BE(0) !== 0x49505233 || bytes.readUInt16LE(4) !== 1) {
    throw new Error('IPRA v2 očekává IPR3 v1.');
  }
  const tx = bytes.readInt16LE(6), tz = bytes.readInt16LE(8), count = bytes.readUInt16LE(10);
  const table = [], axes = [[], [], []], kinds = [], indices = [];
  const varint = (out, value) => {
    for (; value >= 128; value = Math.floor(value / 128)) out.push((value % 128) | 128);
    out.push(value);
  };
  const zig = n => (n < 0 ? -2 * n - 1 : 2 * n);
  const first = [0, 0, 0];
  let p = 12, previousSlot = 0;
  for (let i = 0; i < count; i++) {
    const slot = bytes.readUInt16LE(p), nv = bytes.readUInt16LE(p + 2), nt = bytes.readUInt16LE(p + 4);
    p += 6;
    if (slot <= previousSlot) throw new Error('IPRA v2 vyžaduje vzestupné sloty.');
    varint(table, slot - previousSlot);
    varint(table, nv);
    varint(table, nt);
    previousSlot = slot;
    const point = first.slice();
    for (let j = 0; j < nv; j++, p += 6) {
      for (let a = 0; a < 3; a++) {
        const value = bytes.readInt16LE(p + 2 * a);
        varint(axes[a], zig(((value - point[a]) << 16) >> 16));
        point[a] = value;
      }
      if (!j) first.splice(0, 3, ...point);
    }
    let max = -1, previous = null;
    for (let j = 0; j < nt; j++, p += 7) {
      const face = [0, 1, 2].map(k => bytes.readUInt16LE(p + 2 * k));
      for (const vertex of face) {
        const reuse = previous ? previous.indexOf(vertex) : -1;
        varint(indices, reuse >= 0 ? reuse : 3 + zig(max + 1 - vertex));
        if (vertex > max) max = vertex;
      }
      previous = face;
      kinds.push(bytes[p + 6]);
    }
  }
  if (p !== bytes.length) throw new Error('Nadbytečná data pro IPRA v2.');
  const head = [];
  for (const stream of [table, ...axes, indices]) varint(head, stream.length);
  const packed = Buffer.from([...head, ...table, ...axes.flat(), ...kinds, ...indices]);
  const restored = expandAppendBody(new DataView(packed.buffer, packed.byteOffset, packed.length), tx, tz, count);
  if (!bytes.equals(Buffer.from(restored.buffer))) throw new Error('Neshoda rekonstrukce IPRA v2.');
  return packed;
}
