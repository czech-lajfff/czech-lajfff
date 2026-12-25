// Společné články chrámu sv. Mikuláše na Malé Straně a jeho zvonice v Ultra: římsy po křivce, pilastry, šambrány a kartuše.
import * as THREE from 'three';
import { COPPER, GLASS, GOLD, IRON } from './gothic';
import { KIND, LAYER, at, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, volute } from './ornament';
import { V, block, bud, tr } from './palace';
import { place, type Statues } from './statues';

export type M4 = THREE.Matrix4;
export type P3 = [number, number, number];
export const STONE: Stone = { color: '#cbbfa8', rough: 0.9, soot: 0.24 }, TRIM: Stone = { color: '#c5b89e', rough: 0.9, soot: 0.3 }, FOOT: Stone = { color: '#9c8a6d', kind: KIND.ashlar, rough: 0.92, soot: 0.42 }, SAND: Stone = { color: '#a29077', rough: 0.9, soot: 0.4 };
export const PLASTER: Stone = { color: '#e2d8c4', layer: LAYER.stucco, rough: 0.94, soot: 0.13 }, PALE: Stone = { color: '#e8dfcd', layer: LAYER.stucco, rough: 0.92, soot: 0.12 }, MOULD: Stone = { color: '#d9cdb5', rough: 0.9, soot: 0.24 };
export const WARM: Stone = { color: '#cdba98', layer: LAYER.stucco, rough: 0.93, soot: 0.22 }, WARM_PALE: Stone = { ...WARM, color: '#d3c2a2' }, WARM_TRIM: Stone = { color: '#bda985', rough: 0.9, soot: 0.34 };
export const FIGURE: Stone = { color: '#a3927a', rough: 0.88, soot: 0.46 }, DARK: Stone = { color: '#5f5648', rough: 0.8, soot: 0.5 }, SHADE: Stone = { color: '#8d7f68', rough: 0.95, soot: 0.4, ao: 0.7 };
export const SHELL: Stone = { ...COPPER, color: '#86b39f' }, SEAM: Stone = { ...COPPER, color: '#668f7f' }, TILES: Stone = { color: '#6c3a30', layer: LAYER.tile, rough: 0.88, soot: 0.18 }, LOUVRE: Stone = { color: '#51443a', kind: KIND.louvre, layer: LAYER.wood, rough: 0.85 }, DOORS: Stone = { color: '#3d3831', layer: LAYER.wood, rough: 0.7 };

/** rámec úseku a→b: x od a k b (zvenku doprava), z ven */
export const span = (a: P2, b: P2): { m: M4; len: number } => ({ m: at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), len: Math.hypot(b[0] - a[0], b[1] - a[1]) });
export const box = (w: number, y0: number, y1: number): P2[] => [[-w / 2, y0], [w / 2, y0], [w / 2, y1], [-w / 2, y1]];

