// Jubilejní synagoga v Jeruzalémské v Ultra (Wilhelm Stiassny, 1906): pruhované věže, sdružená okna na tyrkysových sloupcích,
// podkovovitý výklenek s rozetou a hvězdným polem, zubaté koruny s vlysem, lucerny s cibulemi a trojdílná předsíň.
// Rozměry sdílí s běžným modelem (jubileeSynagogue.ts), členění a barvy jsou z fotografií.
import * as THREE from 'three';
import { ARCH, FRONT, outline } from '../../jubileeSynagogue';
import { GLASS, GOLD, IRON } from './gothic';
import { LAYER, at, ellipse, jambs, shift, type Mason, type P2, type Stone } from './mason';
import { leaf, star, turned, volute } from './ornament';
import { V, block, tr } from './palace';

const paint = (color: string, rough = 0.85): Stone => ({ color, layer: LAYER.stucco, rough, soot: 0.12 });
const CREAM = paint('#e3c797', 0.92), PINK = paint('#a9525c', 0.92), IVORY = paint('#efe0bd', 0.9), BLUE = paint('#2f5fae', 0.6), NIGHT = paint('#274c90', 0.65), TEAL = paint('#2a8270', 0.55), RED = paint('#98404b', 0.7), OLIVE = paint('#a29a7e', 0.9);
const EBONY = paint('#2b2529', 0.45), RUST = paint('#a4502f', 0.75), GRANITE: Stone = { color: '#a89c87', rough: 0.85, soot: 0.3 }, WOOD: Stone = { color: '#6d4028', layer: LAYER.wood, rough: 0.6, soot: 0.15 }, TILE: Stone = { color: '#84544c', layer: LAYER.slate, rough: 0.8, soot: 0.3 };
const GILT: Stone = { ...GOLD, color: '#c9983f', rough: 0.42 };
const FACE = 21.46, BACK = 19.21, LEDGE = 5.5, F = at(0, 0, FACE);
type M4 = THREE.Matrix4;
const turnZ = (f: M4, a: number): M4 => f.clone().multiply(new THREE.Matrix4().makeRotationZ(a));

