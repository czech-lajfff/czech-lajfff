// Bazilika sv. Jakuba Většího v Ultra: hladké smetanové průčelí se sdruženými pilastry, tři portály se štukovými poli,
// taškami kryté římsy, atika se sochami, západní věž a hodinová věž s osmibokými báněmi. Rozměry sdílí s běžným modelem
// (svJakub.ts), členění je z fotografií. Štuková pole jsou obecná skupina oblak a postav, ne kopie Mostova díla.
import * as THREE from 'three';
import { CLOCK, H, HIGH, LEAN_ROOFS, LEAN_SIDES, LOWER, NORTH, WEST, naveRoofTriangles, reliefOutline } from '../../svJakub';
import { COPPER, GLASS, GOLD, IRON, slab } from './gothic';
import { KIND, LAYER, at, ellipse, gothicArch, gothicTop, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { BALUSTER, leaf, turned, volute } from './ornament';
import { FRAME, V, block, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#e4d8bd', layer: LAYER.stucco, rough: 0.94, soot: 0.12 }, TRIM: Stone = { color: '#ebe1ca', layer: LAYER.stucco, rough: 0.92, soot: 0.18 };
const OCHRE: Stone = { color: '#c9a878', layer: LAYER.stucco, rough: 0.95, soot: 0.34 }, OCHRE_TRIM: Stone = { color: '#d4b98c', layer: LAYER.stucco, rough: 0.94, soot: 0.3 };
const STUCCO: Stone = { color: '#b9ae9a', rough: 0.9, soot: 0.36 }, STUCCO_DEEP: Stone = { color: '#958b79', rough: 0.95, soot: 0.5, ao: 0.75 };
const SAND: Stone = { color: '#9b8568', rough: 0.9, soot: 0.36 }, BASE: Stone = { color: '#a29680', kind: KIND.ashlar, rough: 0.92, soot: 0.4 }, FIGURE: Stone = { color: '#5f564a', rough: 0.88, soot: 0.5 };
const TILE: Stone = { color: '#a5533a', layer: LAYER.tile, rough: 0.9, soot: 0.2 }, DOOR: Stone = { color: '#4b382b', layer: LAYER.wood, rough: 0.7, soot: 0.3 }, LOUVRE: Stone = { color: '#6b4c36', kind: KIND.louvre, rough: 0.85 };
const DIAL: Stone = { color: '#1f2226', kind: KIND.paint, rough: 0.6 };
type M4 = THREE.Matrix4;
type Wall = { m: M4; a: P2; b: P2; len: number; holes: P2[][] };

/** stěny obrysu: obrys běží tak, že ven je vpravo; rámec má počátek vlevo při pohledu zvenku */
function wallsOf(ring: readonly number[]): Wall[] {
  const n = ring.length / 2, out: Wall[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, b: P2 = [ring[2 * i], ring[2 * i + 1]], a: P2 = [ring[2 * j], ring[2 * j + 1]];
    out.push({ a, b, m: at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), len: Math.hypot(b[0] - a[0], b[1] - a[1]), holes: [] });
  }
  return out;
}
/** nejbližší stěna k bodu a rámec v jeho patě; `cut` proříznou její líc */
function spot(walls: Wall[], x: number, z: number): { f: M4; cut: (...o: P2[][]) => void } {
  let best = walls[0], at0 = 0, d0 = Infinity;
  for (const w of walls) {
    const ux = (w.b[0] - w.a[0]) / w.len, uz = (w.b[1] - w.a[1]) / w.len, s = Math.min(w.len, Math.max(0, (x - w.a[0]) * ux + (z - w.a[1]) * uz)), d = Math.hypot(w.a[0] + ux * s - x, w.a[1] + uz * s - z);
    if (d < d0) { d0 = d; best = w; at0 = s; }
  }
  return { f: tr(best.m, at0, 0), cut: (...o) => { best.holes.push(...o.map((q) => shift(q, at0, 0))); } };
}
const raise = (m: Mason, walls: Wall[], y0: number, y1: number, s: (w: Wall) => Stone): void => { for (const w of walls) m.wall(w.m, [[0, y0], [w.len, y0], [w.len, y1], [0, y1]], w.holes, s(w)); };

/** okno s olověným sklem, ostěním, šambránou a parapetem; vrátí otvor */
function window(m: Mason, f: M4, y: number, w: number, h: number, rise: number, s: Stone, grille = false): P2[] {
  const o = roundArch(w, h - rise, 12, rise / (w / 2)), g = tr(f, 0, y), a = w / 2;
  m.reveal(g, o, 0, -0.42, s, 0.1); m.panel(g, o, -0.4, GLASS); m.trim(g, jambs(o), FRAME, s);
  block(m, g, -a - 0.4, a + 0.4, -0.22, 0, 0, 0.24, s); block(m, g, -a - 0.3, a + 0.3, -0.34, -0.22, 0, 0.12, s);
  m.fine(() => {
    const nx = Math.max(2, Math.round(w / 0.42)), ny = Math.max(3, Math.round(h / 0.42)), top = (x: number) => h - rise + rise * Math.sqrt(Math.max(0, 1 - (x / a) ** 2));
    for (let i = 1; i < nx; i++) { const x = -a + i * w / nx; block(m, g, x - 0.014, x + 0.014, 0, top(x), -0.4, -0.35, IRON); }
    for (let i = 1; i < ny; i++) { const v = i * h / ny, q = v < h - rise ? a : a * Math.sqrt(Math.max(0, 1 - ((v - h + rise) / rise) ** 2)); if (q > 0.1) block(m, g, -q, q, v - 0.014, v + 0.014, -0.4, -0.35, IRON); }
    if (grille) for (const e of [-1, 1]) for (let c = -h; c < w + h; c += 0.3) {
      const p0 = Math.max(0, c - h + rise), p1 = Math.min(w, c); if (p1 - p0 > 0.1) m.rod(V(e * (p0 - a), c - p0, -0.1).applyMatrix4(g), V(e * (p1 - a), c - p1, -0.1).applyMatrix4(g), 0.012, IRON, 4);
    }
  });
  return shift(o, 0, y);
}
/** oválné okno v prstenci se čtyřmi klenáky */
function oculus(m: Mason, f: M4, y: number, r: number, s: Stone): P2[] {
  const g = tr(f, 0, y), o = ellipse(0, 0, r * 1.18, r, 20);
  m.reveal(g, o, 0, -0.4, s, 0.06); m.panel(g, o, -0.38, GLASS); m.trim(g, o, [[0, 0], [0, 0.08], [0.06, 0.13], [0.22, 0.13], [0.28, 0.06], [0.28, 0]], s, true);
  for (const [x, v, w, h] of [[0, r + 0.14, 0.17, 0.2], [0, -r - 0.14, 0.17, 0.2], [r * 1.18 + 0.14, 0, 0.2, 0.17], [-r * 1.18 - 0.14, 0, 0.2, 0.17]]) block(m, g, x - w, x + w, v - h, v + h, 0, 0.17, s);
  m.fine(() => { for (const x of [-0.33, 0, 0.33]) block(m, g, x * r - 0.012, x * r + 0.012, -r * 0.9, r * 0.9, -0.38, -0.34, IRON); for (const v of [-0.33, 0.33]) block(m, g, -r, r, v * r - 0.012, v * r + 0.012, -0.38, -0.34, IRON); });
  return shift(o, 0, y);
}
/** vpadlé pole v tenkém rámu */
const field = (m: Mason, f: M4, x: number, y: number, w: number, h: number, s: Stone): void => m.trim(tr(f, x, y), [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], [[-0.09, 0], [-0.07, 0.045], [0, 0.045], [0.02, 0]], s, true);
/** slepý lomený oblouk s kamenným ostěním */
function lancet(m: Mason, f: M4, y: number, w: number, h: number, band: number, s: Stone): void {
  const o = gothicArch(w, h - gothicTop(w, 0.95), 0.95, 8); m.trim(tr(f, 0, y), jambs(o), [[-band, 0], [-band, 0.03], [0, 0.03], [0.01, 0]], s);
}

/** pilastr s patkou a kompozitní hlavicí */
function pilaster(m: Mason, f: M4, w: number, y0: number, y1: number, cap: number, d = 0.3): void {
  const a = w / 2, y = y1 - cap;
  block(m, f, -a - 0.12, a + 0.12, y0, y0 + 0.5, 0, d + 0.12, TRIM); block(m, f, -a - 0.06, a + 0.06, y0 + 0.5, y0 + 0.66, 0, d + 0.06, TRIM);
  block(m, f, -a, a, y0 + 0.66, y, 0, d, TRIM); block(m, f, -a - 0.05, a + 0.05, y - 0.12, y, 0, d + 0.05, TRIM);
  block(m, f, -a + 0.04, a - 0.04, y, y1 - 0.18, 0, d, STUCCO); block(m, f, -a - 0.16, a + 0.16, y1 - 0.18, y1, 0, d + 0.18, STUCCO);
  m.fine(() => {
    for (const x of [-0.34, 0, 0.34]) leaf(m, tr(f, x * w, y + 0.03, d), w * 0.38, cap * 0.5, 0.2, STUCCO);
    for (const x of [-0.17, 0.17]) leaf(m, tr(f, x * w, y + cap * 0.25, d), w * 0.36, cap * 0.48, 0.24, STUCCO);
    for (const e of [-1, 1]) volute(m, tr(f, e * (a - 0.06), y1 - 0.42, d + 0.02), 0.24, 0.16, STUCCO, 1.7, e);
  });
}

// ---- štuková pole nad portály ------------------------------------------------------------------------------------------
/** postavy v poli: vodorovně v násobku šířky, svisle v násobku výšky, výška postavy (m), náklon, socha */
const GROUP: [number, number, number, number, string][] = [
  [-0.78, 0.03, 1.9, 0.12, 'svetice'], [0.78, 0.03, 1.9, -0.12, 'josef'], [-0.72, 0.31, 1.7, 0.3, 'andel'], [0.72, 0.31, 1.7, -0.3, 'andel'],
  [-0.4, 0.45, 1.8, 0.1, 'kniha'], [0.4, 0.45, 1.8, -0.12, 'svetice'], [0, 0.5, 2.2, 0, 'salvator'], [-0.56, 0.64, 1.5, 0.45, 'andel'], [0.56, 0.64, 1.5, -0.45, 'andel'],
  [-0.22, 0.79, 1.35, 0.3, 'andel'], [0.22, 0.79, 1.35, -0.3, 'andel'],
];
function relief(m: Mason, st: Statues, f: M4, rx: number, y: number, h: number, hole: P2[], seed: number): void {
  const g = tr(f, 0, y), outline = reliefOutline(rx, h), inner = shift(hole, 0, -y), w = Math.max(...inner.map((p) => p[0])), top = Math.max(...inner.map((p) => p[1]));
  m.plate(g, outline, [inner], 0, 0.16, STUCCO_DEEP);
  m.trim(g, jambs(inner), [[0, 0.1], [0, 0.34], [0.09, 0.4], [0.2, 0.34], [0.24, 0.16]], STUCCO);
  let r = seed; const rnd = (): number => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  const half = (v: number): number => { let q = 0; for (let i = 1; i < 11; i++) { const [a, b] = [outline[i - 1], outline[i]]; if (b[1] >= v * h && a[1] <= v * h) q = a[0] + (b[0] - a[0]) * (v * h - a[1]) / Math.max(0.01, b[1] - a[1]); } return q; };
  const free = (x: number, v: number, q: number): boolean => Math.abs(x) > w + q || v * h > top + q;
  // oblaka: shluky zploštělých kup po obvodu a pod postavami
  for (let i = 0; i < 46; i++) {
    const v = 0.04 + 0.9 * (i / 46), e = i % 2 ? 1 : -1, x = e * half(v) * (i % 3 ? 0.72 + 0.26 * rnd() : 0.5 * rnd()), q = 0.15 + 0.13 * rnd();
    if (free(x, v, q)) for (let j = 0; j < 2; j++) m.mesh(new THREE.SphereGeometry(q * (1 - 0.22 * j), 9, 6), tr(g, x + (j ? (j - 1.5) * 2.4 * q : 0), v * h + (rnd() - 0.4) * q * j, 0.13 + 0.04 * j).multiply(new THREE.Matrix4().makeRotationZ(rnd() * 3).scale(new THREE.Vector3(1.3, 0.9, 1))), STUCCO, true);
  }
  for (const [u, v, k, tilt, id] of GROUP) {
    const x = u * half(Math.min(0.9, v + 0.06)), t = st.get(id)!, q = tr(g, x, v * h, 0.3).multiply(new THREE.Matrix4().makeRotationZ(tilt)).multiply(new THREE.Matrix4().makeRotationY(-Math.sign(u) * 0.35));
    if (!free(x, v, 0.3)) continue;
    const s = scaled(q, k * rx / 2.4 * 1.05 / (t.max.y - t.min.y)); place(m, st, `${id}~`, s, STUCCO);
  }
  m.fine(() => {
    for (const e of [-1, 1]) {
      volute(m, tr(g, e * (w + 0.42), 0.5, 0.2), 0.42, 0.26, STUCCO, 2, e); volute(m, tr(g, e * (w + 0.3), top * 0.86, 0.2), 0.3, 0.24, STUCCO, 1.8, -e);
      for (let i = 0; i < 9; i++) { const v = 0.08 + i * 0.1; leaf(m, tr(g, e * half(v) * 0.94, v * h, 0.1).multiply(new THREE.Matrix4().makeRotationZ(-e * (0.9 - i * 0.07))), 0.42, 0.62, 0.3, STUCCO); }
    }
    leaf(m, tr(g, 0, h * 0.93, 0.12), 0.6, 0.8, 0.3, STUCCO);
  });
}

/** pískovcový portál: ostění, konzoly, prohnutá nebo oblouková nadpražní římsa a kladené dveře */
function portal(m: Mason, f: M4, w: number, h: number, great: boolean): P2[] {
  const g = tr(f, 0, 0.12), a = w / 2, o = slab(w, 0, h), c = a + (great ? 0.62 : 0.42);
  m.reveal(g, o, 0.1, -0.5, SAND); m.panel(g, o, -0.48, DOOR);
  m.trim(g, [[a, 0], [a, h], [-a, h], [-a, 0]], [[0, 0.1], [0, 0.2], [0.08, 0.26], [0.22, 0.26], [0.28, 0.34], [0.34, 0.3], [0.36, 0]], SAND);
  for (const e of [-1, 1]) {
    const p = tr(g, e * c, 0); block(m, p, -0.26, 0.26, 0, h + 0.4, 0, 0.34, SAND); block(m, p, -0.32, 0.32, 0, 0.5, 0, 0.42, SAND);
    m.fine(() => { volute(m, tr(p, 0, h + 0.05, 0.34), 0.26, 0.16, SAND, 1.7, e); leaf(m, tr(p, 0, h - 1.05, 0.34), 0.4, 0.8, 0.14, SAND); });
  }
  block(m, g, -c - 0.3, c + 0.3, h + 0.4, h + 0.85, 0, 0.36, SAND);
  const r = great ? 0.95 : 0.8, arc = Array.from({ length: 13 }, (_, i): P2 => { const t = Math.PI * i / 12; return [Math.cos(t) * a * 0.95, h + 0.95 + Math.sin(t) * r]; });
  m.trim(g, [[c + 0.36, h + 0.9], [a * 0.97, h + 0.92], ...arc.slice(1, -1), [-a * 0.97, h + 0.92], [-c - 0.36, h + 0.9]], [[-0.06, 0], [-0.04, 0.4], [0.06, 0.52], [0.16, 0.62], [0.22, 0.62], [0.26, 0]], SAND);
  m.panel(g, [[a * 0.95, h + 0.85], ...arc, [-a * 0.95, h + 0.85]], 0.12, SAND);
  m.fine(() => {
    for (const e of [-1, 1]) { volute(m, tr(g, e * a * 0.42, h + 1.2, 0.12), 0.26, 0.1, SAND, 1.6, e); if (!great) turned(m, ...xz(tr(g, e * (c + 0.05), 0, 0.3)), h + 1.24, [[0.2, 0], [0.12, 0.08], [0.26, 0.3], [0.2, 0.5], [0, 0.6]], SAND, 10); }
    for (const e of [-1, 1]) for (let i = 0; i < 4; i++) { const q = tr(g, e * a * 0.5, 0.25 + i * h / 4.3, -0.48); block(m, q, -a * 0.38, a * 0.38, 0, h / 5.4, 0, 0.05, DOOR); block(m, q, -a * 0.26, a * 0.26, 0.12, h / 5.4 - 0.12, 0.05, 0.08, DOOR); }
    block(m, g, -0.04, 0.04, 0, h, -0.48, -0.38, DOOR);
  });
  return shift(o, 0, 0.12);
}
const xz = (f: M4): [number, number] => { const v = V(0, 0, 0).applyMatrix4(f); return [v.x, v.z]; };

// ---- římsy ----------------------------------------------------------------------------------------------------------
const CORNICE: Profile = [[0, 0], [0.06, 0.02], [0.08, 0.24], [0.16, 0.28], [0.18, 0.44], [0.34, 0.54], [0.36, 0.7], [0.52, 0.76], [0.56, 0.9], [0.62, 0.96]];
/** římsa krytá prejzy; `y` je dolní hrana, `back` hloubka stříšky. Prejzy jsou jednotlivé kusy jen zblízka. */
function tiled(m: Mason, path: P2[], y: number, closed: boolean, k = 1, back = 0.1): void {
  m.course(path, CORNICE.map(([o, h]): P2 => [o * k, h * k]), y, TRIM, closed);
  const y1 = y + 0.96 * k, o = 0.68 * k; m.course(path, [[o - 0.06, y1 - y], [o, y1 - y + 0.02], [o, y1 - y + 0.08], [-back, y1 - y + 0.42]], y, TILE, closed);
  m.fine(() => { for (let i = 0; i < path.length - (closed ? 0 : 1); i++) {
    const a = path[i], b = path[(i + 1) % path.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(l / 0.25); if (l < 0.4) continue;
    const u: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], out: P2 = [u[1], -u[0]];
    for (let j = 0; j < n; j++) { const s = (j + 0.5) * l / n, p = (d: number, v: number) => V(a[0] + u[0] * s + out[0] * d, v, a[1] + u[1] * s + out[1] * d); m.rod(p(o + 0.04, y1 + 0.09), p(0, y1 + 0.4), 0.075, TILE, 5, 0.065); }
  } });
}
/** obrys věže tak, aby „ven“ bylo vpravo */
const around = (x: number, z: number, w: number, d: number): P2[] => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

/** osmiboká báň s lucernou, makovicí a křížem */
function crown(m: Mason, x: number, z: number, top: number, end: number, r: number): void {
  const h = end - top, rings = (p: P2[]): P2[] => p.map(([q, v]) => [q * r, top + v * h]);
  m.loft(x, z, rings([[1.2, 0], [1.02, 0.02], [0.93, 0.045], [0.97, 0.08], [0.98, 0.13], [0.93, 0.18], [0.82, 0.235], [0.64, 0.28], [0.48, 0.31], [0.44, 0.335], [0.47, 0.345], [0.47, 0.36], [0.36, 0.365]]), 8, COPPER);
  m.loft(x, z, rings([[0.26, 0.36], [0.26, 0.52]]), 8, { ...DIAL, color: '#2a3431' });
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, q = r * 0.36; m.box(x + Math.sin(a) * q, z + Math.cos(a) * q, 0.24, 0.24, top + 0.36 * h, top + 0.52 * h, COPPER, a); }
  m.loft(x, z, rings([[0.36, 0.5], [0.42, 0.51], [0.5, 0.53], [0.5, 0.54], [0.38, 0.565], [0.42, 0.6], [0.4, 0.63], [0.26, 0.665], [0.12, 0.7], [0.06, 0.75], [0.03, 0.86]]), 8, COPPER);
  m.fine(() => { for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, p: P2[] = rings([[1.02, 0.02], [0.93, 0.045], [0.97, 0.08], [0.98, 0.13], [0.93, 0.18], [0.82, 0.235], [0.64, 0.28], [0.48, 0.31]]); for (let j = 1; j < p.length; j++) m.rod(V(x + Math.sin(a) * p[j - 1][0], p[j - 1][1], z + Math.cos(a) * p[j - 1][0]), V(x + Math.sin(a) * p[j][0], p[j][1], z + Math.cos(a) * p[j][0]), 0.05, COPPER, 5); } });
  m.ball(x, top + 0.885 * h, z, 0.3, GOLD, 14); const y = top + 0.9 * h; m.box(x, z, 0.07, 0.07, y, end, GOLD); m.box(x, z, 0.07, 0.62, y + (end - y) * 0.55, y + (end - y) * 0.55 + 0.08, GOLD);
}

