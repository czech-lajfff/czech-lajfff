// Bazilika svatého Jiří v Ultra: červené barokní průčelí s krémovými poli, kaple sv. Jana Nepomuckého, opukové věže se sdruženými
// okny a kamennými jehlany, renesanční portál do Jiřské, románská apsida a gotická kaple sv. Ludmily. Rozměry sdílí s běžným
// modelem (stGeorgePlan.ts). Sochy a reliéfy jezdce jsou obecné postavy, místo korun a znaků ve vlysu jsou listy.
import * as THREE from 'three';
import { AISLE, ANNEX, APSE, CHAPEL, FRONT, LUDMILA, NAVE, NORTH, ROOFS, SOUTH_DOOR, SQUARE, STREET, TOWER, TOWERS_AT, TURRET, type P3 } from '../../stGeorgePlan';
import { COPPER, GLASS, GOLD, IRON } from './gothic';
import { KIND, LAYER, at, gothicArch, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, corinthian, leaf, lettering, star, turned, volute } from './ornament';
import { V, block, bud, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const RED: Stone = { color: '#a5473a', layer: LAYER.stucco, rough: 0.92, soot: 0.12 }, FIELD: Stone = { color: '#97392f', layer: LAYER.stucco, rough: 0.92, soot: 0.12 }, CREAM: Stone = { color: '#e6d6b8', layer: LAYER.stucco, rough: 0.93, soot: 0.08 };
const TILES: Stone = { color: '#8f4a38', layer: LAYER.tile, rough: 0.86 }, OLD: Stone = { color: '#5d4038', layer: LAYER.tile, rough: 0.88 }, OPUKA: Stone = { color: '#d6c8a4', kind: KIND.rubble, rough: 0.93, soot: 0.12 }, WALL: Stone = { color: '#c6b48e', kind: KIND.rubble, rough: 0.94, soot: 0.16 };
const SHAFT: Stone = { color: '#cfc09b', kind: KIND.rubble, rough: 0.94, soot: 0.14 }, SPIRE: Stone = { color: '#ded3b8', kind: KIND.ashlar, rough: 0.92, soot: 0.08 }, TRIM: Stone = { color: '#b09f80', soot: 0.24 }, SAND: Stone = { color: '#a08c6a', soot: 0.3 }, FOOT: Stone = { color: '#a5836c', kind: KIND.ashlar, rough: 0.92, soot: 0.26 }, DARK: Stone = { color: '#35312d', rough: 0.7, soot: 0.3 };
const RELIEF: Stone = { color: '#c4b496', soot: 0.24 }, FIGURE: Stone = { color: '#4a453f', soot: 0.4 }, DOOR: Stone = { color: '#6d452c', layer: LAYER.wood, rough: 0.72 }, LOUVRE: Stone = { color: '#332d28', kind: KIND.louvre, rough: 0.85 }, SOFFIT: Stone = { color: '#6b5a48', layer: LAYER.wood, rough: 0.9, ao: 0.6 };
type M4 = THREE.Matrix4;
const ONE = V(1, 1, 1);
const box2 = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], flip = (p: P2[]): P2[] => p.map(([x, y]): P2 => [-x, y]).reverse(), side = (p: P2[], e: number): P2[] => (e > 0 ? p : flip(p));
/** rámec stěny od a k b: x podél, z ven (vlevo od směru chůze při pohledu shora s jihem dole) */
const wallAt = (a: P2, b: P2): { g: M4; len: number } => ({ g: at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), len: Math.hypot(b[0] - a[0], b[1] - a[1]) });
const FRAME: Profile = [[0, 0], [0, 0.07], [0.08, 0.1], [0.15, 0.15], [0.2, 0.12], [0.22, 0]], THIN: Profile = [[0, 0], [0.02, 0.05], [0.07, 0.05], [0.09, 0]];
const cornice = (h: number, d: number): Profile => [[0, 0], [0.08, h * 0.06], [0.1, h * 0.22], [d * 0.35, h * 0.32], [d * 0.4, h * 0.46], [d * 0.85, h * 0.54], [d * 0.85, h * 0.74], [d, h * 0.9], [d, h], [-0.1, h]];
const F = at(FRONT.x, 0, FRONT.z, -Math.PI / 2);
/** bod líce průčelí (u k jihu od osy, z před líc) v půdorysu památky */
const plan = ([u, z]: P2): P2 => [FRONT.x - z, FRONT.z + u];
const run = (m: Mason, line: P2[], p: Profile, y: number, s: Stone): void => m.course(line.map(plan).reverse(), p, y, s, false);