/** otvor s podkovovým obloukem: svislé boky šířky w do výšky hs, oblouk se u paty rozšiřuje o úhel `s` */
function shoe(w: number, hs: number, s = 0.4, n = 14): P2[] {
  const r = w / 2 / Math.cos(s), cy = hs + r * Math.sin(s), p: P2[] = [[-w / 2, 0], [w / 2, 0], [w / 2, hs]];
  for (let i = 1; i < n; i++) { const a = -s + (Math.PI + 2 * s) * i / n; p.push([r * Math.cos(a), cy + r * Math.sin(a)]); }
  p.push([-w / 2, hs]); return p;
}
/** pruhované klenáky podél oblouku podkovy */
function voussoirs(m: Mason, f: M4, w: number, hs: number, d: number, n: number, z: number, a: Stone, b: Stone, s = 0.4): void {
  const r = w / 2 / Math.cos(s), g = tr(f, 0, hs + r * Math.sin(s)), t = (i: number) => -s + (Math.PI + 2 * s) * i / n, p = (q: number, c: number): P2 => [q * Math.cos(c), q * Math.sin(c)];
  for (let i = 0; i < n; i++) m.panel(g, [p(r, t(i)), p(r + d, t(i)), p(r + d, t(i + 0.5)), p(r + d, t(i + 1)), p(r, t(i + 1)), p(r, t(i + 0.5))], z, i % 2 ? b : a);
  const arc = (q: number): P2[] => Array.from({ length: 17 }, (_, i) => p(q, t(i * n / 16)));
  m.trim(g, arc(r), [[0, 0], [0, z + 0.03], [0.05, z + 0.03], [0.06, z]], CREAM); m.trim(g, arc(r + d), [[-0.02, z], [0, z + 0.06], [0.08, z + 0.06], [0.1, 0]], CREAM);
}
/** smetanové pruhy na růžové stěně, přerušené otvory */
function stripes(m: Mason, f: M4, x0: number, x1: number, y0: number, y1: number, holes: P2[][] = []): void {
  for (let y = 0.65; y < y1; y += 1.13) {
    const a = Math.max(y, y0), b = Math.min(y + 0.56, y1); if (b - a < 0.05) continue;
    let cuts = holes.flatMap((h): P2[] => { const ys = h.map((p) => p[1]); if (Math.min(...ys) > b || Math.max(...ys) < a) return []; const xs = h.map((p) => p[0]); return [[Math.min(...xs), Math.max(...xs)]]; });
    cuts = [...cuts].sort((p, q) => p[0] - q[0]); let x = x0;
    for (const [l, r] of [...cuts, [x1, x1] as P2]) { if (l - x > 0.03) m.panel(f, [[x, a], [l, a], [l, b], [x, b]], 0.015, CREAM); x = Math.max(x, r); }
  }
}
/** sloup: patka, dřík, zlacená hlavice s listy a krycí deska */
function column(m: Mason, f: M4, y0: number, y1: number, r: number, shaft: Stone, cap = r * 2.4, sides = 14): void {
  const p = V(0, 0, 0).applyMatrix4(f), c = y1 - cap;
  turned(m, p.x, p.z, p.y + y0, [[r * 1.5, 0], [r * 1.5, r * 0.5], [r * 1.25, r * 0.7], [r * 1.3, r], [r, r * 1.2]], shaft, sides); m.loft(p.x, p.z, [[r, p.y + y0 + r * 1.2], [r * 0.92, p.y + c]], sides, shaft, 0, true);
  m.loft(p.x, p.z, [[r * 1.02, p.y + c], [r * 1.2, p.y + c + cap * 0.06], [r * 0.95, p.y + c + cap * 0.14], [r * 1.05, p.y + c + cap * 0.5], [r * 1.5, p.y + c + cap * 0.82]], sides, GILT, 0, true); block(m, f, -r * 1.6, r * 1.6, y1 - cap * 0.2, y1, -r * 1.6, r * 1.6, GILT);
  m.fine(() => { for (let i = 0; i < 8; i++) leaf(m, f.clone().multiply(at(0, c + cap * (i % 2 ? 0.3 : 0.1), 0, i * Math.PI / 4)).multiply(at(0, 0, r * 0.98)), r * 0.9, cap * 0.56, r * 0.6, GILT); });
}
/** šesticípá hvězda ze dvou trojúhelníků z lišt */
function hexagram(m: Mason, f: M4, r: number, w: number, z0: number, z1: number, s: Stone): void {
  for (const turn of [0, Math.PI]) { const p = [0, 1, 2].map((i): P2 => { const a = turn + Math.PI / 2 + i * 2 * Math.PI / 3; return [r * Math.cos(a), r * Math.sin(a)]; }); m.trim(f, p, [[-w, z0], [-w, z1], [0, z1], [0, z0]], s, true); }
}
/** prolamovaná zlacená deska s hvězdou v rámu */
function starPanel(m: Mason, f: M4, w: number, h: number): void {
  const o: P2[] = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]; m.panel(f, o, 0.01, EBONY); m.trim(f, o, [[-0.05, 0], [-0.04, 0.05], [0.01, 0.05], [0.02, 0]], GILT, true); hexagram(m, tr(f, 0, h / 2), h * 0.4, 0.04, 0.01, 0.05, GILT);
  m.fine(() => { for (const e of [-1, 1]) if (w > h * 1.3) for (const v of [0.28, 0.72]) volute(m, tr(f, e * (w / 2 - h * 0.28), v * h, 0.01), h * 0.18, 0.04, GILT, 1.5, e * (v > 0.5 ? -1 : 1)); });
}
/** okenní skupina ve dvou patrech; vrátí otvory */
function windows(m: Mason, f: M4, n: number): P2[][] {
  const w = 0.86, step = 1.18, holes: P2[][] = [], W = n * step + 0.34, xs = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * step), posts = Array.from({ length: n + 1 }, (_, i) => (i - n / 2) * step);
  for (const x of xs) for (const [y, hs, low] of [[6.4, 1.75, 1], [10.25, 2.2, 0]]) {
    const g = tr(f, x, y), o = shoe(w, hs); holes.push(shift(o, x, y)); m.reveal(g, o, 0, -0.35, low ? PINK : CREAM); m.panel(g, o, -0.33, GLASS); voussoirs(m, g, w, hs, low ? 0.32 : 0.2, low ? 9 : 11, 0.05, low ? CREAM : IVORY, low ? PINK : CREAM);
    m.fine(() => { block(m, g, -w / 2, w / 2, hs - 0.06, hs + 0.03, -0.33, -0.24, WOOD); for (const e of [-1, 1]) block(m, g, e > 0 ? w / 2 - 0.06 : -w / 2, e > 0 ? w / 2 : -w / 2 + 0.06, 0, hs, -0.33, -0.25, WOOD); if (low) block(m, g, -0.03, 0.03, 0, hs, -0.33, -0.27, WOOD); });
  }
  for (const x of posts) { const g = tr(f, x, 0, 0.17); column(m, g, 6.35, 8.15, 0.09, TEAL, 0.36, 10); column(m, g, 9.15, 12.45, 0.1, TEAL, 0.42, 10); block(m, g, -0.16, 0.16, 8.9, 9.15, -0.17, 0.16, CREAM); }
  // mřížovaná poprseň horního okna
  for (const x of xs) { const g = tr(f, x, 9.1); m.panel(g, [[-w / 2 - 0.08, 0], [w / 2 + 0.08, 0], [w / 2 + 0.08, 1.12], [-w / 2 - 0.08, 1.12]], 0.02, CREAM); for (const e of [-1, 1]) { const q = tr(g, e * 0.22, 0.06), o = shoe(0.36, 0.6, 0.3, 8); m.panel(q, o, 0.035, TEAL); m.trim(q, o, [[0, 0.03], [0, 0.08], [0.035, 0.08], [0.04, 0.03]], WOOD, true); m.fine(() => { for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) star(m, tr(q, (j - 0.5) * 0.15, 0.1 + i * 0.15, 0.036), 0.06, GILT, 4, 0.5); }); } }
  // zlacená deska s růžicí pod prohnutou přilbicí
  const p = tr(f, 0, 13.05), h = 1.62; m.plate(p, [[-W / 2, 0], [W / 2, 0], [W / 2, h], [-W / 2, h]], [], 0, 0.03, GILT); block(m, p, -W / 2 - 0.05, W / 2 + 0.05, h, h + 0.12, 0, 0.14, CREAM); for (let i = 0, k = Math.round(W / 0.2); i < k; i++) block(m, p, -W / 2 + (i + 0.12) * W / k, -W / 2 + (i + 0.72) * W / k, h - 0.16, h, 0.03, 0.09, TEAL);
  const c = tr(p, 0, 0.78, 0.03), R = n > 1 ? 0.52 : 0.44; m.panel(c, ellipse(0, 0, R, R, 24), 0.05, IVORY); m.trim(c, ellipse(0, 0, R, R, 24), [[0, 0], [0, 0.1], [0.07, 0.12], [0.1, 0]], CREAM, true); m.panel(c, ellipse(0, 0, R * 0.52, R * 0.52, 18), 0.08, RUST); m.trim(c, ellipse(0, 0, R * 0.52, R * 0.52, 18), [[0, 0.05], [0, 0.12], [0.05, 0.12], [0.06, 0.05]], GILT, true); m.fine(() => star(m, tr(c, 0, 0, 0.09), R * 0.42, GILT, 8, 0.5));
  m.trim(c, [[R + 0.3, -0.3], [R + 0.16, 0.12], [R * 0.72, 0.55], [0.12, 0.68], [0, 0.82], [-0.12, 0.68], [-R * 0.72, 0.55], [-R - 0.16, 0.12], [-R - 0.3, -0.3]], [[-0.02, 0], [0, 0.12], [0.06, 0.14], [0.09, 0]], EBONY);
  m.fine(() => { const k = Math.floor(W / 0.24); for (let i = 0; i < k; i++) for (let j = 0; j < 6; j++) { const x = -W / 2 + (i + 0.5) * W / k, y = 0.14 + j * 0.24; if (Math.hypot(x, y - 0.78) > R + 0.2) star(m, tr(p, x, y, 0.03), 0.085, OLIVE, 4, 0.45); } });
  // parapet s hvězdnými deskami
  block(m, f, -W / 2, W / 2, LEDGE + 0.1, 6.3, 0, 0.1, CREAM); block(m, f, -W / 2 - 0.08, W / 2 + 0.08, 6.24, 6.36, 0, 0.26, CREAM); for (const x of xs) starPanel(m, tr(f, x, LEDGE + 0.2, 0.1), 0.82, 0.46);
  return holes;
}

