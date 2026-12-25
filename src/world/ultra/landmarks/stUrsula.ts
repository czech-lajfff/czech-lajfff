// Kostel sv. Voršily na Národní v Ultra: bílé články a lososová pole, sdružené pilastry s hlavicemi, zalamované římsy s taškami,
// portál s nikou, štít s nikou a atika s anděly. Rozměry sdílí s běžným modelem (stUrsulaLayout.ts), členění je z fotografií.
// Sochy, kartuše a kladí jsou obecné, nejde o kopie konkrétních děl.
import * as THREE from 'three';
import { BACK, BAYS, BIG, CORNERS, EAST, FRONT, GABLE_CENTER as C, PAIRS, ST_URSULA_EAVE_HEIGHT as EAVE, ST_URSULA_HEIGHT as RIDGE, WEST, gableOutline, roofTriangles, type FrontPoint } from '../../stUrsulaLayout';
import { GLASS, GOLD, IRON, SLATE } from './gothic';
import { LAYER, at, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, star, turned, volute } from './ornament';
import { FRAME, V, block, bud, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const WHITE: Stone = { color: '#e3ded4', layer: LAYER.stucco, rough: 0.93, soot: 0.12 }, TRIM: Stone = { color: '#ebe6dc', layer: LAYER.stucco, rough: 0.92, soot: 0.16 }, PINK: Stone = { color: '#cf8a77', layer: LAYER.stucco, rough: 0.94, soot: 0.1 };
const SAND: Stone = { color: '#9d8c74', rough: 0.9, soot: 0.36 }, FIGURE: Stone = { color: '#5b5147', rough: 0.86, soot: 0.5 }, SHADE: Stone = { color: '#b9b1a4', layer: LAYER.stucco, rough: 0.95, soot: 0.3, ao: 0.7 };
const TILE: Stone = { color: '#9a5b46', layer: LAYER.tile, rough: 0.9, soot: 0.25 }, DOOR: Stone = { color: '#4a463f', layer: LAYER.wood, rough: 0.75, soot: 0.3 };
type M4 = THREE.Matrix4;
const seg = (w: number, h: number, rise: number, n = 8): P2[] => roundArch(w, h - rise, n, rise / (w / 2));
const oval = (rx: number, ry: number, n = 20): P2[] => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; return [Math.cos(a) * rx, Math.sin(a) * ry]; });
/** pole s vykrojenými rohy */
const notched = (w: number, h: number, q = Math.min(0.32, w * 0.2)): P2[] => [[-w / 2 + q, 0], [w / 2 - q, 0], [w / 2 - q, q], [w / 2, q], [w / 2, h - q], [w / 2 - q, h - q], [w / 2 - q, h], [-w / 2 + q, h], [-w / 2 + q, h - q], [-w / 2, h - q], [-w / 2, q], [-w / 2 + q, q]];

interface Wall { a: FrontPoint; b: FrontPoint; m: M4; len: number; front: boolean }
/** stěny zvenku zleva doprava: počátek v levém rohu, z ven */
const wall = (a: FrontPoint, b: FrontPoint, front: boolean): Wall => ({ a, b, m: at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), len: Math.hypot(b[0] - a[0], b[1] - a[1]), front });
const last = FRONT.length - 1, WALLS: Wall[] = [
  ...FRONT.slice(1).map((p, i) => wall(p, FRONT[i], true)), wall(FRONT[0], BACK[0], false), ...BACK.slice(1).map((p, i) => wall(BACK[i], p, false)), wall(BACK[3], FRONT[last], false),
];
/** průčelí v ose x: stěna, vzdálenost od jejího levého rohu a rámec */
function on(x: number): { w: Wall; s: number; f: M4 } {
  const w = WALLS.find((q) => q.front && x <= q.a[0] + 1e-6 && x >= q.b[0] - 1e-6)!, s = (w.a[0] - x) / (w.a[0] - w.b[0]) * w.len;
  return { w, s, f: tr(w.m, s, 0) };
}
const F = at(C, 0, -9.88, Math.PI);
const figure = (m: Mason, st: Statues, id: string, f: M4, h: number, s = FIGURE): void => { const q = st.get(id)!, g = scaled(f, h / (q.max.y - q.min.y)); m.fine(() => place(m, st, id, g, s)); m.far(() => place(m, st, `${id}~`, g, s)); };