/** olověné okno s mřížkou v ostění; vrátí otvor do stěny */
function pane(m: Mason, g: M4, o: P2[], depth: number, s: Stone, splay = 0, glass = GLASS): P2[] {
  m.reveal(g, o, 0, -depth, s, splay); m.panel(g, o, -depth + 0.02, glass);
  const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), c = (x0 + x1) / 2, r = (x1 - x0) / 2;
  m.fine(() => {
    const n = Math.max(1, Math.round((x1 - x0) / 0.42)), k = Math.round((y1 - y0) / 0.42), z = -depth + 0.05;
    for (let i = 1; i < n; i++) { const x = x0 + i / n * (x1 - x0), top = y1 - 0.9 * (r - Math.sqrt(Math.max(0, r * r - (x - c) ** 2))); m.rod(V(x, y0, z).applyMatrix4(g), V(x, top, z).applyMatrix4(g), 0.02, IRON, 4); }
    for (let i = 1; i < k; i++) { const y = y0 + i / k * (y1 - y0), h = y > y1 - r ? Math.sqrt(Math.max(0, r * r - (y - y1 + r) ** 2)) : r; m.rod(V(c - h, y, z).applyMatrix4(g), V(c + h, y, z).applyMatrix4(g), 0.016, IRON, 4); }
  });
  return o;
}
/** střešní rovina s podbitím; pořadí vrcholů nerozhoduje */
function roof(m: Mason, p: readonly P3[], s: Stone): void {
  const v = p.map((q) => V(q[0], q[1], q[2])), up = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).y > 0, q = up ? v : v.reverse(), low = q.map((a) => a.clone().add(V(0, -0.14, 0)));
  for (let i = 1; i + 1 < q.length; i++) { m.tri(q[0], q[i], q[i + 1], s); m.tri(low[0], low[i + 1], low[i], SOFFIT); }
  for (let i = 0; i < q.length; i++) { const j = (i + 1) % q.length; if (Math.abs(q[i].y - q[j].y) < 0.3 || q.length === 3) m.quad(low[i], low[j], q[j], q[i], s); }
}
/** řada zakončení prejzů podél okapu nebo šikmé hrany */
function prejzy(m: Mason, a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3, s: Stone, step = 0.24): void {
  const n = Math.max(1, Math.round(a.distanceTo(b) / step)), turn = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), out.clone().normalize()); m.fine(() => { for (let i = 0; i < n; i++) { const p = a.clone().lerp(b, (i + 0.5) / n); m.mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.4, 6), new THREE.Matrix4().compose(p.addScaledVector(out, -0.15), turn, ONE), s); } });
}
/** jehlancové (diamantové) pole v krémovém rámu */
function diamond(m: Mason, g: M4, x: number, y0: number, y1: number, w: number, z = 0): void {
  const h = y1 - y0, r = w / 2, k = Math.min(w, h) * 0.36, P = (a: number, b: number, c: number) => V(x + a, y0 + b, z + c).applyMatrix4(g), a = P(-r, 0, 0.02), b = P(r, 0, 0.02), c = P(r, h, 0.02), d = P(-r, h, 0.02), lo = P(0, k + 0.12, 0.17), hi = P(0, h - k - 0.12, 0.17);
  m.tri(a, b, lo, FIELD); m.quad(b, c, hi, lo, FIELD); m.tri(c, d, hi, FIELD); m.quad(d, a, lo, hi, FIELD);
}
const cream = (m: Mason, g: M4, x0: number, x1: number, y0: number, y1: number, holes: P2[][] = [], z = 0): void => m.plate(g, box2(x0, x1, y0, y1), holes, z - 0.02, z + 0.035, CREAM);
/** triglyf s kapkami */
function triglyph(m: Mason, f: M4, w: number, y0: number, y1: number, z: number): void {
  m.fine(() => { const n = 3, p = w / (n * 2 - 1) * 0.86; for (let i = 0; i < n; i++) block(m, f, (i * 2 - n + 0.5) * p, (i * 2 - n + 1.5) * p, y0, y1, z, z + 0.08, RED); block(m, f, -w * 0.45, w * 0.45, y0 - 0.12, y0, z, z + 0.1, RED); for (let i = 0; i < 4; i++) block(m, f, -w * 0.38 + i * w * 0.2, -w * 0.38 + i * w * 0.2 + 0.09, y0 - 0.26, y0 - 0.12, z, z + 0.09, RED); });
}
/** ušatá šambrána kolem obdélného okna s kapkami pod parapetem */
function eared(m: Mason, g: M4, x: number, y0: number, y1: number, w: number, s: Stone, drops = true): void {
  const r = w / 2, e = 0.17, f = tr(g, x, 0), o: P2[] = [[-r - e, y0 - e], [r + e, y0 - e], [r + e, y1 - 0.35], [r + e + 0.14, y1 - 0.35], [r + e + 0.14, y1 + e], [-r - e - 0.14, y1 + e], [-r - e - 0.14, y1 - 0.35], [-r - e, y1 - 0.35]];
  m.plate(f, o, [box2(-r, r, y0, y1)], 0, 0.12, s); m.fine(() => { m.trim(f, [[r + e + 0.2, y1 + e], [-r - e - 0.2, y1 + e]], [[0, 0], [0.02, 0.17], [0.07, 0.17], [0.1, 0]], s); if (drops) for (const k of [-1, 0, 1]) bud(m, tr(f, k * r * 0.9, y0 - e - 0.26, 0.02), 0.22, 0.28, 0.1, s); });
}
/** kamenný kříž na tmavé hlavici jehlanu */
function stoneCross(m: Mason, x: number, y: number, z: number, h: number, yaw: number): void {
  const f = at(x, y, z, yaw), t = h * 0.075; m.loft(x, z, [[0.3, y - 0.75], [0.17, y], [0.27, y + 0.08], [0.27, y + 0.18], [0.14, y + 0.3], [0.22, y + 0.42], [0.1, y + 0.52]], 8, DARK);
  block(m, f, -t, t, 0.4, h, -t, t, DARK); block(m, f, -h * 0.2, h * 0.2, h * 0.62, h * 0.62 + t * 2, -t, t, DARK); block(m, f.clone().multiply(at(0, 0, 0, Math.PI)), -h * 0.2, h * 0.2, h * 0.62, h * 0.62 + t * 2, -t, t, DARK); block(m, f.clone().multiply(at(0, 0, 0, Math.PI)), -t, t, 0.4, h, -t, t, DARK);
  m.fine(() => { for (const [a, b] of [[0, h - t], [h * 0.2, h * 0.62 + t], [-h * 0.2, h * 0.62 + t]]) for (const [c, d] of [[0, t], [t, 0], [-t, 0], [0, -t]]) { const p = V(a + c, b + d, 0).applyMatrix4(f); m.ball(p.x, p.y, p.z, t * 1.1, DARK, 6); } });
}
/** obrys koně ve skoku doleva (šířka asi 1,4) a vlající plášť */
const HORSE: P2[] = [[-0.78, 1.02], [-0.72, 0.93], [-0.6, 0.98], [-0.49, 1], [-0.45, 0.86], [-0.5, 0.74], [-0.64, 0.68], [-0.8, 0.6], [-0.77, 0.42], [-0.69, 0.42], [-0.69, 0.55], [-0.5, 0.57], [-0.36, 0.53], [-0.45, 0.36], [-0.38, 0.33], [-0.23, 0.51], [0.08, 0.47], [0.28, 0.45], [0.33, 0.31], [0.27, 0.17], [0.22, 0.04], [0.34, 0.04], [0.4, 0.17], [0.48, 0.32], [0.52, 0.17], [0.48, 0.04], [0.6, 0.04], [0.63, 0.2], [0.62, 0.42], [0.65, 0.6], [0.72, 0.5], [0.78, 0.22], [0.86, 0.3], [0.8, 0.62], [0.68, 0.78], [0.55, 0.83], [0.36, 0.86], [0, 0.84], [-0.16, 0.93], [-0.26, 1.12], [-0.4, 1.27], [-0.49, 1.33], [-0.52, 1.22], [-0.66, 1.14]];
const CLOAK: P2[] = [[0.02, 1.36], [0.06, 1.02], [0.3, 0.98], [0.62, 1.08], [0.86, 1.3], [0.62, 1.32], [0.5, 1.5], [0.32, 1.42]];
/** jezdec v boji s drakem jako nízký reliéf šířky asi 1,7 (obecná figura) */
function rider(m: Mason, f: M4, k: number, s: Stone): void {
  const blob = (x: number, y: number, rx: number, ry: number, a = 0, z = 0.05, d = 0.09) => m.mesh(new THREE.SphereGeometry(1, 10, 7), f.clone().multiply(new THREE.Matrix4().makeTranslation(x * k, y * k, z * k)).multiply(new THREE.Matrix4().makeRotationZ(a)).multiply(new THREE.Matrix4().makeScale(rx * k, ry * k, d * k)), s, true), rod = (a: P3, b: P3, r: number) => m.rod(V(...a).multiplyScalar(k).applyMatrix4(f), V(...b).multiplyScalar(k).applyMatrix4(f), r * k, s, 6);
  const flat = (p: P2[], z: number) => { const o = p.map(([x, y]): P2 => [x * k, y * k]), n = o.length, d = z * k, P = (q: P2, w: number) => V(q[0], q[1], w).applyMatrix4(f), cw = o.reduce((a, q, i) => a + q[0] * o[(i + 1) % n][1] - o[(i + 1) % n][0] * q[1], 0) < 0; if (cw) o.reverse(); m.panel(f, o, d, s); for (let i = 0; i < n; i++) { const a = o[i], b = o[(i + 1) % n]; m.quad(P(a, 0), P(b, 0), P(b, d), P(a, d), { ...s, ao: 0.6 }); } };
  m.fine(() => {
    flat(CLOAK, 0.05); flat(HORSE, 0.09); blob(0.08, 0.66, 0.5, 0.17, 0.02, 0.07, 0.07); blob(0.44, 0.64, 0.19, 0.18, 0, 0.07, 0.08); blob(-0.33, 0.86, 0.12, 0.26, 0.45, 0.07, 0.07); blob(-0.58, 1.08, 0.16, 0.07, 0.75);
    blob(-0.02, 1.08, 0.12, 0.23, 0.15, 0.12); blob(-0.06, 1.42, 0.075, 0.1, 0.1, 0.13); blob(-0.02, 1.5, 0.1, 0.035, 0.2, 0.13); blob(-0.04, 0.8, 0.075, 0.2, -0.5, 0.15); blob(-0.12, 0.55, 0.05, 0.17, -0.05, 0.15); blob(-0.18, 0.4, 0.09, 0.035, 0.1, 0.15); blob(0.1, 1.28, 0.16, 0.05, 0.7, 0.16); // jezdec
    rod([0.3, 1.56, 0.18], [-0.68, 0.24, 0.12], 0.018);
    blob(-0.34, 0.13, 0.32, 0.1, 0.05); blob(-0.66, 0.24, 0.07, 0.17, 0.6, 0.07); blob(-0.8, 0.4, 0.13, 0.055, -0.35, 0.08); flat([[-0.44, 0.18], [-0.14, 0.2], [-0.02, 0.42], [-0.2, 0.34], [-0.28, 0.44]], 0.04); // drak s křídlem
    for (let i = 0; i < 8; i++) { const P = (j: number): P3 => [-0.04 + j * 0.1, 0.08 + 0.055 * Math.sin(j * 1.5), 0.05]; rod(P(i), P(i + 1), 0.05 - i * 0.005); }
  });
}
function statue(m: Mason, st: Statues, id: string, f: M4, h: number, s: Stone): void {
  const q = st.get(id); if (!q) return; const k = h / (q.max.y - q.min.y), g = f.clone().multiply(new THREE.Matrix4().makeTranslation(0, -q.min.y * k, 0)).multiply(new THREE.Matrix4().makeScale(k, k, k));
  m.fine(() => place(m, st, id, g, s)); m.far(() => place(m, st, st.has(`${id}~`) ? `${id}~` : id, g, s));
}
/** zlacený kříž s paprsky */
function goldCross(m: Mason, x: number, y: number, z: number, h: number): void {
  const f = at(x, y, z, -Math.PI / 2); for (const g of [f, f.clone().multiply(at(0, 0, 0, Math.PI))]) { block(m, g, -0.035, 0.035, 0, h, -0.03, 0.03, GOLD); block(m, g, -h * 0.26, h * 0.26, h * 0.62, h * 0.62 + 0.07, -0.03, 0.03, GOLD); m.fine(() => star(m, scaled(tr(g, 0, h * 0.62 + 0.035), h * 0.2), 1, GOLD, 8, 0.3)); } m.ball(x, y, z, 0.13, GOLD, 10);
}

