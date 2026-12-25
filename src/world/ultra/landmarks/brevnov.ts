// Bazilika sv. Markéty v Břevnově v Ultra (Kryštof a Kilián Ignác Dientzenhoferovi, 1708–1735): iónský řád na tmavých patkách,
// vlnovkové štíty s prejzovou korunou, pískovcový portál s kartuší, prohnutá pole mezi sloupy, půlkruhový závěr a cibulová věž.
// Obrys, výšky a střechu sdílí s běžným modelem (brevnovMargaret.ts), členění je z fotografií. Sochy a kartuš jsou obecné, ne kopie děl.
import * as THREE from 'three';
import { BREVNOV, BREVNOV_BODY, BREVNOV_HEIGHTS as H, brevnovRoof, crown } from '../../brevnovMargaret';
import { clockFace, DARK_FACE } from './clock';
import { COPPER, GLASS, GOLD, IRON } from './gothic';
import { extrude } from './josefov';
import { KIND, LAYER, at, ellipse, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { box, figure, lid, opening, ribbon, span, type M4 } from './mikulasParts';
import { leaf, turned, volute } from './ornament';
import { V, block, tr } from './palace';
import { pipe, tiled } from './staronova';
import type { Statues } from './statues';

const WALL: Stone = { color: '#e8e1cf', layer: LAYER.stucco, rough: 0.94, soot: 0.1 }, TRIM: Stone = { color: '#dfd6c1', rough: 0.9, soot: 0.18 };
const SAND: Stone = { color: '#a08863', rough: 0.92, soot: 0.3 }, BASE: Stone = { color: '#a58f6c', kind: KIND.ashlar, rough: 0.92, soot: 0.36 }, LEDGE: Stone = { color: '#75685a', rough: 0.9, soot: 0.34 }, CREST: Stone = { color: '#7d674c', rough: 0.9, soot: 0.44 };
const TILES: Stone = { color: '#9d4f38', layer: LAYER.tile, rough: 0.86, soot: 0.12 }, DOOR: Stone = { color: '#6a2320', layer: LAYER.wood, rough: 0.6, soot: 0.12 }, LOUVRE: Stone = { color: '#34302c', kind: KIND.louvre, rough: 0.85 }, FIGURE: Stone = { color: '#4d463d', rough: 0.88, soot: 0.5 };
const GREEN: Stone = { ...COPPER, color: '#4f7566' }, SEAM: Stone = { ...COPPER, color: '#3f6154' }, GILT: Stone = { ...GOLD, color: '#d3a64c', rough: 0.4, metal: 0.6 };
const { axis, face, tower: [tx, tz, tw, td] } = BREVNOV, FOOT = -3, SPRING = 18.75;

const near = (p: P2, q: P2): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01;
/** Catmullova–Romova křivka body `p`, krajní body drží směr sousedů */
function smooth(p: P2[], n: number): P2[] {
  const out: P2[] = [], g = (i: number) => p[Math.max(0, Math.min(p.length - 1, i))];
  for (let i = 0; i < p.length - 1; i++) for (let k = 0; k < n; k++) {
    const t = k / n, [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
    out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)) as P2);
  }
  return [...out, p[p.length - 1]];
}
/** obrys zvenku zleva doprava, nároží průčelí plynulá */
function outline(): P2[] {
  const raw: P2[] = [...BREVNOV_BODY].reverse(), at = (x: number, z: number) => raw.findIndex((p) => near(p, [x, z]));
  const a = at(-27.6, -16.75), b = at(face, -13.9), c = at(face, 2.8), d = at(-28.6, 5.3);
  return [...raw.slice(0, a), ...smooth(raw.slice(a, b + 1), 4), ...smooth(raw.slice(c, d + 1), 4), ...raw.slice(d + 1)];
}
const RING = outline();
/** strana obrysu mezi dvěma body rohu: rámec se středem v x = 0 */
function side(a: P2, b: P2): { f: M4; len: number } { const { m, len } = span(a, b); return { f: tr(m, len / 2, 0), len }; }
const F = at(face, 0, axis, -Math.PI / 2);
const BAYS = BREVNOV.recess.map((c) => at(c, 0, c < 0 ? 3.25 : 3.025, 0));