/** olověné sklo s železnými pruty */
function glazing(m: Mason, g: M4, o: P2[], w: number, h: number, nx: number, ny: number, z: number): void {
  m.panel(g, o, z, GLASS);
  m.fine(() => { for (let i = 1; i < nx; i++) block(m, g, -w / 2 + i * w / nx - 0.02, -w / 2 + i * w / nx + 0.02, 0, h - 0.12, z, z + 0.05, IRON); for (let i = 1; i < ny; i++) block(m, g, -w / 2, w / 2, i * h / ny - 0.02, i * h / ny + 0.02, z, z + 0.05, IRON); });
}
/** okno horního podlaží: uchatá šambrána, prohnutá nadokenní římsa a nad ní ovál v ozdobném rámu */
function upper(m: Mason, f: M4, w: number, eye: boolean): P2[][] {
  const y = 10.7, h = 4.3, g = tr(f, 0, y), o = seg(w, h, 0.3, 10), a = w / 2, out: P2[][] = [shift(o, 0, y)];
  m.reveal(g, o, 0.12, -0.42, TRIM, 0.08); glazing(m, g, o, w, h, 3, 6, -0.4);
  m.plate(g, [[-a - 0.42, -0.25], [a + 0.42, -0.25], [a + 0.42, h - 0.75], [a + 0.6, h - 0.6], [a + 0.6, h + 0.12], [a + 0.3, h + 0.3], [0, h + 0.36], [-a - 0.3, h + 0.3], [-a - 0.6, h + 0.12], [-a - 0.6, h - 0.6], [-a - 0.42, h - 0.75]], [o], 0, 0.12, TRIM);
  m.trim(g, [[a + 0.42, -0.25], [a + 0.42, h - 0.75], [a + 0.6, h - 0.6], [a + 0.6, h + 0.12], [a + 0.3, h + 0.3], [0, h + 0.36], [-a - 0.3, h + 0.3], [-a - 0.6, h + 0.12], [-a - 0.6, h - 0.6], [-a - 0.42, h - 0.75], [-a - 0.42, -0.25]], [[-0.1, 0.12], [-0.08, 0.18], [0, 0.18], [0.02, 0]], TRIM);
  m.trim(g, jambs(o), [[0, 0.12], [0.02, 0.17], [0.1, 0.17], [0.12, 0.12]], TRIM);
  const hood: P2[] = [[a + 0.62, h + 0.3], [a + 0.42, h + 0.5], ...Array.from({ length: 9 }, (_, i): P2 => { const t = 0.8 - i / 4 * 0.8; return [t * a, h + 0.62 + 0.3 * (1 - (t / 0.8) ** 2)]; }), [-a - 0.42, h + 0.5], [-a - 0.62, h + 0.3]];
  m.trim(g, hood, [[-0.14, 0], [-0.12, 0.2], [0, 0.34], [0.09, 0.38], [0.1, 0]], TRIM);
  block(m, g, -a - 0.55, a + 0.55, -0.42, -0.24, 0, 0.32, TRIM); m.fine(() => { for (const e of [-1, 1]) block(m, g, e * a - 0.16, e * a + 0.16, -0.68, -0.42, 0, 0.2, TRIM); });
  if (eye) {
    const q = tr(f, 0, 17.15), l = oval(0.52, 0.34); m.reveal(q, l, 0.1, -0.35, TRIM); m.panel(q, l, -0.33, GLASS); m.fine(() => { for (const x of [-0.17, 0.17]) block(m, q, x - 0.012, x + 0.012, -0.32, 0.32, -0.33, -0.29, IRON); });
    m.plate(q, [[-0.72, -0.62], [0.72, -0.62], [0.95, -0.34], [0.82, 0], [0.95, 0.34], [0.6, 0.6], [0, 0.74], [-0.6, 0.6], [-0.95, 0.34], [-0.82, 0], [-0.95, -0.34]], [l], 0, 0.1, TRIM); m.trim(q, l, [[0, 0.1], [0.02, 0.17], [0.1, 0.17], [0.13, 0.1]], TRIM, true); out.push(shift(l, 0, 17.15));
  }
  return out;
}
/** malé mřížované okno přízemí */
function lower(m: Mason, f: M4, w: number, plain = false): P2[] {
  const y = 4.9, h = 1.75, g = tr(f, 0, y), o = seg(w, h, 0.24, 8), a = w / 2; m.reveal(g, o, 0, -0.4, TRIM, 0.06); m.panel(g, o, -0.38, GLASS); m.trim(g, o, FRAME, TRIM, true); if (plain) return shift(o, 0, y);
  m.trim(g, [[a + 0.42, 0.3], [a + 0.42, h - 0.1], [a, h + 0.3], [0, h + 0.44], [-a, h + 0.3], [-a - 0.42, h - 0.1], [-a - 0.42, 0.3]], [[-0.1, 0], [-0.1, 0.05], [0, 0.07], [0.02, 0]], TRIM); block(m, g, -a - 0.4, a + 0.4, -0.42, -0.26, 0, 0.24, TRIM);
  m.fine(() => { const q = (x: number, v: number) => V(x, v, -0.08).applyMatrix4(g); for (const e of [-1, 1]) for (let c = -h; c < w + h; c += 0.24) { const p0 = Math.max(0, c - h), p1 = Math.min(w, c); if (p1 - p0 > 0.05) m.rod(q(e * (p0 - a), c - p0), q(e * (p1 - a), c - p1), 0.012, IRON, 4); } });
  return shift(o, 0, y);
}

