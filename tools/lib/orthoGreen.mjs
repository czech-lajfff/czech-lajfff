// Podíl zeleně na parcelách podle ortofota (#1404, docs/ZAHRADY.md). Snímek se čte jen offline, ven jde podíl a obrys zelené plochy.
// Dlaždice snímku: {x}_{y}.png, 500 × 500 m v S-JTSK (EPSG:5514), x a y = souřadnice levého dolního rohu / 500.
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

export const ORTHO_TILE = 500;
/** průměrný jas, pod kterým je bod ve stínu a nepočítá se */
export const SHADE = 60;
/** součet složek, nad kterým je bod světlý písek nebo beton, tak světlá tráva není */
const BRIGHT = 540;

/**
 * Zelený bod: tráva a koruny na slunci, zeleň v polostínu (stín je na snímku modrý, stíněný asfalt má modré víc než
 * zelené) a zaschlý trávník; suchá hlína a tráva jsou hnědé, ale tmavší než písek a štěrk. Meze jsou zvolené na 76 dvorech, ověřené na jiných (docs/ZAHRADY.md).
 */
export const isGreen = (r, g, b) => r + g + b < BRIGHT && ((g > r * 0.98 && g > b * 1.06) || (g > r * 1.1 && g >= b) || (g > r * 0.95 && g > b * 1.12)
  || (g > r * 0.89 && g > b * 1.115 && r + g + b < 460));

/** 8bitové PNG v RGB nebo RGBA */
export function readPng(buf) {
  let o = 8, w, h, n;
  const data = [];
  while (o < buf.length) {
    const l = buf.readUInt32BE(o), t = buf.toString('latin1', o + 4, o + 8), c = buf.subarray(o + 8, o + 8 + l);
    if (t === 'IHDR') { w = c.readUInt32BE(0); h = c.readUInt32BE(4); n = { 2: 3, 6: 4 }[c[9]]; if (c[8] !== 8 || !n || c[12]) throw new Error('Nepodporované PNG.'); }
    else if (t === 'IDAT') data.push(c);
    o += 12 + l;
  }
  const r = inflateSync(Buffer.concat(data)), s = w * n, q = new Uint8Array(s * h);
  for (let y = 0; y < h; y++) {
    const f = r[y * (s + 1)], at = y * s, from = y * (s + 1) + 1;
    for (let x = 0; x < s; x++) {
      const a = x >= n ? q[at + x - n] : 0, b = y ? q[at + x - s] : 0, c = y && x >= n ? q[at + x - s - n] : 0;
      let p = 0;
      if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const e = a + b - c, da = Math.abs(e - a), db = Math.abs(e - b), dc = Math.abs(e - c); p = da <= db && da <= dc ? a : db <= dc ? b : c; }
      q[at + x] = r[from + x] + p;
    }
  }
  return { w, h, n, q };
}

/** Projde body s × s px, jejichž střed leží v ploše (sudé × liché prstence). Obrys je v pixelech, y dolů. */
export function eachPixel(rings, s, fn) {
  let y0 = Infinity, y1 = -Infinity;
  for (const p of rings) for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
  for (let y = Math.max(0, Math.ceil(y0 - 0.5)); y < s && y + 0.5 < y1; y++) {
    const xs = [];
    for (const p of rings) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
      if ((p[i + 1] > y + 0.5) !== (p[j + 1] > y + 0.5)) xs.push(p[i] + (y + 0.5 - p[i + 1]) / (p[j + 1] - p[i + 1]) * (p[j] - p[i]));
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x < s && x + 0.5 < xs[k + 1]; x++) fn(y * s + x);
  }
}

/**
 * Změří parcely `list` ([{ rings }] v S-JTSK) mimo stavby `buildings` ([[prstenec, …], …]). Každé doplní
 * `open`, `lit` a `green` (počty bodů) a `cells`, seznam zelených bodů [x, y] celé mřížky. Vrací chybějící dlaždice a velikost bodu v m.
 */
export function measureGreen(list, buildings, dir) {
  const tiles = new Map(), put = (o, kind) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    const p = o.rings[0];
    for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); }
    for (let x = Math.floor(a / ORTHO_TILE); x * ORTHO_TILE < c; x++) for (let y = Math.floor(b / ORTHO_TILE); y * ORTHO_TILE < d; y++) {
      const k = `${x}_${y}`;
      if (!tiles.has(k)) tiles.set(k, { x, y, parcels: [], buildings: [] });
      tiles.get(k)[kind].push(o);
    }
  };
  for (const p of list) { p.open = p.lit = p.green = 0; p.cells = []; put(p, 'parcels'); }
  for (const rings of buildings) put({ rings }, 'buildings');
  const missing = [];
  let cell = 0;
  for (const [k, t] of tiles) {
    if (!t.parcels.length) continue;
    if (!existsSync(`${dir}/${k}.png`)) { missing.push(k); continue; }
    const { w: s, h, n, q } = readPng(readFileSync(`${dir}/${k}.png`)), m = s / ORTHO_TILE;
    if (h !== s || cell && cell !== ORTHO_TILE / s) throw new Error(`${k}: snímek má jiný rozměr`);
    cell = ORTHO_TILE / s;
    const px = (rings) => rings.map((r) => r.map((v, i) => (i % 2 ? (t.y + 1) * ORTHO_TILE - v : v - t.x * ORTHO_TILE) * m));
    const built = new Uint8Array(s * s);
    for (const b of t.buildings) eachPixel(px(b.rings), s, (i) => { built[i] = 1; });
    for (const p of t.parcels) eachPixel(px(p.rings), s, (i) => {
      if (built[i]) return;
      p.open++;
      const r = q[i * n], g = q[i * n + 1], b = q[i * n + 2];
      if ((r + g + b) / 3 < SHADE) return;
      p.lit++;
      if (isGreen(r, g, b)) { p.green++; p.cells.push(t.x * s + i % s, -(t.y + 1) * s + Math.floor(i / s)); }
    });
  }
  return { missing, cell };
}