/** iónský pilastr velkého řádu na tmavé trojdílné patce; `z` líc za stěnou u oblých nároží */
function pilaster(m: Mason, f: M4, w = 1.15, z = 0): void {
  const a = w / 2, d = 0.24, g = tr(f, 0, 0, z), y = 5.5;
  for (const [o, y0, y1] of [[0.2, 0, 0.2], [0.24, 0.2, 0.34], [0.1, 0.34, 0.46], [0.15, 0.46, 0.58]]) block(m, g, -a - o, a + o, y + y0, y + y1, 0, d + o, LEDGE);
  block(m, g, -a - 0.04, a + 0.04, y + 0.58, y + 0.68, 0, d + 0.04, WALL); block(m, g, -a, a, y + 0.68, 17.75, 0, d, WALL);
  capital(m, tr(g, 0, 17.6, d), a);
  // kladí nad pilastrem vystupuje
  for (const [o, y0, y1] of [[0.05, SPRING, 19.0], [0.1, 19.0, 19.3], [0.17, 19.3, 19.45], [0.04, 19.45, 20.45]]) block(m, g, -a - o, a + o, y0, y1, 0, d + o, y0 > 19.4 ? WALL : TRIM);
}
/** iónská hlavice: krček, vejcovec, nárožní voluty a prohnutý abakus; počátek v líci dříku */
function capital(m: Mason, g: M4, a: number): void {
  block(m, g, -a - 0.05, a + 0.05, 0, 0.09, -0.24, 0.05, TRIM); block(m, g, -a - 0.05, a + 0.05, 0.42, 0.78, -0.24, 0.12, TRIM); block(m, g, -a - 0.24, a + 0.24, 0.98, 1.15, -0.24, 0.26, TRIM); block(m, g, -a - 0.14, a + 0.14, 0.78, 0.98, -0.24, 0.16, TRIM);
  m.far(() => { for (const e of [-1, 1]) block(m, g, e * (a + 0.08) - 0.24, e * (a + 0.08) + 0.24, 0.3, 0.86, -0.1, 0.2, TRIM); });
  m.fine(() => {
    for (const e of [-1, 1]) volute(m, tr(g, e * (a + 0.06), 0.58, 0.02), 0.31, 0.2, TRIM, 1.8, -e);
    for (let i = -2; i <= 2; i++) m.ball(...V(i * a * 0.3, 0.6, 0.12).applyMatrix4(g).toArray(), a * 0.13, TRIM, 7, 1.3);
    m.ball(...V(0, 1.05, 0.26).applyMatrix4(g).toArray(), 0.12, TRIM, 8);
  });
}
/** volný sloup s iónskou hlavicí u ústupku jižní stěny */
function column(m: Mason, x: number, z: number): void {
  m.box(x, z, 2.1, 2, FOOT, 5, WALL); m.box(x, z, 2.35, 2.25, FOOT, 1.4, BASE); m.box(x, z, 2.4, 2.3, 4.95, 5.5, LEDGE);
  turned(m, x, z, 5.5, [[1.12, 0], [1.16, 0.1], [1.12, 0.24], [0.98, 0.3], [0.95, 0.4], [1.02, 0.46], [1.0, 0.58], [0.88, 0.64]], LEDGE, 28);
  m.loft(x, z, [[0.86, 6.1], [0.85, 9], [0.8, 13], [0.73, 17.55]], 28, WALL, 0, true); turned(m, x, z, 17.55, [[0.75, 0], [0.8, 0.05], [0.75, 0.12], [0.75, 0.45], [0.92, 0.72], [0.92, 0.95]], TRIM, 28); m.box(x, z, 2, 1.9, 18.55, SPRING, TRIM);
  m.fine(() => { for (let i = 0; i < 4; i++) for (const e of [-1, 1]) volute(m, at(x, 18.15, z, i * Math.PI / 2 + Math.PI / 4).multiply(at(0, 0, 0.98)).multiply(new THREE.Matrix4().makeRotationY(e * 0.72)).multiply(at(e * 0.1, 0, 0)), 0.3, 0.16, TRIM, 1.8, e); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; m.ball(x + 0.9 * Math.sin(a), 18.2, z + 0.9 * Math.cos(a), 0.1, TRIM, 6, 1.3); } });
  // odskok kladí nad sloupem
  for (const [o, y0, y1] of [[0, SPRING, 19.0], [0.06, 19.0, 19.3], [0.13, 19.3, 19.45], [0, 19.45, 20.45]]) m.box(x, z, 1.75 + 2 * o, 1.7 + 2 * o, y0, y1, y0 > 19.4 ? WALL : TRIM);
}

/** otvory stran obrysu podle středu strany; rámec se středem v x = 0 */
function holes(m: Mason, f: M4, len: number, mid: P2): P2[][] {
  const tall = (x: number, w: number, y: number, top: number): P2[] => shift(opening(m, tr(f, x, 0), { w, y, top, s: TRIM, pane: GLASS, muntins: [4, 9], deep: 0.5 }), x, 0);
  const oval = (x: number, y: number, rx: number, ry: number, pane: Stone): P2[] => { const g = tr(f, x, y), o = ellipse(0, 0, rx, ry, 28); m.reveal(g, o, 0, -0.45, WALL, 0.08); m.panel(g, o, -0.42, pane); m.trim(g, o, [[0, 0], [0, 0.07], [0.12, 0.1], [0.2, 0.06], [0.24, 0]], TRIM, true); return shift(o, x, y); };
  if (Math.abs(mid[0] - face) < 0.01 && len > 10) { const u = axis - mid[1]; return [tall(u, 2.6, 9.7, 16.6), shift(box(2.2, 0.3, 5), u, 0)]; }
  if (Math.abs(mid[1] - 6.1) < 0.01 && len > 10) return [-4.2, 4.2].map((e) => { const x = BREVNOV.gable + e - mid[0]; blind(m, tr(f, x, 8)); return tall(x, 2.6, 10.3, 16.8); });
  if (BREVNOV.recess.some((c) => Math.abs(mid[0] - c) < 0.1) && mid[1] < 3.4 && mid[1] > 2.9) return [tall(0, 2.5, 10.1, 16.4), oval(0, 8.2, 0.5, 0.58, LOUVRE), shift(box(2.1, 0.3, 4.75), 0, 0)];
  if (mid[0] > 17 && mid[1] > 3 && len > 10) return [oval(18.1 - mid[0], 15.8, 0.95, 1.2, GLASS), tall(18.1 - mid[0], 1.9, 8.2, 12.8)];
  if (mid[0] > 26.5 && len > 3) return [oval(0, 15.8, 0.85, 1.1, GLASS), tall(0, 1.75, 8.2, 12.8)];
  return [];
}
/** štukový ovál pod velkým oknem */
function blind(m: Mason, f: M4): void { const o = ellipse(0, 0, 0.85, 1.35, 28); m.panel(f, o, 0.05, WALL); m.trim(f, o, [[0, 0.02], [0, 0.09], [0.09, 0.11], [0.16, 0.02]], TRIM, true); }
/** slepá nika oblého nároží */
function niche(m: Mason, f: M4): void { const o = roundArch(0.95, 2.35, 12), g = tr(f, 0, 10.6, 0.12); m.panel(g, o, 0.01, { ...WALL, color: '#cfc7b3', ao: 0.72 }); m.trim(g, [...o.slice(1), o[0]], [[0, 0], [0, 0.07], [0.09, 0.09], [0.13, 0]], TRIM); block(m, g, -0.62, 0.62, -0.16, 0, 0, 0.16, TRIM); m.trim(f, box(1.25, 6.7, 9.9), [[-0.06, 0.12], [0, 0.17], [0.07, 0.12]], TRIM, true); }