function westTower(m: Mason): void {
  const { x, z, w, d } = WEST, faces = wallsOf(around(x, z, w, d).flat());
  for (const [px, pz, seen] of [[x - w / 2, z, 1], [x, z + d / 2, 1], [x + w / 2, z, 0], [x, z - d / 2, 0]]) {
    const { f, cut } = spot(faces, px, pz), g = tr(f, 0, 33.2), o = roundArch(1.75, 2.55, 10, 0.5);
    m.reveal(g, o, 0, -0.35, TRIM); m.panel(g, o, -0.3, LOUVRE); m.trim(g, jambs(o), FRAME, TRIM); cut(shift(o, 0, 33.2));
    block(m, g, -0.05, 0.05, 0, 2.95, -0.3, -0.22, LOUVRE); block(m, g, -1.3, 1.3, -0.24, 0, 0, 0.22, TRIM); field(m, f, 0, 31.1, 2.6, 1.35, TRIM);
    m.trim(g, [[1.45, 3.05], [1.1, 3.2], [0.6, 3.5], [0, 3.6], [-0.6, 3.5], [-1.1, 3.2], [-1.45, 3.05]], [[-0.1, 0], [-0.06, 0.18], [0.06, 0.3], [0.14, 0.3], [0.16, 0]], TRIM);
    for (const e of [-1, 1]) block(m, tr(f, e * (w / 2 - 0.62), 0), -0.5, 0.5, 30.6, 38.6, 0, 0.07, TRIM);
    if (!seen) continue;
    cut(oculus(m, f, 27.6, 0.55, TRIM)); lancet(m, f, H.first + 0.5, 2.7, 6, 0.26, SAND);
    for (const e of [-1, 1]) { block(m, tr(f, e * (w / 2 - 0.62), 0), -0.5, 0.5, 26, 29.7, 0, 0.07, TRIM); block(m, tr(f, e * (w / 2 - 0.55), 0), -0.5, 0.5, H.first + 0.4, 24.2, 0, 0.08, TRIM); }
  }
  raise(m, faces, H.aisle - 0.5, H.west, () => WALL);
  const ring = around(x, z, w, d);
  tiled(m, ring, H.second - 0.8, true, 0.75); m.course(ring, [[0, 0], [0.12, 0.04], [0.14, 0.16], [0.3, 0.26], [0.3, 0.36], [0.08, 0.5], [0, 0.5]], 29.9, TRIM);
  m.course(ring, CORNICE.map(([o, h]): P2 => [o * 1.05, h * 1.1]), H.west - 1.1, TRIM); m.course(ring, [[0.65, 0], [0.75, 0], [0.75, 0.1], [-0.4, 0.55]], H.west - 0.05, COPPER);
  m.prism(ring, H.west, H.west + 0.4, COPPER); crown(m, x, z, H.west + 0.2, H.westTop, 3.32);
}