/** vlys s modrými obloučky, římsa a zubatá koruna podél šikmé nebo vodorovné hrany */
function crest(m: Mason, f: M4, x0: number, y0: number, x1: number, y1: number): void {
  const n = Math.max(1, Math.round((x1 - x0) / 0.6)), w = (x1 - x0) / n, Y = (x: number) => y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  const band = (a: number, b: number, z: number, s: Stone): void => { m.panel(f, [[x0, y0 + a], [x1, y1 + a], [x1, y1 + b], [x0, y0 + b]], z, s); const q = (x: number, v: number, d: number) => V(x, Y(x) + v, d).applyMatrix4(f); m.quad(q(x0, b, z), q(x1, b, z), q(x1, b, -0.3), q(x0, b, -0.3), s); m.quad(q(x0, a, -0.1), q(x1, a, -0.1), q(x1, a, z), q(x0, a, z), s); };
  band(-1.35, -1.0, 0.1, CREAM); band(-1.0, -0.4, 0.14, IVORY); band(-0.4, -0.28, 0.42, CREAM); band(-0.28, -0.12, 0.5, IVORY); band(-0.12, 0, 0.56, CREAM);
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * w, g = tr(f, x, Y(x)), a = tr(g, 0, -0.98, 0.14), o = shoe(w * 0.5, 0.2, 0.3, 8);
    m.panel(a, o, 0.01, BLUE); m.trim(a, jambs(o), [[0, 0], [0, 0.05], [0.05, 0.05], [0.06, 0]], GILT); block(m, g, -w / 2 - 0.07, -w / 2 + 0.07, -0.95, -0.4, 0.14, 0.38, CREAM); m.fine(() => { m.ball(...xyz(tr(g, -w / 2, -0.98, 0.24)), 0.07, GILT, 8); star(m, tr(a, 0, 0.24, 0.012), 0.09, IVORY, 6, 0.5); });
    // zub koruny: prohnutý trojlist s modrým polem
    const t: P2[] = [[w / 2, 0], [w / 2, 0.14], [w * 0.36, 0.2], [w * 0.3, 0.34], [w * 0.14, 0.46], [w * 0.08, 0.6], [0, 0.74], [-w * 0.08, 0.6], [-w * 0.14, 0.46], [-w * 0.3, 0.34], [-w * 0.36, 0.2], [-w / 2, 0.14], [-w / 2, 0]], k = tr(g, 0, 0, 0.36);
    m.plate(k, t, [], -0.12, 0.05, IVORY, true); m.trim(k, t, [[-0.01, -0.12], [0.02, -0.12], [0.02, 0.09], [-0.05, 0.09], [-0.06, 0.05]], CREAM); m.fine(() => { m.panel(k, [[w * 0.2, 0.08], [w * 0.13, 0.28], [0, 0.42], [-w * 0.13, 0.28], [-w * 0.2, 0.08]], 0.06, BLUE); m.ball(...xyz(tr(k, 0, 0.16, 0.07)), 0.05, GILT, 8); });
  }
}
const xyz = (f: M4): [number, number, number] => { const v = V(0, 0, 0).applyMatrix4(f); return [v.x, v.y, v.z]; };