const A = 4.27, B = 1.84; // osy krajních a vnitřních pilastrů
function front(m: Mason, st: Statues): void {
  const y0 = SQUARE, { n, s, half } = FRONT, holes: P2[][] = [];
  // střední okno, portál a úzká okna
  const big = shift(roundArch(1.56, 2.67, 14), 0, 8.25), door = box2(-0.83, 0.83, y0, 5.5); holes.push(pane(m, F, big, 0.5, RED, 0.04), door);
  for (const e of [-1, 1]) holes.push(pane(m, F, shift(roundArch(0.8, 1.5, 10), e * 3.03, 8.3), 0.42, RED, 0.04));
  m.wall(F, box2(-half, half, -m.under, FRONT.cornice), holes, RED);
  cream(m, F, -1.3, 1.3, 8.05, 11.2, [shift(roundArch(2.1, 2.72, 14), 0, 8.2)]); m.plate(F, [[-1.05, 8.2], [1.05, 8.2], ...roundArch(2.1, 2.72, 14).slice(2, -1).map(([x, y]): P2 => [x, y + 8.2]), [-1.05, 10.92]], [big], 0, 0.11, RED); m.trim(tr(F, 0, 0, 0.11), jambs(big), THIN, RED);
  cream(m, F, -1.3, 1.3, 11.45, 12.45, [box2(-0.72, 0.72, 11.46, 12.44)]);
  m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(F, e * 0.5, 12.05, 0.04), 0.28, 0.13, RED, 1.6, -e); leaf(m, tr(F, e * 0.85, 11.7, 0.05), 0.3, 0.6, 0.12, RED); volute(m, tr(F, e * 1.02, 10.2, 0.1), 0.15, 0.08, RED, 1.4, e); } bud(m, tr(F, 0, 11.65, 0.05), 0.55, 0.85, 0.26, RED); });
  portal(m);
  for (const e of [-1, 1]) {
    const q = e > 0 ? wallAt(plan([half, 0]), plan([half, -0.4])) : wallAt(plan([-half, -0.4]), plan([-half, 0])); m.wall(q.g, box2(0, q.len, -m.under, FRONT.cornice), [], RED);
    // pole mezi pilastry
    const x0 = Math.min(e * 2.35, e * 3.71), x1 = Math.max(e * 2.35, e * 3.71), c = e * 3.03, win = shift(roundArch(0.8, 1.5, 10), c, 8.3), rim = shift(roundArch(1.16, 1.68, 10), c, 8.12);
    cream(m, F, x0, x1, 8.1, 11.2, [rim]); m.plate(F, rim, [win], 0, 0.1, RED);
    for (const [a, b] of [[5.8, 7.95], [3.6, 5.65]]) { cream(m, F, x0 + 0.05, x1 - 0.05, a, b); diamond(m, F, c, a + 0.28, b - 0.28, 0.78, 0.04); }
    cream(m, F, x0, x1, 11.45, 12.5); m.fine(() => { for (let k = -3; k <= 3; k++) bud(m, tr(F, c + k * 0.05, 11.72, 0.035).multiply(new THREE.Matrix4().makeRotationZ(-k * 0.38)), 0.13, 0.5 + 0.02 * Math.abs(k), 0.07, RED); });
    pilaster(m, tr(F, e * B, 0), 0.97, 0.2, false); pilaster(m, tr(F, e * A, 0), 1.05, 0.5, true);
    bay(m, e);
    // socha na podstavci nad krajním pilastrem
    const p = tr(F, e * 4.05, FRONT.cornice, 0.36); block(m, p, -0.5, 0.5, -0.05, 0.45, -0.5, 0.38, RED); block(m, p, -0.4, 0.4, 0.45, 0.66, -0.4, 0.3, SAND); statue(m, st, e < 0 ? 'svetice' : 'biskup', tr(p, 0, 0.66, -0.05), 1.95, FIGURE);
  }
  // hlavní římsa se zalomením kolem pilastrů, sokl a prejzová stříška
  const step = (d: number): P2[] => { const q: P2[] = [[-half, 0], [-A - 0.6, d], [-A + 0.6, d], [-A + 0.6, 0.08], [-B - 0.52, 0.08], [-B - 0.52, 0.2], [-B + 0.52, 0.2], [-B + 0.52, 0.08]]; return [...q, ...q.map(([x, z]): P2 => [-x, z]).reverse()]; }, line = step(0.52);
  run(m, line, [[0, 0], [0.05, 0.04], [0.06, 0.16], [0.13, 0.24], [0.13, 0.32], [0, 0.34]], 11.1, RED); run(m, line, cornice(0.72, 0.62), 12.5, RED); run(m, line, [[0.72, 0], [0.74, 0.08], [-0.05, 0.42]], 13.2, OLD);
  for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]]; if (Math.abs(b[0] - a[0]) > 0.4) prejzy(m, V(a[0], 13.27, a[1] + 0.72).applyMatrix4(F), V(b[0], 13.27, b[1] + 0.72).applyMatrix4(F), V(-1, -0.42, 0).normalize(), OLD); }
  for (const l of [line.slice(0, 8), line.slice(8)]) { run(m, l, [[0.02, -m.under], [0.16, -m.under], [0.16, 2.8], [0.1, 2.86], [0, 2.88]], 0, FOOT); run(m, l, [[0.02, 0], [0.1, 0.02], [0.12, 0.14], [0.06, 0.26], [0.05, 0.4], [0, 0.42]], 2.88, RED); }
  upper(m);
  // rovné zdi za bočními díly až k lodím
  m.wall(at(FRONT.x + 1.4, 0, FRONT.z, Math.PI / 2), box2(-s, -n, -m.under, FRONT.side), [], WALL);
}
/** pilastr: krajní má nahoře krémový rám a dole žlábky, vnitřní je hladký */
function pilaster(m: Mason, f: M4, w: number, d: number, big: boolean): void {
  const r = w / 2; block(m, f, -r, r, 2.9, 11.1, 0, d, RED); block(m, f, -r, r, 11.4, 12.55, 0, d, RED); triglyph(m, f, w * 0.9, 11.72, 12.4, d);
  if (!big) return;
  m.plate(tr(f, 0, 0, d), box2(-r + 0.02, r - 0.02, 6, 10.95), [box2(-r + 0.2, r - 0.2, 6.35, 10.7)], -0.02, 0.04, CREAM); m.panel(tr(f, 0, 0, d), box2(-r + 0.2, r - 0.2, 6.35, 10.7), 0.012, FIELD);
  m.fine(() => { for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.24; block(m, f, x - 0.085, x + 0.085, 3.35, 5.8, d, d + 0.05, RED); m.panel(tr(f, x, 5.8, d + 0.05), roundArch(0.17, 0, 5), 0, RED); } });
}
/** boční díl průčelí s okny, poli, vykrojeným štítkem a jehlancem; e = −1 sever, 1 jih */
function bay(m: Mason, e: number): void {
  const x1 = e > 0 ? FRONT.s : -FRONT.n, G = tr(F, 0, 0, -0.12), c = e * (e > 0 ? 6.25 : 6.4), P = (p: P2[]) => side(p, e), win = box2(c - 0.44, c + 0.44, 8.75, 9.95), low = box2(c - 0.43, c + 0.43, 4.35, 5), holes = [pane(m, G, win, 0.35, RED)];
  if (e < 0) holes.push(pane(m, G, low, 0.35, RED)); else { m.reveal(G, low, 0, -0.14, CREAM); m.panel(G, low, -0.12, CREAM); holes.push(low); }
  m.wall(G, P([[FRONT.half - 0.1, -m.under], [x1, -m.under], [x1, FRONT.side], [FRONT.half - 0.1, FRONT.side]]), holes, RED);
  cream(m, G, c - 0.92, c + 0.92, 8.25, 10.5, [box2(c - 0.6, c + 0.6, 8.6, 10.1)]); eared(m, G, c, 8.75, 9.95, 0.88, RED);
  cream(m, G, c - 0.92, c + 0.92, 5.85, 8.05); diamond(m, G, c, 6.2, 7.7, 0.95, 0.04);
  cream(m, G, c - 0.92, c + 0.92, 3.4, 5.65, [box2(c - 0.6, c + 0.6, 4.2, 5.15)]); eared(m, G, c, 4.35, 5, 0.86, RED, false);
  m.fine(() => { bud(m, tr(G, c, 3.55, 0.03), 0.5, 0.62, 0.14, RED); for (const k of [-1, 1]) { const q = V(c + k * 0.55, 3.85, 0.06).applyMatrix4(G); m.ball(q.x, q.y, q.z, 0.1, RED, 8); } });
  // krajní lizéna, bok, sokl a římsa
  block(m, G, Math.min(e * (x1 - 0.72), e * x1), Math.max(e * (x1 - 0.72), e * x1), 2.9, 10.95, 0, 0.09, RED);
  const l = P([[FRONT.half - 0.1, -0.12], [x1, -0.12]]), end: P2[] = e > 0 ? [...l, [x1, -1.4]] : [[-x1, -1.4], ...l];
  run(m, end, [[0.02, -m.under], [0.14, -m.under], [0.14, 2.8], [0, 2.88]], 0, FOOT); run(m, end, cornice(0.42, 0.34), 10.95, RED); if (e < 0) { const q = wallAt(plan([-x1, -1.4]), plan([-x1, -0.12])); m.wall(q.g, box2(0, q.len, -m.under, 11.3), [], RED); }
  // vykrojený štítek: krémová plocha s trojúhelným polem a prejzovou hranou
  const top: P2[] = [[x1 - 0.95, 12], [6.15, 12.28], [5.5, 12.75], [4.8, 13.35]], g = P([[4.8, FRONT.side + 0.1], [x1, FRONT.side + 0.1], [x1, 12], ...top]);
  m.plate(G, g, [], -1.2, 0.05, CREAM, true); m.plate(G, P([[4.95, 11.62], [6.6, 11.62], [5.8, 11.98], [4.95, 12.62]]), [], 0, 0.1, FIELD);
  for (let i = 1; i < top.length; i++) { const [a, b] = [top[i - 1], top[i]].map(([x, y]) => [e * x, y + 0.06] as P2), Q = (p: P2, z: number) => V(p[0], p[1], z).applyMatrix4(G), q = [Q(a, 0.3), Q(b, 0.3), Q(b, -1.4), Q(a, -1.4)]; if (e > 0) q.reverse(); m.quad(q[3], q[2], q[1], q[0], OLD); m.trim(G, e > 0 ? [a, b] : [b, a], [[-0.14, 0.05], [-0.1, 0.2], [0, 0.3]], RED); prejzy(m, Q(a, 0.3), Q(b, 0.3), V(-1, 0, 0), OLD); }
  const o = plan([e * (x1 - 0.55), -0.5]); m.box(o[0], o[1], 0.95, 0.95, FRONT.side, 12.1, CREAM); m.box(o[0], o[1], 1.12, 1.12, 12.1, 12.28, TRIM); m.box(o[0], o[1], 0.8, 0.8, 12.28, 12.42, TRIM); m.loft(o[0], o[1], [[0.5, 12.42], [0.07, 14.6]], 4, TRIM, Math.PI / 4); m.ball(o[0], 14.7, o[1], 0.13, DARK, 8, 1.3);
}
/** hlavní portál: kamenné ostění s uchy, volutový nástavec s nápisem a trojúhelný fronton */
function portal(m: Mason): void {
  const y0 = SQUARE, door = box2(-0.83, 0.83, y0, 5.5); m.reveal(F, door, 0.22, -0.55, SAND); m.panel(F, door, -0.52, DOOR);
  m.plate(F, [[-1.18, y0 - 0.4], [-0.83, y0 - 0.4], [-0.83, 5.5], [0.83, 5.5], [0.83, y0 - 0.4], [1.18, y0 - 0.4], [1.18, 5.0], [1.34, 5.0], [1.34, 5.78], [-1.34, 5.78], [-1.34, 5.0], [-1.18, 5.0]], [], 0, 0.22, SAND); m.trim(tr(F, 0, 0, 0.22), [[0.83, y0], [0.83, 5.5], [-0.83, 5.5], [-0.83, y0]], [[0.02, 0], [0.04, 0.05], [0.13, 0.05], [0.16, 0]], SAND);
  block(m, F, -1.02, 1.02, 5.78, 7.05, 0, 0.18, SAND); m.trim(tr(F, 0, 0, 0.18), box2(-0.72, 0.72, 5.92, 6.88), THIN, SAND, true); for (const [t, y] of [['SANCTE GEORGI', 6.5], ['ORA PRO NOBIS', 6.12]] as const) m.fine(() => lettering(m, tr(F, 0, y, 0.185), t, 0.115, { color: '#4a3d2c' }, 0.14));
  block(m, F, -1.32, 1.32, 7.05, 7.3, 0, 0.42, SAND); m.panel(tr(F, 0, 7.3), [[-1.2, 0], [1.2, 0], [0, 0.6]], 0.16, SAND); m.trim(tr(F, 0, 7.3), [[1.36, 0], [0, 0.68], [-1.36, 0]], [[-0.12, 0.16], [-0.06, 0.34], [0.06, 0.46], [0.1, 0]], SAND);
  m.fine(() => {
    for (const e of [-1, 1]) { volute(m, tr(F, e * 1.16, 6.05, 0), 0.24, 0.17, SAND, 1.8, -e); volute(m, tr(F, e * 1.1, 6.75, 0), 0.15, 0.15, SAND, 1.5, e); leaf(m, tr(F, e * 1.12, 6.2, 0.04), 0.22, 0.6, 0.1, SAND); }
    // vrata: dvě křídla s výplněmi a nadsvětlík
    const d = -0.5; block(m, F, -0.83, 0.83, 4.5, 4.62, d, d + 0.08, DOOR); block(m, F, -0.04, 0.04, y0, 4.5, d, d + 0.07, DOOR);
    for (const e of [-1, 1]) for (const [a, b] of [[y0 + 0.15, 2.45], [2.6, 3.45], [3.6, 4.4], [4.72, 5.4]]) { const c = tr(F, e * 0.42, 0, d); m.trim(c, box2(-0.27, 0.27, a, b), [[0, 0.01], [0.03, 0.06], [0.07, 0]], DOOR, true); const k = (a + b) / 2, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(c); for (const [p, q] of [[[-0.2, a + 0.08], [0.2, a + 0.08]], [[0.2, a + 0.08], [0.2, b - 0.08]], [[0.2, b - 0.08], [-0.2, b - 0.08]], [[-0.2, b - 0.08], [-0.2, a + 0.08]]]) m.tri(P(p[0], p[1], 0.02), P(q[0], q[1], 0.02), P(0, k, 0.07), DOOR); }
  });
}
/** horní patro s oknem S·G, girlandami, jezdcem ve štítu a koulemi */
function upper(m: Mason): void {
  const G = tr(F, 0, 0, -0.1), r = FRONT.upper, y0 = FRONT.cornice, y1 = FRONT.eave, x0 = FRONT.x + 0.1, x1 = NAVE.x0 + 0.5, seg = [[-0.65, 13.75], [0.65, 13.75], [0.65, 15.2], [0.4, 15.4], [0, 15.5], [-0.4, 15.4], [-0.65, 15.2]] as P2[];
  m.wall(G, box2(-r, r, y0 - 0.2, y1), [pane(m, G, seg, 0.4, RED, 0, { ...GLASS, color: '#6d6a58' })], RED); for (const e of [-1, 1]) { const z = FRONT.z + e * r, q = e > 0 ? wallAt([x0, z], [x1, z]) : wallAt([x1, z], [x0, z]); m.wall(q.g, box2(0, q.len, y0 - 1.5, y1), [], RED); }
  m.wall(at(x1, 0, FRONT.z, Math.PI / 2), [[-r, y0], [r, y0], [r, y1], [0, FRONT.top], [-r, y1]], [], CREAM);
  cream(m, G, -1.2, 1.2, 13.6, 16.6, [[...box2(-1.02, 1.02, 13.62, 15.9)]]); m.plate(G, [[-0.86, 13.5], [0.86, 13.5], [0.86, 14.9], [1, 14.9], [1, 15.6], [0.7, 15.8], [0.55, 16.55], [-0.55, 16.55], [-0.7, 15.8], [-1, 15.6], [-1, 14.9], [-0.86, 14.9]], [seg], 0, 0.13, RED); cream(m, G, -0.45, 0.45, 15.95, 16.42, [], 0.13);
  m.fine(() => { lettering(m, tr(G, 0, 16.06, 0.17), 'S·G', 0.26, { color: '#6d5c42' }, 0.13); m.trim(tr(G, 0, 0, 0.13), jambs(seg), THIN, RED); for (const k of [-1, 0, 1]) bud(m, tr(G, k * 0.75, 13.42, 0.05), 0.24, 0.3, 0.12, RED); });
  for (const e of [-1, 1]) {
    block(m, G, e * 1.75 - 0.45, e * 1.75 + 0.45, y0, y1, 0, 0.14, RED); block(m, G, e * 4.15 - 0.45, e * 4.15 + 0.45, y0, y1, 0, 0.14, RED);
    const c = e * 2.95; cream(m, G, c - 0.72, c + 0.72, 13.8, 15.8); diamond(m, G, c, 14.15, 15.45, 0.85, 0.04); cream(m, G, c - 0.72, c + 0.72, 15.92, 16.55);
    m.fine(() => { for (let i = -2; i <= 2; i++) { const p = V(c + i * 0.17, 16.2 - 0.07 * (2 - Math.abs(i)), 0.1).applyMatrix4(G); m.ball(p.x, p.y, p.z, 0.13 - Math.abs(i) * 0.02, RED, 7); } for (const k of [-1, 1]) bud(m, tr(G, c + k * 0.55, 15.95, 0.04), 0.2, 0.52, 0.1, RED); });
  }
  const line: P2[] = [[-r, -0.1], [-1.3, -0.1], [-1.3, 0.08], [1.3, 0.08], [1.3, -0.1], [r, -0.1]]; run(m, [[-r, -1.4], ...line, [r, -1.4]], cornice(0.52, 0.5), 16.62, RED);
  // trojúhelný štít: reliéf ve střední desce, dvě červená pole, římsy s prejzy
  m.wall(tr(F, 0, 0, -0.05), [[-r, y1], [r, y1], [0, FRONT.top - 0.12]], [], CREAM); m.plate(F, [[-1.35, y1 + 0.08], [1.35, y1 + 0.08], [1.35, 19.1], [0, 19.95], [-1.35, 19.1]], [], -0.05, 0, { ...RELIEF, color: '#a8987b', ao: 0.8 }); rider(m, tr(F, 0, y1 + 0.14, 0), 1.36, RELIEF);
  const k = (FRONT.top - y1) / (r + 0.62), Y = (u: number) => FRONT.top + 0.1 - k * Math.abs(u);
  for (const e of [-1, 1]) {
    m.plate(F, side([[1.62, y1 + 0.15], [3.45, y1 + 0.15], [1.62, y1 + 1.28]], e), [], -0.05, 0.06, FIELD);
    const a: P2 = [e * (r + 0.7), Y(r + 0.7)], b: P2 = [0, Y(0)], Q = (p: P2, z: number) => V(p[0], p[1] + 0.04, z).applyMatrix4(F), q = [Q(a, 0.72), Q(b, 0.72), Q(b, -1.9), Q(a, -1.9)]; if (e > 0) m.quad(q[0], q[3], q[2], q[1], OLD); else m.quad(q[0], q[1], q[2], q[3], OLD);
    prejzy(m, Q(a, 0.7), Q(b, 0.7), V(-1, 0, 0), OLD);
    for (const u of [4.0, 1.7]) { const [x, z] = plan([e * u, -0.65]), y = Y(u); m.box(x, z, 0.72, 0.6, y - 0.35, y + 0.28, SAND); m.loft(x, z, [[0.26, y + 0.28], [0.15, y + 0.42], [0.24, y + 0.56], [0.1, y + 0.64]], 8, DARK); m.ball(x, y + 0.92, z, 0.33, DARK, 14); }
  }
  m.trim(F, [[r + 0.7, Y(r + 0.7)], [0, Y(0)], [-r - 0.7, Y(r + 0.7)]], [[-0.52, -0.05], [-0.48, 0.1], [-0.36, 0.16], [-0.32, 0.4], [-0.14, 0.5], [-0.06, 0.68], [0, 0.72]], RED);
  // sanktusník
  const t = TURRET, y = t.eave; m.loft(t.x, t.z, [[t.r + 0.12, 19], [t.r + 0.12, y - 1.9], [t.r, y - 1.8], [t.r, y - 0.35], [t.r + 0.32, y - 0.1], [t.r + 0.32, y], [t.r * 0.86, y + 0.12]], 8, COPPER); m.loft(t.x, t.z, [[t.r * 0.84, y + 0.1], [t.r * 0.95, y + 0.35], [t.r * 0.98, y + 0.65], [t.r * 0.72, y + 1], [0.24, y + 1.25], [0.1, y + 1.55], [0.08, y + 2.2]], 16, COPPER, 0, true); m.ball(t.x, y + 2.3, t.z, 0.2, COPPER, 10);
  for (let i = 0; i < 8; i++) { const f = at(t.x, 0, t.z, i * Math.PI / 4).multiply(at(0, y - 1.65, t.r * 0.925)); m.panel(f, roundArch(0.38, 0.85, 6), 0.02, { ...DARK, color: '#1f2322' }); m.fine(() => m.trim(tr(f, 0, 0, 0.02), jambs(roundArch(0.38, 0.85, 6)), [[0, 0], [0.02, 0.04], [0.07, 0]], COPPER)); }
  goldCross(m, t.x, y + 2.5, t.z, t.top - y - 2.5);
}