function clockTower(m: Mason): void {
  const { x, z, w, d } = CLOCK, mid = H.north - 8.6, faces = wallsOf(NORTH);
  raise(m, faces, -m.under, H.north, () => WALL);
  for (const [px, pz, turn, along] of [[x - w / 2, z, 0, d], [x + w / 2, z, 0, d], [x, z + d / 2, 1, w], [x, z - d / 2, 1, w]]) {
    const { f } = spot(faces, px, pz);
    for (let i = -1; i <= 1; i++) for (const [y, h] of [[mid + 0.4, 6.7], [mid - 8.1, 7]]) {
      const g = tr(f, i * along * 0.25, y), b = along * 0.17, o = gothicArch(b, h - gothicTop(b, 0.95), 0.95, 6);
      m.panel(g, o, 0.012, OCHRE_TRIM); m.trim(g, jambs(o), [[0, 0], [0, 0.09], [0.07, 0.12], [0.16, 0.05], [0.16, 0]], TRIM);
    }
    if (!turn) continue;
    const g = tr(f, 0, H.north - 3.7); block(m, g, -1.8, 1.8, -1.95, 1.95, 0, 0.2, DIAL);
    m.trim(g, [[-1.8, -1.95], [1.8, -1.95], [1.8, 1.95], [-1.8, 1.95]], [[-0.06, 0.2], [-0.05, 0.25], [0.05, 0.25], [0.06, 0]], IRON, true);
    m.trim(g, ellipse(0, 0, 1.24, 1.24, 32), [[-0.02, 0.2], [-0.02, 0.215], [0.02, 0.215], [0.02, 0.2]], GOLD, true);
    for (let i = 0; i < 12; i++) block(m, g.clone().multiply(new THREE.Matrix4().makeRotationZ(i * Math.PI / 6)), -(i % 3 ? 0.04 : 0.08), i % 3 ? 0.04 : 0.08, 1.3, 1.62, 0.2, 0.225, GOLD);
    for (const [a, l, q] of [[1.05, 0.9, 0.07], [-0.9, 1.4, 0.05]]) block(m, g.clone().multiply(new THREE.Matrix4().makeRotationZ(-a)), -q, q, -0.2, l, 0.23, 0.26, GOLD);
  }
  const ring = around(x, z, w, d);
  m.course(ring, [[0, 0], [0.1, 0.03], [0.12, 0.14], [0.28, 0.24], [0.3, 0.36], [0, 0.55]], mid - 0.35, TRIM);
  m.course(ring, CORNICE.map(([o, h]): P2 => [o * 0.85, h]), H.north - 0.95, TRIM); m.course(ring, [[0.53, 0], [0.62, 0], [0.62, 0.1], [-0.5, 0.5]], H.north - 0.02, COPPER);
  m.prism(ring, H.north, H.north + 0.3, COPPER); crown(m, x, z, H.north + 0.15, H.northTop, 2.75);
}