/** profil [vyložení ven, výška] tažený po čáře [x, z] zvenku zleva doprava; výška se může v každém bodě lišit */
export function ribbon(m: Mason, path: P2[], y: number | number[], profile: Profile, s: Stone, closed = false): void {
  const n = path.length, h = (i: number): number => typeof y === 'number' ? y : y[i], rows: THREE.Vector3[][] = [], len = [0], run = [0];
  const dir = (i: number): P2 => { const a = path[(i + n) % n], b = path[(i + n + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  for (let j = 1; j < profile.length; j++) run.push(run[j - 1] + Math.hypot(profile[j][0] - profile[j - 1][0], profile[j][1] - profile[j - 1][1]));
  for (let i = 0; i < n; i++) {
    const p = closed || i ? dir(i - 1) : dir(i), q = closed || i < n - 1 ? dir(i) : dir(i - 1), f = 1 / Math.max(0.35, 1 + p[0] * q[0] + p[1] * q[1]), ox = -(p[1] + q[1]) * f, oz = (p[0] + q[0]) * f;
    rows.push(profile.map(([o, e]) => V(path[i][0] + ox * o, h(i) + e, path[i][1] + oz * o)));
    len.push(len[i] + Math.hypot(path[(i + 1) % n][0] - path[i][0], path[(i + 1) % n][1] - path[i][1]));
  }
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 1; j < profile.length; j++) { const a = rows[i], b = rows[(i + 1) % n]; m.quad(a[j - 1], b[j - 1], b[j], a[j], s, [[len[i], run[j - 1]], [len[i + 1], run[j - 1]], [len[i + 1], run[j]], [len[i], run[j]]]); }
}
/** hlavní římsa výšky h a vyložení d, `lid` je krytina horní plochy */
export const cornice = (h: number, d: number): Profile => [[0, 0], [0.07, 0.02], [0.08, h * 0.14], [0.17, h * 0.2], [0.2, h * 0.4], [0.3, h * 0.46], [d * 0.8, h * 0.5], [d * 0.82, h * 0.72], [d * 0.9, h * 0.76], [d * 0.97, h * 0.92], [d, h]];
export const lid = (h: number, d: number, back = 0.1): Profile => [[d, h], [d + 0.03, h + 0.01], [d + 0.03, h + 0.06], [-back, h + 0.2]];
/** konzoly pod vyložením římsy v rozestupu `step` */
export function modillions(m: Mason, path: P2[], y: number | number[], step: number, d: number, s: Stone, w = 0.2, h = 0.22): void {
  m.fine(() => { for (let i = 1; i < path.length; i++) { const { m: f, len } = span(path[i - 1], path[i]), n = Math.round(len / step); for (let k = 0; k < n; k++) { const x = (k + 0.5) * len / n, b = typeof y === 'number' ? y : y[i - 1] + (y[i] - y[i - 1]) * x / len; block(m, f, x - w / 2, x + w / 2, b - h, b, 0.1, d, s); } } });
}

/** kartuše: vypouklý štítek ve svitcích a listech, výška asi 2·r */
export function cartouche(m: Mason, f: M4, r: number, s: Stone): void {
  m.mesh(new THREE.SphereGeometry(1, 10, 6), f.clone().multiply(new THREE.Matrix4().makeScale(r * 0.42, r * 0.58, r * 0.22)), s, true);
  m.fine(() => {
    for (const e of [-1, 1]) { volute(m, tr(f, e * r * 0.52, r * 0.42, 0), r * 0.3, r * 0.16, s, 1.2, e); volute(m, tr(f, e * r * 0.44, -r * 0.45, 0), r * 0.26, r * 0.14, s, 1.2, -e); }
    for (const a of [-0.55, 0, 0.55]) leaf(m, tr(f, -Math.sin(a) * r * 0.3, r * 0.4, r * 0.06).multiply(new THREE.Matrix4().makeRotationZ(a)), r * 0.42, r * 0.62, r * 0.18, s);
  });
}

/** kompozitní (`c`) nebo iónská (`i`) hlavice pilastru, spodek v y */
function capital(m: Mason, f: M4, w: number, y: number, h: number, z: number, kind: 'c' | 'i', s: Stone): void {
  const a = w / 2;
  block(m, f, -a * 1.02, a * 1.02, y, y + h * 0.88, 0, z + 0.03, s); block(m, f, -a * 1.28, a * 1.28, y + h * 0.86, y + h, 0, z + 0.2, s); block(m, f, -a * 1.06, a * 1.06, y - 0.07, y, 0, z + 0.06, s);
  m.far(() => block(m, f, -a * 1.2, a * 1.2, y + h * 0.3, y + h * 0.88, 0, z + 0.14, s));
  m.fine(() => {
    const r = Math.min(h * 0.3, a * 0.5), up = tr(f, 0, y, z);
    for (const e of [-1, 1]) volute(m, tr(up, e * a * 0.92, h * 0.66, -0.06), r, 0.18, s, 1.3, e);
    if (kind === 'i') { for (const x of [-0.5, 0, 0.5]) m.ball(...V(x * a, h * 0.72, 0.06).applyMatrix4(up).toArray() as P3, a * 0.19, s, 6); for (const x of [-0.62, 0, 0.62]) bud(m, tr(up, x * a, -h * 0.05, 0.02), a * 0.5, h * 0.55, 0.1, s); return; }
    for (const x of [-0.62, 0, 0.62]) leaf(m, tr(up, x * a, 0, 0.01), a * 0.66, h * 0.42, 0.16, s);
    for (const x of [-0.34, 0.34]) leaf(m, tr(up, x * a, h * 0.2, 0.02), a * 0.66, h * 0.5, 0.2, s);
    bud(m, tr(up, 0, h * 0.72, 0.1), a * 0.4, h * 0.26, 0.1, s);
  });
}
export interface Pilaster { cap?: 'c' | 'i'; s?: Stone; t?: Stone; foot?: number; h?: number }
/** pilastr na líci rámce se středem v x = 0: sokl výšky `foot`, patka, dřík a hlavice až do y1 */
export function pilaster(m: Mason, f: M4, w: number, y0: number, y1: number, z: number, o: Pilaster = {}): void {
  const a = w / 2, s = o.s ?? STONE, t = o.t ?? TRIM, p = o.foot ?? 0, h = o.h ?? w * 0.95, y = y0 + p;
  if (p) { block(m, f, -a - 0.12, a + 0.12, y0, y - 0.12, 0, z + 0.12, t); block(m, f, -a - 0.17, a + 0.17, y - 0.12, y, 0, z + 0.17, t); }
  block(m, f, -a - 0.1, a + 0.1, y, y + 0.17, 0, z + 0.1, t); block(m, f, -a - 0.05, a + 0.05, y + 0.17, y + 0.32, 0, z + 0.05, t);
  block(m, f, -a, a, y + 0.32, y1 - h, 0, z, s); capital(m, f, w, y1 - h, h, z, o.cap ?? 'c', t);
}
/** úsek kladí nad pilastrem: dvě pásky, vlys a krycí lišta */
export function entablature(m: Mason, f: M4, w: number, y0: number, y1: number, z: number, s: Stone): void {
  const a = w / 2, h = y1 - y0; for (const [p, q, o] of [[0, 0.2, 0.02], [0.2, 0.42, 0.06], [0.42, 0.5, 0.12], [0.5, 0.94, 0.03], [0.94, 1, 0.1]]) block(m, f, -a - o, a + o, y0 + p * h, y0 + q * h, 0, z + o, s);
}

export type Hood = 'scroll' | 'tri' | 'arch' | 'none';
export interface Window { w: number; y: number; top: number; hood?: Hood; rise?: number; pane?: Stone; s?: Stone; strips?: boolean; bold?: boolean; sill?: boolean; boss?: number; grille?: boolean; deep?: number; muntins?: [number, number] }
/** okno s půlkruhovým nebo segmentovým záklenkem, šambránou, postranními pásy a římsou; vrací obrys otvoru ve výšce rámce */
export function opening(m: Mason, f: M4, o: Window): P2[] {
  const a = o.w / 2, H = o.top - o.y, e = o.rise ?? 1, p = roundArch(o.w, H - a * e, 12, e), g = tr(f, 0, o.y), s = o.s ?? TRIM, deep = o.deep ?? 0.42, pane = o.pane ?? GLASS, k = Math.min(1.2, o.w / 1.9), B = o.bold ? 1.9 : 1;
  m.reveal(g, p, 0.04, -deep, s, 0.05); m.panel(g, p, 0.02 - deep, pane);
  m.trim(g, jambs(p), [[0, 0], [0, 0.07 * B], [0.05, 0.09 * B], [0.15 * k, 0.09 * B], [0.19 * k, 0.14 * B], [0.25 * k, 0.12 * B], [0.26 * k, 0]], s);
  if (o.sill !== false) { block(m, g, -a - 0.42, a + 0.42, -0.2, 0, 0, 0.3, s); block(m, g, -a - 0.34, a + 0.34, -0.32, -0.2, 0, 0.18, s); }
  if (pane === GLASS) m.fine(() => {
    const [nx, ny] = o.muntins ?? [3, Math.max(4, Math.round(H / 0.85))], z = -deep + 0.03;
    for (let i = 1; i < nx; i++) { const x = -a + i * o.w / nx; block(m, g, x - 0.02, x + 0.02, 0, H - a * e + a * e * Math.sqrt(Math.max(0, 1 - (x / a) ** 2)) - 0.03, z, z + 0.05, IRON); }
    for (let i = 1; i < ny; i++) { const y = i * H / ny, t = Math.max(0, (y - H + a * e) / (a * e)), x = a * Math.sqrt(Math.max(0, 1 - t * t)) - 0.03; if (x > 0.1) block(m, g, -x, x, y - 0.018, y + 0.018, z, z + 0.05, IRON); }
    if (o.grille) { for (let i = 0; i <= 6; i++) { const x = -a - 0.08 + i * (o.w + 0.16) / 6; block(m, g, x - 0.014, x + 0.014, -0.05, H * 0.72, 0.16, 0.19, IRON); } for (const y of [0.05, H * 0.24, H * 0.48, H * 0.72]) block(m, g, -a - 0.1, a + 0.1, y - 0.02, y + 0.02, 0.15, 0.2, IRON); }
  });
  const A = a + 0.62 * k, y = H + (o.bold ? 0.26 : 0.42) * k, spring = H - a * e;
  if (o.strips) for (const q of [-1, 1]) { const c = tr(g, q * (a + (o.bold ? 0.52 : 0.46) * k), 0), b = (o.bold ? 0.23 : 0.17) * k; block(m, c, -b, b, spring * (o.bold ? 0.12 : 0.25), spring - 0.05, 0, 0.1 * B, s); block(m, c, -b - 0.04, b + 0.04, spring - 0.05, spring + 0.08, 0, 0.2 * B, s); block(m, c, -b, b, spring + 0.08, y - 0.05, 0, 0.13 * B, s); if (o.bold) block(m, c, -b * 0.55, b * 0.55, spring * 0.2, spring - 0.25, 0.1 * B, 0.13 * B, s); m.fine(() => { volute(m, tr(c, 0, spring * 0.25, 0.02), b * 1.25, 0.1, s, 1.3, -q); bud(m, tr(c, 0, spring - 0.5, 0.1), b * 1.8, 0.45, 0.09, s); }); }
  if (o.hood && o.hood !== 'none') {
    const R = (o.hood === 'arch' ? 0.5 : 0.85) * k, n = 20, curve = (x: number): number => { const t = Math.abs(x) / A; return o.hood === 'tri' ? R * (1 - t) : o.hood === 'arch' ? R * Math.sqrt(Math.max(0, 1 - t * t)) : t > 0.72 ? 0 : R * (0.5 + 0.5 * Math.cos(t / 0.72 * Math.PI)); };
    const path: P2[] = o.hood === 'tri' ? [[A + 0.1, y], [A * 0.8, y], [0, y + R], [-A * 0.8, y], [-A - 0.1, y]] : Array.from({ length: n + 1 }, (_, i): P2 => { const x = A * (1 - 2 * i / n); return [x, y + curve(x)]; });
    m.plate(g, [[-A * 0.92, spring + 0.3], [-a - 0.2 * k, spring + 0.3], ...roundArch(o.w + 0.4 * k, H - a * e, 12, e).slice(2).filter(([, v]) => v > spring + 0.32).reverse(), [a + 0.2 * k, spring + 0.3], [A * 0.92, spring + 0.3], ...path.slice(1, -1).map(([x, v]): P2 => [x * 0.98, v - 0.02])], [], 0, 0.05, s);
    m.trim(g, path, [[-0.06, 0.04], [-0.04, 0.12], [0.04, 0.15], [0.06, 0.34], [0.14, 0.38], [0.17, 0.46], [0.19, 0.46], [0.21, 0]], s);
    if (o.boss) cartouche(m, tr(g, 0, y + R * 0.25, 0.12), o.boss, s);
  }
  return shift(p, 0, o.y);
}

/** socha výšky h s hrubou podobou do dálky */
export function figure(m: Mason, st: Statues, id: string, f: M4, h: number, s: Stone): void {
  const g = st.get(id)!, k = h / (g.max.y - g.min.y), q = f.clone().multiply(new THREE.Matrix4().makeScale(k, k, k)); m.fine(() => place(m, st, id, q, s)); m.far(() => place(m, st, st.has(`${id}~`) ? `${id}~` : id, q, s));
}
/** sluneční hvězda na tyči: paprsky v rovině kolmé k ose x */
export function glory(m: Mason, x: number, y: number, z: number, r: number, foot: number, tip: number): void {
  m.rod(V(x, foot, z), V(x, y, z), 0.06, GOLD, 6); m.ball(x, y, z, r * 0.24, GOLD, 10);
  for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, l = i === 0 ? tip - y : r * (i % 2 ? 0.72 : 1), c = Math.cos(a), t = Math.sin(a); for (const e of [-1, 1]) m.tri(V(x, y + c * r * 0.2 - t * r * 0.07, z + t * r * 0.2 + c * r * 0.07), V(x + e * r * 0.06, y + c * r * 0.2, z + t * r * 0.2), V(x, y + c * l, z + t * l), GOLD), m.tri(V(x + e * r * 0.06, y + c * r * 0.2, z + t * r * 0.2), V(x, y + c * r * 0.2 + t * r * 0.07, z + t * r * 0.2 - c * r * 0.07), V(x, y + c * l, z + t * l), GOLD), m.tri(V(x, y + c * l, z + t * l), V(x + e * r * 0.06, y + c * r * 0.2, z + t * r * 0.2), V(x, y + c * r * 0.2 - t * r * 0.07, z + t * r * 0.2 + c * r * 0.07), GOLD), m.tri(V(x, y + c * l, z + t * l), V(x, y + c * r * 0.2 + t * r * 0.07, z + t * r * 0.2 - c * r * 0.07), V(x + e * r * 0.06, y + c * r * 0.2, z + t * r * 0.2), GOLD); }
}