function tower(m: Mason, e: number): void {
  const f = at(e * 8.15, 0, FRONT), a = 2.18, holes = windows(m, f, 2), inner = at(e * 5.97, 0, e > 0 ? FACE : FRONT, -e * Math.PI / 2), d = FRONT - FACE;
  m.wall(f, [[-a, LEDGE], [a, LEDGE], [a, 15.7], [-a, 15.7]], holes, PINK); stripes(m, f, -a, a, LEDGE + 0.7, 14.9, holes);
  m.wall(inner, [[0, -m.under], [d, -m.under], [d, 16.9], [0, 16.9]], [], PINK); stripes(m, inner, 0, d, 0.6, 15.4);
  // zadní díl věže nad střechou sousedního traktu
  m.box(e * 8.15, 16.8, 2 * a - 0.02, 11, LEDGE, 16.9, PINK); m.box(e * 8.15, 20.2, 2 * a - 0.02, 3.4, -m.under, LEDGE, PINK);
  m.wall(at(e * 10.33, 0, e > 0 ? FRONT : FRONT - 2.4, e * Math.PI / 2), [[0, -m.under], [2.4, -m.under], [2.4, 16.9], [0, 16.9]], [], PINK);
  // vchod v pruhovaném oblouku mezi představenými sloupy
  const door = shoe(2.3, 3.1, 0.12, 18); m.wall(f, [[-a, -m.under], [a, -m.under], [a, LEDGE], [-a, LEDGE]], [door], PINK); stripes(m, f, -a, a, 0, 2.9, [door]); m.reveal(f, door, 0, -0.8, PINK); m.panel(f, door, -0.78, WOOD); voussoirs(m, f, 2.3, 3.1, 0.62, 13, 0.03, CREAM, PINK, 0.12);
  block(m, f, -1.2, 1.2, 3, 3.22, -0.78, -0.6, CREAM); block(m, f, -0.04, 0.04, 0, 3, -0.78, -0.68, WOOD); for (const s of [-1, 1]) { const o = shoe(0.7, 1.7, 0.35, 10); m.trim(tr(f, s * 0.58, 0.5, -0.78), o, [[0, 0], [0, 0.06], [0.06, 0.08], [0.09, 0]], WOOD, true); m.panel(tr(f, s * 0.58, 0.5, -0.78), o, 0.02, EBONY); }
  m.fine(() => { for (let i = 0; i < 9; i++) { const q = -1 + i * 0.25; m.rod(V(q, 3.25, -0.7).applyMatrix4(f), V(q * 0.55, 4.25, -0.7).applyMatrix4(f), 0.018, IRON, 5); } });
  for (const x of [-1.78, 1.78]) {
    const g = tr(f, x, 0, 0.36); block(m, g, -0.36, 0.36, -m.under, 0.35, -0.36, 0.36, GRANITE); column(m, g, 0.35, 3.75, 0.25, RED, 0.62, 18); block(m, g, -0.42, 0.42, 3.75, 3.95, -0.36, 0.42, CREAM); block(m, g, -0.36, 0.36, 3.95, LEDGE - 0.3, -0.36, 0.36, CREAM);
    m.panel(tr(g, 0, 4.1, 0.36), [[-0.24, 0], [0.24, 0], [0.24, 1], [-0.24, 1]], 0.01, EBONY); m.trim(tr(g, 0, 4.1, 0.36), [[-0.24, 0], [0.24, 0], [0.24, 1], [-0.24, 1]], [[0, 0], [0, 0.05], [0.05, 0.05], [0.06, 0]], IVORY, true);
    m.fine(() => { for (let i = 0; i < 3; i++) for (const s of [-1, 1]) volute(m, tr(g, s * 0.1, 4.28 + i * 0.31, 0.37), 0.11, 0.05, GILT, 1.5, s * (i % 2 ? -1 : 1)); for (let i = 0; i < 4; i++) leaf(m, tr(g, 0, 4.12 + i * 0.24, 0.37), 0.16, 0.26, 0.07, GILT); });
    block(m, g, -0.38, 0.38, LEDGE + 0.1, 6.3, -0.36, 0.34, PINK); block(m, g, -0.44, 0.44, 6.24, 6.38, -0.36, 0.42, CREAM);
    // mušle nad soklem
    const half = Array.from({ length: 11 }, (_, i): P2 => [0.4 * Math.cos(Math.PI * i / 10), 0.4 * Math.sin(Math.PI * i / 10)]); m.plate(tr(g, 0, 6.38, 0.1), half, [], -0.36, 0.2, CREAM); m.trim(tr(g, 0, 6.38, 0.1), half, [[-0.03, 0.2], [0, 0.26], [0.03, 0.2], [0.03, -0.36]], IVORY); m.fine(() => { for (let i = 0; i < 7; i++) leaf(m, turnZ(tr(g, 0, 6.4, 0.3), (i - 3) * 0.42), 0.13, 0.36, 0.05, GILT); });
  }
  ledge(m, f, -a - 0.14, a + 0.14, 0.16); for (const x of [-1.78, 1.78]) ledge(m, tr(f, x, 0, 0.36), -0.42, 0.42, 0.4);
  crest(m, f, -a - 0.1, 16.9, a + 0.1, 16.9); crest(m, e > 0 ? tr(inner, 0, 0) : inner, 0, 16.9, d + 0.3, 16.9);
  turret(m, e * 7.85, 20.3);
}
/** tmavá římsa nad přízemím se zubořezem */
function ledge(m: Mason, f: M4, x0: number, x1: number, d: number): void {
  block(m, f, x0, x1, LEDGE - 0.32, LEDGE - 0.2, -0.1, d * 0.6, EBONY); block(m, f, x0, x1, LEDGE - 0.08, LEDGE + 0.12, -0.1, d + 0.16, EBONY); block(m, f, x0, x1, LEDGE - 0.2, LEDGE - 0.08, -0.1, d * 0.4, EBONY);
  m.fine(() => { const n = Math.round((x1 - x0) / 0.18); for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * (x1 - x0) / n; block(m, f, x - 0.05, x + 0.05, LEDGE - 0.22, LEDGE - 0.08, d * 0.4, d * 0.4 + 0.1, EBONY); } });
}
/** osmiboká lucerna s podkovovými okny, okapem, zvonovitou střechou a cibulí s hvězdou */
function turret(m: Mason, x: number, z: number): void {
  m.loft(x, z, [[1.62, 16.8], [1.62, 18], [1.72, 18.05], [1.72, 18.2], [1.5, 18.25]], 8, RED); m.loft(x, z, [[0, 18.24], [1.6, 18.24]].reverse() as P2[], 8, RED);
  const r = 1.46, side = 2 * r * Math.sin(Math.PI / 8), q = r * Math.cos(Math.PI / 8);
  for (let i = 0; i < 8; i++) { const f = at(x, 18.2, z, i * Math.PI / 4).multiply(at(0, 0, q)), o = shoe(0.72, 1.35, 0.25, 10); m.wall(f, [[-side / 2, 0], [side / 2, 0], [side / 2, 2.35], [-side / 2, 2.35]], [o], RED); m.reveal(f, o, 0, -0.2, RED); m.wall(tr(f, 0, 0, -0.2).multiply(at(0, 0, 0, Math.PI)), [[-0.5, 0], [0.5, 0], [0.5, 2.3], [-0.5, 2.3]], [o], RED); m.trim(f, jambs(o), [[0, 0], [0, 0.04], [0.07, 0.04], [0.08, 0]], RED); }
  m.loft(x, z, [[1.5, 20.3], [1.6, 20.5], [1.98, 20.58], [2, 20.7], [1.62, 20.86], [1.34, 21.25], [1.14, 21.9], [0.96, 22.7], [0.8, 23.6], [0.9, 23.66], [0.9, 23.76], [0.76, 23.82]], 8, RED);
  m.loft(x, z, [[0.76, 23.82], [1.02, 24.02], [1.1, 24.35], [1.04, 24.68], [0.8, 24.98], [0.44, 25.18], [0.2, 25.3], [0.12, 25.44]], 16, RED, 0, true); m.ball(x, 25.52, z, 0.15, RED, 10); m.rod(V(x, 25.5, z), V(x, 26.2, z), 0.03, GILT, 6); hexagram(m, at(x, 26.2, z), 0.24, 0.045, -0.02, 0.02, GILT); hexagram(m, at(x, 26.2, z, Math.PI), 0.24, 0.045, -0.02, 0.02, GILT);
}

