// Malé bezešvé vzorky v metrech. Zdroj zůstává mezi malováními ve workeru,
// CanvasPattern s transformací podle výřezu se vytvoří nejvýš jednou na druh a výřez.
import { mulberry32 } from '../core/util';
import { STROSS_GRID, STROSS_GRID_BOUNDS, strossGridTransform } from './strossPaving';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const PX = 2, M = 48;
const sources = new Map<string, OffscreenCanvas>();

function source(kind: string, base: string): OffscreenCanvas {
  const tile = new OffscreenCanvas(M * PX, M * PX), c = tile.getContext('2d', { willReadFrequently: true })!;
  const rnd = mulberry32(211), box = (x: number, y: number, w: number, h: number, col: string) => {
    c.fillStyle = col; c.fillRect(x, y, w, h);
  };
  c.scale(PX, PX);
  box(0, 0, M, M, base);
  if (kind === 'allotments') {
    // Mezi skupinami úzkých záhonů zůstávají trávníky a cestičky, ne další budovy.
    const crops = ['#7a8e55', '#937b59', '#72884a', '#a28c67', '#849953'];
    for (let y = 0; y < M; y += 12) for (let x = 0; x < M; x += 16) {
      box(x + 1, y + 1, 13, 9.5, '#ab976f');
      const vertical = rnd() > 0.45;
      for (let i = 0; i < 4; i++) box(x + 1.5 + (vertical ? 3.2 * i : 0), y + 1.5 + (vertical ? 0 : 2.3 * i),
        vertical ? 2.6 : 12, vertical ? 8.5 : 1.8, crops[Math.floor(rnd() * crops.length)]);
    }
  } else if (kind === 'industrial') {
    // Betonové desky, asfaltový pruh a spáry; hlavní komunikace je překreslí.
    box(0, 0, M, 9, '#777879');
    for (let y = 9; y < M; y += 6.5) for (let x = 0; x < M; x += 8) {
      box(x + 0.25, y + 0.22, 7.75, 6.28, rnd() < 0.55 ? '#999792' : '#9d9a95');
    }
  } else if (kind === 'parking') {
    // Schematické řady stání po 2,5 m, mezi nimi průjezd; nejsou to pozice aut.
    for (let y = 0; y < M; y += 16) for (let x = 0; x < M; x += 2.4) {
      box(x, y + 3, 0.24, 4.7, '#c2bfb0'); box(x, y + 8.3, 0.24, 4.7, '#c2bfb0');
    }
  } else if (kind === 'square-paving') {
    // Large-format granite pavers, staggered by half a slab. Low-contrast joints fade in mipmaps.
    c.strokeStyle = 'rgba(35, 34, 32, 0.16)'; c.lineWidth = 0.014;
    for (let row = 0, y = 0; y <= M; row++, y += 0.6) {
      c.beginPath(); c.moveTo(0, y); c.lineTo(M, y); c.stroke();
      const offset = (row & 1) ? 0.6 : 0;
      c.beginPath();
      for (let x = offset; x <= M; x += 1.2) { c.moveTo(x, y); c.lineTo(x, Math.min(M, y + 0.6)); }
      c.stroke();
    }
  } else if (kind === 'brownfield' || kind === 'construction') {
    const fallow = kind === 'brownfield';
    for (let i = 0; i < 62; i++) {
      const x = rnd() * M, y = rnd() * M, a = 1 + rnd() * 4, b = 0.6 + rnd() * 2, rot = rnd() * Math.PI;
      c.fillStyle = rnd() < (fallow ? 0.48 : 0.10) ? '#85915e' : rnd() < 0.5 ? '#a59b85' : '#a99070';
      for (const dx of [-M, 0, M]) for (const dy of [-M, 0, M]) {
        c.beginPath(); c.ellipse(x + dx, y + dy, a, b, rot, 0, 2 * Math.PI); c.fill();
      }
    }
  } else {
    // Jednotlivé kameny: podélné štěrkové lože i rozptýlený štěrk mezi kolejemi.
    for (let i = 0; i < 1600; i++) box(rnd() * M, rnd() * M, 0.5 + rnd() * 0.6, 0.45,
      rnd() < 0.5 ? '#8a8378' : '#716c65');
  }
  sources.set(kind, tile);
  return tile;
}

export function groundPattern(g: Ctx, kind: string, base: string, minX: number, minZ: number, sx: number, sz: number) {
  if (typeof OffscreenCanvas === 'undefined' || typeof DOMMatrix === 'undefined') return base;
  const pat = g.createPattern(sources.get(kind) ?? source(kind, base), 'repeat');
  pat?.setTransform(new DOMMatrix().translate(-minX * sx, -minZ * sz).scale(sx / PX, sz / PX));
  return pat ?? base;
}

/** Pásky se kreslí v metrech do už oříznutého plátna; hrany vyhladí Canvas a mipmapy terénu. */
export function paintStrossGrid(g: Ctx, minX: number, minZ: number, sx: number, sz: number): void {
  const { step, band } = STROSS_GRID;
  const { minU, maxU, minV, maxV } = STROSS_GRID_BOUNDS;
  // V přehledu má celý pás méně než pixel. Místo podvzorkování necháme průměrný tón.
  const detailed = Math.min(sx, sz) >= 1.5;
  g.transform(...strossGridTransform(minX, minZ, sx, sz));
  // Neutrální šedá se ani po vyhlazení nezamění za teplé kódy povrchů uSquare/uPath.
  g.fillStyle = detailed ? '#cdcdce' : '#bfbfc0';
  const pad = 1; // obdélníky bezpečně přesahují antialiasovanou hranu masky
  const w = maxU - minU + 2 * pad, h = maxV - minV + 2 * pad;
  g.fillRect(minU - pad, minV - pad, w, h);
  if (!detailed) return;

  // Dvojpásek slučujeme podle celkové šířky tmavých kamenů, ne včetně světlé mezery.
  g.fillStyle = '#909091';
  g.beginPath();
  for (let u = Math.floor(minU / step) * step; u <= maxU + band / 2; u += step) g.rect(u - band / 2, minV - pad, band, h);
  for (let v = Math.floor(minV / step) * step; v <= maxV + band / 2; v += step) g.rect(minU - pad, v - band / 2, w, band);
  g.fill();
}