/** pilastr přes obě podlaží; horní hlavice s akantem a volutami, dole kladí s vruby */
function pilaster(m: Mason, f: M4, w: number, d = 0.26): void {
  const a = w / 2, step = (y0: number, y1: number, o: number, s = TRIM) => block(m, f, -a - o, a + o, y0, y1, 0, d + o, s);
  step(-m.under, 0.95, 0.1, SAND); step(0.95, 1.1, 0.13); step(1.1, 1.3, 0.05); step(1.3, 7.1, 0, WHITE); step(7.1, 7.18, 0.04); step(7.3, 7.42, 0.08); step(7.42, 7.6, 0.14); step(7.18, 7.3, 0); step(7.6, 8.4, 0, WHITE);
  m.fine(() => { for (let i = -1; i <= 1; i++) block(m, f, i * w * 0.27 - 0.07, i * w * 0.27 + 0.07, 7.72, 8.3, d, d + 0.05, TRIM); });
  step(9.2, 9.85, 0.06); step(9.85, 9.98, 0.12); step(9.98, 10.1, 0.04); step(10.1, 16.75, 0, WHITE);
  const y = 16.75, h = 1; block(m, f, -a, a, y, y + h, 0, d, TRIM); step(y, y + 0.07, 0.03); step(y + h - 0.13, y + h, 0.14);
  m.fine(() => {
    for (const x of [-0.33, 0, 0.33]) leaf(m, tr(f, x * w, y + 0.08, d), w * 0.36, 0.42, 0.14, TRIM); for (const x of [-0.18, 0.18]) leaf(m, tr(f, x * w, y + 0.3, d), w * 0.34, 0.42, 0.16, TRIM);
    for (const e of [-1, 1]) volute(m, tr(f, e * (a - 0.02), y + h - 0.32, d + 0.02), 0.19, 0.12, TRIM, 1.6, e);
  });
  step(17.75, 19.1, 0, WHITE); step(18.02, 18.1, 0.04);
}