/** střední díl průčelí nad první římsou, trojúhelný štít, balustráda se sochami a prohnutý nástavec */
function centre(m: Mason, st: Statues, W: M4): void {
  const a = 5.72, y0 = H.aisle - 0.4, y1 = H.second, o = window(m, W, H.first + 2.1, 2.4, 4.7, 1.15, TRIM);
  m.wall(W, slabX(-a, a, y0, y1), [o], WALL); for (const e of [-1, 1]) block(m, W, e > 0 ? a - 0.5 : -a, e > 0 ? a : -a + 0.5, y0, y1, -1.44, -0.01, WALL);
  for (const u of [-5.15, -3.7, 3.7, 5.15]) pilaster(m, tr(W, u, 0), 0.95, H.first + 0.6, y1 - 0.95, 1.15, 0.24);
  for (const e of [-1, 1]) field(m, W, e * 2.45, H.first + 1.6, 0.85, 6, TRIM);
  // segmentová nadokenní římsa na konzolách
  const g = tr(W, 0, H.first + 7.15), arc = Array.from({ length: 11 }, (_, i): P2 => { const t = 1 - i / 5; return [t * 1.95, 0.55 * (1 - t * t)]; });
  m.trim(g, [[2.35, 0], ...arc, [-2.35, 0]], [[-0.18, 0], [-0.14, 0.2], [0, 0.34], [0.12, 0.42], [0.18, 0.42], [0.2, 0]], TRIM);
  m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(g, e * 1.85, -0.38, 0), 0.24, 0.26, TRIM, 1.6, e); leaf(m, tr(g, e * 0.45, -0.32, 0.05).multiply(new THREE.Matrix4().makeRotationZ(-e * 1.1)), 0.35, 0.6, 0.16, STUCCO); } leaf(m, tr(g, 0, -0.3, 0.05), 0.5, 0.7, 0.2, STUCCO); });
  // kladí a štít
  const [cx, cz] = xz(W), line: P2[] = [[cx + 1.4, cz + a], [cx, cz + a], [cx, cz - a], [cx + 1.4, cz - a]];
  m.course(line, CORNICE, y1 - 0.96, TRIM, false);
  const p = tr(W, 0, y1), rise = 2.3; m.panel(p, [[-6.1, 0], [6.1, 0], [0, rise]], 0.1, TRIM); m.wall(tr(W, 0, y1, -0.6), [[-6.1, 0], [6.1, 0], [0, rise]], [], TRIM);
  m.trim(p, [[6.35, 0], [0, rise + 0.08], [-6.35, 0]], [[-0.42, 0.1], [-0.38, 0.26], [-0.16, 0.42], [-0.1, 0.62], [0.02, 0.66], [0.04, 0.66]], TRIM); m.trim(p, [[6.45, 0], [0, rise + 0.1], [-6.45, 0]], [[0.03, 0.74], [0.1, 0.76], [0.2, -0.7]], TILE);
  m.fine(() => {
    const l = Math.hypot(6.4, rise); for (const e of [-1, 1]) for (let i = 0; i < 26; i++) { const t = (i + 0.5) / 26, q = (z: number, v: number) => V(e * 6.4 * (1 - t) - e * 0.02 * l, rise * t + 0.24 + v, z).applyMatrix4(p); m.rod(q(0.8, 0), q(-0.6, 0.14), 0.08, TILE, 5, 0.07); }
    m.trim(tr(p, 0, 0.95), ellipse(0, 0, 0.42, 0.52, 16), [[0, 0.1], [0, 0.24], [0.1, 0.26], [0.14, 0.1]], STUCCO, true); m.panel(tr(p, 0, 0.95), ellipse(0, 0, 0.42, 0.52, 16), 0.16, STUCCO);
    for (const e of [-1, 1]) { volute(m, tr(p, e * 0.95, 0.72, 0.1), 0.34, 0.16, STUCCO, 1.9, e); leaf(m, tr(p, e * 1.3, 0.55, 0.12).multiply(new THREE.Matrix4().makeRotationZ(-e * 1.35)), 0.4, 1.1, 0.18, STUCCO); }
  });
  // nástavec: segment se dvěma křídly, na jeho okrajích sochy
  const G = tr(W, 0, y1, -0.7), side: P2[] = [[5.6, 0], [5.5, 2.5], [4.5, 2.75], [4, 3.3], [3.75, 4.2], [3.62, 5.2], [3.4, 5.9], [2.75, 6.65], [1.8, 7.25], [0.9, 7.6], [0, 7.7]], out: P2[] = [...side, ...side.slice(0, -1).reverse().map(([u, v]): P2 => [-u, v])];
  m.plate(G, out, [], -0.45, 0, WALL, true); m.trim(G, out, [[-0.02, -0.45], [0.02, -0.5], [0.14, -0.5], [0.16, 0.2], [0.04, 0.2], [-0.02, 0.12], [-0.2, 0.08], [-0.22, 0]], TRIM);
  m.trim(tr(G, 0, 4.9), [[2.75, 0], [2.4, 0.7], [1.6, 1.4], [0, 1.95], [-1.6, 1.4], [-2.4, 0.7], [-2.75, 0]], [[-0.08, 0], [-0.06, 0.08], [0.06, 0.08], [0.08, 0]], TRIM);
  block(m, G, -3.6, 3.6, 4.5, 4.8, 0, 0.3, TRIM);
  m.fine(() => { leaf(m, tr(G, 0, 5.15, 0.02), 0.9, 1.15, 0.3, STUCCO); for (const e of [-1, 1]) { volute(m, tr(G, e * 0.95, 5.55, 0), 0.4, 0.16, STUCCO, 2, e); leaf(m, tr(G, e * 0.8, 5.1, 0.02).multiply(new THREE.Matrix4().makeRotationZ(-e * 1.2)), 0.5, 1.3, 0.24, STUCCO); } });
  // balustráda před nástavcem
  const B = tr(W, 0, y1 + 1.35, -0.3); for (const e of [-1, 1]) {
    for (const [u0, u1] of [[1.7, 5.4]]) { const f = tr(B, e * (u0 + u1) / 2, 0), l = (u1 - u0) / 2; block(m, f, -l, l, -1.4, 0.95, -0.3, 0.05, FIGURE); block(m, f, -l, l, 0.95, 1.1, -0.35, 0.1, FIGURE); block(m, f, -l, l, 1.85, 2, -0.35, 0.1, FIGURE);
      m.fine(() => { for (let i = 0; i < 10; i++) { const [bx, bz] = xz(tr(f, -l + (i + 0.5) * l / 5, 0, -0.12)); turned(m, bx, bz, y1 + 2.45, BALUSTER, FIGURE, 8, 0.76); } }); }
    for (const [u, id, h] of [[5.2, 'josef', 1.9], [3.3, 'biskup', 2.1]] as const) {
      const f = tr(B, e * u, 0, -0.12), id2 = e > 0 ? id : id === 'josef' ? 'svetice' : 'kniha', t = st.get(id2)!; block(m, f, -0.42, 0.42, -1.4, 2.15, -0.4, 0.35, FIGURE);
      const s = scaled(tr(f, 0, 2.15), h / (t.max.y - t.min.y)); m.fine(() => place(m, st, id2, s, FIGURE)); m.far(() => place(m, st, `${id2}~`, s, FIGURE));
    }
  }
  const top = tr(G, 0, 7.8, -0.15); block(m, top, -0.5, 0.5, 0, 0.35, -0.3, 0.3, FIGURE); const t = st.get('andel')!, s = scaled(tr(top, 0, 0.35), 1.7 / (t.max.y - t.min.y)); m.fine(() => place(m, st, 'andel', s, FIGURE)); m.far(() => place(m, st, 'andel~', s, FIGURE));
}
const slabX = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

