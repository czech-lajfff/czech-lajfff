// Kodek budov okolí Prahy (public/data/region/buildings.bin): zjednodušené obrysy z OSM (ODbL) jako natočené
// kvádry se sedlovou, nebo plochou střechou. Sdílí pipeline (tools/build-region.mjs) i hra (regionBuildingsWorker).
//
// Formát (little endian):
//   hlavička: magic 'PLRB' u32, verze u16, velikost dlaždice u16 (m), počátek mřížky x0 i32, z0 i32 (m),
//             ntx u16, ntz u16, počet dlaždic u32
//   adresář:  pro každou dlaždici tx u16, tz u16, počet budov u32 (budovy jdou v pořadí dlaždic)
//   sloupce (kvůli kompresi gzip/brotli): x u16[N], z u16[N] (dm od rohu dlaždice), délka u8[N], šířka u8[N]
//             (nelineárně, viz encodeSize), úhel u8[N] (0..π, krok π/256), výška u8[N] (0,5 m), styl u8[N]
// Styl: bit 0 = sedlová střecha, bity 1–2 = třída (0 dům/drobná stavba, 1 bytový dům, 2 průmysl a obchod,
// 3 veřejná a zemědělská stavba).
export const RB_MAGIC = 0x42524c50; // 'PLRB'
export const RB_VERSION = 1;

/** délka v m → u8: do 32 m po 0,25 m, dál po 3 m (max. ~413 m) */
export function encodeSize(v) {
  if (v < 32) return Math.max(1, Math.min(127, Math.round(v * 4)));
  return Math.min(255, 128 + Math.round((v - 32) / 3));
}
export function decodeSize(c) { return c < 128 ? c / 4 : 32 + (c - 128) * 3; }

/**
 * data: { tile, x0, z0, ntx, ntz, tiles: [{ tx, tz, b: [{ x, z, l, w, a, h, s }] }] } (x, z lokální m, a v rad)
 * → bajty. Dlaždice i budovy v nich se ukládají v daném pořadí.
 */
export function encodeRegionBuildings(data) {
  const tiles = data.tiles.filter((t) => t.b.length);
  const N = tiles.reduce((s, t) => s + t.b.length, 0);
  const size = 24 + tiles.length * 8 + N * 9;
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, RB_MAGIC, true); o += 4;
  dv.setUint16(o, RB_VERSION, true); o += 2;
  dv.setUint16(o, data.tile, true); o += 2;
  dv.setInt32(o, Math.round(data.x0), true); o += 4;
  dv.setInt32(o, Math.round(data.z0), true); o += 4;
  dv.setUint16(o, data.ntx, true); o += 2;
  dv.setUint16(o, data.ntz, true); o += 2;
  dv.setUint32(o, tiles.length, true); o += 4;
  for (const t of tiles) { dv.setUint16(o, t.tx, true); dv.setUint16(o + 2, t.tz, true); dv.setUint32(o + 4, t.b.length, true); o += 8; }
  const u8 = new Uint8Array(buf);
  const xs = new DataView(buf, o, N * 2), zs = new DataView(buf, o + N * 2, N * 2);
  const base = o + N * 4;
  let i = 0;
  for (const t of tiles) {
    const ox = Math.round(data.x0) + t.tx * data.tile, oz = Math.round(data.z0) + t.tz * data.tile;
    for (const b of t.b) {
      xs.setUint16(i * 2, Math.max(0, Math.min(65535, Math.round((b.x - ox) * 10))), true);
      zs.setUint16(i * 2, Math.max(0, Math.min(65535, Math.round((b.z - oz) * 10))), true);
      let a = b.a % Math.PI; if (a < 0) a += Math.PI;
      u8[base + i] = encodeSize(b.l);
      u8[base + N + i] = encodeSize(b.w);
      u8[base + 2 * N + i] = Math.round((a / Math.PI) * 256) & 255;
      u8[base + 3 * N + i] = Math.max(1, Math.min(255, Math.round(b.h * 2)));
      u8[base + 4 * N + i] = b.s & 255;
      i++;
    }
  }
  return u8;
}

/** bajty → { tile, x0, z0, ntx, ntz, tiles: [{ tx, tz, start, count }], x, z (Float32Array, lokální m), l, w, a, h (Float32Array), s (Uint8Array) } */
export function decodeRegionBuildings(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let o = 0;
  if (dv.getUint32(o, true) !== RB_MAGIC) throw new Error('buildings.bin: špatný magic');
  o += 4;
  const ver = dv.getUint16(o, true); o += 2;
  if (ver !== RB_VERSION) throw new Error('buildings.bin: nepodporovaná verze ' + ver);
  const tile = dv.getUint16(o, true); o += 2;
  const x0 = dv.getInt32(o, true); o += 4;
  const z0 = dv.getInt32(o, true); o += 4;
  const ntx = dv.getUint16(o, true); o += 2;
  const ntz = dv.getUint16(o, true); o += 2;
  const nt = dv.getUint32(o, true); o += 4;
  const tiles = [];
  let N = 0;
  for (let k = 0; k < nt; k++) {
    const t = { tx: dv.getUint16(o, true), tz: dv.getUint16(o + 2, true), start: N, count: dv.getUint32(o + 4, true) };
    N += t.count; o += 8;
    tiles.push(t);
  }
  const x = new Float32Array(N), z = new Float32Array(N), l = new Float32Array(N), w = new Float32Array(N), a = new Float32Array(N), h = new Float32Array(N);
  const s = new Uint8Array(N);
  const base = o + N * 4;
  for (const t of tiles) {
    const ox = x0 + t.tx * tile, oz = z0 + t.tz * tile;
    for (let i = t.start; i < t.start + t.count; i++) {
      x[i] = ox + dv.getUint16(o + i * 2, true) / 10;
      z[i] = oz + dv.getUint16(o + N * 2 + i * 2, true) / 10;
      l[i] = decodeSize(u8[base + i]);
      w[i] = decodeSize(u8[base + N + i]);
      a[i] = (u8[base + 2 * N + i] / 256) * Math.PI;
      h[i] = u8[base + 3 * N + i] / 2;
      s[i] = u8[base + 4 * N + i];
    }
  }
  return { tile, x0, z0, ntx, ntz, tiles, x, z, l, w, a, h, s };
}