/** lomená čára po obvodu ulice a boků; nad pilastry předstupuje */
function outline(breaks: [number, number, number][]): P2[] {
  const out: P2[] = [[...BACK[0]] as P2];
  for (let i = 0; i < last; i++) {
    const [x0, z0] = FRONT[i], [x1, z1] = FRONT[i + 1], l = Math.hypot(x1 - x0, z1 - z0), n: P2 = [(z1 - z0) / l, -(x1 - x0) / l], p = (x: number, d: number): P2 => [x + n[0] * d, z0 + (z1 - z0) * (x - x0) / (x1 - x0) + n[1] * d];
    out.push([x0, z0]); for (const [c, w, d] of breaks) if (c > x0 && c < x1) { const a = Math.max(x0 + 0.02, c - w / 2), b = Math.min(x1 - 0.02, c + w / 2); out.push(p(a, 0), p(a, d), p(b, d), p(b, 0)); }
  }
  out.push([...FRONT[last]] as P2, [...BACK[3]] as P2); return out;
}
function cornices(m: Mason): void {
  const list = [...BIG.map((x): [number, number, number] => [x, 1.25, 0.26]), [C - 9, 2.35, 0.26], [C + 9, 2.35, 0.26], [-19.4, 0.95, 0.2], [-15.3, 0.9, 0.2], [10.4, 0.95, 0.2], [18.8, 2.1, 0.2]] as [number, number, number][];
  const path = outline(list.sort((a, b) => a[0] - b[0]));
  const low: Profile = [[0, 0], [0.05, 0.02], [0.07, 0.14], [0.2, 0.2], [0.22, 0.3], [0.56, 0.34], [0.56, 0.5], [0.66, 0.58], [0.68, 0.66]], high: Profile = [[0, 0], [0.06, 0.02], [0.08, 0.12], [0.18, 0.16], [0.18, 0.34], [0.26, 0.38], [0.3, 0.46], [0.6, 0.5], [0.6, 0.68], [0.72, 0.8], [0.74, 0.9]];
  m.course(path, low, 8.4, TRIM, false); m.course(path, [[0.7, 0.66], [0.78, 0.66], [0.78, 0.72], [0, 1.02]], 8.4, TILE, false);
  m.course(path, high, 19.1, TRIM, false); m.course(path, [[0.76, 0.9], [0.84, 0.9], [0.84, 0.96], [-0.3, 1.36]], 19.1, TILE, false);
  m.course(path, [[0, 0], [0.05, 0], [0.05, 0.13], [0.09, 0.16], [0.09, 0.22], [0, 0.24]], 17.86, TRIM, false);
  m.course(outline([]), [[0, -m.under], [0.1, -m.under], [0.1, 0.8], [0.04, 0.9], [0, 0.9]], 0, SAND, false);
  // zubořez pod korunní římsou a nosy tašek nad oběma
  for (let i = 1; i < path.length; i++) {
    const a = path[i], b = path[i - 1], l = Math.hypot(a[0] - b[0], a[1] - b[1]); if (l < 0.5) continue;
    const g = at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), n = Math.round(l / 0.27), t = Math.round(l / 0.24);
    for (let j = 0; j < n; j++) block(m, g, (j + 0.5) * l / n - 0.075, (j + 0.5) * l / n + 0.075, 19.27, 19.43, 0.18, 0.29, TRIM);
    m.fine(() => { for (const [y, e, r] of [[9.1, 0.8, 0.25], [20.04, 0.86, 0.28]]) for (let j = 0; j < t; j++) { const x = (j + 0.5) * l / t; m.rod(V(x, y, e).applyMatrix4(g), V(x, y + r, e - 0.72).applyMatrix4(g), 0.07, TILE, 5, 0.06); } });
  }
}

/** kladí s rozvilinami mezi pilastry */
function frieze(m: Mason, f: M4, w: number): void {
  m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < Math.floor(w / 1.1); i++) { const x = e * (0.42 + i * 0.55); volute(m, tr(f, x, 18.62, 0.01), 0.24, 0.07, TRIM, 1.7, e * (i % 2 ? -1 : 1)); leaf(m, tr(f, x + e * 0.2, 18.38, 0.02).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.9)), 0.22, 0.42, 0.08, TRIM); } bud(m, tr(f, 0, 18.3, 0.02), 0.4, 0.62, 0.14, TRIM); });
}

