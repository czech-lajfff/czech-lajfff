// Ploty a zdi z OpenStreetMap (#1404, docs/ZAHRADY.md): public/data/fences/f_{tx}_{tz}.bin. Kodek sdílený pipeline a hrou.
// Hlavička (8 B): 'PLFN', verze u16, počet úseků u16; potom zlib se sloupci x0, z0, x1, z1 (i16, dm od rohu dlaždice),
// výška (u8, dm) a druh (u8).
import { deflateSync, inflateAsync } from './terrainZlib.mjs';

const MAGIC = 0x4e464c50, VERSION = 1, HEADER = 8, BYTES = 10;
/** druhy plotů; 255 = OSM druh neuvádí */
export const FENCE_KINDS = ['mesh', 'planks', 'metal', 'plinth', 'wall'];
export const FENCE_UNKNOWN = 255;
export const fenceFile = (tx, tz) => `f_${tx}_${tz}.bin`;

/** `list`: úseky [x0, z0, x1, z1, výška v m, druh] v herních metrech */
export function encodeFences(list, tx, tz, size = 500) {
  const n = list.length, raw = new Uint8Array(n * BYTES), dv = new DataView(raw.buffer);
  if (n > 0xffff) throw new Error('Příliš mnoho plotů v dlaždici.');
  list.forEach((f, i) => {
    for (let k = 0; k < 4; k++) dv.setInt16((k * n + i) * 2, Math.round((f[k] - (k % 2 ? tz : tx) * size) * 10), true);
    raw[8 * n + i] = Math.min(255, Math.round(f[4] * 10)); raw[9 * n + i] = f[5];
  });
  const z = deflateSync(raw), file = new Uint8Array(HEADER + z.length), head = new DataView(file.buffer);
  head.setUint32(0, MAGIC, true); head.setUint16(4, VERSION, true); head.setUint16(6, n, true);
  file.set(z, HEADER);
  return file;
}

/** Vrátí ploty v herních metrech po [x0, z0, x1, z1, výška, druh]. */
export async function decodeFences(buf, tx, tz, size = 500) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), head = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < HEADER || head.getUint32(0, true) !== MAGIC || head.getUint16(4, true) !== VERSION) throw new Error('Neplatný soubor plotů.');
  const n = head.getUint16(6, true), raw = await inflateAsync(u8.subarray(HEADER));
  if (raw.length !== n * BYTES) throw new Error('Soubor plotů je neúplný.');
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), out = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) out[i * 6 + k] = (k % 2 ? tz : tx) * size + dv.getInt16((k * n + i) * 2, true) / 10;
    out[i * 6 + 4] = raw[8 * n + i] / 10; out[i * 6 + 5] = raw[9 * n + i];
  }
  return out;
}