function body(m: Mason): void {
  const n = RING.length;
  for (let i = 0; i < n; i++) {
    const a = RING[i], b = RING[(i + 1) % n], { f, len } = side(a, b), mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    m.wall(f, [[-len / 2, FOOT], [len / 2, FOOT], [len / 2, H.eaves], [-len / 2, H.eaves]], holes(m, f, len, mid), WALL);
  }
  // sokl a tmavý pás vynechají portály
  const gaps: [P2, P2][] = [[[face, axis - 2.1], [face, axis + 2.1]], ...BAYS.map((_, i): [P2, P2] => { const c = BREVNOV.recess[i], z = i ? 3.025 : 3.25; return [[c - 1.45, z], [c + 1.45, z]]; })];
  for (const path of runs(gaps)) {
    ribbon(m, path, 0, [[0.2, FOOT], [0.2, 1.3], [0.16, 1.4], [0.04, 1.52], [0, 1.52]], BASE);
    ribbon(m, path, 4.95, [[0, 0], [0.05, 0.03], [0.07, 0.12], [0.2, 0.2], [0.22, 0.42], [0.14, 0.5], [0, 0.56]], LEDGE);
  }
  // kladí a hlavní římsa s prejzovým okrajem
  ribbon(m, RING, SPRING, [[0.02, 0], [0.09, 0.02], [0.09, 0.24], [0.14, 0.27], [0.14, 0.52], [0.24, 0.6], [0.26, 0.7], [0, 0.72]], TRIM, true);
  ribbon(m, RING, 20.4, [[0, 0], [0.1, 0.04], [0.13, 0.22], [0.28, 0.32], [0.33, 0.5], [0.44, 0.56], [0.46, 0.72], [0.68, 0.78], [0.7, 0.98], [0.77, 1.02], [0.82, 1.2], [0.86, 1.36], [0, 1.4]], TRIM, true);
  // pilastry
  const south = (x: number, w = 1.25): void => pilaster(m, at(x, 0, 6.1), w);
  for (const u of [-7.2, -5, -2.75, 2.75, 5, 7.2]) pilaster(m, tr(F, u, 0));
  for (const x of [-16.6, -14.9, -10.35, -7.75, -3.2, -1.5]) south(x);
  for (const x of [12.9, 15.7, 20.6, 23.2]) pilaster(m, at(x, 0, 3.6 - (x - 11.8) * 0.0246), 1.1);
  for (const [p, q, w] of [[[25.1, 2.45], [0.61, 0.79], 1.1], [[28.5, -2.85], [0.94, 0.33], 1.1], [[28.55, -8.8], [0.96, -0.28], 1.1], [[26.65, -14.2], [0.6, -0.8], 1.1]] as [P2, P2, number][]) pilaster(m, at(p[0], 0, p[1], Math.atan2(q[0], q[1])), w);
  for (const x of [-21, -13, -5]) pilaster(m, at(x, 0, -17.38, Math.PI), 1.25);
  // oblá nároží průčelí: pilastr na každém konci, mezi nimi nika a zapuštěná pole
  for (const [p, q] of [[[-30.75, 3.6], [-0.86, 0.51]], [[-27.6, 5.62], [-0.23, 0.97]], [[-30.95, -14.4], [-0.93, -0.37]], [[-28.7, -16.35], [-0.38, -0.92]]] as [P2, P2][]) pilaster(m, at(p[0], 0, p[1], Math.atan2(q[0], q[1])), 1.05, -0.03);
  niche(m, at(-29.45, 0, 4.82, Math.atan2(-0.53, 0.85))); niche(m, at(-30.2, 0, -15.5, Math.atan2(-0.71, -0.71)));
  for (const c of BREVNOV.recess) for (const e of [-1, 1]) column(m, c + e * 2.95, 5.05);
  for (const [x, z] of [[-26.95, 6.35], [-18.1, 6.0], [0.3, 6.0], [11.4, 4.25], [24.35, 3.75], [0.85, -15.6]]) pipe(m, x, z, 0.1, 20.6);
  // střecha s hřebenáči
  // příčná střecha za štítem nemá okap
  for (const q of brevnovRoof(0)) tiled(m, q, TILES, [0, 1], q[0][1] < H.eaves + 0.1);
  m.rod(V(-28.4, H.ridge, axis), V(20.8, H.ridge, axis), 0.15, TILES, 8);
  sun(m, 20.8);
}
/** úseky obrysu mezi mezerami portálů */
function runs(gaps: [P2, P2][]): P2[][] {
  const n = RING.length, on = (p: P2, a: P2, b: P2): number => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l; return t > 0 && t < 1 && Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / Math.sqrt(l) < 0.12 ? t : -1; };
  const cuts = gaps.map(([p, q]) => { const i = RING.findIndex((a, k) => on(p, a, RING[(k + 1) % n]) > 0 && on(q, a, RING[(k + 1) % n]) > 0); if (i < 0) throw new Error('portál mimo obrys'); return { i, p, q }; }).sort((a, b) => a.i - b.i);
  return cuts.map((c, k) => { const d = cuts[(k + 1) % cuts.length], path: P2[] = [c.q]; for (let i = c.i + 1; ; i++) { path.push(RING[i % n]); if (i % n === d.i) break; } return [...path, d.p]; });
}
/** paprsčité slunce na konci hřebene */
function sun(m: Mason, x: number): void {
  m.rod(V(x, H.ridge - 0.2, axis), V(x, 35, axis), 0.07, IRON, 8);
  for (const e of [-1, 1]) { const f = at(x, 35, axis, e * Math.PI / 2); m.panel(f, ellipse(0, 0, 0.52, 0.52, 24), 0.07, GILT); for (let i = 0; i < 24; i++) { const g = f.clone().multiply(new THREE.Matrix4().makeRotationZ(i * Math.PI / 12)); m.panel(g, [[-0.07, 0.48], [0.07, 0.48], [0, i % 2 ? 1.25 : 1.65]], 0.04, GILT); } }
}