function facade(m: Mason, st: Statues): void {
  const holes = new Map<Wall, P2[][]>(), add = (x: number, list: P2[][]): void => { const { w, s } = on(x); holes.set(w, [...(holes.get(w) ?? []), ...list.map((o) => shift(o, s, 0))]); };
  const field = (f: M4, x: number, y: number, w: number, h: number, inner: P2[][] = []): void => { const g = tr(f, x, y), o = notched(w, h); m.plate(g, o, inner.map((q) => shift(q, -x, -y)), 0, 0.035, PINK); for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; m.quad(V(...p, 0).applyMatrix4(g), V(...q, 0).applyMatrix4(g), V(...q, 0.035).applyMatrix4(g), V(...p, 0.035).applyMatrix4(g), SHADE); } };
  for (const [x, w, wide] of [[BAYS[0], 1.75, 3], [BAYS[1], 1.75, 3], [EAST, 1.75, 6.5], [WEST, 1.3, 2.7]]) {
    const { f } = on(x), up = upper(m, f, w, true), low = lower(m, f, w); field(f, 0, 10, wide, 8, up); field(f, 0, 1.5, wide, 6.1, [low]); add(x, [...up, low]); frieze(m, f, wide);
  }
  for (const x of CORNERS) { const { f } = on(x); field(f, 0, 1.5, 1.25, 5.5); field(f, 0, 10.4, 1.25, 2.9); field(f, 0, 13.7, 1.25, 2.9); frieze(m, f, 1.4); }
  // střed: portál, nika a okno s kartuší
  const up = upper(m, F, 1.75, false); add(C, up); for (const e of [-1, 1]) { field(F, e * 1.98, 10, 0.62, 3); field(F, e * 1.98, 13.4, 0.62, 3.2); }
  const k = tr(F, 0, 16.35); m.plate(k, [[-1.2, -0.55], [1.2, -0.55], [1.35, 0.2], [0.95, 1.05], [0.5, 1.35], [0, 1.6], [-0.5, 1.35], [-0.95, 1.05], [-1.35, 0.2]], [], 0, 0.14, TRIM); m.panel(tr(k, 0, 0.5), oval(0.62, 0.78), 0.18, PINK); m.trim(tr(k, 0, 0.5), oval(0.62, 0.78), [[0, 0.1], [0, 0.24], [0.1, 0.24], [0.13, 0.1]], TRIM, true);
  m.fine(() => { lettering(m, tr(k, 0, 0.32, 0.19), 'IHS', 0.36, GOLD, 0.12, 0.02); for (const e of [-1, 1]) { volute(m, tr(k, e * 1.1, 0.95, 0.1), 0.3, 0.12, TRIM, 1.8, e); volute(m, tr(k, e * 1.2, -0.3, 0.1), 0.26, 0.12, TRIM, 1.8, -e); for (let i = 0; i < 3; i++) leaf(m, tr(k, e * (0.9 - i * 0.08), 0.05 + i * 0.35, 0.14).multiply(new THREE.Matrix4().makeRotationZ(-e * (1.1 - i * 0.4))), 0.24, 0.42, 0.1, TRIM); } });
  frieze(m, F, 4.2); const door = portal(m, st); add(C, door); field(F, 0, 0.1, 4.3, 8.1, door);
  for (const x of [...BIG, ...PAIRS]) pilaster(m, on(x).f, 1); for (const x of [10.4, 18.2, 19.4, -15.3, -19.4]) pilaster(m, on(x).f, 0.8, 0.2);
  // boky a zadní průčelí: prostá okna v místech běžného modelu
  for (const w of WALLS) if (!w.front) for (const s of w.len > 9 ? [0.26, 0.74] : [0.5]) { const f = tr(w.m, s * w.len, 0), o = lower(m, f, 1.45, true), g = tr(f, 0, 10.9), q = seg(1.65, 3.9, 0.28); m.reveal(g, q, 0, -0.4, TRIM); glazing(m, g, q, 1.65, 3.9, 3, 6, -0.38); m.trim(g, q, FRAME, TRIM, true); holes.set(w, [...(holes.get(w) ?? []), shift(o, s * w.len, 0), shift(q, s * w.len, 10.9)]); }
  for (const w of WALLS) m.wall(w.m, [[0, -m.under], [w.len, -m.under], [w.len, EAVE + 0.1], [0, EAVE + 0.1]], holes.get(w) ?? [], WHITE);
}