// nápis nad výklenkem (Žalm 118,20), písmena jako lomené čáry v jednotkovém poli
const LETTERS: Record<string, P2[][]> = {
  ז: [[[0.25, 0.95], [0.75, 0.95]], [[0.5, 0.95], [0.5, 0]]], ה: [[[0.05, 0.95], [0.86, 0.95], [0.86, 0]], [[0.2, 0.6], [0.2, 0]]], ש: [[[0.08, 0.95], [0.16, 0.05], [0.82, 0.05], [0.92, 0.95]], [[0.5, 0.95], [0.22, 0.3]]], ע: [[[0.86, 0.95], [0.7, 0.3], [0.08, 0]], [[0.2, 0.95], [0.52, 0.22]]],
  ר: [[[0.1, 0.95], [0.82, 0.95], [0.84, 0]]], ל: [[[0.2, 1.3], [0.2, 0.9], [0.82, 0.9], [0.8, 0.55], [0.36, 0]]], י: [[[0.35, 0.95], [0.66, 0.95], [0.6, 0.55]]], צ: [[[0.15, 0.95], [0.84, 0.05], [0.1, 0.05]], [[0.86, 0.95], [0.5, 0.5]]], ד: [[[0.05, 0.95], [0.95, 0.95]], [[0.76, 0.95], [0.76, 0]]],
  ק: [[[0.05, 0.95], [0.9, 0.95], [0.85, 0.4], [0.5, 0.15]], [[0.2, 0.6], [0.2, -0.3]]], ם: [[[0.15, 0.95], [0.85, 0.95], [0.85, 0.05], [0.15, 0.05], [0.15, 1]]], ב: [[[0.1, 0.95], [0.76, 0.95], [0.78, 0.05]], [[0.02, 0.05], [0.98, 0.05]]], א: [[[0.1, 0.95], [0.9, 0.05]], [[0.86, 0.95], [0.6, 0.45]], [[0.14, 0.05], [0.38, 0.58]]], ו: [[[0.32, 0.95], [0.56, 0.95], [0.56, 0]]],
};
const NARROW = 'יוז', VERSE = 'זה השער ליי צדיקים יבאו בו';