/** tělo štítu a stupňovitá koruna krytá taškami; rámec v líci stěny, `foot` 0 = vikýř */
function gable(m: Mason, f: M4, w: number, foot: number, y0: number, y1: number, depth: number, hole: P2[]): void {
  const n = 28, arc = crown(w, y1, n), under = arc.map(([u, y]): P2 => [u, y - 0.95]), b = w - 0.65, top = under[0][1] + 0.05;
  const wing: P2[] = foot ? [[b, top], ...new THREE.SplineCurve([[b, top - 0.4], [b + 0.12, top - 2.2], [b + 0.62, y0 + 4], [b + 1.5, y0 + 2.6], [foot - 0.7, y0 + 1.9], [foot, y0 + 1.8]].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(16).map((p): P2 => [p.x, p.y]), [foot, y0]] : [[b, top], [b, y0]];
  extrude(m, f, [...wing.map(([u, y]): P2 => [-u, y]).reverse(), ...under.slice(1, -1).map(([u, y]): P2 => [u, y + 0.04]), ...wing].reverse(), [hole], -depth, 0, WALL);
  // koruna z pěti odstupňovaných říms
  const steps: [number, number, number][] = [[-0.95, -0.78, 0.12], [-0.78, -0.6, 0.26], [-0.6, -0.42, 0.34], [-0.42, -0.2, 0.62], [-0.2, 0, 0.78]];
  for (const [p, q, z] of steps) extrude(m, f, [...arc.map(([u, y]): P2 => [u * (1 + 0.012 * z), y + q]).reverse(), ...arc.map(([u, y]): P2 => [u * (1 + 0.012 * z), y + p])], [], -depth - 0.15, z, TRIM);
  // prejzy koruny
  extrude(m, f, [...arc.map(([u, y]): P2 => [u * 1.03, y + 0.1]).reverse(), ...arc.map(([u, y]): P2 => [u * 1.03, y])], [], -depth - 0.3, 0.92, TILES);
  m.fine(() => { let run = 0; for (let i = 0; i < n; i++) { const [ax, ay] = arc[i], [bx, by] = arc[i + 1], l = Math.hypot(bx - ax, by - ay); for (; run < l; run += 0.24) { const t = run / l, x = (ax + (bx - ax) * t) * 1.03, y = ay + (by - ay) * t + 0.13; m.rod(V(x, y, 0.98).applyMatrix4(f), V(x, y, -depth - 0.34).applyMatrix4(f), 0.075, TILES, 6); } run -= l; } });
  // krycí lišta vydutých boků
  if (foot) for (const e of [-1, 1]) { const p = wing.slice(1, -1).map(([u, y]): P2 => [e * u, y]); m.trim(f, e > 0 ? [...p].reverse() : p, [[-0.18, 0], [-0.14, 0.12], [0.02, 0.16], [0.06, 0.16], [0.06, -depth]], TRIM); }
}
/** štít se sochami, vnitřním rámem a oválným otvorem nebo hodinami */
function pediment(m: Mason, st: Statues, f: M4, w: number, y1: number, depth: number, clock: boolean, saints: [string, string]): void {
  const o = clock ? ellipse(0, 27.9, 1.45, 1.45, 32) : ellipse(0, 27.9, 1.2, 1.5, 32); gable(m, f, w, 7.9, H.eaves, y1, depth, o);
  if (!clock) { m.panel(f, o, -0.35, LOUVRE); m.trim(f, o, [[0, 0], [0, 0.07], [0.14, 0.12], [0.26, 0.08], [0.3, 0]], TRIM, true); }
  else { m.panel(f, o, -0.2, LOUVRE); clockFace(m, tr(f, 0, 27.9, 0.02), 1.4, 'jih', DARK_FACE, GILT, TRIM); }
  // zapuštěný rám s oslím hřbetem
  const half: P2[] = [[0, y1 - 1.75], [1.1, y1 - 2.35], [2.6, y1 - 2.75], [3.9, y1 - 2.85], [4.0, y1 - 4.2], [4.35, 26.1], [5.1, 24.5], [6.2, 23.4]];
  for (const e of [-1, 1]) { const p = half.map(([u, y]): P2 => [e * u, y]); m.trim(f, e > 0 ? [...p].reverse() : p, [[-0.07, 0], [-0.04, 0.05], [0.04, 0.05], [0.07, 0]], TRIM); }
  for (const e of [-1, 1]) {
    const g = tr(f, e * 7.3, 0, -0.45); block(m, g, -0.62, 0.62, H.eaves, H.eaves + 2.55, -0.55, 0.55, WALL); block(m, g, -0.78, 0.78, H.eaves + 2.55, H.eaves + 2.78, -0.7, 0.7, LEDGE); block(m, g, -0.42, 0.42, H.eaves + 2.78, H.eaves + 2.95, -0.4, 0.4, FIGURE);
    figure(m, st, saints[e < 0 ? 0 : 1], tr(g, 0, H.eaves + 2.95), 2.45, FIGURE);
  }
}
/** hlavní portál: přímý překlad s mušlí, pilastry, rozeklaný segmentový štít, kartuš s mitrou, okovaná vrata a stupně */
function portal(m: Mason): void {
  const top = 5; m.panel(F, box(2.2, 0.3, top), -0.42, DOOR); m.reveal(F, box(2.2, 0.3, top), 0.1, -0.42, SAND);
  m.trim(F, [[1.1, 0.3], [1.1, top], [-1.1, top], [-1.1, 0.3]], [[0, 0], [0, 0.2], [0.07, 0.26], [0.2, 0.22], [0.26, 0.3], [0.34, 0.28], [0.36, 0]], SAND);
  leaves(m, F, 1.1, 0.3, top);
  for (const e of [-1, 1]) {
    const g = tr(F, e * 1.78, 0); block(m, g, -0.48, 0.48, FOOT, 0.55, 0, 0.62, SAND); block(m, g, -0.42, 0.42, 0.55, 1.35, 0, 0.52, SAND); block(m, g, -0.5, 0.5, 1.35, 1.52, 0, 0.62, SAND);
    block(m, g, -0.36, 0.36, 1.52, 4.75, 0, 0.4, SAND); block(m, tr(g, e * 0.3, 0), -0.2, 0.2, 1.52, 4.75, 0, 0.28, SAND); for (const [y, o] of [[4.75, 0.04], [4.85, 0]]) block(m, g, -0.36 - o, 0.36 + o, y, y + 0.1, 0, 0.4 + o, SAND);
    for (const [y0, y1, o] of [[4.95, 5.12, 0.05], [5.12, 5.3, 0.1], [5.3, 5.36, 0.16], [5.36, 5.72, 0.03], [5.72, 5.85, 0.14], [5.85, 6, 0.26]]) block(m, g, -0.4 - o, 0.4 + o, y0, y1, 0, 0.46 + o, SAND);
    m.fine(() => { for (let i = 0; i < 3; i++) m.ball(...V((i - 1) * 0.22, 4.68, 0.42).applyMatrix4(g).toArray(), 0.05, SAND, 6); leaf(m, tr(g, 0, 5.38, 0.47), 0.4, 0.32, 0.08, SAND); });
    // ramena štítu končí volutou u kartuše
    const arm = Array.from({ length: 13 }, (_, i): P2 => { const u = 2.5 - 1.75 * i / 12; return [e * u, 6 + 1.5 * Math.sqrt(Math.max(0, 1 - (u / 2.62) ** 2))]; }), P: Profile = [[-0.36, 0.05], [-0.34, 0.2], [-0.2, 0.26], [-0.17, 0.42], [-0.04, 0.55], [0, 0.72], [0.06, 0.72], [0.1, 0]];
    m.trim(F, e > 0 ? arm : [...arm].reverse(), P, SAND); for (const [i, s] of [[0, 1], [12, -1]] as const) { const [u, y] = arm[i], c = P.map(([o, z]) => V(u, y + o, z).applyMatrix4(F)); for (let k = 1; k < c.length - 1; k++) if (e * s > 0) m.tri(c[0], c[k + 1], c[k], SAND); else m.tri(c[0], c[k], c[k + 1], SAND); }
  }
  // střed překladu se vzdouvá do lasturového pole
  extrude(m, F, [[-1.35, 5], [1.35, 5], [1.35, 5.62], ...Array.from({ length: 13 }, (_, i): P2 => { const a = i / 12 * Math.PI; return [0.85 * Math.cos(a), 5.62 + 0.42 * Math.sin(a)]; }), [-1.35, 5.62]], [], 0, 0.22, SAND);
  m.fine(() => { for (let i = 0; i < 9; i++) { const a = (i - 4) * 0.3; m.rod(V(0, 5.32, 0.24).applyMatrix4(F), V(0.62 * Math.sin(a), 5.32 + 0.5 * Math.cos(a), 0.27).applyMatrix4(F), 0.03, SAND, 5, 0.075); } });
  // dvojitá kartuš s listovím a mitrou, obsah erbů jen naznačený
  extrude(m, F, [[-1.0, 6], [1.0, 6], [1.12, 6.7], [0.82, 7.45], [-0.82, 7.45], [-1.12, 6.7]], [], 0, 0.22, CREST);
  for (const e of [-1, 1]) { m.mesh(new THREE.SphereGeometry(1, 14, 9), tr(F, e * 0.4, 6.75, 0.24).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.16)).multiply(new THREE.Matrix4().makeScale(0.36, 0.56, 0.16)), CREST, true); m.trim(tr(F, e * 0.4, 6.75, 0.2).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.16)), ellipse(0, 0, 0.38, 0.58, 22), [[0, 0], [0, 0.12], [0.07, 0.14], [0.1, 0]], CREST, true); }
  m.fine(() => {
    for (const e of [-1, 1]) { volute(m, tr(F, e * 0.86, 7.3, 0.15), 0.26, 0.2, CREST, 1.7, e); volute(m, tr(F, e * 0.98, 6.25, 0.15), 0.24, 0.2, CREST, 1.7, -e); for (let i = 0; i < 4; i++) leaf(m, tr(F, e * (0.95 + 0.05 * i), 6.2 + i * 0.33, 0.14).multiply(new THREE.Matrix4().makeRotationZ(-e * (1.1 - i * 0.18))), 0.36, 0.5, 0.16, CREST); }
    leaf(m, tr(F, 0, 6.02, 0.3), 0.5, 0.5, 0.14, CREST);
  });
  extrude(m, F, [[-0.3, 7.4], [0.3, 7.4], [0.34, 7.75], [0.16, 8.1], [0, 8.35], [-0.16, 8.1], [-0.34, 7.75]], [], 0.05, 0.32, CREST); block(m, F, -0.34, 0.34, 7.4, 7.5, 0.02, 0.36, CREST); block(m, F, -0.04, 0.04, 7.5, 8.2, 0.3, 0.35, CREST);
  for (let i = 0; i < 3; i++) block(m, F, -2.5 + i * 0.2, 2.5 - i * 0.2, i ? -0.2 + i * 0.1 : FOOT, 0.08 + i * 0.1, 0, 1.55 - i * 0.38, SAND);
}
/** dvoukřídlá vrata s kosočtvercovým okováním */
function leaves(m: Mason, f: M4, a: number, y0: number, y1: number): void {
  const z = -0.42, mid = y0 + (y1 - y0) * 0.68;
  for (const [x0, x1] of [[-0.05, 0.05], [-a, -a + 0.07], [a - 0.07, a]]) block(m, f, x0, x1, y0, y1, z, z + 0.05, IRON); for (const y of [y0, mid, y1 - 0.08]) block(m, f, -a, a, y, y + 0.08, z, z + 0.05, IRON);
  m.fine(() => {
    const w = a - 0.12, step = w / 2;
    for (const e of [-1, 1]) for (const [b, t] of [[y0 + 0.08, mid], [mid + 0.08, y1 - 0.08]]) for (const s of [-1, 1]) for (let c = -w; c < t - b; c += step) {
      // y = c + x (s = 1) nebo y = c + w − x v poli šířky w
      const p = Math.max(0, -c), q = Math.min(w, t - b - c); if (q - p < 0.08) continue; const X = (u: number) => e > 0 ? 0.06 + (s > 0 ? u : w - u) : -0.06 - (s > 0 ? u : w - u);
      m.rod(V(X(p), b + c + p, z + 0.015).applyMatrix4(f), V(X(q), b + c + q, z + 0.015).applyMatrix4(f), 0.02, IRON, 4);
    }
    for (const e of [-1, 1]) m.ball(...V(e * 0.14, y0 + 1.25, z + 0.07).applyMatrix4(f).toArray(), 0.04, GILT, 8);
  });
}
/** ústupek jižní stěny: vedlejší portál s prohnutou římsou, vikýř se žaluzií a stříška k hřebeni */
function bay(m: Mason, f: M4, c: number): void {
  const top = 4.75, a = 1.05; m.panel(f, box(2 * a, 0.3, top), -0.42, DOOR); m.reveal(f, box(2 * a, 0.3, top), 0.1, -0.42, SAND); leaves(m, f, a, 0.3, top);
  m.trim(f, [[a, 0.3], [a, top], [-a, top], [-a, 0.3]], [[0, 0], [0, 0.16], [0.08, 0.22], [0.24, 0.2], [0.3, 0.26], [0.4, 0.2], [0.42, 0]], SAND);
  for (const e of [-1, 1]) block(m, tr(f, e * (a + 0.2), 0), -0.26, 0.26, FOOT, 1.1, 0, 0.3, SAND);
  const curve = Array.from({ length: 25 }, (_, i): P2 => { const u = 1.8 * (1 - i / 12), t = Math.min(1, Math.abs(u) / 1.45); return [u, 5.62 + 0.72 * (0.5 + 0.5 * Math.cos(Math.PI * t))]; });
  m.panel(f, [[-1.5, top + 0.35], [1.5, top + 0.35], ...curve.slice(2, -2)], 0.16, LEDGE); m.trim(f, curve, [[-0.18, 0.16], [-0.12, 0.28], [-0.02, 0.34], [0, 0.56], [0.1, 0.66], [0.16, 0.66], [0.2, 0]], LEDGE); block(m, f, -1.62, 1.62, top + 0.34, top + 0.48, 0, 0.36, SAND);
  for (let i = 0; i < 3; i++) block(m, f, -1.95 + i * 0.18, 1.95 - i * 0.18, i ? -0.2 + i * 0.1 : FOOT, 0.08 + i * 0.1, 0, 1.4 - i * 0.36, SAND);
  // vikýř
  const g = at(c, 0, 4.6), o = ellipse(0, 25.2, 0.9, 1, 26), y = H.dormer - 0.35; gable(m, g, 4, 0, H.eaves, H.dormer, 0.7, o); m.panel(g, o, -0.32, LOUVRE); m.trim(g, o, [[0, 0], [0, 0.07], [0.14, 0.11], [0.24, 0.07], [0.27, 0]], TRIM, true); block(m, g, -4.05, 4.05, H.eaves, H.eaves + 0.5, -0.3, 0.16, TRIM);
  for (const e of [-1, 1]) {
    const w = at(c + e * 3.32, 0, 1.9, e * Math.PI / 2); m.wall(w, [[-2.3, H.eaves], [2.3, H.eaves], [2.3, y - 1.75], [-2.3, y - 1.75]], [], WALL);
    // římsový díl vedle štítu
    const p = tr(g, e * 3.95, 0, -0.35); block(m, p, -0.42, 0.42, H.eaves, H.eaves + 2, -0.4, 0.4, WALL); block(m, p, -0.55, 0.55, H.eaves + 2, H.eaves + 2.2, -0.52, 0.52, LEDGE);
    const A: [number, number, number] = [c, y + 0.15, 4], B: [number, number, number] = [c + e * 3.7, y - 1.65, 4], C: [number, number, number] = [c + e * 3.3, y - 1.35, 0], D: [number, number, number] = [c, H.ridge - 2.7, -2.7];
    tiled(m, e > 0 ? [A, B, C, D] : [A, D, C, B], TILES, e > 0 ? [1, 2] : [2, 3], false);
  }
}