/** kaple sv. Jana Nepomuckého: průčelí s točenými sloupy, boky, zvonová střecha a lucerna */
function chapel(m: Mason, st: Statues): void {
  const c = CHAPEL, z = (c.z0 + c.z1) / 2, r = (c.z1 - c.z0) / 2, W = at(c.x0, 0, z, -Math.PI / 2), S = wallAt([c.x0, c.z1], [c.x1, c.z1]), g0 = SQUARE - 0.45, ground = g0 + 0.5;
  const win = shift([[-0.82, 0], [0.82, 0], [0.82, 2.1], [0.5, 2.42], [0, 2.55], [-0.5, 2.42], [-0.82, 2.1]] as P2[], 0, 6), door = shift(roundArch(2, 2.5, 14), 0, ground);
  m.wall(W, box2(-r, r, -m.under, c.eave), [pane(m, W, win, 0.7, RED), door], CREAM); m.reveal(W, door, 0.15, -0.6, SAND); m.panel(W, door, -0.57, { ...DOOR, color: '#4b2f20' });
  const oval = shift(roundArch(0.95, 1.5, 10), S.len / 2, 6.2); m.wall(S.g, box2(0, S.len, -m.under, c.eave), [pane(m, S.g, oval, 0.4, RED)], CREAM); m.plate(S.g, shift(roundArch(1.4, 1.62, 10), S.len / 2, 5.98), [oval], 0, 0.09, RED);
  const E = wallAt([c.x1, c.z1], [c.x1, c.z0]); m.wall(E.g, box2(0, E.len, -m.under, c.eave), [], CREAM);
  const pil = (f: M4, x: number): void => { const q = tr(f, x, 0); block(m, q, -0.46, 0.46, 2.4, 8.35, 0, 0.13, RED); block(m, q, -0.54, 0.54, 8.35, 8.7, 0, 0.22, RED); block(m, q, -0.46, 0.46, 8.7, 9.75, 0, 0.13, RED); triglyph(m, q, 0.84, 9.05, 9.68, 0.13); };
  for (const e of [-1, 1]) pil(W, e * (r - 0.46)); pil(S.g, 0.46); pil(S.g, S.len - 0.46);
  const p: P2[] = [[c.x0, c.z0], [c.x0, c.z1], [c.x1, c.z1], [c.x1, c.z0 + 0.3]]; m.course([...p].reverse(), [[0, 0], [0.08, 0.02], [0.1, 0.12], [0.3, 0.2], [0.5, 0.24], [0.52, 0.34]], c.eave - 0.32, RED, false);
  for (const a of [[[c.x0, z + 1.02], p[1], p[2]], [p[0], [c.x0, z - 1.02]]] as P2[][]) m.course([...a].reverse(), [[0.02, -m.under], [0.15, -m.under], [0.15, 2.3], [0, 2.42]], 0, FOOT, false);
  // šambrána okna, stupně, portál se zprohýbanou římsou a točené sloupy
  m.plate(W, shift([[-1.2, -0.25], [1.2, -0.25], [1.2, 2.25], [0.62, 2.85], [0, 3], [-0.62, 2.85], [-1.2, 2.25]] as P2[], 0, 6), [win], 0, 0.14, RED); m.trim(W, [[1.5, 8.35], [1.05, 8.45], [0.55, 9.02], [0, 9.16], [-0.55, 9.02], [-1.05, 8.45], [-1.5, 8.35]], [[0, 0], [0.03, 0.2], [0.1, 0.3], [0.13, 0]], RED);
  for (let i = 0; i < 4; i++) { const d = 1.75 - i * 0.32; block(m, W, -2.5 + i * 0.2, 2.5 - i * 0.2, i ? g0 + i * 0.125 : -m.under, g0 + (i + 1) * 0.125, 0, d, TRIM); }
  m.plate(W, [[-1.35, ground], [-1, ground], ...[...roundArch(2, 2.5, 14).slice(3, -1)].reverse().map(([x, y]): P2 => [x, y + ground]), [1, ground], [1.35, ground], [1.35, 5.25], [-1.35, 5.25]], [], 0, 0.15, SAND); m.trim(tr(W, 0, 0, 0.15), jambs(door), [[0.02, 0], [0.05, 0.07], [0.2, 0.09], [0.26, 0]], SAND);
  const hood = (y: number): P2[] => [[2.35, y], [1.35, y], [0.95, y + 0.12], [0.5, y + 0.46], [0, y + 0.58], [-0.5, y + 0.46], [-0.95, y + 0.12], [-1.35, y], [-2.35, y]]; m.panel(W, [[-2.2, 5.2], [2.2, 5.2], ...hood(5.72).map(([x, y]): P2 => [x * 0.95, y])], 0.28, SAND); m.trim(W, hood(5.7), [[-0.12, 0.28], [-0.06, 0.4], [0.02, 0.62], [0.14, 0.7], [0.16, 0]], SAND);
  for (const e of [-1, 1]) {
    const q = V(e * 1.8, 0, 0.55).applyMatrix4(W), Q = tr(W, e * 1.8, 0); block(m, Q, -0.42, 0.42, ground, ground + 0.62, 0, 0.92, SAND); block(m, Q, -0.44, 0.44, 5.0, 5.72, 0, 0.92, SAND); block(m, Q, -0.55, 0.55, 5.72, 5.92, 0, 1.04, SAND); turned(m, q.x, q.z, ground + 0.62, ATTIC_BASE, SAND, 14, 0.2);
    // točený dřík: hladká šroubovice o dvou a půl závitech
    const n = 30, k = 10, y0 = ground + 0.8, y1 = 4.55, P = (i: number, j: number) => { const t = i / n, w = t * 5 * Math.PI, a = j / k * Math.PI * 2; return V(q.x + Math.cos(w) * 0.09 + Math.cos(a) * 0.19, y0 + (y1 - y0) * t, q.z + e * Math.sin(w) * 0.09 + Math.sin(a) * 0.19); }, N = (j: number) => { const a = j / k * Math.PI * 2; return V(Math.cos(a), 0, Math.sin(a)); };
    for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const a = P(i, j), b = P(i, j + 1), d = P(i + 1, j + 1), f = P(i + 1, j); m.tri(a, f, d, SAND, [N(j), N(j), N(j + 1)]); m.tri(a, d, b, SAND, [N(j), N(j + 1), N(j + 1)]); }
    corinthian(m, q.x, q.z, 4.5, 0.2, 0.5, SAND); statue(m, st, e < 0 ? 'svetice~' : 'biskup~', tr(Q, 0, 5.92, 0.5), 1.15, SAND);
  }
  const b = tr(W, 0, 0, 0.35); block(m, b, -0.42, 0.42, 6.15, 6.45, -0.3, 0.42, SAND); block(m, b, -0.3, 0.3, 6.45, 6.72, -0.25, 0.32, SAND); statue(m, st, 'kniha', tr(b, 0, 6.72, 0.03), 1.8, { ...FIGURE, color: '#5d564c' }); m.fine(() => { const h = V(0, 8.45, 0.02).applyMatrix4(b); for (let i = 0; i < 5; i++) { const a = (i / 4 - 0.5) * 2.6; m.ball(h.x, h.y + Math.cos(a) * 0.27, h.z + Math.sin(a) * 0.27, 0.04, GOLD, 6); } for (const e of [-1, 1]) { volute(m, tr(W, e * 0.45, 5.5, 0.28), 0.2, 0.08, SAND, 1.5, -e); leaf(m, tr(W, e * 0.18, 5.35, 0.28), 0.25, 0.5, 0.12, SAND); } });
  // zvonová střecha z prejzů po prstencích obdélníku do osmiboké lucerny
  const L = c.lantern, cx = (c.x0 + c.x1) / 2, rings = [[c.eave - 0.02, 4.7, 3.78], [10.35, 4.25, 3.35], [10.9, 3.65, 2.9], [11.7, 2.95, 2.4], [12.6, 2.2, 1.85], [L.y, 1.45, 1.4]].map(([y, a, d], i) => { const t = i / 5; return [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([u, v]) => V(cx + (L.x - cx) * t + u * a, y, z + (L.z - z) * t + v * d)); });
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < 4; j++) { const k = (j + 1) % 4; m.quad(rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j], OLD); } m.quad(rings[0][3], rings[0][2], rings[0][1], rings[0][0], SOFFIT);
  prejzy(m, rings[0][0], rings[0][1], V(-0.8, -0.6, 0), OLD); prejzy(m, rings[0][1], rings[0][2], V(0, -0.6, 0.8), OLD);
  m.fine(() => { for (let j = 0; j < 4; j++) for (let i = 0; i + 1 < rings.length; i++) m.rod(rings[i][j], rings[i + 1][j], 0.12, OLD, 6); });
  for (const f of [at(c.x0 + 0.3, 10.2, z, -Math.PI / 2), at(L.x, 10.2, c.z1 - 0.3, 0)]) {
    const eye = Array.from({ length: 16 }, (_, i): P2 => [0.42 * Math.cos(i / 8 * Math.PI), 0.82 + 0.42 * Math.sin(i / 8 * Math.PI)]), o: P2[] = [[-0.98, 0], [0.98, 0], [0.72, 0.45], [0.72, 1.2], [0.5, 1.5], [0, 1.64], [-0.5, 1.5], [-0.72, 1.2], [-0.72, 0.45]]; block(m, f, -0.72, 0.72, 0, 1.25, -1.7, -0.26, CREAM); m.plate(f, o, [eye], -0.25, 0, CREAM); m.panel(f, eye, -0.2, GLASS); m.trim(f, eye, THIN, CREAM, true);
    m.trim(f, [[0.95, 1.12], [0.55, 1.52], [0, 1.7], [-0.55, 1.52], [-0.95, 1.12]], [[0, -1.5], [0, 0.16], [0.08, 0.2], [0.12, 0], [0.12, -1.5]], OLD);
  }
  m.loft(L.x, L.z, [[1.6, L.y - 0.1], [1.6, L.y + 0.12], [1.28, L.y + 0.2], [1.2, L.eave - 0.35], [1.5, L.eave - 0.12], [1.72, L.eave]], 8, TRIM); m.loft(L.x, L.z, [[1.78, L.eave], [1.72, L.eave + 0.08], [1.15, L.eave + 0.42], [0.95, L.eave + 0.68], [0.6, L.eave + 0.92], [0.12, L.eave + 1.05]], 8, COPPER);
  for (let i = 0; i < 8; i++) { const f = at(L.x, 0, L.z, i * Math.PI / 4).multiply(at(0, 0, 1.13)); m.panel(f, box2(-0.3, 0.3, L.y + 0.4, L.eave - 0.5), 0.05, GLASS); m.fine(() => { m.trim(tr(f, 0, 0, 0.05), box2(-0.3, 0.3, L.y + 0.4, L.eave - 0.5), THIN, TRIM, true); const e = at(L.x, 0, L.z, (i + 0.5) * Math.PI / 4).multiply(at(0, L.y + 0.45, 1.25)); volute(m, e.clone().multiply(at(-0.05, 0, 0, Math.PI / 2)), 0.26, 0.1, TRIM, 1.4, -1); }); }
  goldCross(m, L.x, L.eave + 1.1, L.z, L.top - L.eave - 1.1);
}