function centre(m: Mason): void {
  const { cy, r, R, foot, half } = ARCH, s = 0.62, N = 34, arc = (q: number, k = s): P2[] => Array.from({ length: N + 1 }, (_, i): P2 => { const a = -k + (Math.PI + 2 * k) * i / N; return [q * Math.cos(a), cy + q * Math.sin(a)]; });
  // boční pole s jednoduchými okny
  for (const e of [-1, 1]) { const f = tr(F, e * 4.86, 0), h = windows(m, f, 1); m.wall(f, [[-1.12, LEDGE], [1.12, LEDGE], [1.12, 16.4], [-1.12, 16.4]], h, PINK); stripes(m, f, -1.12, 1.12, LEDGE + 0.7, 14.95, h); }
  // olivové pole s otvorem ve tvaru podkovy
  const edge = arc(r), open: P2[] = [[-half, LEDGE], [half, LEDGE], [half, foot], ...edge, [-half, foot]], face: P2[] = [[-3.74, LEDGE], [3.74, LEDGE], [3.74, 16.5], [0, 19.4], [-3.74, 16.5]];
  m.wall(F, face, [open], OLIVE); for (const e of [-1, 1]) m.panel(F, e > 0 ? [[half, LEDGE], [3.74, LEDGE], [3.74, foot], [half, foot]] : [[-3.74, LEDGE], [-half, LEDGE], [-half, foot], [-3.74, foot]], 0.012, PINK);
  for (const e of [-1, 1]) stripes(m, F, e > 0 ? half : -3.74, e > 0 ? 3.74 : -half, LEDGE + 0.8, foot);
  // modrý pás s nápisem a stupně výklenku
  m.reveal(F, open, 0, -0.55, IVORY); const ring = (q0: number, q1: number, z: number, st: Stone, k = s): void => { const a = arc(q0, k), b = arc(q1, k); for (let i = 0; i < N; i++) m.panel(F, [a[i], b[i], b[i + 1], a[i + 1]], z, st); };
  ring(r, R, 0.06, BLUE); m.trim(F, arc(r), [[0, 0], [0, 0.13], [0.1, 0.13], [0.12, 0.06]], IVORY); m.trim(F, arc(R), [[-0.1, 0.06], [-0.08, 0.14], [0.04, 0.14], [0.05, 0]], IVORY);
  const steps: [number, number, number, Stone][] = [[2.6, 2.34, -0.55, RUST], [2.34, 2.34, -1.1, NIGHT], [2.34, 2.1, -1.1, RUST], [2.1, 2.1, -1.75, NIGHT]];
  for (const [q0, q1, z, st] of steps) { if (q0 !== q1) { const wide: P2[] = [[-half, LEDGE], [half, LEDGE], [half, foot], ...arc(q0), [-half, foot]], k = q1 / r, inner: P2[] = [[-half * k, LEDGE + 0.01], [half * k, LEDGE + 0.01], [half * k, foot], ...arc(q1), [-half * k, foot]]; m.wall(tr(F, 0, 0, z), wide, [inner], st); m.trim(F, arc(q1), [[0, z], [0, z + 0.06], [0.07, z + 0.08], [0.12, z]], GILT); } else { const k = q1 / r, inner: P2[] = [[-half * k, LEDGE + 0.01], [half * k, LEDGE + 0.01], [half * k, foot], ...arc(q1), [-half * k, foot]]; m.reveal(F, inner, z + 0.55, z - 0.6, st); } }
  m.fine(() => { for (const [q, z] of [[2.47, -0.54], [2.22, -1.09]]) for (let i = 0; i < 60; i++) { const a = -s + (Math.PI + 2 * s) * (i + 0.5) / 60; star(m, tr(F, q * Math.cos(a), cy + q * Math.sin(a), z), 0.09, GILT, 4, 0.5); } });
  // písmena zprava doleva
  let units = 0; const wide = (c: string): number => (c === ' ' ? 0.55 : NARROW.includes(c) ? 0.62 : 1); for (const c of VERSE) units += wide(c);
  const h = 0.36, span = 2.15; let u = 0; for (const c of VERSE) {
    const a = Math.PI / 2 - span / 2 + (u + wide(c) / 2) / units * span, q = (r + R) / 2 + 0.02, f = turnZ(tr(F, q * Math.cos(a), cy + q * Math.sin(a), 0.07), a - Math.PI / 2); u += wide(c);
    for (const line of LETTERS[c] ?? []) for (let i = 1; i < line.length; i++) { const [ax, ay] = line[i - 1], [bx, by] = line[i], k = 0.27, l = Math.hypot((bx - ax) * k, (by - ay) * h); block(m, turnZ(tr(f, (ax - 0.5) * k, (ay - 0.5) * h), Math.atan2((by - ay) * h, (bx - ax) * k)), -0.02, l + 0.02, -0.024, 0.024, 0, 0.025, IVORY); }
  }
  // stočené konce oblouku
  for (const e of [-1, 1]) { const g = tr(F, e * 3.02 * Math.cos(s), cy - 3.02 * Math.sin(s), 0.06); for (const [q, z, st] of [[0.5, 0.03, BLUE], [0.2, 0.08, RUST]] as const) { m.panel(g, ellipse(0, 0, q, q, 20), z, st); m.trim(g, ellipse(0, 0, q, q, 20), [[0, -0.05], [0, z + 0.05], [0.05, z + 0.05], [0.06, -0.05]], IVORY, true); }
    const d = tr(F, e * 2.4 * Math.cos(s) * 1.05, cy - 2.75, -0.9); m.panel(d, ellipse(0, 0, 0.42, 0.42, 18), 0, NIGHT); m.trim(d, ellipse(0, 0, 0.42, 0.42, 18), [[0, -0.35], [0, 0.05], [0.05, 0.05], [0.06, -0.35]], RUST, true); m.panel(d, ellipse(0, 0, 0.16, 0.16, 12), 0.03, GILT); }
  // zadní stěna: hvězdné pole, rozeta, tři okna pod klikatou římsou
  const B = at(0, 0, BACK + 0.35); m.panel(B, [[-3.3, LEDGE], [3.3, LEDGE], [3.3, 16.5], [-3.3, 16.5]], 0, BLUE); const g = tr(B, 0, 10.55);
  m.fine(() => { for (let j = 0; j < 17; j++) for (let i = 0; i < 17; i++) { const x = (i - 8 + (j % 2) / 2) * 0.32, y = 7.9 + j * 0.36; if (Math.hypot(x, y - 10.55) > 1.95 && Math.abs(x) < 2.6) star(m, tr(B, x, y, 0.004), 0.055, GILT, 5, 0.45); } });
  m.panel(g, ellipse(0, 0, 1.75, 1.75, 40), 0.03, RUST); for (const [q, w] of [[1.75, 0.13], [1.55, 0.05], [1.35, 0.07]]) m.trim(g, ellipse(0, 0, q, q, 40), [[-w, 0.03], [-w, 0.12], [0, 0.16], [w * 0.5, 0.02]], q > 1.6 ? GILT : RUST, true);
  hexagram(m, g, 1.32, 0.16, 0.03, 0.14, RUST); hexagram(m, g, 1.3, 0.03, 0.14, 0.17, GILT); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, p = tr(g, 1.02 * Math.cos(a), 1.02 * Math.sin(a)); m.panel(p, ellipse(0, 0, 0.17, 0.17, 12), 0.05, GLASS); m.trim(p, ellipse(0, 0, 0.17, 0.17, 12), [[0, 0.03], [0, 0.11], [0.05, 0.11], [0.06, 0.03]], GILT, true); }
  const rose = Array.from({ length: 48 }, (_, i): P2 => { const a = i / 48 * Math.PI * 2, q = 0.44 + 0.07 * Math.cos(6 * a); return [q * Math.cos(a), q * Math.sin(a)]; }); m.panel(g, rose, 0.08, { ...GLASS, color: '#7f99a3' }); m.trim(g, rose, [[0, 0.05], [0, 0.16], [0.05, 0.16], [0.06, 0.05]], IVORY, true); m.fine(() => { for (let i = 0; i < 6; i++) block(m, turnZ(g, i * Math.PI / 3 + Math.PI / 6), -0.012, 0.012, 0.08, 0.42, 0.08, 0.12, IVORY); star(m, tr(g, 0, 0, 0.09), 0.12, GILT, 6, 0.5); });
  const zig: P2[] = [[3.2, 7.75], [2.05, 8.75], [1.05, 7.85], [0, 8.75], [-1.05, 7.85], [-2.05, 8.75], [-3.2, 7.75]], Z = tr(B, 0, 0, 0.3), wins = [-2.05, 0, 2.05].map((x) => { const o = shoe(0.92, 1.3); const q = tr(Z, x, 5.7); m.reveal(q, o, 0, -0.28, PINK); m.panel(q, o, -0.26, GLASS); voussoirs(m, q, 0.92, 1.3, 0.34, 9, 0.02, CREAM, PINK); return shift(o, x, 5.7); });
  m.wall(Z, [[-3.2, LEDGE], [3.2, LEDGE], ...zig], wins, OLIVE); m.trim(Z, zig, [[-0.16, 0], [-0.14, 0.05], [-0.06, 0.05], [-0.05, 0.12], [0.06, 0.16], [0.08, 0.16], [0.1, -0.3]], IVORY); m.trim(Z, zig, [[-0.28, 0], [-0.27, 0.03], [-0.22, 0.03], [-0.21, 0]], RUST);
  for (const x of [-3, -1.02, 1.02, 3]) for (const d of [-0.12, 0.12]) column(m, tr(Z, x + d, 0, 0.2), LEDGE + 0.1, 6.95, 0.075, TEAL, 0.32, 8);
  for (const e of [-1, 1]) { column(m, tr(F, e * 2.98, 0, -0.22), LEDGE + 0.1, 9.75, 0.17, EBONY, 0.55, 16); column(m, tr(F, e * 2.72, 0, -1.2), LEDGE + 0.1, 9.1, 0.13, EBONY, 0.45, 14); block(m, tr(F, e * 3.0, 0, -0.25), -0.32, 0.32, 9.75, 9.95, -0.3, 0.32, IVORY); }
  m.quad(V(-3.3, LEDGE + 0.1, FACE), V(3.3, LEDGE + 0.1, FACE), V(3.3, LEDGE + 0.1, BACK), V(-3.3, LEDGE + 0.1, BACK), GRANITE); m.quad(V(-3.3, 15.2, BACK), V(3.3, 15.2, BACK), V(3.3, 15.2, FACE - 0.6), V(-3.3, 15.2, FACE - 0.6), NIGHT);
  // zlaté linky v olivovém poli a trojúhelník pod vrcholem
  m.trim(F, [[-0.95, 16.75], [0.95, 16.75], [0, 17.5]], [[-0.04, 0], [-0.03, 0.05], [0.05, 0.05], [0.06, 0]], IVORY, true); m.panel(F, [[-0.95, 16.75], [0.95, 16.75], [0, 17.5]], 0.02, RUST);
  m.fine(() => { for (const e of [-1, 1]) for (const [x, y, q] of [[3.35, 10.4, 0.24], [3.45, 11.5, 0.18], [3.4, 13.9, 0.2], [3.2, 14.8, 0.28], [2.6, 15.7, 0.26], [1.7, 16.5, 0.24]]) { volute(m, tr(F, e * x, y, 0.005), q, 0.025, IVORY, 1.6, e); volute(m, tr(F, e * (x - 0.05), y + q * 1.6, 0.005), q * 0.7, 0.025, IVORY, 1.5, -e); } });
  // koruna štítu, voluty a desky Zákona
  crest(m, F, -5.98, 16.45, -3.8, 16.45); crest(m, F, 3.8, 16.45, 5.98, 16.45); crest(m, F, -3.8, 16.45, -0.45, 19.35); crest(m, F, 0.45, 19.35, 3.8, 16.45);
  for (const e of [-1, 1]) volute(m, tr(F, e * 0.62, 19.75, -0.1), 0.34, 0.5, IVORY, 1.8, e);
  block(m, F, -0.72, 0.72, 18.2, 19.8, -0.6, 0.45, CREAM); block(m, F, -0.86, 0.86, 19.8, 20, -0.7, 0.55, IVORY); block(m, F, -0.92, 0.92, 20, 20.1, -0.75, 0.6, EBONY);
  const tab: P2[] = [[0.5, 0], [0.5, 0.75], [0.42, 0.95], [0.25, 1.02], [0.08, 0.95], [0, 0.82], [-0.08, 0.95], [-0.25, 1.02], [-0.42, 0.95], [-0.5, 0.75], [-0.5, 0]], T = tr(F, 0, 20.1, 0.05); m.plate(T, tab, [], -0.3, 0.12, IVORY, true); m.trim(T, tab, [[-0.02, 0.12], [0, 0.17], [0.09, 0.17], [0.1, -0.32], [0, -0.32]], EBONY); m.fine(() => { for (const x of [-0.25, 0.25]) for (let i = 0; i < 5; i++) block(m, tr(T, x, 0.12 + i * 0.14), -0.14, 0.14, 0, 0.04, 0.12, 0.135, EBONY); });
}

