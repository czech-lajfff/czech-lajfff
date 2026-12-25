// Torzo novogotického křídla Staroměstské radnice (P. Nobile a P. Sprenger, 1838–1848, zbytek po požáru 8. května 1945):
// jediná osa východního průčelí s tmavě červenou omítkou a kamennými šambránami, utržený severní okraj a hladká
// severní stěna. Výšky a obrys viz TORSO ve world/townHall.ts.
import * as THREE from 'three';
import { TORSO as R } from '../../townHall';
import { GLASS, IRON, SLATE, bracket, shield, slab, window } from './gothic';
import { KIND, LAYER, at, foil, gothicArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf } from './ornament';

const RED: Stone = { color: R.red, layer: LAYER.stucco, soot: 0.22 }, PLASTER: Stone = { color: R.plaster, layer: LAYER.stucco, soot: 0.16 };
/** severní stěna: zašedlá omítka se stékanci; reflektory na věž a průčelí na ni nemíří, proto nižší `ao` */
const NORTH: Stone = { color: '#b9b09b', layer: LAYER.stucco, soot: 0.34, ao: 0.55 }, SCAR: Stone = { color: '#7d766a', kind: KIND.rubble, soot: 0.45, ao: 0.55 }, CRACK: Stone = { color: '#6f685b', kind: KIND.paint, rough: 0.95, ao: 0.55 };
const STONE: Stone = { color: '#6f6759', soot: 0.42 }, BLOCK: Stone = { ...STONE, color: '#7a7161', kind: KIND.ashlar }, FRAME: Stone = { color: '#8b8069', soot: 0.2 }, SASH: Stone = { color: '#3b2f28', kind: KIND.paint, rough: 0.6 };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const tr = (f: THREE.Matrix4, x: number, y: number, z = 0) => f.clone().multiply(at(x, y, z));
/** osa oken a pilíře od kaple k severu (m) */
const AXIS = 2.75, PIERS = [0.55, 4.95];
/** utržený obrys průčelí: u od kaple k severu, výška */
const TORN: P2[] = [[7.2, 1.2], [7.05, 4.3], [7.3, 5.6], [7.4, 6.5], [7.4, 7.15], [6.65, 7.35], [6.6, 8.6], [6.72, 10.4], [6.45, 11.3], [6.9, 11.9], [6.9, 12.45], [6.35, 12.7], [6.42, 14.4], [6.3, 16.4], [6.12, 17.1], [6.62, 17.7], [6.62, 18.2], [6.2, 18.5], [6.24, 21], [6.16, R.top]];