export function svJakub(m: Mason, st: Statues): void {
  const low = wallsOf(LOWER), high = wallsOf(HIGH), W = at(-38.24, 0, -0.64, -Math.PI / 2), south = (x: number) => spot(low, x, 13.05);
  // průčelí v přízemí: tři portály, štuková pole s okny
  for (const [x, z, w, h, y, rh, seed] of [[-38.22, -0.66, 2.3, 3.55, 5.5, 8, 11], [-37.3, -10.05, 1.6, 2.7, 4.75, 7.1, 23], [-37.8, 9, 1.6, 2.7, 4.75, 7.1, 37]]) {
    const { f, cut } = spot(low, x, z), great = w > 2, ww = great ? 1.95 : 1.75, wh = great ? 2.35 : 2.6, o = shift(roundArch(ww, wh - ww / 2, 12), 0, y + 0.15);
    m.reveal(f, o, 0.16, -0.4, STUCCO); m.panel(f, o, -0.38, GLASS); cut(o, portal(m, f, w, h, great)); relief(m, st, f, great ? 2.5 : 2.05, y, rh, o, seed);
    m.fine(() => { for (let i = 1; i < 5; i++) block(m, f, -ww / 2 + i * ww / 5 - 0.012, -ww / 2 + i * ww / 5 + 0.012, y + 0.15, y + wh - 0.1, -0.38, -0.33, IRON); for (let i = 1; i < 6; i++) block(m, f, -ww / 2 + 0.05, ww / 2 - 0.05, y + i * 0.4, y + i * 0.4 + 0.025, -0.38, -0.33, IRON); });
    if (!great) { cut(oculus(m, f, 13.15, 0.55, TRIM)); field(m, f, 0, 12.2, 5.2, 1.9, TRIM); for (const e of [-1, 1]) block(m, tr(f, e * 3.35, 0), -0.42, 0.42, 1.1, 14.1, 0, 0.08, TRIM); }
  }
  for (const u of [-5.0, -3.6, 3.55, 4.9]) pilaster(m, tr(W, u, 0, 0.02), 1.05, 0.9, H.first - 1, 1.5);
  // jižní loď: dvě řady oken mezi lizénami
  for (let i = 0; i < 5; i++) {
    const x = -26.3 + i * 6.6, { f, cut } = south(x); if (x > 2) break;
    cut(window(m, f, 4.6, 2.5, 2.7, 1.15, OCHRE_TRIM, true), window(m, f, 9, 2.6, 4, 1.25, OCHRE_TRIM));
    for (const e of [-1, 1]) if (x + e * 3.3 > -29.5 && x + e * 3.3 < 2.6) block(m, south(x + e * 3.3).f, -0.55, 0.55, 0.9, 13.9, 0, 0.12, OCHRE_TRIM);
  }
  { const { f, cut } = south(-33.8); cut(window(m, f, 5.1, 2.05, 2.9, 0.95, TRIM, true), oculus(m, f, 13.15, 0.6, TRIM)); field(m, f, 0, 12.2, 5, 1.9, TRIM); }
  raise(m, low, -m.under, H.aisle, (w) => { const x = (w.a[0] + w.b[0]) / 2; return x < -29.77 ? WALL : OCHRE; });
  m.prism(LOWER.reduce<P2[]>((p, v, i) => (i % 2 ? (p[p.length - 1][1] = v) : p.push([v, 0]), p), []), H.aisle - 0.05, H.aisle, TRIM);
  const pts = (r: readonly number[]): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[2 * i], r[2 * i + 1]]), ring = pts(LOWER), first = ring.findIndex(([x, z]) => x === -29.76 && z === 13.46);
  const west = [...ring.slice(first), ring[0]]; tiled(m, west, H.first - 0.96, false, 1, 1.2);
  tiled(m, [[13.69, 10.99], [2.84, 13.04], [-29.7, 13.05]], H.aisle - 0.72, false, 0.75);
  m.course(ring, [[0, -m.under], [0.14, -m.under], [0.14, 0.7], [0.06, 0.85], [0, 0.85]], 0, BASE);

  // hlavní loď a chór
  for (let i = 0; i < 6; i++) { const { f, cut } = spot(high, -26.3 + i * 6.6, 5.36); cut(oculus(m, f, 21.7, 0.8, TRIM)); if (i < 5) block(m, tr(f, 3.3, 0), -0.45, 0.45, 18.6, 23.6, 0, 0.08, TRIM); }
  for (const [x, z] of [[16.25, 4.97], [21, 4.59], [25.85, 4.21], [30.2, 3.86], [14.8, -6.87], [19.9, -7.07], [24.85, -7.27], [29.5, -7.45]]) { const { f, cut } = spot(high, x, z); cut(window(m, f, 16.4, 2.25, 6.6, 1.8, TRIM)); }
  raise(m, high, H.aisle - 0.1, H.eave + 0.05, () => WALL);
  m.course(pts(HIGH), CORNICE.map(([o, h]): P2 => [o * 0.8, h]), H.eave - 0.98, TRIM); m.course(pts(HIGH), [[0.5, 0], [0.62, 0.02], [0.62, 0.1], [-0.3, 0.62]], H.eave - 0.03, TILE);
  const tris = (a: readonly number[], s: (n: THREE.Vector3) => Stone, lift = 0): void => { for (let i = 0; i < a.length; i += 9) {
    const p = [0, 3, 6].map((k) => V(a[i + k], a[i + k + 1] + lift, a[i + k + 2])), n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize(); m.tri(p[0], p[1], p[2], s(n));
  } };
  tris(naveRoofTriangles(), (n) => (n.y > 0.1 ? TILE : WALL), 0.04); tris(LEAN_ROOFS, () => TILE, 0.03); tris(LEAN_SIDES, () => WALL);
  m.rod(V(-37, H.ridge + 0.02, -0.66), V(11.1, H.ridge + 0.02, -0.67), 0.12, TILE, 6); m.rod(V(11.1, H.ridge + 0.02, -0.67), V(30.5, H.ridge + 0.02, -1.85), 0.12, TILE, 6);
  // vikýře na jižním svahu
  for (let i = 0; i < 6; i++) { const x = -24 + i * 6.6, z = 3.1, f = at(x, 27, z); block(m, f, -0.55, 0.55, -0.6, 0.55, -1.4, 0.35, DOOR); m.panel(f, slabX(-0.4, 0.4, -0.05, 0.45), 0.37, DIAL); m.quad(V(x - 0.75, 27.5, z + 0.6), V(x + 0.75, 27.5, z + 0.6), V(x + 0.75, 28.35, z - 1.4), V(x - 0.75, 28.35, z - 1.4), TILE); }
  // opěráky chóru se šikmou krycí deskou
  for (const [x, z] of [[12.3, -8.2], [17.3, -8.3], [22.5, -8.7], [27.2, -8.8], [9.2, 7.8], [14, 7.6], [18.5, 7.3], [23.5, 7], [28.2, 6.6], [32.2, 6.2]]) {
    const e = Math.sign(z), inner = e > 0 ? 4 : -6.9, outer = z + e * 0.85, f = at(x, 0, inner, e > 0 ? 0 : Math.PI), l = Math.abs(outer - inner), q = (u: number, v: number, w: number) => V(u, v, w).applyMatrix4(f);
    block(m, f, -0.58, 0.58, 14.9, 20.3, 0, l, WALL); block(m, f, -0.64, 0.64, 20.2, 20.36, 0, l + 0.1, TRIM);
    m.quad(q(-0.7, 20.36, l + 0.16), q(0.7, 20.36, l + 0.16), q(0.7, 21.9, 0), q(-0.7, 21.9, 0), TILE); for (const s of [-1, 1]) { const t = [q(s * 0.6, 20.3, 0), q(s * 0.6, 20.3, l), q(s * 0.6, 21.8, 0)]; if (s > 0) m.tri(t[1], t[0], t[2], WALL); else m.tri(t[0], t[1], t[2], WALL); }
  }
  // severní díl průčelí nad první římsou
  const stump = wallsOf(around(-33.4, -10.36, 7.1, 7.4).flat()); raise(m, stump, H.aisle - 0.2, H.stump, () => WALL);
  m.course([[-36.95, -6.8], [-36.95, -14.06], [-29.85, -14.06]], [[0, 0], [0.08, 0.04], [0.1, 0.16], [0.34, 0.3], [0.36, 0.42], [0.42, 0.46], [0.42, 0.52], [0, 0.6]], H.stump - 0.5, TRIM, false);
  { const f = at(-36.95, 0, -10.2, -Math.PI / 2); for (const e of [-1, 1]) block(m, tr(f, e * 3.1, 0), -0.4, 0.4, H.first + 0.5, H.stump - 0.5, 0, 0.08, TRIM); }
  centre(m, st, W); westTower(m); clockTower(m);
}