function bellTower(m: Mason): void {
  const plan: P2[] = [[tx - tw / 2, tz + td / 2], [tx + tw / 2, tz + td / 2], [tx + tw / 2, tz - td / 2], [tx - tw / 2, tz - td / 2]];
  for (let i = 0; i < 4; i++) {
    const { f, len } = side(plan[i], plan[(i + 1) % 4]), a = len / 2, eye = ellipse(0, 22.4, 0.62, 0.62, 22), low = ellipse(0, 16.5, 0.62, 0.62, 22);
    m.wall(f, [[-a, FOOT], [a, FOOT], [a, H.shaft], [-a, H.shaft]], [opening(m, f, { w: 1.75, y: 25.7, top: 29.4, s: TRIM, pane: LOUVRE, deep: 0.45 }), eye, low], WALL);
    for (const o of [eye, low]) { m.reveal(f, o, 0, -0.35, WALL); m.panel(f, o, -0.33, GLASS); m.trim(f, o, [[0, 0], [0, 0.06], [0.12, 0.09], [0.18, 0]], TRIM, true); }
    for (const e of [-1, 1]) { const g = tr(f, e * (a - 0.72), 0); block(m, g, -0.58, 0.58, 24.75, 31.7, 0, 0.14, WALL); block(m, g, -0.68, 0.68, 24.75, 25.1, 0, 0.22, TRIM); block(m, g, -0.66, 0.66, 31.2, 31.35, 0, 0.2, TRIM); block(m, g, -0.72, 0.72, 31.7, 31.95, 0, 0.26, TRIM); block(m, g, -0.58, 0.58, 1.6, 23.8, 0, 0.12, WALL); }
    clockFace(m, tr(f, 0, 31, 0.1), 0.98, String(i), DARK_FACE, GILT, GILT);
  }
  ribbon(m, plan, 0, [[0.18, FOOT], [0.18, 1.4], [0, 1.55]], BASE, true); for (const y of [12.4, 23.95]) ribbon(m, plan, y, [[0, 0], [0.08, 0.04], [0.12, 0.25], [0.3, 0.4], [0.36, 0.6], [0, 0.75]], TRIM, true);
  // římsa se nad ciferníkem vzdouvá
  const C: Profile = [[0, 0], [0.1, 0.03], [0.12, 0.2], [0.3, 0.3], [0.34, 0.45], [0.58, 0.55], [0.64, 0.78], [0.68, 0.9]];
  for (let i = 0; i < 4; i++) {
    const a = plan[i], b = plan[(i + 1) % 4], n = 24, l = Math.hypot(b[0] - a[0], b[1] - a[1]), path = Array.from({ length: n + 1 }, (_, k): P2 => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    const rise = path.map((_, k) => { const u = Math.abs(k / n - 0.5) * l; return H.shaft - 0.9 + (u < 1.7 ? 0.55 * (0.5 + 0.5 * Math.cos(Math.PI * u / 1.7)) : 0); });
    // nároží na pokos: krajní body se protáhnou o vyložení až v profilu souvislé římsy
    ribbon(m, path.slice(4, -4), rise.slice(4, -4), [...C, [0, 1]], TRIM); ribbon(m, path.slice(4, -4), rise.slice(4, -4).map((y) => y + 0.01), lid(0.9, 0.68, 0.9), GREEN); m.panel(side(a, b).f, [[-1.7, H.shaft - 0.95], [1.7, H.shaft - 0.95], ...path.slice(1, -1).map((_, k): P2 => [l / 2 - (k + 1) / n * l, rise[n - k - 1] + 0.5]).filter(([u]) => Math.abs(u) < 1.7)], 0.02, WALL);
  }
  ribbon(m, plan, H.shaft - 0.9, C, TRIM, true); ribbon(m, plan, H.shaft - 0.9, lid(0.9, 0.68, 0.4), GREEN, true);
  // měděná helmice: přechod do kruhu, žebrovaná cibule, otevřená lucerna, malá cibulka a jehla
  const q = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([e, g]): P2 => [tx + e * (tw / 2 + 0.6), tz + g * (td / 2 + 0.6)]), N = 48, R = 3.7;
  const low = Array.from({ length: N }, (_, i) => { const a = i / N * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), k = Math.min((tw / 2 + 0.6) / Math.max(1e-6, Math.abs(s)), (td / 2 + 0.6) / Math.max(1e-6, Math.abs(c))); return V(tx + s * k, H.shaft + 0.02, tz + c * k); });
  for (let i = 0; i < N; i++) { const p = (k: number, r: number, y: number) => V(tx + Math.sin(k / N * Math.PI * 2) * r, y, tz + Math.cos(k / N * Math.PI * 2) * r), j = (i + 1) % N; m.quad(low[i], low[j], p(i + 1, R, 34.2), p(i, R, 34.2), GREEN); }
  for (const [x, z] of q) m.rod(V(x, H.shaft + 0.05, z), V(tx + (x - tx) * 0.5, 34.2, tz + (z - tz) * 0.52), 0.07, SEAM, 6);
  turned(m, tx, tz, 34.1, [[3.72, 0], [3.95, 0.08], [3.95, 0.28], [3.7, 0.4], [3.7, 0.7]], GREEN, 32);
  const onion = new THREE.SplineCurve([[3.7, 34.8], [4.55, 35.5], [5.1, 36.7], [5.18, 38], [4.7, 39.5], [3.5, 40.9], [2.4, 42.1], [1.95, 43.3]].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(20).map((p): P2 => [p.x, p.y]);
  m.loft(tx, tz, onion, 32, GREEN, 0, true); const rib = (o: P2[], n: number, r: number): void => m.fine(() => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; for (let j = 1; j < o.length; j++) m.rod(V(tx + Math.sin(a) * o[j - 1][0], o[j - 1][1], tz + Math.cos(a) * o[j - 1][0]), V(tx + Math.sin(a) * o[j][0], o[j][1], tz + Math.cos(a) * o[j][0]), r, SEAM, 4); } }); rib(onion, 24, 0.05);
  m.loft(tx, tz, [[1.95, 43.25], [2.3, 43.4], [2.38, 43.6], [2.2, 43.85], [1.0, 43.95]], 8, GREEN);
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * Math.PI / 4, f = at(tx, 0, tz, i * Math.PI / 4).multiply(at(0, 0, 1.46)); m.box(tx + 1.58 * Math.sin(a), tz + 1.58 * Math.cos(a), 0.36, 0.42, 43.9, 46.9, GREEN, a);
    m.plate(f, box(1.1, 46.05, 46.95), [[[-0.38, 46.06], [0.38, 46.06], ...Array.from({ length: 9 }, (_, k): P2 => { const t = k / 8 * Math.PI; return [0.38 * Math.cos(t), 46.2 + 0.38 * Math.sin(t)]; })]], -0.12, 0.08, GREEN, true); m.fine(() => { block(m, f, -0.45, 0.45, 44.55, 44.63, -0.03, 0.03, SEAM); for (const x of [-0.25, 0, 0.25]) block(m, f, x - 0.02, x + 0.02, 43.9, 44.6, -0.02, 0.02, SEAM); });
  }
  m.loft(tx, tz, [[1.5, 46.7], [1.9, 46.95], [2.4, 47.15], [2.44, 47.4], [2.1, 47.65]], 8, GREEN);
  const cap = new THREE.SplineCurve([[2.1, 47.6], [1.6, 48.2], [1.15, 49], [0.92, 49.8], [0.7, 50.9], [0.42, 52.6], [0.2, 54.4], [0.12, 55.7]].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(14).map((p): P2 => [p.x, p.y]); m.loft(tx, tz, cap, 16, GREEN, 0, true); rib(cap, 8, 0.035);
  m.ball(tx, 56.05, tz, 0.42, GILT, 16); m.rod(V(tx, H.tip - 0.2, tz), V(tx, H.cross, tz), 0.05, GILT, 7); for (const [y, r] of [[57.9, 0.55], [58.4, 0.32]]) m.rod(V(tx, y, tz - r), V(tx, y, tz + r), 0.045, GILT, 6);
}

export function brevnov(m: Mason, st: Statues): void {
  body(m);
  pediment(m, st, tr(F, 0, 0, 0.25), 6, H.gable, 2.3, false, ['biskup', 'kniha']); pediment(m, st, at(BREVNOV.gable, 0, 6), 5.6, H.gable - 0.3, 1.7, true, ['josef', 'biskup']);
  portal(m); BAYS.forEach((f, i) => bay(m, f, BREVNOV.recess[i])); bellTower(m);
}