/** opuková věž: lizény, dvě patra trojdílných oken, obloučkové vlysy a jehlan s nárožními vížkami */
function tower(m: Mason, t: (typeof TOWERS_AT)[number], foot: number, south: boolean): void {
  const { eave, stone, top } = TOWER, arches: P2[] = [[-1.29, 0], [1.29, 0]]; for (const c of [0.86, 0, -0.86]) for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; arches.push([c + 0.43 * Math.cos(a), 1.55 + 0.43 * Math.sin(a)]); }
  for (let i = 0; i < 4; i++) {
    const yaw = i * Math.PI / 2, w = i % 2 ? t.d : t.w, d = i % 2 ? t.w : t.d, f = at(t.x, 0, t.z, yaw).multiply(at(0, 0, d / 2)), r = w / 2 - 0.95, z = -0.13, field = box2(-r, r, 21.2, eave - 0.6), wide = r * 2 > 3.3 ? 1 : 0.94, o = [21.65, 25.05].map((y) => arches.map(([x, h]): P2 => [x * wide, h + y]));
    m.wall(f, box2(-w / 2, w / 2, foot, 21.2), [], SHAFT); m.wall(f, box2(-w / 2, w / 2, 21.2, eave), [field], OPUKA); m.reveal(f, field, 0, z, OPUKA); const g = tr(f, 0, 0, z); m.wall(g, field, o, OPUKA);
    for (const h of o) {
      m.reveal(g, h, 0, -0.95, OPUKA); m.panel(g, h, -0.9, LOUVRE); const y = h[0][1]; block(m, g, -1.42, 1.42, y - 0.12, y, 0, 0.1, DARK); for (const c of [-0.43, 0.43]) { const x = c * wide; block(m, g, x - 0.1, x + 0.1, y + 1.4, y + 1.62, -0.72, -0.02, TRIM); for (const q of [-0.18, -0.55]) { const p = V(x, 0, q).applyMatrix4(g); m.loft(p.x, p.z, [[0.13, y], [0.13, y + 0.1], [0.085, y + 0.18], [0.08, y + 1.2], [0.14, y + 1.4]], 8, TRIM, 0, true); } }
      m.fine(() => { for (const c of [-0.86, 0, 0.86]) m.trim(tr(g, c * wide, y + 1.55), Array.from({ length: 9 }, (_, j): P2 => { const a = (j / 8) * Math.PI; return [0.43 * wide * Math.cos(a), 0.43 * Math.sin(a)]; }), [[0, 0], [0.01, 0.05], [0.09, 0.05], [0.11, 0]], TRIM); });
    }
    // obloučkové vlysy pod okapem a mezi patry
    for (const y of [eave - 1.12, 24.2]) { const n = Math.round(r * 2 / 0.36), s = r * 2 / n; block(m, g, -r, r, y + 0.36, y + 0.52, 0, 0.16, TRIM); m.far(() => block(m, g, -r, r, y + 0.1, y + 0.36, 0, 0.06, TRIM)); m.fine(() => { for (let j = 0; j < n; j++) { const c = -r + (j + 0.5) * s, a = s * 0.36; m.plate(tr(g, c, y), [[-s / 2, 0.36], [-s / 2, 0], [-a, 0], ...Array.from({ length: 5 }, (_, q): P2 => [-a * Math.cos(q / 4 * Math.PI), 0.06 + a * Math.sin(q / 4 * Math.PI)]), [a, 0], [s / 2, 0], [s / 2, 0.36]].reverse() as P2[], [], 0, 0.1, TRIM); if (j % 2) block(m, tr(g, c, y + 0.4), -0.05, 0.05, 0, 0.09, 0.16, 0.2, DARK); } }); }
    if (south && i === 0) for (const [x, y, h] of [[0.6, 4.5, 0.7], [-0.6, 8.2, 0.6], [0.5, 12.5, 0.7]]) block(m, f, x - 0.09, x + 0.09, y, y + h, 0, 0.012, DARK);
    if (south && i === 0) { const q = shift(roundArch(0.62, 1.25, 8), -1.2, 3.6); m.panel(f, q, 0.012, { ...GLASS }); m.trim(f, q, [[0, 0], [0.02, 0.04], [0.14, 0.05], [0.16, 0]], TRIM, true); }
  }
  m.course([[t.x - t.w / 2, t.z - t.d / 2], [t.x + t.w / 2, t.z - t.d / 2], [t.x + t.w / 2, t.z + t.d / 2], [t.x - t.w / 2, t.z + t.d / 2]], [[0, 0], [0.12, 0.1], [0.14, 0.2], [0.24, 0.28], [0.24, 0.4], [-0.15, 0.46]], eave - 0.3, TRIM);
  const a = t.w / 2 - 0.12, b = t.d / 2 - 0.12, y = eave + 0.1, tip = V(t.x, stone, t.z), base = [[-a, -b], [-a, b], [a, b], [a, -b]].map(([u, v]) => V(t.x + u, y, t.z + v));
  for (let i = 0; i < 4; i++) { m.tri(base[i], base[(i + 1) % 4], tip, SPIRE); const [sx, sz] = [[-1, -1], [-1, 1], [1, 1], [1, -1]][i], px = t.x + sx * (a - 0.62), pz = t.z + sz * (b - 0.62); m.loft(px, pz, [[0.88, y], [0.17, y + 2.35]], 4, SPIRE, Math.PI / 4); m.loft(px, pz, [[0.24, y + 2.1], [0.1, y + 2.75]], 4, DARK, Math.PI / 4); m.far(() => m.loft(px, pz, [[0.1, y + 2.7], [0.2, y + 3], [0.03, y + 3.35]], 4, DARK)); m.fine(() => m.finial(px, y + 2.75, pz, 0.32, DARK)); }
  stoneCross(m, t.x, stone, t.z, top - stone, -Math.PI / 2); if (!south) m.fine(() => m.rod(V(t.x, top - 0.1, t.z), V(t.x, top + 0.9, t.z), 0.015, IRON, 4));
}