/** kamenný portál s rozeklaným frontonem a nikou se sochou nad ním */
function portal(m: Mason, st: Statues): P2[][] {
  const g = tr(F, 0, 0.2), o = seg(1.7, 3.5, 0.2, 8), n = tr(F, 0, 4.95), h = 2.95, q = roundArch(1.4, h - 0.7, 12);
  m.reveal(g, o, 0.24, -0.4, SAND); m.panel(g, o, -0.38, DOOR); m.trim(g, jambs(o), [[0, 0.16], [0, 0.26], [0.08, 0.3], [0.22, 0.3], [0.26, 0.36], [0.32, 0.34], [0.33, 0]], SAND);
  m.fine(() => { block(m, g, -0.03, 0.03, 0, 3.4, -0.38, -0.32, SAND); for (const e of [-1, 1]) for (let i = 0; i < 6; i++) star(m, tr(g, e * 0.42, 0.35 + i * 0.52, -0.37), 0.2, DOOR, 4, 0.5); });
  for (const e of [-1, 1]) { block(m, tr(g, e * 1.32, 0), -0.2, 0.2, -0.2, 3.75, 0, 0.26, SAND); m.fine(() => { volute(m, tr(g, e * 1.32, 3.5, 0.26), 0.2, 0.12, SAND, 1.6, e); leaf(m, tr(g, e * 1.32, 2.7, 0.26), 0.3, 0.6, 0.1, SAND); }); }
  m.trim(tr(F, 0, 3.95), [[1.72, 0], [-1.72, 0]], [[0, 0], [0.04, 0.26], [0.14, 0.32], [0.18, 0.55], [0.3, 0.62], [0.34, 0]], SAND);
  for (const e of [-1, 1]) { const arc = Array.from({ length: 8 }, (_, i): P2 => { const a = i / 7 * 1.05; return [e * (1.75 - 1.05 * Math.sin(a)), 4.28 + 0.62 * (1 - Math.cos(a)) + 0.22 * Math.sin(a)]; }); m.trim(F, e > 0 ? arc : [...arc].reverse(), [[-0.02, 0], [0, 0.4], [0.14, 0.52], [0.2, 0.55], [0.22, 0]], SAND); m.fine(() => volute(m, tr(F, e * 0.78, 4.78, 0.3), 0.2, 0.2, SAND, 1.6, -e)); }
  m.reveal(n, q, 0.1, -0.5, TRIM, 0.1); m.panel(n, q, -0.49, SHADE); m.trim(n, jambs(q), [[0, 0], [0, 0.12], [0.1, 0.16], [0.24, 0.16], [0.26, 0]], TRIM);
  m.fine(() => { for (let i = 0; i < 9; i++) { const a = Math.PI * (i + 0.5) / 9; leaf(m, tr(n, 0, h - 0.7, -0.44).multiply(new THREE.Matrix4().makeRotationZ(a - Math.PI / 2)), 0.2, 0.6, 0.1, TRIM); } }); // mušle
  for (const e of [-1, 1]) { const p = tr(n, e * 1.1, 0); block(m, p, -0.14, 0.14, -0.3, 2.35, 0, 0.2, TRIM); block(m, p, -0.2, 0.2, 2.35, 2.62, 0, 0.28, TRIM); m.fine(() => { for (const q2 of [-1, 1]) volute(m, tr(p, q2 * 0.14, 2.42, 0.2), 0.12, 0.08, TRIM, 1.5, q2); }); }
  m.trim(tr(n, 0, 2.95), [[1.35, -0.3], [0.75, -0.3], [0.45, 0.05], [0, 0.18], [-0.45, 0.05], [-0.75, -0.3], [-1.35, -0.3]], [[0, 0], [0.04, 0.26], [0.16, 0.36], [0.2, 0]], TRIM);
  block(m, n, -0.5, 0.5, -0.28, 0.12, -0.3, 0.34, SAND); figure(m, st, 'svetice', tr(n, 0, 0.12, -0.02), 2.25); m.fine(() => star(m, tr(n, 0, 2.42, -0.16), 0.26, GOLD, 12, 0.7));
  return [shift(o, 0, 0.2), shift(q, 0, 4.95)];
}

