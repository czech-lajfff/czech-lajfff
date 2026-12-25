// Stromy v zahradách (#1404, docs/ZAHRADY.md): public/data/garden-trees/g_{tx}_{tz}.bin. Kodek sdílený pipeline a hrou.
// Hlavička (8 B): 'PLGT', verze u16, počet stromů u16; potom zlib se sloupci x, z (u16, dm od rohu dlaždice), výška (u8, 0,2 m)
// a průměr koruny (u8, dm). Stromy jsou seřazené od nejvyššího, takže omezený počet vezme ty nejvýraznější.
import { deflateSync, inflateAsync } from './terrainZlib.mjs';

const MAGIC = 0x54474c50, VERSION = 1, HEADER = 8, BYTES = 6;
export const gardenTreeFile = (tx, tz) => `g_${tx}_${tz}.bin`;

/** `list`: [x, z, výška, průměr koruny] v metrech, x a z od rohu dlaždice */
export function encodeGardenTrees(list) {
  const n = list.length, raw = new Uint8Array(n * BYTES), dv = new DataView(raw.buffer);
  if (n > 0xffff) throw new Error('Příliš mnoho stromů v dlaždici.');
  list.forEach(([x, z, h, crown], i) => {
    dv.setUint16(2 * i, Math.round(x * 10), true); dv.setUint16(2 * (n + i), Math.round(z * 10), true);
    raw[4 * n + i] = Math.min(255, Math.round(h * 5)); raw[5 * n + i] = Math.min(255, Math.round(crown * 10));
  });
  const z = deflateSync(raw), file = new Uint8Array(HEADER + z.length), head = new DataView(file.buffer);
  head.setUint32(0, MAGIC, true); head.setUint16(4, VERSION, true); head.setUint16(6, n, true);
  file.set(z, HEADER);
  return file;
}

/** Vrátí stromy v herních metrech po [x, z, výška, průměr koruny]. */
export async function decodeGardenTrees(buf, tx, tz, size = 500) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), head = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < HEADER || head.getUint32(0, true) !== MAGIC || head.getUint16(4, true) !== VERSION) throw new Error('Neplatný soubor stromů.');
  const n = head.getUint16(6, true), raw = await inflateAsync(u8.subarray(HEADER));
  if (raw.length !== n * BYTES) throw new Error('Soubor stromů je neúplný.');
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    out[i * 4] = tx * size + dv.getUint16(2 * i, true) / 10; out[i * 4 + 1] = tz * size + dv.getUint16(2 * (n + i), true) / 10;
    out[i * 4 + 2] = raw[4 * n + i] / 5; out[i * 4 + 3] = raw[5 * n + i] / 10;
  }
  return out;
}
