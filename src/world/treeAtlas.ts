// Textura listí a větví kreslená při startu (bez souborů): 2 × 2 pole v kanálech R = odstín, G = krytí.
// Pole: 0 chomáč listí, 1 holá větev s větvičkami (pata dole), 2 patro větví jehličnanu, 3 souvislé listí a kůra.
import { mulberry32 } from '../core/util';
import { branchSnowShade } from './treeSnow';

export const ATLAS_CELL = 128;
/** mez krytí, pod kterou se bod nekreslí */
export const ATLAS_CUT = 0.45;

type Put = (x: number, y: number, a: number, shade: number) => void;

/** úsečka s vyhlazeným okrajem (souřadnice a tloušťka v bodech) */
function stroke(put: Put, x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, shade: number, branchDepth = 0): void {
  const m = Math.max(w0, w1) + 1, dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
  const len = Math.sqrt(l2), rise = dy / len;
  for (let y = Math.floor(Math.min(y0, y1) - m); y <= Math.max(y0, y1) + m; y++) for (let x = Math.floor(Math.min(x0, x1) - m); x <= Math.max(x0, x1) + m; x++) {
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2)), d = Math.hypot(x - x0 - dx * t, y - y0 - dy * t);
    const radius = w0 + (w1 - w0) * t, a = Math.min(1, radius + 0.5 - d);
    if (a <= 0) continue;
    if (branchDepth < 2) put(x, y, a, shade);
    else {
      const up = ((y - y0) * Math.abs(dx) - (x - x0) * dy * Math.sign(dx)) / len;
      put(x, y, a, branchSnowShade(shade, branchDepth, rise, up, radius, t));
    }
  }
}
function leaf(put: Put, cx: number, cy: number, rx: number, ry: number, ang: number, shade: number): void {
  const c = Math.cos(ang), s = Math.sin(ang), r = Math.ceil(Math.max(rx, ry)) + 1;
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    const u = ((x - cx) * c + (y - cy) * s) / rx, v = (-(x - cx) * s + (y - cy) * c) / ry, a = (1 - Math.hypot(u, v)) * Math.min(rx, ry) + 0.5;
    // celý list jedním odstínem: podle něj shader vybírá květy a listy, které už spadly
    if (a > 0) put(x, y, Math.min(1, a), shade);
  }
}

/** [odstín, krytí] po bodech, řádek 0 dole */
export function drawAtlas(cell = ATLAS_CELL): Uint8Array {
  const N = cell * 2, shade = new Float32Array(N * N).fill(0.5), alpha = new Float32Array(N * N), k = cell / 128;
  const into = (ox: number, oy: number): Put => (x, y, a, s) => {
    if (x < 1 || y < 1 || x >= cell - 1 || y >= cell - 1) return;
    const i = (oy + y) * N + ox + x;
    shade[i] = shade[i] * (1 - a) + s * a;
    alpha[i] = Math.max(alpha[i], a);
  };
  const rnd = mulberry32(2081), C = cell / 2;
  // 0: chomáč listí: hustý střed, na okraji jednotlivé listy a mezery
  let put = into(0, 0);
  for (let i = 0; i < 600; i++) {
    const a = rnd() * Math.PI * 2, r = Math.pow(rnd(), 0.62) * 0.93, x = C + Math.cos(a) * r * (C - 6 * k), y = C + Math.sin(a) * r * (C - 6 * k);
    // shluky: třetina listů na okraji chybí
    if (r > 0.55 && Math.sin(a * 5 + 1.3) * Math.cos(a * 3 - 0.4) + (rnd() - 0.5) > 1.15 - r) continue;
    leaf(put, x, y, (3.4 + rnd() * 2.2) * k, (2 + rnd() * 1.2) * k, rnd() * Math.PI, 0.34 + 0.22 * (y / cell) + rnd() * 0.36);
  }
  // 1: holá větev: hlavní osa a tři úrovně větviček pod ostrým úhlem
  put = into(cell, 0);
  const branch = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
    const steps = depth > 1 ? 4 : 2;
    for (let i = 0; i < steps; i++) {
      const nx = x + Math.cos(ang) * (len / steps), ny = y + Math.sin(ang) * (len / steps), nw = w * 0.82;
      stroke(put, x, y, nx, ny, w, nw, 0.4 + rnd() * 0.2, depth === 3 && i === 0 ? 0 : depth);
      x = nx; y = ny; w = nw;
      ang += (rnd() - 0.5) * 0.28;
      if (depth) for (const side of [-1, 1]) if (rnd() < 0.86) branch(x, y, ang + side * (0.42 + rnd() * 0.45), len * (0.42 + rnd() * 0.2) * (1 - (i / steps) * 0.35), Math.max(0.42 * k, w * 0.55), depth - 1);
    }
  };
  branch(C, 2, Math.PI / 2, cell * 0.66, 2.3 * k, 3);
  // 2: patro jehličnanu: větve z osy do stran a dolů, svěšené větvičky s jehlicemi, roztřepený spodní okraj
  put = into(0, cell);
  for (let i = 0; i < 34; i++) {
    // zadní větve tmavší a kratší, přední světlejší
    const f = i / 33, side = i % 2 ? 1 : -1, reach = C * (0.35 + 0.6 * rnd()) * (0.8 + 0.2 * f), y0 = cell * (0.93 - 0.45 * rnd()), drop = cell * (0.16 + 0.2 * rnd()) * (reach / C + 0.35);
    const x0 = C + side * rnd() * C * 0.12, n = 9, base = 0.26 + 0.3 * f;
    for (let j = 0; j < n; j++) {
      const u = j / n, v = (j + 1) / n, at = (t: number): [number, number] => [x0 + side * reach * t, y0 - drop * t * (0.55 + 0.45 * t)];
      const [ax, ay] = at(u), [bx, by] = at(v);
      stroke(put, ax, ay, bx, by, 2.6 * k, 2 * k, base);
      for (let q = 0; q < 2; q++) {
        const l = cell * (0.05 + 0.1 * rnd()) * (1.1 - 0.6 * v), sx = bx + (rnd() - 0.5) * 5 * k;
        stroke(put, sx, by, sx + side * l * 0.35, by - l, 1.9 * k, 0.7 * k, base + 0.06 + rnd() * 0.22);
      }
    }
  }
  // 3: souvislé listí (živé ploty, kůra kmenů), bez mezer
  for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) { const i = (cell + y) * N + cell + x; shade[i] = 0.4; alpha[i] = 1; }
  put = (x, y, a, s) => { const i = (cell + ((y + cell) % cell)) * N + cell + ((x + cell) % cell); shade[i] = shade[i] * (1 - a) + s * a; };
  for (let i = 0; i < 700; i++) leaf(put, rnd() * cell, rnd() * cell, (3 + rnd() * 2) * k, (1.8 + rnd() * 1.2) * k, rnd() * Math.PI, 0.28 + rnd() * 0.5);
  const out = new Uint8Array(N * N * 2);
  for (let i = 0; i < N * N; i++) { out[i * 2] = Math.round(Math.min(1, shade[i]) * 255); out[i * 2 + 1] = Math.round(alpha[i] * 255); }
  return out;
}