function ground(m: Mason): void {
  const w = 1.72, hs = 3.05, xs = [-2.3, 0, 2.3], arches = xs.map((x) => shift(shoe(w, hs, 0.42), x, 0));
  const G = tr(F, 0, 0, 0.1); m.wall(G, [[-5.97, -m.under], [5.97, -m.under], [5.97, LEDGE], [-5.97, LEDGE]], arches, PINK); for (const e of [-1, 1]) stripes(m, G, e > 0 ? 3.62 : -5.97, e > 0 ? 5.97 : -3.62, 0, LEDGE - 0.4);
  for (const x of xs) { const g = tr(G, x, 0), o = shoe(w, hs, 0.42); m.reveal(g, o, 0, -0.45, CREAM); voussoirs(m, g, w, hs, 0.4, 11, 0.05, CREAM, PINK, 0.42); }
  // modrozlatá mřížka v cviklech
  m.panel(G, [[-3.6, 4.75], [3.6, 4.75], [3.6, LEDGE - 0.32], [-3.6, LEDGE - 0.32]], 0.02, NIGHT); m.fine(() => { for (let i = 0; i < 32; i++) for (let j = 0; j < 2; j++) star(m, tr(G, -3.5 + i * 0.226, 4.85 + j * 0.22, 0.022), 0.1, GILT, 4, 0.35); });
  for (const x of [-3.45, -1.15, 1.15, 3.45]) { const g = tr(G, x, 0, 0.05); block(m, g, -0.26, 0.26, -m.under, 0.4, -0.3, 0.26, GRANITE); column(m, g, 0.4, hs, 0.17, RED, 0.5, 16); }
  // předsíň: podlaha, strop, zadní stěna se dveřmi, kované vrátky
  const D = tr(G, 0, 0, -1.9); m.panel(D, [[-3.7, -0.5], [3.7, -0.5], [3.7, LEDGE], [-3.7, LEDGE]], 0, RED); m.quad(V(-3.7, 0.4, FACE), V(3.7, 0.4, FACE), V(3.7, 0.4, FACE - 1.8), V(-3.7, 0.4, FACE - 1.8), GRANITE); m.quad(V(-3.7, 4.9, FACE - 1.8), V(3.7, 4.9, FACE - 1.8), V(3.7, 4.9, FACE), V(-3.7, 4.9, FACE), CREAM);
  for (const e of [-1, 1]) m.panel(at(e * 3.7, 0, FACE - 0.9, -e * Math.PI / 2), [[-1, -0.5], [1, -0.5], [1, LEDGE], [-1, LEDGE]], 0, RED);
  for (const x of xs) { const o = shoe(1.3, 2.4, 0.3, 12), g = tr(D, x, 0.4); m.panel(g, o, 0.02, WOOD); m.trim(g, o, [[0, 0], [0, 0.08], [0.1, 0.1], [0.14, 0]], CREAM, true); block(m, g, -0.025, 0.025, 0, 2.4, 0.02, 0.07, WOOD);
    m.fine(() => { const q = tr(G, x, 0.4, -0.35); for (let i = 0; i <= 12; i++) { const u = -w / 2 + i * w / 12; m.rod(V(u, 0, 0).applyMatrix4(q), V(u, 1.75 + 0.2 * Math.sin(i / 12 * Math.PI), 0).applyMatrix4(q), 0.014, IRON, 5); } for (const y of [0.15, 1.1, 1.7]) block(m, q, -w / 2, w / 2, y, y + 0.03, -0.015, 0.015, IRON); for (let i = 0; i < 6; i++) volute(m, tr(q, -w / 2 + (i + 0.5) * w / 6, 1.4, -0.01), 0.12, 0.02, IRON, 1.5, i % 2 ? 1 : -1); }); }
  for (let i = 0; i < 3; i++) block(m, F, -3.8 + i * 0.1, 3.8 - i * 0.1, i ? i * 0.13 : -m.under, (i + 1) * 0.13, 0, 1.25 - i * 0.32, GRANITE);
  ledge(m, G, -5.97, 5.97, 0.16);
  // balkon s hvězdnými deskami
  block(m, F, -3.7, 3.7, LEDGE + 0.12, 6.24, -0.1, 0.16, CREAM); block(m, F, -3.78, 3.78, 6.24, 6.36, -0.14, 0.28, IVORY); for (const [x, pw] of [[-3.1, 0.5], [-1.75, 1.15], [0, 1.15], [1.75, 1.15], [3.1, 0.5]]) starPanel(m, tr(F, x, LEDGE + 0.22, 0.16), pw, 0.48); for (const x of [-3.6, -2.6, -0.88, 0.88, 2.6, 3.6]) block(m, F, x - 0.12, x + 0.12, LEDGE + 0.12, 6.24, 0.16, 0.22, CREAM);
}

