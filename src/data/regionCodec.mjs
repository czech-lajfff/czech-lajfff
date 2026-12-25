// Kodek linií okolí Prahy (public/data/region/lines.bin): hlavní silnice, železnice a řeky z OSM (ODbL).
// Formát: magic 'PLRL' (u32 LE), verze u16, počet u32; pro každou linii: druh u8, počet bodů u16,
// první bod i32 x, i32 z (metry), dál delty i16 dx, dz (metry). Sdílí pipeline (tools/build-region.mjs) i hra.
export const LINES_MAGIC = 0x4c524c50; // 'PLRL'
export const LINES_VERSION = 1;
/** druhy linií (index = kód v souboru) */
export const LINE_KINDS = ['motorway', 'trunk', 'primary', 'secondary', 'link', 'rail', 'river'];

/** lines: [{ k: druh, p: [x0, z0, x1, z1, ...] }] → bajty (souřadnice se zaokrouhlí na metry) */
export function encodeLines(lines) {
  // delty i16: dlouhé úseky se rozdělí mezilehlými body
  const prepared = [];
  for (const l of lines) {
    const k = LINE_KINDS.indexOf(l.k);
    if (k < 0) throw new Error('neznámý druh linie ' + l.k);
    const pts = [];
    for (let i = 0; i < l.p.length; i += 2) {
      const x = Math.round(l.p[i]), z = Math.round(l.p[i + 1]);
      if (pts.length) {
        const px = pts[pts.length - 2], pz = pts[pts.length - 1];
        const n = Math.ceil(Math.max(Math.abs(x - px), Math.abs(z - pz)) / 30000);
        for (let s = 1; s < n; s++) pts.push(Math.round(px + ((x - px) * s) / n), Math.round(pz + ((z - pz) * s) / n));
        if (x === px && z === pz) continue;
      }
      pts.push(x, z);
    }
    if (pts.length < 4) continue;
    for (let off = 0; off < pts.length - 2; off += 65534 * 2) prepared.push({ k, pts: pts.slice(off, off + 65535 * 2) });
  }
  let size = 10;
  for (const l of prepared) size += 3 + 8 + (l.pts.length / 2 - 1) * 4;
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, LINES_MAGIC, true); o += 4;
  dv.setUint16(o, LINES_VERSION, true); o += 2;
  dv.setUint32(o, prepared.length, true); o += 4;
  for (const l of prepared) {
    const n = l.pts.length / 2;
    dv.setUint8(o, l.k); o += 1;
    dv.setUint16(o, n, true); o += 2;
    dv.setInt32(o, l.pts[0], true); o += 4;
    dv.setInt32(o, l.pts[1], true); o += 4;
    for (let i = 1; i < n; i++) {
      dv.setInt16(o, l.pts[i * 2] - l.pts[i * 2 - 2], true); o += 2;
      dv.setInt16(o, l.pts[i * 2 + 1] - l.pts[i * 2 - 1], true); o += 2;
    }
  }
  return new Uint8Array(buf);
}

/** bajty → [{ k, p: Float32Array }] */
export function decodeLines(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let o = 0;
  if (dv.getUint32(o, true) !== LINES_MAGIC) throw new Error('lines.bin: špatný magic');
  o += 4;
  const ver = dv.getUint16(o, true); o += 2;
  if (ver !== LINES_VERSION) throw new Error('lines.bin: nepodporovaná verze ' + ver);
  const count = dv.getUint32(o, true); o += 4;
  const out = [];
  for (let c = 0; c < count; c++) {
    const k = LINE_KINDS[dv.getUint8(o)]; o += 1;
    const n = dv.getUint16(o, true); o += 2;
    const p = new Float32Array(n * 2);
    let x = dv.getInt32(o, true); o += 4;
    let z = dv.getInt32(o, true); o += 4;
    p[0] = x; p[1] = z;
    for (let i = 1; i < n; i++) {
      x += dv.getInt16(o, true); o += 2;
      z += dv.getInt16(o, true); o += 2;
      p[i * 2] = x; p[i * 2 + 1] = z;
    }
    out.push({ k, p });
  }
  return out;
}
