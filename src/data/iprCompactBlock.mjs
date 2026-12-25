// IPRC v1 je místní IPR3 bez příloh nebo místní část IPRB. Hlavička jako IPR3, pak všechny
// trojice u16 (slot, nv, nt), dolní a horní bajty rozdílů XYZ, druhy
// ploch a nakonec trojice indexů u8. Délky proudů určuje výhradně tabulka.
export const IPRC_MAGIC = 0x49505243;
export const IPRC_MAX_BYTES = 64 * 1024;

// Rozsah původní dávky určuje i to, které vrcholy převodník přečísluje.
// Samostatný soubor je povolen jen zde. Rytířská vyžaduje celý obal IPRB.
export function standaloneIprRange(tx, tz) {
  if (tx === -1 && tz === -1) return { first: 128, added: 193 }; // Josefov
  if (tx === -1 && tz === 1) return { first: 256, added: 378 }; // Národní
  if (tx === 0 && tz === -1) return { first: 512, added: 629 }; // Týn
}

// Bez dalšího rozbalování: výsledkem je vždy jediný IPR3 v1 pro decodeV1.
export function expandIprBlock(data) {
  if (data.byteLength < 12 || data.getUint32(0) !== IPRC_MAGIC || data.getUint16(4, true) !== 1) {
    throw new Error('Neplatná hlavička IPRC.');
  }
  const count = data.getUint16(10, true);
  const tableEnd = 12 + count * 6;
  if (!count || count > 128 || tableEnd > data.byteLength) throw new Error('Neplatná tabulka IPRC.');
  let previous = 0, coords = 0, faces = 0;
  for (let p = 12; p < tableEnd; p += 6) {
    const slot = data.getUint16(p, true), nv = data.getUint16(p + 2, true), nt = data.getUint16(p + 4, true);
    if (slot <= previous || nv < 3 || nv > 256 || !nt) throw new Error('Neplatný objekt IPRC.');
    previous = slot;
    coords += nv * 3;
    faces += nt;
  }
  const size = tableEnd + coords * 2 + faces * 7;
  if (size > IPRC_MAX_BYTES || data.byteLength !== tableEnd + coords * 2 + faces * 4) {
    throw new Error('Neplatná délka IPRC.');
  }

  const out = new DataView(new ArrayBuffer(size));
  out.setUint32(0, 0x49505233); // IPR3
  for (let i = 4; i < 12; i++) out.setUint8(i, data.getUint8(i));
  let dst = 12, low = tableEnd, high = low + coords, kind = high + coords, index = kind + faces;
  for (let p = 12; p < tableEnd; p += 6) {
    const nv = data.getUint16(p + 2, true), nt = data.getUint16(p + 4, true);
    for (let j = 0; j < 6; j++) out.setUint8(dst++, data.getUint8(p + j));
    // ZigZag nad i16. Součet modulo 2^16 obnoví i přechod mezi krajními výškami.
    const points = new Set();
    for (let j = 0; j < nv * 3; j++, dst += 2) {
      const code = data.getUint8(low++) | (data.getUint8(high++) << 8);
      const delta = (code >>> 1) ^ -(code & 1);
      const base = j < 3 ? 0 : out.getInt16(dst - 6, true);
      out.setInt16(dst, base + delta, true);
      if (j % 3 === 2) {
        // Přesný 48bitový klíč ze šesti právě zapsaných bajtů.
        const key = out.getUint32(dst - 4) * 65536 + out.getUint16(dst);
        if (points.has(key)) throw new Error('Duplicitní vrchol IPRC.');
        points.add(key);
      }
    }
    const triangles = new Set();
    for (let j = 0; j < nt; j++, dst += 7) {
      const a = data.getUint8(index++), b = data.getUint8(index++), c = data.getUint8(index++);
      const type = data.getUint8(kind++);
      if (a >= nv || b >= nv || c >= nv || a === b || b === c || a === c || (type !== 1 && type !== 2)) {
        throw new Error('Neplatný trojúhelník IPRC.');
      }
      // Stejně jako packFaces nerozlišujeme při hledání duplicit orientaci.
      const key = type + ':' + [a, b, c].sort((x, y) => x - y).join(',');
      if (triangles.has(key)) throw new Error('Duplicitní plocha IPRC.');
      triangles.add(key);
      out.setUint16(dst, a, true);
      out.setUint16(dst + 2, b, true);
      out.setUint16(dst + 4, c, true);
      out.setUint8(dst + 6, type);
    }
  }
  return out;
}