/** zadní trakt: boční lodě, vyvýšená střední loď s okny a sedlem */
function body(m: Mason): void {
  const ring: P2[] = Array.from({ length: outline.length / 2 }, (_, i) => [outline[2 * i], outline[2 * i + 1]]), rear = ring.filter(([, z]) => z < 21); m.prism([...rear, [10.18, 19.5], [-10.45, 19.5]], -m.under, LEDGE, CREAM);
  m.box(0, -5.1, 14.25, 35, LEDGE, 14.3, CREAM); m.box(0, -19.1, 21.1, 7.4, LEDGE, 14.3, CREAM); m.box(0, -1.6, 7.3, 28.4, 14.3, 18.9, CREAM); m.box(0, 15.4, 20.6, 6.4, LEDGE, 16.4, CREAM);
  for (const e of [-1, 1]) { const f = at(e * 3.65, 0, -1.6, e * Math.PI / 2); for (let i = 0; i < 6; i++) { const g = tr(f, -11.6 + i * 4.6, 15.4), o = shoe(1.5, 1.5, 0.3, 12); m.panel(g, o, 0.02, GLASS); m.trim(g, o, [[0, 0], [0, 0.1], [0.14, 0.12], [0.18, 0]], IVORY, true); m.fine(() => { for (const x of [-0.25, 0.25]) block(m, g, x - 0.02, x + 0.02, 0, 2.1, 0.02, 0.06, IVORY); }); } }
  const y = 18.9, h = 20.6, x = 3.95, z0 = -16.1, z1 = 12.8; m.quad(V(x, y, z1), V(x, y, z0), V(0, h, z0), V(0, h, z1), TILE); m.quad(V(-x, y, z0), V(-x, y, z1), V(0, h, z1), V(0, h, z0), TILE); m.tri(V(-x, y, z1), V(x, y, z1), V(0, h, z1), CREAM); m.tri(V(x, y, z0), V(-x, y, z0), V(0, h, z0), CREAM);
  // střecha za štítem průčelí, pod jejími okapy plochá krytina k věžím
  m.quad(V(-5.5, 16.28, 18.5), V(-5.5, 16.28, FACE - 0.2), V(5.5, 16.28, FACE - 0.2), V(5.5, 16.28, 18.5), TILE);
  m.quad(V(4.2, 16.3, FACE - 0.2), V(4.2, 16.3, 12.2), V(0, 19.2, 12.2), V(0, 19.2, FACE - 0.2), TILE); m.quad(V(-4.2, 16.3, 12.2), V(-4.2, 16.3, FACE - 0.2), V(0, 19.2, FACE - 0.2), V(0, 19.2, 12.2), TILE); m.tri(V(4.2, 16.3, 12.2), V(-4.2, 16.3, 12.2), V(0, 19.2, 12.2), CREAM);
}

export function jubilee(m: Mason): void { for (const e of [-1, 1]) tower(m, e); centre(m); ground(m); body(m); }