const coverage = (d: Uint8Array, n: number, ox: number, oy: number, c: number, scale: number): number => {
  let k = 0;
  for (let y = 0; y < c; y++) for (let x = 0; x < c; x++) if (d[((oy + y) * n + ox + x) * 2 + 1] * scale > ATLAS_CUT * 255) k++;
  return k / (c * c);
};

/**
 * Zmenšeniny textury, které drží podíl kreslených bodů každého pole: obyčejný průměr by větve z dálky smazal a listí
 * prořídl. Každá úroveň průměruje krytí a pak ho vynásobí tak, aby nad mezí zůstal stejný podíl bodů jako v plné velikosti.
 */
export function atlasMips(base: Uint8Array, size = ATLAS_CELL * 2): { data: Uint8Array; width: number; height: number }[] {
  const levels = [{ data: base, width: size, height: size }];
  const want = [0, 1, 2, 3].map((q) => coverage(base, size, (q & 1) * (size / 2), (q >> 1) * (size / 2), size / 2, 1));
  let src = new Float32Array(size * size * 2);
  for (let i = 0; i < src.length; i++) src[i] = base[i];
  for (let n = size / 2; n >= 1; n /= 2) {
    const dst = new Float32Array(n * n * 2), m = n * 2;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let a = 0, s = 0, w = 0;
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const o = ((y * 2 + j) * m + x * 2 + i) * 2; a += src[o + 1]; s += src[o] * (src[o + 1] + 1); w += src[o + 1] + 1; }
      dst[(y * n + x) * 2] = s / w; dst[(y * n + x) * 2 + 1] = a / 4;
    }
    const out = new Uint8Array(n * n * 2);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(dst[i]);
    const c = n / 2;
    if (c >= 2) for (let q = 0; q < 4; q++) {
      let lo = 0.25, hi = 8;
      for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if (coverage(out, n, (q & 1) * c, (q >> 1) * c, c, mid) > want[q]) hi = mid; else lo = mid; }
      for (let y = 0; y < c; y++) for (let x = 0; x < c; x++) { const o = (((q >> 1) * c + y) * n + (q & 1) * c + x) * 2 + 1; out[o] = Math.min(255, Math.round(out[o] * hi)); }
    }
    levels.push({ data: out, width: n, height: n });
    src = dst;
  }
  return levels;
}