export function townHallTorso(m: Mason): void {
  const f = at(R.x1, 0, R.z0, Math.PI / 2), y0 = -m.under, holes: P2[][] = [];
  // přízemí: hrotitý portál s kružbou, 1. patro: sdružené lomené okno, 2. a 3. patro: kamenná okna s příčlemi
  const arch: Profile = [[-0.02, 0], [-0.02, 0.1], [0.08, 0.15], [0.16, 0.08], [0.26, 0.12], [0.32, 0]];
  holes.push(window(m, f, AXIS, 1.5, 1.95, 2.5, STONE, { depth: 0.55, splay: 0.3, lights: 2, k: 0.82, trim: arch, glass: { ...GLASS, color: '#1b1d20' } }));
  for (const e of [-1, 1]) holes.push(window(m, f, AXIS + e * 0.73, 7.75, 0.92, 1.85, STONE, { depth: 0.45, splay: 0.17, lights: 2, k: 0.95, trim: [[-0.02, 0], [-0.02, 0.07], [0.07, 0.1], [0.12, 0]] }));
  holes.push(cross(m, f, 13.45, 1.9, 2.95, 2, 17.9), cross(m, f, 18.95, 1.95, 3.2, 3, 23.1));
  m.wall(f, [[0, y0], [7.2, y0], ...TORN, [0, R.top]], holes, RED);
  // lom zdiva: bok utrženého okraje a za ním užší zbytek příčné stěny
  const edge: P2[] = [[7.2, y0], ...TORN];
  for (let i = 0; i + 1 < edge.length; i++) {
    const [a, b] = [edge[i], edge[i + 1]], P = (p: P2, z: number) => V(p[0], p[1], z).applyMatrix4(f);
    m.quad(P(a, 0), P(a, -0.35), P(b, -0.35), P(b, 0), { ...RED, soot: 0.4 });
    m.quad(P(a, -0.35), P(a, -1.4), P(b, -1.4), P(b, -0.35), PLASTER);
  }
  m.wall(at(R.x1 - 1.4, 0, R.z0, -Math.PI / 2), [[0, R.top], ...[...edge].reverse()].map(([u, y]): P2 => [-u, y]).concat([[0, y0]]), [], PLASTER);
  body(m);
  frames(m, f);
  for (const u of PIERS) pier(m, f, u);
  // patrové římsy a hlavní římsa se zbytkem vlysu
  const string: Profile = [[-0.14, 0], [-0.1, 0.07], [0, 0.2], [0.05, 0.2], [0.18, 0.02]];
  for (const [y, u1] of [[7.15, 7.42], [12.3, 6.92], [18.1, 6.64]]) m.trim(f, [[u1, y], [-0.02, y]], string, STONE);
  m.trim(f, [[6.22, R.top - 0.35], [-0.05, R.top - 0.35]], [[-0.5, 0], [-0.45, 0.08], [-0.12, 0.1], [0, 0.26], [0.1, 0.42], [0.3, 0.46], [0.36, 0.4], [0.45, 0]], STONE);
  m.quad(...([[-0.05, 0.4], [6.22, 0.4], [6.22, -1.4], [-0.05, -1.4]].map(([u, z]) => V(u, R.top + 0.02, z).applyMatrix4(f)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), SLATE);
  m.fine(() => { for (let i = 0; i < 15; i++) leaf(m, tr(f, 0.25 + i * 0.4, R.top - 0.8, 0.06), 0.2, 0.3, 0.14, STONE); });
  bracket(m, R.x1 + 0.12, R.z0 - 0.3, 21.6, 23.1, 0.36, 6, STONE, 4);
}

/** kamenné okno s poutcem a sloupky, vodorovná nadokenní lišta zahnutá dolů; vrací otvor */
function cross(m: Mason, f: THREE.Matrix4, y: number, w: number, h: number, lights: number, hood: number): P2[] {
  const g = tr(f, AXIS, y), hole = slab(w, 0, h), out = w / 2 + 0.62, top = hood - y, bar = h * 0.68;
  m.reveal(g, hole, 0, -0.42, STONE); m.panel(g, hole, -0.4, GLASS);
  for (let i = 1; i < lights; i++) m.plate(g, shift(slab(0.13, 0, h), -w / 2 + w * i / lights, 0), [], -0.32, -0.12, FRAME);
  m.plate(g, slab(w, bar, bar + 0.13), [], -0.32, -0.11, FRAME);
  m.fine(() => {
    for (let i = 0; i < lights; i++) {
      const c = -w / 2 + w * (i + 0.5) / lights, lw = w / lights - 0.13;
      m.plate(g, shift(slab(lw, 0, bar), c, 0), [-1, 1].flatMap((e) => [0, 1, 2].map((j) => shift(slab(lw / 2 - 0.09, 0.07, bar / 3 - 0.02), c + e * lw / 4, j * bar / 3))), -0.38, -0.3, SASH);
      m.plate(g, shift(slab(lw, bar + 0.13, h), c, 0), [-1, 1].map((e) => shift(slab(lw / 2 - 0.09, bar + 0.2, h - 0.07), c + e * lw / 4, 0)), -0.38, -0.3, SASH);
    }
  });
  // prutované ostění a rám s nadokenní lištou
  m.trim(g, [[w / 2, 0], [w / 2, h], [-w / 2, h], [-w / 2, 0]], [[0, 0], [0, 0.08], [0.1, 0.13], [0.18, 0.05], [0.27, 0.1], [0.36, 0]], STONE);
  m.trim(g, [[out, h * 0.3], [out, top], [-out, top], [-out, h * 0.3]], [[-0.14, 0], [-0.12, 0.09], [0, 0.2], [0.1, 0.17], [0.12, 0]], STONE);
  if (top - h > 0.6) m.plate(g, shift(slab(w + 0.72, h + 0.34, top - 0.14), 0, 0), [], 0, 0.06, STONE);
  m.fine(() => {
    for (const e of [-1, 1]) m.ball(...(V(AXIS + e * out, y + h * 0.3 - 0.06, 0.1).applyMatrix4(f).toArray() as [number, number, number]), 0.13, STONE, 8);
    for (let i = 0; i < 5; i++) if (top - h > 0.6) leaf(m, tr(g, (i - 2) * w / 5, h + 0.45, 0.07), 0.26, 0.4, 0.12, STONE);
  });
  // poprseň se slepou kružbou pod oknem
  m.plate(g, slab(w + 0.72, -0.95, -0.04), [], 0, 0.07, STONE);
  m.trim(g, [[w / 2 + 0.4, -0.02], [-w / 2 - 0.4, -0.02]], [[-0.05, 0.06], [-0.02, 0.17], [0.04, 0.17], [0.07, 0]], STONE);
  m.fine(() => { for (const c of [-w / 4 - 0.12, w / 4 + 0.12]) { m.trim(tr(g, 0, 0, 0.06), foil(c, -0.5, 0.33, 4, 5), [[0, 0], [0, 0.07], [0.06, 0.07], [0.08, 0]], STONE, true); for (const e of [-1, 1]) m.trim(tr(g, 0, 0, 0.06), shift(gothicArch(0.3, 0.3, 0.95, 4), c + e * 0.42, -0.85), [[0, 0], [0, 0.05], [0.04, 0]], STONE); } });
  return shift(hole, AXIS, y);
}

/** pravoúhlé rámy portálu a zbytky šambrán sousední zničené osy */
function frames(m: Mason, f: THREE.Matrix4): void {
  const label: Profile = [[-0.12, 0], [-0.1, 0.1], [0, 0.2], [0.08, 0.16], [0.1, 0]];
  m.trim(f, [[AXIS + 1.55, 1.2], [AXIS + 1.55, 6.5], [AXIS - 1.55, 6.5], [AXIS - 1.55, 1.2]], label, STONE);
  m.fine(() => { for (const e of [-1, 1]) for (const [u, y, s] of [[1.2, 5.75, 0.42], [0.85, 6.0, 0.32], [1.28, 5.25, 0.3]]) leaf(m, tr(f, AXIS + e * u, y, 0.02), s, s * 1.3, 0.16, STONE); });
  m.fine(() => shield(m, tr(f, AXIS, 11.45, 0.02), 0.46, '#7a7161', '#8b8069', 0));
  // levé ostění zničených oken: svislé pruty s ulomenými konci
  for (const [u, a, b] of [[6.75, 1.3, 6.4], [6.35, 7.8, 10.6], [6.12, 12.9, 16.6], [5.98, 18.7, 22.4]]) {
    m.trim(f, [[u, a], [u, b]], [[-0.16, 0], [-0.13, 0.13], [-0.03, 0.06], [0.05, 0.12], [0.12, 0]], STONE);
    m.fine(() => { for (let i = 0; i < 4; i++) m.box(R.x1 + 0.07, R.z0 - u - 0.04 * Math.sin(i * 5.1), 0.16, 0.2 + 0.05 * Math.sin(i * 3.3), b - 0.1 + i * 0.09, b + 0.02 + i * 0.09, STONE, i * 0.35); });
  }
  m.trim(f, [[6.78, 6.5], [6.4, 6.5]], label, STONE);
}

/** odstupňovaný pilíř se slepými panely, v patrech římsičky, nahoře fiála */
function pier(m: Mason, f: THREE.Matrix4, u: number): void {
  const stages: [number, number, number, number][] = [[-m.under, 7.15, 0.86, 0.4], [7.15, 12.3, 0.72, 0.32], [12.3, 18.1, 0.6, 0.25]];
  for (const [y0, y1, w, d] of stages) {
    const g = tr(f, u, 0), b = Math.max(y0, 0.9) + 0.35, hole = shift(gothicArch(w * 0.52, y1 - b - 0.95, 0.95, 4), 0, b);
    m.plate(g, slab(w, y0, y1), [hole], 0, d, BLOCK); m.panel(g, hole, d - 0.09, STONE);
    m.trim(g, [[w / 2, y1], [-w / 2, y1]], [[-0.16, d - 0.02], [-0.1, d + 0.06], [0, d + 0.12], [0.05, d + 0.12], [0.2, d - 0.12]], STONE);
  }
  const p = V(u, 0, 0.17).applyMatrix4(f);
  m.pinnacle(p.x, p.z, 18.2, 0.42, 4.3, STONE, 0.55, 0, 5);
}

/** hmota za průčelím: hladká omítka se třemi okny k severu, pultová střecha od věže k severu */
function body(m: Mason): void {
  const y0 = -m.under, xe = R.x1 - 1.4, xw = -0.6, f = at(0, 0, R.zn, Math.PI), n = R.north, s = R.south;
  const holes = R.windows.map(([x, y, w, h]) => {
    const hole = shift(slab(w, 0, h), -x, y);
    m.reveal(f, hole, 0, -0.45, NORTH); m.panel(f, hole, -0.43, GLASS);
    m.fine(() => m.plate(f, hole, [shift(slab(w / 2 - 0.09, 0.07, h - 0.07), -x - w / 4, y), shift(slab(w / 2 - 0.09, 0.07, h - 0.07), -x + w / 4, y)], -0.42, -0.34, SASH));
    return hole;
  });
  m.wall(f, [[-xe, y0], [-xw, y0], [-xw, n], [-xe, n]], holes, NORTH);
  // výstupek u nároží, západní bok k dvornímu křídlu a jih nad kaplí
  const plan: P2[] = [[xw, R.zn], [-1.4, -12.5], [-3.8, -12.6], [-4.6, -9.5], [-5.6, R.z0]];
  for (let i = 0; i + 1 < plan.length; i++) { const [a, b] = [plan[i], plan[i + 1]], hb = i === 3 ? s : n; m.quad(V(a[0], y0, a[1]), V(b[0], y0, b[1]), V(b[0], hb, b[1]), V(a[0], n, a[1]), NORTH); }
  m.quad(V(5.4, 15, R.z0), V(R.x1, 15, R.z0), V(R.x1, s, R.z0), V(5.4, s, R.z0), RED);
  m.quad(V(xe, s, R.z0), V(R.x1, s, R.z0), V(R.x1, R.top, R.z0), V(xe, R.top, R.z0), RED);
  // střecha s plechovým lemem a žlabem
  m.quad(V(-5.6, s, R.z0), V(xe, s, R.z0), V(xe, n + 0.02, R.zn - 0.2), V(-5.6, n + 0.02, R.zn - 0.2), SLATE);
  m.tri(V(-4.4, n + 0.01, R.zn), V(xw, n + 0.01, R.zn), V(-1.4, n + 0.01, -12.6), SLATE); m.tri(V(-4.4, n + 0.01, R.zn), V(-1.4, n + 0.01, -12.6), V(-3.8, n + 0.01, -12.7), SLATE);
  m.trim(f, [[-xw, n], [-xe, n]], [[-0.14, 0], [-0.1, 0.14], [0, 0.2], [0.04, 0.2], [0.05, 0]], { ...IRON, color: '#5b5d5c' });
  // drsné zdivo po odsekaných římsách zbořených pater, kapsa po trámu a svislý otisk příčné zdi
  for (const [y, a, b, h] of [[18.0, 6.9, 3.2, 0.24], [12.1, 7.1, 1.6, 0.34]]) m.plate(f, [[-a, y + 0.16], [-(a + b) / 2, y + 0.05], [-b, y - 0.06], [-b, y - 0.06 + h * 0.8], [-(a + b) / 2, y + h + 0.02], [-a, y + h + 0.16]], [], 0, 0.03, SCAR);
  m.panel(f, shift(slab(0.3, 0, 0.3), -6.75, 19.75), 0.012, CRACK);
  m.fine(() => {
    // vyspravená omítka v pásu, kde navazovala zbořená příčka, vlasové trhliny a šev mezi pracovními záběry
    m.plate(f, [[-2.35, 1.1], [-1.72, 1.2], [-1.78, 6.2], [-1.7, 11.7], [-2.3, 11.65], [-2.42, 7]], [], 0, 0.012, { ...NORTH, color: '#c6beab', soot: 0.2 });
    const line = (pts: P2[], w: number) => { for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l * w, ny = (b[0] - a[0]) / l * w; m.panel(f, [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]], 0.014, CRACK); } };
    line([[-3.7, 7.5], [-3.25, 6.3], [-3.3, 5.1], [-2.75, 3.6], [-2.8, 2.2]], 0.008); line([[-5.0, 13.1], [-5.5, 12.75], [-5.7, 12.45]], 0.008); line([[-4.9, 15.2], [-5.3, 16.4], [-5.25, 17.7]], 0.007);
    line([[-xe, 9.35], [-4.4, 9.31], [-xw, 9.36]], 0.006); line([[-xe, 15.6], [-xw, 15.64]], 0.006);
    // svod dešťové vody na výstupku
    m.rod(V(-1.75, y0, -12.62), V(-1.75, n - 0.25, -12.62), 0.055, IRON, 8); m.rod(V(-1.75, n - 0.25, -12.62), V(-1.75, n + 0.05, -12.45), 0.055, IRON, 8);
    for (let y = 2.5; y < n - 1; y += 3) m.box(-1.75, -12.6, 0.16, 0.1, y, y + 0.05, IRON);
  });
}