function gable(m: Mason, st: Statues): void {
  const g = tr(F, 0, EAVE, -0.05), n = tr(g, 0, 1), o = roundArch(1.2, 2.5, 12), top: P2[] = [[3.6, 5.9]]; let p: P2 = [3.6, 5.9];
  for (const [cx, cy, x, y] of gableOutline()) { for (let i = 1; i <= 8; i++) { const t = i / 8; top.push([(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * cx + t * t * x, (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * cy + t * t * y]); } p = [x, y]; }
  const body: P2[] = [[-3.6, -0.2], [3.6, -0.2], ...top]; m.wall(g, body, [shift(o, 0, 1)], WHITE); m.wall(at(C, EAVE, -9.4), body, [], WHITE);
  for (const e of [-1, 1]) m.quad(V(C + e * 3.6, EAVE - 0.2, e > 0 ? -9.4 : -9.83), V(C + e * 3.6, EAVE - 0.2, e > 0 ? -9.83 : -9.4), V(C + e * 3.6, EAVE + 5.9, e > 0 ? -9.83 : -9.4), V(C + e * 3.6, EAVE + 5.9, e > 0 ? -9.4 : -9.83), WHITE);
  m.reveal(n, o, 0.1, -0.4, TRIM, 0.08); m.panel(n, o, -0.39, SHADE); m.trim(n, jambs(o), [[0, 0], [0, 0.12], [0.08, 0.15], [0.2, 0.15], [0.22, 0]], TRIM); block(m, n, -0.95, 0.95, -0.3, 0, 0, 0.36, TRIM); m.trim(tr(n, 0, 3.4), [[1.05, 0], [0, 0.42], [-1.05, 0]], [[-0.02, 0], [0, 0.2], [0.12, 0.32], [0.14, 0]], TRIM); figure(m, st, 'svetice', tr(n, 0, 0.02, -0.02), 2.3); m.fine(() => m.trim(tr(n, 0, 2.2, -0.2), oval(0.36, 0.36), [[0, 0], [0, 0.03], [0.05, 0.03], [0.05, 0]], GOLD, true));
  block(m, g, -3.65, 3.65, -0.1, 0.5, 0, 0.3, TRIM);
  for (const e of [-1, 1]) {
    m.plate(tr(g, e * 1.42, 0.85), notched(0.82, 1.65, 0.12), [], 0, 0.04, PINK); m.plate(tr(g, e * 1.42, 2.7), notched(0.82, 1.65, 0.12), [], 0, 0.04, PINK);
    for (const [x, w, d] of [[3.05, 0.85, 0.42], [2.12, 0.42, 0.26]]) { const f = tr(g, e * x, 0); block(m, f, -w / 2, w / 2, 0.5, 4.35, 0, d, WHITE); block(m, f, -w / 2 - 0.05, w / 2 + 0.05, 0.5, 0.75, 0, d + 0.05, TRIM); block(m, f, -w / 2, w / 2, 4.35, 5, 0, d, TRIM); block(m, f, -w / 2 - 0.1, w / 2 + 0.1, 4.92, 5.04, 0, d + 0.1, TRIM); m.fine(() => { for (const q of [-0.27, 0.27]) leaf(m, tr(f, q * w, 4.4, d), w * 0.5, 0.42, 0.12, TRIM); for (const q of [-1, 1]) volute(m, tr(f, q * w * 0.46, 4.74, d), w * 0.18, 0.1, TRIM, 1.5, q); }); }
  }
  const run: P2[] = [[3.62, 0], [3.62, 0.44], [2.5, 0.44], [2.5, 0.16], [-2.5, 0.16], [-2.5, 0.44], [-3.62, 0.44], [-3.62, 0]].map(([x, z]): P2 => [C - x, -9.83 - z]);
  m.course(run, [[0, 0], [0.05, 0.04], [0.08, 0.22], [0.26, 0.3], [0.28, 0.42], [0.36, 0.5], [0.36, 0.55], [0, 0.6]], EAVE + 5.02, TRIM, false);
  m.trim(g, top, [[-0.42, 0.02], [-0.4, 0.2], [-0.2, 0.26], [-0.16, 0.5], [0, 0.62], [0.05, 0.64]], TRIM); m.trim(g, top, [[0.05, 0.7], [0.1, 0.7], [0.12, -0.55], [0, -0.55]], TILE);
  m.fine(() => { for (let i = 1; i < top.length; i++) { const [a, b] = [top[i - 1], top[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), c = Math.max(1, Math.round(l / 0.24)); for (let j = 0; j < c; j++) { const t = (j + 0.5) / c, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t + 0.13; m.rod(V(x, y, 0.72).applyMatrix4(g), V(x, y, -0.5).applyMatrix4(g), 0.07, TILE, 5); } } });
  const k = tr(g, 0, 6.35); m.plate(k, oval(1.05, 0.55), [], 0, 0.1, TRIM); m.panel(k, oval(0.56, 0.38), 0.14, PINK); m.trim(k, oval(0.56, 0.38), [[0, 0.08], [0, 0.2], [0.08, 0.2], [0.1, 0.08]], TRIM, true); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(k, e * 0.92, 0.12, 0.08), 0.26, 0.1, TRIM, 1.7, e); volute(m, tr(k, e * 1.35, -0.12, 0.02), 0.22, 0.08, TRIM, 1.7, -e); } });
  // příčná střecha za štítem
  const hx = 3.3, y = EAVE + 4.6, ry = EAVE + 6.6;
  for (const e of [-1, 1]) {
    const v = (x: number, q: number, z: number) => V(C + e * x, q, z), face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, s: Stone) => (e > 0 ? m.quad(a, b, c, d, s) : m.quad(b, a, d, c, s));
    face(v(hx, EAVE - 0.2, -2.5), v(hx, EAVE - 0.2, -9.4), v(hx, y, -9.4), v(hx, y, -2.5), WHITE); face(v(hx + 0.25, y - 0.15, -3.5), v(hx + 0.25, y - 0.15, -9.4), v(0, ry, -9.4), v(0, ry, -1.5), SLATE);
    // volutové křídlo, báň s koulí a atika
    const w: P2[] = [[0, -0.2], [2.2, -0.2], [2.2, 1.25], [1.5, 1.32], [0.75, 1.75], [0.25, 2.5], [0, 3.1]], f = tr(g, e * 3.6, 0); m.plate(f, w.map(([x, q]): P2 => [x * e, q]), [], -0.35, 0.05, WHITE, true); m.trim(f, e > 0 ? w.slice(2).map(([x, q]): P2 => [x, q]) : w.slice(2).map(([x, q]): P2 => [-x, q]).reverse(), [[-0.12, 0.05], [-0.1, 0.12], [0.06, 0.14], [0.08, -0.38]], TRIM); m.fine(() => volute(m, tr(f, e * 1.75, 0.8, 0.05), 0.4, 0.12, TRIM, 2, e));
    const b = V(C + e * 5.3, EAVE + 1.35, -9.95); turned(m, b.x, b.z, b.y, [[0.2, 0], [0.24, 0.05], [0.12, 0.14], [0.3, 0.3], [0.36, 0.52], [0.28, 0.75], [0.1, 0.86], [0.12, 0.92], [0.02, 1.02]], FIGURE, 12);
    const x0 = C + e * 5.7, x1 = C + e * 10.3, mid = on((x0 + x1) / 2).f, L = Math.abs(x1 - x0) / 2; block(m, tr(mid, 0, EAVE, -0.1), -L, L, 0, 0.95, -0.3, 0, WHITE); m.quad(...([[L, 0], [-L, 0], [-L, 0.95], [L, 0.95]].map(([x, q]) => V(x, EAVE + q, -0.4).applyMatrix4(mid)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), WHITE);
    m.plate(tr(mid, e * 0.9, EAVE + 0.32, -0.1), notched(2.4, 0.45, 0.1), [], 0, 0.04, PINK); block(m, tr(mid, 0, EAVE, -0.1), -L - 0.06, L + 0.06, 0.95, 1.06, -0.38, 0.1, TILE);
    for (const [q, s] of [[8.05, 2.35], [9.65, 2.35]]) { const r = tr(on(C + e * q).f, 0, EAVE, -0.06); block(m, r, -0.42, 0.42, 0, 1.3, -0.45, 0.14, WHITE); block(m, r, -0.5, 0.5, 1.3, 1.45, -0.5, 0.22, TRIM); m.plate(tr(r, 0, 0.35, 0.14), notched(0.5, 0.75, 0.08), [], 0, 0.03, PINK); figure(m, st, 'andel', tr(r, 0, 1.45, -0.12).multiply(at(0, 0, 0, e * (q > 9 ? -0.35 : 0.2))), s); }
  }
  block(m, tr(g, 0, 7.35, -0.1), -0.4, 0.4, 0, 0.3, -0.4, 0.3, FIGURE); figure(m, st, 'andel', tr(g, 0, 7.6, -0.12), 2);
  for (const e of [-1, 1]) { const x = C + e * 2.65, z = -9.85, y0 = EAVE + 6.85; turned(m, x, z, y0, [[0.2, 0], [0.24, 0.08], [0.1, 0.2], [0.28, 0.42], [0.24, 0.62], [0.08, 0.75], [0.03, 0.85]], FIGURE, 12); m.rod(V(x, y0 + 0.8, z), V(x, y0 + 1.2, z), 0.02, GOLD, 5); m.fine(() => { for (let i = 0; i < 4; i++) star(m, at(x, y0 + 1.12, z, i * Math.PI / 2), 0.2, GOLD, 5, 0.45); }); }
}

export function stUrsula(m: Mason, st: Statues): void {
  facade(m, st); cornices(m); gable(m, st);
  for (const [a, b, c] of roofTriangles(true)) m.tri(V(...a).setY(a[1] === RIDGE ? RIDGE : a[1] + 0.1), V(...b).setY(b[1] === RIDGE ? RIDGE : b[1] + 0.1), V(...c).setY(c[1] === RIDGE ? RIDGE : c[1] + 0.1), SLATE);
  m.rod(V(-13, RIDGE, -0.6), V(13, RIDGE, -0.6), 0.09, SLATE, 6);
  for (const x of [-13, 13]) { m.rod(V(x, RIDGE, -0.6), V(x, RIDGE + 0.6, -0.6), 0.05, IRON, 6); m.ball(x, RIDGE + 0.55, -0.6, 0.12, GOLD, 10); }
  star(m, at(13, RIDGE + 0.95, -0.6, Math.PI), 0.34, GOLD, 5, 0.45); star(m, at(13, RIDGE + 0.95, -0.6), 0.34, GOLD, 5, 0.45);
}