/** renesanční portál do Jiřské: kanelované sloupy, kladí s kazetami, štít a jezdec v půlkruhu */
function southDoor(m: Mason): void {
  const d = SOUTH_DOOR, f = at(d.x, 0, AISLE.z, 0), y0 = d.floor, h = d.half, door = box2(-0.95, 0.95, y0, 4.5); m.panel(f, door, 0.06, { ...DOOR, color: '#8a5a34' });
  m.plate(f, [[-h - 0.3, -m.under], [-0.95, -m.under], [-0.95, 4.5], [0.95, 4.5], [0.95, -m.under], [h + 0.3, -m.under], [h + 0.3, d.column], [-h - 0.3, d.column]], [], 0, 0.18, SAND); block(m, f, -h - 0.55, h + 0.55, -m.under, y0, 0, 1.25, SAND);
  m.fine(() => { block(m, f, -0.03, 0.03, y0, 4.5, 0.06, 0.12, DOOR); for (const e of [-1, 1]) for (const [a, b] of [[y0 + 0.2, 1.9], [2.1, 3], [3.2, 4.3]]) m.trim(tr(f, e * 0.48, 0, 0.06), box2(-0.32, 0.32, a, b), [[0, 0], [0.03, 0.05], [0.08, 0]], DOOR, true); });
  // vnitřní pilastry, nápisová deska a tympanon
  for (const e of [-1, 1]) { const q = tr(f, e * 1.15, 0); block(m, q, -0.19, 0.19, y0, y0 + 0.4, 0.1, 0.42, SAND); block(m, q, -0.14, 0.14, y0 + 0.4, 4.4, 0.1, 0.34, SAND); m.fine(() => { for (const x of [-0.08, 0, 0.08]) block(m, q, x - 0.025, x + 0.025, y0 + 0.5, 4.05, 0.34, 0.37, SAND); for (const x of [-0.1, 0, 0.1]) bud(m, tr(q, x, 4.06, 0.34), 0.15, 0.36, 0.08, SAND); }); block(m, q, -0.2, 0.2, 4.4, 4.55, 0.1, 0.42, SAND); }
  block(m, f, -1.42, 1.42, 4.55, 5.12, 0.1, 0.4, SAND); m.trim(f, [[-1.5, 5.12], [1.5, 5.12]].reverse() as P2[], [[0, 0.1], [0, 0.42], [0.05, 0.52], [0.12, 0.54], [0.14, 0.1]], SAND); m.fine(() => lettering(m, tr(f, 0, 4.75, 0.405), 'SANCTE GEORGI ORA PRO NOBIS', 0.12, { color: '#4a3d2c' }, 0.13));
  const arc = roundArch(2.3, 0, 16).slice(2); m.trim(tr(f, 0, 5.26, 0.18), arc, [[0, 0], [0.02, 0.1], [0.1, 0.16], [0.18, 0.14], [0.24, 0.2], [0.3, 0.16], [0.32, 0]], SAND); m.panel(tr(f, 0, 5.26), roundArch(2.3, 0, 16), 0.19, { ...RELIEF, color: '#94866c', ao: 0.8 }); rider(m, tr(f, 0, 5.3, 0.19), 0.68, RELIEF); m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 8; i++) bud(m, tr(f, e * 1.32, 6.62, 0.185).multiply(new THREE.Matrix4().makeRotationZ(i * Math.PI / 4)), 0.17, 0.32, 0.08, RELIEF); });
  // sloupy, kladí a štít
  for (const e of [-1, 1]) {
    const x = d.x + e * h, z = AISLE.z + 0.85, foot = y0 + 1.35, neck = d.column - 0.62, n = 40, P = (y: number, i: number, r: number) => { const a = i / n * Math.PI * 2, q = r * (i % 2 ? 0.9 : 1); return V(x + Math.sin(a) * q, y, z + Math.cos(a) * q); };
    m.box(x, z, 0.92, 0.92, y0, y0 + 0.18, SAND); m.box(x, z, 0.78, 0.78, y0 + 0.18, foot - 0.32, SAND); m.box(x, z, 0.92, 0.92, foot - 0.32, foot - 0.18, SAND); turned(m, x, z, foot - 0.18, ATTIC_BASE, SAND, 18, 0.28);
    m.far(() => m.loft(x, z, [[0.28, foot], [0.24, neck]], 10, SAND, 0, true)); m.fine(() => { for (let i = 0; i < n; i++) m.quad(P(foot + 0.06, i, 0.29), P(foot + 0.06, i + 1, 0.29), P(neck, i + 1, 0.245), P(neck, i, 0.245), SAND); }); corinthian(m, x, z, neck, 0.235, 0.62, SAND);
  }
  const X = h + 0.4, y = d.column; block(m, f, -X, X, y, y + 0.36, 0, 1.2, SAND); block(m, f, -X + 0.05, X - 0.05, y + 0.36, y + 0.95, 0, 1.12, SAND); m.course([[d.x + X, AISLE.z], [d.x + X, AISLE.z + 1.15], [d.x - X, AISLE.z + 1.15], [d.x - X, AISLE.z]], cornice(0.3, 0.32), y + 0.95, SAND, false);
  m.fine(() => { for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) { const q = f.clone().multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).multiply(at(-1.44 + i * 0.36, 0.42 + j * 0.27, -y + 0.005)); m.trim(q, box2(-0.13, 0.13, -0.1, 0.1), [[0, 0], [0.01, 0.05], [0.04, 0.05]], SAND, true); } });
  const top = y + 1.25, rise = d.top - top; m.panel(tr(f, 0, top), [[-X, 0], [X, 0], [0, rise - 0.1]], 1, SAND); m.trim(tr(f, 0, top), [[X + 0.38, -0.02], [0, rise], [-X - 0.38, -0.02]], [[-0.24, 1], [-0.16, 1.16], [-0.06, 1.4], [0, 1.46]], SAND);
  for (const e of [-1, 1]) { const Q = (u: number, v: number, w: number) => V(e * u, top + v, w).applyMatrix4(f), q = [Q(X + 0.42, 0, 1.55), Q(0, rise + 0.06, 1.55), Q(0, rise + 0.06, -0.1), Q(X + 0.42, 0, -0.1)]; if (e > 0) m.quad(q[0], q[3], q[2], q[1], TILES); else m.quad(q[0], q[1], q[2], q[3], TILES); prejzy(m, q[0], q[1], V(0, 0, 1), OLD); }
}

