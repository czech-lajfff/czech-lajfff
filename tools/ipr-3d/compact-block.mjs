import { IPR3_MAGIC, IPR3_MAX_OBJECTS, IPR3_VERSION } from '../../src/data/ipr3dCodec.mjs';
import { expandIprBlock, IPRC_MAGIC, IPRC_MAX_BYTES } from '../../src/data/iprCompactBlock.mjs';

// Vstup z writeTile, před připojením sousedů. Neměníme pořadí ani
// číslování: i po změně převodníku vyžadujeme shodu každého bajtu.
export function compactIprBlock(bytes) {
  if (bytes.length < 12 || bytes.length > IPRC_MAX_BYTES || bytes.readUInt32BE() !== IPR3_MAGIC ||
      bytes.readUInt16LE(4) !== IPR3_VERSION) throw new Error('IPRC očekává místní IPR3 v1.');
  const count = bytes.readUInt16LE(10);
  if (!count || count > IPR3_MAX_OBJECTS) throw new Error('Neplatný počet objektů pro IPRC.');
  const header = [...bytes.subarray(0, 12)], low = [], high = [], kinds = [], indices = [];
  let p = 12;
  for (let i = 0; i < count; i++) {
    if (p + 6 > bytes.length) throw new Error('Neúplná síť pro IPRC.');
    const nv = bytes.readUInt16LE(p + 2), nt = bytes.readUInt16LE(p + 4);
    header.push(...bytes.subarray(p, p + 6));
    p += 6;
    if (nv > 256 || p + nv * 6 + nt * 7 > bytes.length) throw new Error('Neplatná síť pro IPRC.');
    for (let j = 0; j < nv * 3; j++, p += 2) {
      const base = j < 3 ? 0 : bytes.readInt16LE(p - 6);
      const delta = ((bytes.readInt16LE(p) - base) << 16) >> 16;
      const code = (delta << 1) ^ (delta >> 15);
      low.push(code & 255);
      high.push(code >>> 8);
    }
    for (let j = 0; j < nt; j++, p += 7) {
      for (let k = 0; k < 3; k++) {
        const vertex = bytes.readUInt16LE(p + 2 * k);
        if (vertex >= nv) throw new Error('Cizí index pro IPRC.');
        indices.push(vertex);
      }
      kinds.push(bytes[p + 6]);
    }
  }
  const block = Buffer.from([...header, ...low, ...high, ...kinds, ...indices]);
  block.writeUInt32BE(IPRC_MAGIC);
  const restored = expandIprBlock(new DataView(block.buffer, block.byteOffset, block.length));
  if (!bytes.equals(Buffer.from(restored.buffer))) throw new Error('Neshoda rekonstrukce IPRC.');
  return block;
}