function nave(m: Mason): void {
  const lo = -m.under, clere = (x: number): P2[] => shift(roundArch(0.85, 1.2, 10), x, 12.65);
  { const { g, len } = wallAt([NAVE.x0, NAVE.s0], [6.7, 5.65]); m.wall(g, box2(0, len, 9.5, NAVE.eave), [5, 12.2, 19.4, 26].map((x) => pane(m, g, clere(x), 0.55, OPUKA, 0.1)), OPUKA); }
  { const { g, len } = wallAt([NAVE.x1, NAVE.n1], [NAVE.x0, NAVE.n0]); m.wall(g, box2(0, len, lo, NAVE.eave), [3.5].map((x) => pane(m, g, clere(x), 0.55, OPUKA, 0.1)), OPUKA); }
  { const { g, len } = wallAt([6.7, 5.6], [6.7, 7.6]); m.wall(g, box2(0, len, 9, NAVE.eave), [], WALL); for (const y of [10.4, 12.7]) m.panel(g, box2(0.85, 1.3, y, y + 0.55), 0.012, DARK); const q = wallAt([6.7, 7.6], [7.1, 7.6]); m.wall(q.g, box2(0, q.len, 9, NAVE.eave), [], WALL); }
  // severní loď s emporou
  { const { g, len } = wallAt([NORTH.x1, NORTH.z0 + 0.3], [NAVE.x0, NORTH.z0]); m.wall(g, box2(0, len, lo, NORTH.eave), [2.6, 13, 20, 27].map((x) => pane(m, g, shift(roundArch(0.8, 1.2, 8), x, 11.2), 0.4, WALL)), WALL); const e = wallAt([NORTH.x1, -4.2], [NORTH.x1, NORTH.z0 + 0.3]); m.wall(e.g, [[0, lo], [e.len, lo], [e.len, NORTH.eave], [0, NORTH.ridge]], [], WALL); const w = wallAt([NAVE.x0, NORTH.z0], [NAVE.x0, NAVE.n0]); m.wall(w.g, [[0, 9], [w.len, 9], [w.len, NORTH.ridge], [0, NORTH.eave]], [], CREAM); }
  // jižní loď a přístavek u věže
  { const a: P2 = [CHAPEL.x1, AISLE.z], { g, len } = wallAt(a, [ANNEX.x0, AISLE.z]), deep = (x: number, y: number, h = 1.3): P2[] => shift(roundArch(0.95, h, 10), x - a[0], y); m.wall(g, box2(0, len, lo, AISLE.eave), [deep(-12.6, 7.1), deep(-7.2, 7.1), deep(-4.7, 7.1), deep(1.9, 7.1), deep(1.95, 3.7)].map((o) => pane(m, g, o, 0.6, WALL, 0.12)), WALL); for (const [x, y] of [[-9.2, 4], [-4.9, 4.4]]) { m.panel(g, box2(x - a[0] - 0.09, x - a[0] + 0.09, y, y + 0.55), 0.012, DARK); m.trim(g, box2(x - a[0] - 0.09, x - a[0] + 0.09, y, y + 0.55), [[0, 0], [0.02, 0.03], [0.14, 0.03], [0.15, 0]], TRIM, true); } }
  { const w = wallAt([ANNEX.x0, AISLE.z], [ANNEX.x0, ANNEX.z1]), s = wallAt([ANNEX.x0, ANNEX.z1], [ANNEX.x1, ANNEX.z1]); m.wall(w.g, box2(0, w.len, lo, AISLE.eave), [], WALL); m.wall(s.g, box2(0, s.len, lo, AISLE.eave), [pane(m, s.g, shift(roundArch(0.62, 1.25, 8), 1.9, 3.6), 0.4, WALL)], WALL); for (const [x, y] of [[0.8, 6.8], [2.9, 6.4], [3, 8.6]]) m.panel(s.g, box2(x - 0.09, x + 0.09, y, y + 0.6), 0.012, DARK); }
  // východní štít lodi nad apsidou
  { const { g, len } = wallAt([NAVE.x1, 4.9], [NAVE.x1, NAVE.n1]); m.wall(g, [[0, lo], [len, lo], [len, NAVE.eave], [4.9, NAVE.ridge], [0, 16.2]], [], WALL); m.trim(g, [[len + 0.35, NAVE.eave - 0.05], [4.9, NAVE.ridge + 0.12], [0, 16.3]], [[-0.18, 0], [-0.14, 0.1], [0, 0.22]], TRIM); }
  const c = cornice(0.45, 0.42), up: Profile = [[0.42, 0], [0.56, 0.02], [0.58, 0.14], [0.46, 0.14]]; for (const [l, y] of [[[[6.4, 5.7], [NAVE.x0, NAVE.s0]], NAVE.eave], [[[NAVE.x0, NAVE.n0], [NAVE.x1, NAVE.n1]], NAVE.eave], [[[NAVE.x0, NORTH.z0], [NORTH.x1, NORTH.z0 + 0.3]], NORTH.eave]] as [P2[], number][]) { m.course(l, c, y - 0.5, TRIM, false); m.course(l, up, y - 0.1, COPPER, false); }
  m.course([[ANNEX.x1, ANNEX.z1], [ANNEX.x0, ANNEX.z1], [ANNEX.x0, AISLE.z], [CHAPEL.x1, AISLE.z]], [[0.22, 0], [0.4, 0.02], [0.42, 0.13], [0.3, 0.13]], AISLE.eave - 0.16, COPPER, false); m.fine(() => { const x = ANNEX.x0 - 0.14, z = AISLE.z + 0.16; m.rod(V(x, 0, z), V(x, AISLE.eave - 0.1, z), 0.06, COPPER, 6); });
  ROOFS.forEach((p, i) => roof(m, p, i >= 3 && i <= 5 ? OLD : TILES)); m.fine(() => { const a = V(NAVE.x0, NAVE.ridge + 0.02, NAVE.r0), b = V(NAVE.x1 + 0.2, NAVE.ridge + 0.02, NAVE.r1); m.rod(a, b, 0.13, TILES, 6); m.rod(V(11.7, 19.55, LUDMILA.z), V(19.6, 19.5, LUDMILA.z), 0.12, OLD, 6); });
}

/** románská apsida s obloučkovým vlysem a gotická kaple sv. Ludmily s opěráky */
function east(m: Mason): void {
  const a = APSE, n = 18, pt = (i: number, r: number = a.r): P2 => { const t = -Math.PI / 2 + i / n * Math.PI; return [a.x + Math.cos(t) * r, a.z + Math.sin(t) * r]; };
  for (let i = 0; i < n; i++) {
    const { g, len } = wallAt(pt(i + 1), pt(i)), open = [4, 9, 14].includes(i), o = shift(roundArch(0.5, 2, 8), len / 2, 6); m.wall(g, box2(0, len, -m.under, a.eave), open ? [pane(m, g, o, 0.35, WALL)] : [], WALL); if (open) m.trim(tr(g, 0, 0, 0.02), jambs(o), [[0, 0], [0.02, 0.05], [0.12, 0.06], [0.15, 0]], TRIM);
    m.fine(() => { for (const e of [0.25, 0.75]) { const s = len / 2, q = s * 0.36; m.plate(tr(g, len * e, a.eave - 1), [[s / 2, 0.42], [s / 2, 0], [q, 0], ...Array.from({ length: 5 }, (_, k): P2 => [q * Math.cos(k / 4 * Math.PI), 0.1 + q * Math.sin(k / 4 * Math.PI)]), [-q, 0], [-s / 2, 0], [-s / 2, 0.42]].reverse() as P2[], [], 0, 0.1, TRIM); } });
    const [p, q] = [pt(i + 1, a.r + 0.42), pt(i, a.r + 0.42)]; m.tri(V(p[0], a.eave, p[1]), V(q[0], a.eave, q[1]), V(a.x, a.top, a.z), TRIM);
  }
  const ring = Array.from({ length: n + 1 }, (_, i) => pt(i)); m.course(ring, cornice(0.55, 0.42), a.eave - 0.55, TRIM, false); m.course(ring, [[0.02, -m.under], [0.16, -m.under], [0.16, STREET + 1], [0, STREET + 1.15]], 0, FOOT, false);
  const L = LUDMILA, p = L.plan; for (let i = 0; i + 1 < p.length; i++) {
    const { g, len } = wallAt(p[i], p[i + 1]), xs = i ? [len / 2] : [len * 0.3, len * 0.74], w = 0.95; m.wall(g, box2(0, len, -m.under, L.eave), xs.map((x) => { const o = shift(gothicArch(w, 3.3, 1, 6), x, 8); m.trim(tr(g, 0, 0, 0.01), jambs(o), [[0, 0], [0.04, 0.03], [0.16, 0.07], [0.24, 0]], TRIM); return pane(m, g, o, 0.45, TRIM, 0.08); }), WALL);
    // opěrák v nároží: tři odstupňované díly s pultovou stříškou
    if (i) { const v = p[i], o = [v[0] - 19.6, v[1] - L.z], q = Math.hypot(o[0], o[1]), f = at(v[0], 0, v[1], Math.atan2(o[0] / q, o[1] / q)); for (const [y0, y1, d] of [[-m.under, 4.6, 1.25], [4.6, 9.4, 0.9], [9.4, 12.6, 0.55]]) { block(m, f, -0.36, 0.36, y0, y1, -0.3, d, WALL); const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f); m.quad(P(-0.42, y1 - 0.05, d + 0.08), P(0.42, y1 - 0.05, d + 0.08), P(0.42, y1 + 0.6, 0), P(-0.42, y1 + 0.6, 0), TRIM); for (const e of [-1, 1]) { const t = [P(e * 0.36, y1 - 0.05, d), P(e * 0.36, y1 - 0.05, -0.1), P(e * 0.36, y1 + 0.55, 0)]; if (e > 0) m.tri(t[0], t[1], t[2], WALL); else m.tri(t[2], t[1], t[0], WALL); } } }
  }
  const l = [...p].reverse(); m.course(l, cornice(0.45, 0.35), L.eave - 0.5, TRIM, false); m.course(l, [[0, 0], [0.12, 0.05], [0.12, 0.14], [0, 0.3]], 7.4, TRIM, false); m.course(l, [[0.02, -m.under], [0.16, -m.under], [0.16, 1.2], [0, 1.35]], 0, FOOT, false);
}

export function stGeorge(m: Mason, st: Statues): void {
  nave(m); east(m); tower(m, TOWERS_AT[0], -m.under, false); tower(m, TOWERS_AT[1], -m.under, true); front(m, st); chapel(m, st); southDoor(m);
}
