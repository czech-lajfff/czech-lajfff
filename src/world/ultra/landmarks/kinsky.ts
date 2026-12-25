// Palác Kinských v Ultra: rokokové kartuše nad okny, klenáky s girlandami, oblá bosovaná nároží, portály se sdruženými
// sloupy pod průběžným balkonem, štíty s reliéfem, balustráda se sochami a zděné vikýře. Rozměry sdílí s běžným modelem
// kinskyPlan.ts. Štuky jsou obecné rokajové tvary, erb nad středním oknem je bez kresby; nápisy model nenese.
import * as THREE from 'three';
import { ATTIC, BALCONY, CHIMNEYS, DORMER, DORMERS, FACES, FIGURES, FRONT, HALF, HATCHES, LOWER, PEDIMENT, PORTAL, PORTALS, REAR, UPPER, W, Y, balconyEdge, bend, corner, front, up, type Face, type P3, type XZ } from '../../kinskyPlan';
import { CLEAR as GLASS, IRON, slab } from './gothic';
import { KIND, LAYER, at, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, BALUSTER, leaf, turned, volute } from './ornament';
import { V, block, bud, capital, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#ece3d6', layer: LAYER.stucco, rough: 0.94, soot: 0.06 }, TRIM: Stone = { color: '#dcc8b3', layer: LAYER.stucco, rough: 0.92, soot: 0.12 }, PINK: Stone = { color: '#c17f69', layer: LAYER.stucco, rough: 0.9, soot: 0.1 }, CREAM: Stone = { color: '#e9dcc4', layer: LAYER.stucco, rough: 0.9, soot: 0.08 };
const STONE: Stone = { color: '#7d6b56', rough: 0.9, soot: 0.42 }, FIGURE: Stone = { color: '#5b544b', rough: 0.88, soot: 0.6 }, TILES: Stone = { color: '#ac5638', layer: LAYER.tile, rough: 0.86 }, LEAD: Stone = { color: '#666b6b', rough: 0.55, metal: 0.35 }, WOOD: Stone = { color: '#5f3825', layer: LAYER.wood, rough: 0.6 }, SASH: Stone = { color: '#e6e1d6', kind: KIND.paint, rough: 0.6 }, SHADE: Stone = { color: '#1c1917', kind: KIND.paint };
type M4 = THREE.Matrix4;
const frame = (f: Face): M4 => at(f.at[0], 0, f.at[1], f.yaw);
const oval = (rx: number, ry: number, n: number, y = 0): P2[] => Array.from({ length: n }, (_, i): P2 => { const a = i / n * Math.PI * 2; return [Math.cos(a) * rx, y + Math.sin(a) * ry]; });
const turn = (f: M4, a: number): M4 => f.clone().multiply(new THREE.Matrix4().makeRotationZ(a));

/** svislý pás nad lomenou čarou zleva doprava (líc ven), volitelně vykloněný do čáry `top` */
function band(m: Mason, p: XZ[], y0: number, y1: number, s: Stone, top = p): void { for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], c = top[i], d = top[i - 1]; m.quad(V(a[0], y0, a[1]), V(b[0], y0, b[1]), V(c[0], y1, c[1]), V(d[0], y1, d[1]), s); } }
/** římsa podél lomené čáry: `line(d)` vrací čáru vyloženou o d */
function moulding(m: Mason, line: (d: number) => XZ[], y: number, profile: Profile, s: Stone): void { for (let i = 1; i < profile.length; i++) { const [d0, h0] = profile[i - 1], [d1, h1] = profile[i]; band(m, line(d0), y + h0, y + h1, s, line(d1)); } }

/** okno: ostění, členění, šambrána; vrátí otvor do stěny */
function sash(m: Mason, g: M4, x: number, y: number, w: number, h: number, split: number, grille = false): P2[] {
  const f = tr(g, x, y), o = slab(w, 0, h); m.reveal(f, o, 0, -0.24, TRIM); m.panel(f, o, -0.2, GLASS);
  m.trim(f, o, [[0, 0], [0, 0.07], [0.12, 0.09], [0.17, 0.13], [0.21, 0]], TRIM, true);
  m.fine(() => {
    const bar = (a: number, b: number, p: number, q: number, t = 0.05) => block(m, f, a, b, p, q, -0.2, -0.2 + t, SASH);
    bar(-w / 2, -w / 2 + 0.07, 0, h); bar(w / 2 - 0.07, w / 2, 0, h); bar(-w / 2, w / 2, 0, 0.08); bar(-w / 2, w / 2, h - 0.08, h); bar(-0.05, 0.05, 0, h, 0.08); bar(-w / 2, w / 2, h * split - 0.05, h * split + 0.05, 0.08);
    for (const t of split > 0.55 ? [split / 2] : []) bar(-w / 2, w / 2, h * t - 0.02, h * t + 0.02);
    if (grille) { // mříž s kosočtverci a kroužky
      for (let i = 0; i <= 4; i++) { const a = -w / 2 + i / 4 * w; m.rod(V(a, 0, 0.03).applyMatrix4(f), V(a, h, 0.03).applyMatrix4(f), 0.016, IRON, 4); }
      for (let i = 0; i < 4; i++) for (const e of [-1, 1]) m.rod(V(-e * w / 2, i / 4 * h, 0.03).applyMatrix4(f), V(e * w / 2, (i + 1) / 4 * h, 0.03).applyMatrix4(f), 0.013, IRON, 4);
    }
  });
  return shift(o, x, y);
}
/** vlnovka římsy nad kartuší: stoupá od krajů, uprostřed se láme do hřebínku */
const WAVE: P2[] = [[-1.02, 0.02], [-0.8, 0], [-0.62, 0.12], [-0.42, 0.32], [-0.2, 0.42], [0, 0.45], [0.2, 0.42], [0.42, 0.32], [0.62, 0.12], [0.8, 0], [1.02, 0.02]];
/** rokajová kartuš nad oknem prvního patra: medailon, mušle, postranní rokaje a visící ratolesti */
function cartouche(m: Mason, g: M4, x: number, y: number, seed: number): void {
  const f = tr(g, x, y), c = tr(f, 0, 0.52, 0.07);
  m.trim(f, [...WAVE].reverse().map(([a, b]): P2 => [a, b + 1.16]), [[-0.02, 0], [0, 0.2], [0.05, 0.3], [0.1, 0.34], [0.13, 0]], TRIM);
  { const w = WAVE.map(([a, b]): P2 => [a, b + 1.31]); for (let i = 1; i < w.length; i++) { const P = (q: P2, z: number) => V(q[0], q[1], z).applyMatrix4(f); m.quad(P(w[i - 1], 0.4), P(w[i], 0.4), P(w[i], 0), P(w[i - 1], 0), LEAD); m.quad(P([w[i - 1][0], w[i - 1][1] - 0.05], 0.4), P([w[i][0], w[i][1] - 0.05], 0.4), P(w[i], 0.4), P(w[i - 1], 0.4), LEAD); } }
  m.panel(f, [[-0.62, 0.1], [0.62, 0.1], [0.78, 0.45], [0.7, 1.05], [0.4, 1.4], [0, 1.5], [-0.4, 1.4], [-0.7, 1.05], [-0.78, 0.45]], 0.05, PINK);
  m.panel(c, oval(0.27, 0.33, 14), 0.03, seed % 2 ? CREAM : WALL);
  m.fine(() => {
    m.trim(c, oval(0.27, 0.33, 14), [[0, 0], [0.02, 0.09], [0.08, 0.12], [0.13, 0]], PINK, true);
    if (seed % 2) { bud(m, tr(c, 0, -0.16, 0.03), 0.22, 0.34, 0.1, CREAM); m.ball(...V(0, 0.16, 0.08).applyMatrix4(c).toArray() as [number, number, number], 0.07, CREAM, 8); }
    for (const e of [-1, 1]) {
      volute(m, turn(tr(f, e * 0.52, 0.98, 0.04), e * 0.5), 0.23, 0.14, PINK, 1.3, e); volute(m, turn(tr(f, e * 0.6, 0.42, 0.04), -e * 1.9), 0.21, 0.13, PINK, 1.2, -e); volute(m, turn(tr(f, e * 0.3, 0.12, 0.05), e * 2.4), 0.16, 0.1, PINK, 1.1, e);
      // ratolest podél ostění
      block(m, f, e * 0.9 - 0.02, e * 0.9 + 0.02, -0.8, 0.35, 0, 0.04, PINK);
      for (let i = 0; i < 4; i++) leaf(m, turn(tr(f, e * (0.9 + 0.02 * (i % 2)), 0.06 - i * 0.25, 0.02), Math.PI + e * (i % 2 ? 0.55 : -0.4)), 0.17, 0.36, 0.12, PINK);
      leaf(m, turn(tr(f, e * 0.7, 0.5, 0.03), -e * 1.05), 0.24, 0.5, 0.16, PINK);
    }
    for (let i = -2; i <= 2; i++) bud(m, turn(tr(f, 0, 0.92, 0.06), -i * 0.42), 0.15, 0.42 - Math.abs(i) * 0.05, 0.12, PINK);
  });
}
/** erb nad prostředním oknem: štít na plášti pod korunou */
function arms(m: Mason, g: M4, x: number, y: number): void {
  const f = tr(g, x, y); m.panel(f, [[-0.75, 0.05], [0.75, 0.05], [0.95, 0.8], [0.72, 1.75], [0, 2.05], [-0.72, 1.75], [-0.95, 0.8]], 0.05, TRIM);
  const s: P2[] = [[0, 0.18], [0.34, 0.42], [0.42, 0.75], [0.42, 1.25], [-0.42, 1.25], [-0.42, 0.75], [-0.34, 0.42]]; m.panel(f, s, 0.18, { ...PINK, color: '#8f3d33' }); m.trim(f, s, [[0, 0.05], [0.02, 0.2], [0.07, 0.24], [0.12, 0.05]], { color: '#c9a65a', rough: 0.6, metal: 0.3 }, true);
  m.fine(() => { for (const e of [-1, 1]) { leaf(m, turn(tr(f, e * 0.5, 0.35, 0.05), -e * 0.35), 0.4, 1.1, 0.22, TRIM); leaf(m, turn(tr(f, e * 0.55, 1.1, 0.05), -e * 0.8), 0.34, 0.7, 0.2, TRIM); volute(m, tr(f, e * 0.42, 0.14, 0.05), 0.2, 0.13, TRIM, 1.3, e); } for (let i = -2; i <= 2; i++) bud(m, turn(tr(f, 0, 1.28, 0.12), -i * 0.3), 0.15, 0.55, 0.12, { color: '#c9a65a', rough: 0.55, metal: 0.35 }); });
}
/** klenák druhého patra: konzola s volutou a girlandy k rohům okna */
function keystone(m: Mason, g: M4, x: number): void {
  const f = tr(g, x, Y.second + Y.secondH + 0.02), h = Y.cornice - Y.second - Y.secondH + 0.12; m.panel(f, [[-0.2, 0], [0.2, 0], [0.31, h], [-0.31, h]], 0.17, TRIM); m.reveal(f, [[-0.2, 0], [0.2, 0], [0.31, h], [-0.31, h]], 0, 0.17, TRIM);
  m.panel(f, [[-0.62, 0.3], [-0.3, 0.12], [0.3, 0.12], [0.62, 0.3], [0.55, h - 0.05], [-0.55, h - 0.05]], 0.035, PINK);
  m.fine(() => { for (const e of [-1, 1]) { volute(m, turn(tr(f, e * 0.44, h - 0.2, 0.04), e * 0.4), 0.19, 0.12, PINK, 1.25, e); volute(m, turn(tr(f, e * 0.6, 0.3, 0.03), -e * 1.2), 0.15, 0.09, PINK, 1.1, -e); block(m, f, e * 0.84 - 0.02, e * 0.84 + 0.02, -0.5, 0.3, 0, 0.04, PINK); for (let i = 0; i < 3; i++) bud(m, turn(tr(f, e * (0.85 - 0.02 * i), 0.16 - i * 0.23, 0.02), Math.PI + e * (i % 2 ? 0.5 : -0.3)), 0.13, 0.28, 0.09, PINK); } leaf(m, tr(f, 0, 0.04, 0.17), 0.34, h - 0.08, 0.14, PINK); });
}
/** plochá rokajová větvička pod prahem */
function twig(m: Mason, g: M4, x: number, y: number, w: number): void {
  m.fine(() => { const f = tr(g, x, y); block(m, f, -w * 0.46, w * 0.46, -0.02, 0.02, 0, 0.035, PINK); for (const e of [-1, 1]) { volute(m, turn(tr(f, e * w * 0.2, 0, 0.01), e * 0.5), 0.13, 0.07, PINK, 1.1, e); bud(m, turn(tr(f, e * w * 0.24, 0.03, 0.01), -e * 1.35), 0.12, w * 0.26, 0.06, PINK); bud(m, turn(tr(f, e * w * 0.38, 0.02, 0.01), -e * 1.75), 0.1, w * 0.2, 0.05, PINK); } bud(m, tr(f, 0, -0.1, 0.01), 0.2, 0.3, 0.09, PINK); });
}
/** pás parapetů: rokajová kartuš v poli pod oknem prvního patra */
function apron(m: Mason, g: M4, x: number): void {
  const f = tr(g, x, (Y.string + 0.4 + Y.first - 0.2) / 2, 0.05); m.panel(f, slab(1.7, -0.27, 0.27), 0.005, WALL);
  m.fine(() => { m.trim(f, oval(0.24, 0.13, 10), [[0, 0], [0.02, 0.07], [0.07, 0.08], [0.1, 0]], PINK, true); for (const e of [-1, 1]) { volute(m, tr(f, e * 0.46, -0.02, 0), 0.19, 0.09, PINK, 1.2, e); volute(m, turn(tr(f, e * 0.76, 0.04, 0), Math.PI), 0.14, 0.08, PINK, 1.1, -e); } });
}

const LINES = Array.from({ length: 24 }, (_, i) => 0.62 + i * 0.62).filter((y) => y < Y.cornice - 0.2 && Math.abs(y - Y.string - 0.35) > 0.62);
function side(m: Mason, f: Face): void {
  const g = frame(f), { x0, x1 } = f, c = (x0 + x1) / 2, holes: P2[][] = [];
  if (f.kind === 'back') { for (const a of f.axes) for (const [y, h] of [[Y.ground, Y.groundH], [Y.first, Y.firstH], [Y.second, Y.secondH]]) holes.push(sash(m, g, a, y, 1.2, h, 0.62)); m.wall(g, [[x0, -m.under], [x1, -m.under], [x1, Y.eaves], [x0, Y.eaves]], holes, WALL); return; }
  f.axes.forEach((a, i) => {
    const mid = i === 1 && (f.kind === 'risalit' || f.kind === 'middle'), y = mid ? BALCONY.y1 : Y.first, top = Y.first + Y.firstH;
    if (f.kind !== 'risalit') {
      holes.push(sash(m, g, a, Y.ground, W.ground, Y.groundH, 0.5, true)); const w = tr(g, a, 0);
      for (const e of [-1, 1]) block(m, w, e * 0.68 - 0.14, e * 0.68 + 0.14, Y.ground - 0.35, Y.hood - 0.05, 0, 0.07, TRIM);
      m.trim(w, [[0.8, Y.hood], [0.35, Y.hood + 0.1], [-0.35, Y.hood + 0.1], [-0.8, Y.hood]], [[0, 0], [0.03, 0.12], [0.1, 0.26], [0.14, 0.3], [0.18, 0]], LEAD); block(m, w, -0.8, 0.8, Y.ground - 0.3, Y.ground - 0.16, 0, 0.16, TRIM);
      m.fine(() => { m.trim(w, slab(0.95, 3.3, 3.95), [[0, 0], [0.02, 0.05], [0.06, 0.05], [0.08, 0]], TRIM, true); bud(m, tr(w, 0, 3.25, 0.02), 0.42, 0.75, 0.13, TRIM); });
    }
    holes.push(sash(m, g, a, y, W.first, top - y, mid ? 0.72 : 0.62));
    if (f.id === 'middle' && mid) arms(m, g, a, top + 0.05); else cartouche(m, g, a, top + 0.2, i + (f.kind === 'side' ? 1 : 0));
    if (!mid) apron(m, g, a);
    holes.push(sash(m, g, a, Y.second, W.second, Y.secondH, 0.58)); keystone(m, g, a);
    m.trim(g, [[a + 0.95, Y.second - 0.28], [a - 0.95, Y.second - 0.28]], [[0, 0], [0.03, 0.1], [0.08, 0.17], [0.13, 0]], TRIM); twig(m, g, a, 11.45, 1.75);
  });
  if (f.kind === 'risalit') { const y = PORTAL.floor[c < 0 ? 0 : 1]; holes.push(shift(roundArch(PORTAL.w, PORTAL.h - PORTAL.w / 2 - y, 16), c, y)); }
  m.wall(g, [[x0, -m.under], [x1, -m.under], [x1, Y.eaves], [x0, Y.eaves]], holes, WALL);
  // bosované přízemí: pásy mezi okny s viditelnými spárami
  const cuts = f.kind === 'risalit' ? [[c - PORTAL.w / 2 - 0.45, c + PORTAL.w / 2 + 0.45]] : f.axes.map((a) => [a - 0.84, a + 0.84]); let s = x0;
  for (const [a, b] of [...cuts, [x1, x1]]) { if (a - s > 0.2) for (let i = 0; i < 7; i++) { const y = Y.plinth + 0.05 + i * 0.62; block(m, g, s + 0.02, a - 0.02, y, y + 0.57, 0, 0.055, TRIM); } s = b; }
  if (f.kind !== 'risalit') { block(m, g, x0, x1, -m.under, Y.plinth, 0, 0.1, TRIM); m.trim(g, [[x1, Y.plinth], [x0, Y.plinth]], [[0, 0.1], [0.05, 0.12], [0.08, 0]], TRIM); }
  if (f.kind === 'risalit') for (const x of [x0 + 0.52, x1 - 0.52]) {
    const p = tr(g, x, 0); block(m, p, -0.42, 0.42, Y.first - 0.15, 14.3, 0, 0.14, TRIM); block(m, p, -0.5, 0.5, Y.first - 0.15, Y.first + 0.25, 0, 0.2, TRIM); block(m, p, -0.55, 0.55, 14.3, Y.cornice + 0.02, 0, 0.24, TRIM);
    block(m, p, -0.44, 0.44, 13.15, 14.05, 0, 0.17, PINK); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(p, e * 0.36, 13.9, 0.15), 0.21, 0.15, PINK, 1.3, e); leaf(m, tr(p, e * 0.24, 13.15, 0.15), 0.34, 0.6, 0.2, PINK); } leaf(m, tr(p, 0, 13.2, 0.16), 0.36, 0.75, 0.24, PINK); bud(m, turn(tr(p, 0, 13.15, 0.14), Math.PI), 0.4, 0.45, 0.12, PINK); });
  }
}

/** oblé nároží s vodorovnou bosáží: pásy vystupující před spáry */
function corners(m: Mason): void {
  for (const s of ['south', 'north'] as const) {
    const n = 10, line = (d: number): XZ[] => { const c = corner(s, n, d); return s === 'south' ? c : c.reverse(); }, d = 0.06; band(m, line(0), -m.under, Y.eaves, TRIM);
    const ys = [-0.4, 0.05, ...LINES, Y.cornice]; for (let i = 0; i + 1 < ys.length; i++) { const y0 = ys[i] + 0.03, y1 = Math.min(ys[i + 1] - 0.03, ys[i] + 0.6); band(m, line(d), y0, y1, TRIM); band(m, line(0), y0 - 0.025, y0, TRIM, line(d)); band(m, line(d), y1, y1 + 0.025, TRIM, line(0)); }
  }
}
function returns(m: Mason): void {
  for (const c of PORTALS) for (const e of [-1, 1]) { const z0 = (c < 0) === (e < 0) ? FRONT.outer : FRONT.middle, d = FRONT.risalit - z0, g = at(c + e * HALF, 0, (z0 + FRONT.risalit) / 2, e * Math.PI / 2); m.wall(g, slab(d, -m.under, Y.eaves), [], WALL); for (let i = 0; i < 7; i++) { const y = Y.plinth + 0.05 + i * 0.62; block(m, g, -d / 2, d / 2 + 0.05, y, y + 0.57, 0, 0.055, TRIM); } }
}
/** celý obvod průčelí s oběma boky, vyložený o d */
const ring = (d: number): XZ[] => { const p = (f: Face, x: number): XZ => [f.at[0] + x * Math.cos(f.yaw) + d * Math.sin(f.yaw), f.at[1] - x * Math.sin(f.yaw) + d * Math.cos(f.yaw)], S = FACES[5], N = FACES[6]; return [p(N, N.x0), ...front(d, 10), p(S, S.x1)]; };
function cornices(m: Mason): void {
  moulding(m, ring, Y.cornice, [[0, 0], [0.05, 0.02], [0.08, 0.14], [0.2, 0.24], [0.26, 0.4], [0.56, 0.52], [0.6, 0.68], [0.7, 0.8], [0.72, 0.86]], TRIM); moulding(m, ring, Y.eaves - 0.1, [[0.72, 0], [0.84, 0.02], [0.88, 0.12], [0.84, 0.16], [0.74, 0.1]], LEAD);
  moulding(m, ring, Y.string - 0.22, [[0, 0], [0.05, 0.03], [0.1, 0.16], [0.2, 0.24], [0.24, 0.36], [0.05, 0.44]], TRIM); moulding(m, ring, Y.first - 0.2, [[0, 0], [0.05, 0.02], [0.1, 0.1], [0.12, 0.16], [0, 0.2]], TRIM);
  // svody dešťové vody na bocích rizalitů
  m.fine(() => { for (const c of PORTALS) for (const e of [-1, 1]) { const out = (c < 0) === (e < 0), x = c + e * (HALF + 0.16), z = (out ? FRONT.outer : FRONT.middle) + 0.14; m.rod(V(x, out ? -0.4 : BALCONY.y1, z), V(x, Y.cornice + 0.1, z), 0.075, LEAD, 8); m.rod(V(x, Y.cornice + 0.1, z), V(x, Y.eaves, z + 0.55), 0.075, LEAD, 8); } });
}

function pediment(m: Mason, st: Statues, c: number): void {
  const p = PEDIMENT, h = HALF + 0.72, y = Y.eaves, g = at(c, 0, p.z), z1 = 0.72, back = 7.6 - p.z, P = (a: number, b: number, d: number) => V(a, b, d).applyMatrix4(g);
  m.panel(g, [[-h, y - 0.05], [h, y - 0.05], [0, p.apex]], 0.06, WALL); m.trim(g, [[h + 0.05, y - 0.02], [0, p.apex], [-h - 0.05, y - 0.02]], [[-0.34, 0.06], [-0.3, 0.2], [-0.2, 0.26], [-0.14, 0.5], [-0.04, 0.56], [0, z1], [0.06, z1]], TRIM);
  for (const e of [-1, 1]) { const q = [P(0, p.apex + 0.08, z1 + 0.06), P(e * (h + 0.1), y + 0.06, z1 + 0.06), P(e * (h + 0.1), y + 0.06, back), P(0, p.apex + 0.08, back)]; if (e > 0) m.quad(q[3], q[0], q[1], q[2], TILES); else m.quad(q[0], q[3], q[2], q[1], TILES); }
  m.panel(g, [[-3.1, 16.12], [3.1, 16.12], [1.5, 17], [0, 17.65], [-1.5, 17]], 0.075, PINK);
  m.fine(() => {
    for (const e of [-1, 1]) { // rozviliny k cípům štítu
      volute(m, tr(g, e * 1.55, 16.5, 0.07), 0.34, 0.2, PINK, 1.5, e); volute(m, tr(g, e * 2.3, 16.36, 0.07), 0.24, 0.15, PINK, 1.3, -e); volute(m, turn(tr(g, e * 0.72, 17.1, 0.07), e * 0.6), 0.28, 0.18, PINK, 1.4, e);
      leaf(m, turn(tr(g, e * 2.5, 16.25, 0.07), -e * 1.45), 0.32, 0.95, 0.2, PINK); leaf(m, turn(tr(g, e * 1.1, 16.75, 0.07), -e * 0.9), 0.32, 0.8, 0.22, PINK); leaf(m, turn(tr(g, e * 0.25, 17.05, 0.07), -e * 0.25), 0.3, 0.6, 0.22, PINK);
    }
    // dvojice postav v tympanonu
    for (const [x, id, e] of [[-0.5, 'sedici-zena~', -1], [0.5, 'sedici-muz~', 1]] as const) place(m, st, id, tr(g, x, 16.08, 0.2).multiply(new THREE.Matrix4().makeScale(0.78, 0.78, 0.4)).multiply(at(0, 0, 0, e * 1.1)), CREAM);
  });
}

function portal(m: Mason, c: number): void {
  const p = PORTAL, y0 = p.floor[c < 0 ? 0 : 1], H = p.h - y0, g = at(c, 0, FRONT.risalit), o = roundArch(p.w, H - p.w / 2, 16), f = tr(g, 0, y0); m.reveal(f, o, 0, -0.55, STONE); m.panel(f, o, -0.5, WOOD);
  m.trim(f, jambs(o), [[0, 0], [0, 0.12], [0.08, 0.16], [0.3, 0.16], [0.36, 0.24], [0.44, 0.2], [0.46, 0]], STONE); block(m, f, -0.24, 0.24, H - 0.05, H + 0.72, 0, 0.42, STONE);
  m.fine(() => {
    volute(m, tr(f, -0.2, H + 0.55, 0.42).multiply(at(0, 0, 0, Math.PI / 2)), 0.24, 0.4, STONE, 1.3, 1); bud(m, tr(f, 0, H, 0.42), 0.36, 0.6, 0.14, STONE);
    // křídla vrat s kazetami a příčel nadsvětlíku
    const hs = H - p.w / 2; block(m, f, -0.05, 0.05, 0, hs, -0.5, -0.38, WOOD); block(m, f, -p.w / 2, p.w / 2, hs - 0.08, hs + 0.08, -0.5, -0.34, WOOD);
    for (const e of [-1, 1]) for (const [y0, y1] of [[0.25, 1.05], [1.25, hs - 0.25]]) m.trim(f, slab(0.95, y0, y1).map(([x, y]): P2 => [x + e * 0.66, y]), [[0, -0.5], [0.03, -0.43], [0.1, -0.43], [0.13, -0.5]], WOOD, true);
    for (let i = 1; i < 6; i++) { const a = Math.PI * i / 6; m.rod(V(Math.cos(a) * 0.3, hs + 0.1 + Math.sin(a) * 0.25, -0.44).applyMatrix4(f), V(Math.cos(a) * 1.28, hs + Math.sin(a) * 1.28, -0.44).applyMatrix4(f), 0.03, WOOD, 5); } m.ball(c + 0.14, y0 + 1.2, FRONT.risalit - 0.36, 0.05, { color: '#a98a4a', metal: 0.7, rough: 0.4 }, 8);
  });
  for (const e of [-1, 1]) {
    const x = c + e * 2.5, z = FRONT.risalit + 0.9, sq = (w: number, d: number): P2[] => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
    m.prism(sq(1.6, 1.74), -m.under, p.base - 0.1, STONE); m.course(sq(1.6, 1.74), [[0, 0], [0.05, 0.03], [0.05, 0.08], [0, 0.1]], p.base - 0.1, STONE); m.prism(sq(1.6, 1.74), p.base - 0.1, p.base, STONE);
    m.prism(sq(1.5, 1.66), p.top - 0.3, BALCONY.y0 + 0.02, STONE, false, true); m.course(sq(1.5, 1.66), [[0, 0], [0.04, 0.02], [0.04, 0.12], [0.12, 0.2], [0.18, 0.24], [0.2, 0.3], [0, 0.32]], p.top - 0.22, STONE);
    for (const [a, b] of p.columns) { const X = c + e * a, Zc = FRONT.risalit + b, r = p.r; turned(m, X, Zc, p.base, ATTIC_BASE, STONE, 20, r); m.loft(X, Zc, [[r, p.base + r * 0.9], [r * 1.01, 2], [r * 0.87, p.top - 0.86]], 20, STONE, 0, true); capital(m, X, Zc, p.top - 0.88, r * 0.87, 0.58, STONE); }
  }
}

function balcony(m: Mason): void {
  const b = BALCONY, line = (d: number): XZ[] => balconyEdge(-d, 8), edge = line(0), P = ([x, z]: XZ, y: number) => V(x, y, z);
  for (let i = 1; i < edge.length; i++) { const p = edge[i - 1], q = edge[i], a: XZ = [p[0], FRONT.middle], c: XZ = [q[0], FRONT.middle]; m.quad(P(p, b.y1), P(q, b.y1), P(c, b.y1), P(a, b.y1), STONE); m.quad(P(q, b.y0), P(p, b.y0), P(a, b.y0), P(c, b.y0), STONE, null, [0.7, 0.7, 0.45, 0.45]); }
  moulding(m, line, b.y0, [[-0.1, 0], [-0.08, 0.1], [0, 0.18], [0.06, 0.24], [0.08, 0.36], [0, 0.4]], STONE);
  const rail = (d: number): XZ[] => balconyEdge(0.2 - d, 8); for (const [y, h] of [[b.y1, 0.12], [b.rail - 0.16, 0.16]]) moulding(m, rail, y, [[-0.13, 0], [0.12, 0], [0.16, h * 0.4], [0.16, h * 0.75], [0.12, h], [-0.13, h], [-0.13, 0]], STONE);
  // sloupky a kuželky
  const r = rail(0), posts: XZ[] = [...PORTALS.flatMap((c) => [-b.half + 0.25, -1.5, 1.5, b.half - 0.25].map((x): XZ => [c + x, FRONT.risalit + b.wide - 0.2])), [-2.2, FRONT.middle + b.slim - 0.2], [2.3, FRONT.middle + b.slim - 0.2]];
  for (const [x, z] of posts) { m.box(x, z, 0.4, 0.36, b.y1, b.rail + 0.04, STONE); m.fine(() => m.trim(at(x, 0, z + 0.18), slab(0.22, b.y1 + 0.2, b.rail - 0.22), [[0, 0], [0.01, 0.03], [0.04, 0.03], [0.05, 0]], STONE, true)); }
  const step = 0.27, h = b.rail - b.y1 - 0.28; let rest = 0; const put = (f: () => void) => m.fine(f);
  put(() => { for (let i = 1; i < r.length; i++) { const [ax, az] = r[i - 1], [bx, bz] = r[i], l = Math.hypot(bx - ax, bz - az); let s = step - rest; if (l < 1e-6) continue; for (; s <= l; s += step) { const x = ax + (bx - ax) * s / l, z = az + (bz - az) * s / l; if (posts.every((q) => Math.hypot(q[0] - x, q[1] - z) > 0.3)) turned(m, x, z, b.y1 + 0.12, BALUSTER.map(([p, y]): P2 => [p * 0.62, y * h]), STONE, 8); } rest = l - (s - step); } });
  m.far(() => band(m, rail(-0.05), b.y1 + 0.1, b.rail - 0.1, { ...STONE, color: '#4b4136' }));
  // krakorce pod úzkou částí mezi portály
  for (const x of [-3.05, -1.2, 1.3, 3.15]) { const f = at(x, b.y0 - 0.75, FRONT.middle, 0), o: P2[] = [[0, 0], [0.3, 0.1], [0.42, 0.4], [1, 0.52], [1, 0.75], [0, 0.75]]; const s = f.clone().multiply(at(0.17, 0, 0, -Math.PI / 2)); m.plate(s, o, [], 0, 0.34, STONE, true); m.reveal(s, o, 0, 0.34, STONE); m.fine(() => { for (const e of [-0.19, 0.17]) volute(m, tr(s, 0.75, 0.5, 0.17 + e + 0.02), 0.2, 0.05, STONE, 1.4, 1); bud(m, tr(f, 0, 0.02, 0.28), 0.26, 0.5, 0.18, STONE); }); }
}

function crown(m: Mason, st: Statues): void {
  const a = ATTIC, x = (a.x0 + a.x1) / 2, w = a.x1 - a.x0, plan = (X: number, W2: number, d: number): P2[] => [[X - W2 / 2, a.z - d / 2], [X + W2 / 2, a.z - d / 2], [X + W2 / 2, a.z + d / 2], [X - W2 / 2, a.z + d / 2]], n = a.posts - 1;
  m.box(x, a.z, w, 0.36, a.y0 - 0.15, a.y0 + 0.28, STONE); m.box(x, a.z, w, 0.36, a.y1 - 0.42, a.y1 - 0.22, STONE); m.course(plan(x, w, 0.36), [[0, 0], [0.06, 0.03], [0.09, 0.12], [0, 0.16]], a.y1 - 0.32, STONE);
  for (let i = 0; i <= n; i++) { const X = a.x0 + 0.35 + i / n * (w - 0.7); m.box(X, a.z, 0.72, 0.6, a.y0 - 0.15, a.y1 - 0.12, STONE); m.course(plan(X, 0.72, 0.6), [[0, 0], [0.05, 0.02], [0.1, 0.1], [0, 0.16]], a.y1 - 0.18, STONE); m.box(X, a.z, 0.72, 0.6, a.y1 - 0.04, a.y1, STONE);
    if (i < n) m.fine(() => { const s = (w - 0.7) / n, L = s - 0.72, k = Math.round(L / 0.46); for (let j = 0; j < k; j++) { const f = at(X + 0.36 + (j + 0.5) * L / k, a.y0 + 0.62, a.z - 0.1); m.trim(f, oval(L / k * 0.36, 0.26, 12), [[0, 0], [0, 0.2], [0.09, 0.2], [0.09, 0]], STONE, true); m.box(X + 0.36 + j * L / k, a.z, 0.09, 0.2, a.y0 + 0.28, a.y1 - 0.42, STONE); } }); }
  m.far(() => m.box(x, a.z, w, 0.2, a.y0 + 0.2, a.y1 - 0.3, STONE));
  const ids = ['ucenec', 'knize', 'ucenec', 'knize']; let i = 0, r = 0;
  const figure = (id: string, f: M4) => { m.fine(() => place(m, st, id, f, FIGURE)); m.far(() => place(m, st, `${id}~`, f, FIGURE)); }, size = (id: string) => { const s = st.get(id)!; return s.max.y - s.min.y; };
  for (const q of FIGURES) {
    const f = at(q.x, q.y, q.z);
    if (q.kind === 'stand') { const id = ids[i++]; figure(id, scaled(f.multiply(at(0, 0, 0, (i - 2.5) * 0.22)).multiply(new THREE.Matrix4().makeScale(i > 2 ? -1 : 1, 1, 1)), q.h / size(id))); }
    else if (q.kind === 'recline') { const id = r++ % 2 ? 'sedici-muz' : 'sedici-zena'; m.box(q.x, q.z, 1.2, 0.6, q.y - 0.6, q.y + 0.02, STONE); figure(id, scaled(f.multiply(at(0, 0, 0, q.dir * 0.5)), q.h / size(id))); }
    else { m.box(q.x, q.z, 0.66, 0.66, q.y - 0.4, q.y + 0.12, STONE); turned(m, q.x, q.z, q.y + 0.12, [[0.26, 0], [0.26, 0.08], [0.15, 0.16], [0.13, 0.28], [0.34, 0.5], [0.42, 0.78], [0.38, 0.95], [0.24, 1.02], [0.26, 1.1], [0.3, 1.14], [0.22, 1.26], [0.1, 1.42], [0, 1.6]], FIGURE, 16); m.fine(() => { for (let k = 0; k < 6; k++) leaf(m, at(q.x + Math.sin(k * 1.047) * 0.3, q.y + 0.55, q.z + Math.cos(k * 1.047) * 0.3, k * 1.047), 0.26, 0.5, 0.16, FIGURE); for (let k = 0; k < 5; k++) bud(m, at(q.x + Math.sin(k * 1.257) * 0.14, q.y + 1.3, q.z + Math.cos(k * 1.257) * 0.14, k * 1.257), 0.16, 0.42, 0.14, FIGURE); }); }
  }
}

/** zděný vikýř: oválné okno, volutová křídla, segmentová římsa a prejzová stříška */
function dormer(m: Mason, [x, z, yaw]: (typeof DORMERS)[number]): void {
  const d = DORMER, f = at(x, d.sill, z, yaw), w = d.half, h = d.top - d.sill, hole = oval(0.52, 0.66, 18, 1.45), arc: P2[] = Array.from({ length: 11 }, (_, i): P2 => { const t = i / 10 * 2 - 1; return [t * (w + 0.28), h + 0.12 + 0.55 * Math.cos(t * Math.PI / 2) ** 1.4]; });
  const face: P2[] = [[-w, -0.1], [w, -0.1], ...[...arc].reverse().map(([a, b]): P2 => [Math.max(-w, Math.min(w, a)), b])]; m.wall(f, face, [hole], WALL); m.reveal(f, hole, 0, -0.3, TRIM); m.panel(f, hole, -0.26, GLASS); m.trim(f, hole, [[0, 0], [0, 0.08], [0.1, 0.12], [0.17, 0.07], [0.2, 0]], TRIM, true);
  for (const e of [-1, 1]) { const g = tr(f, e * w, 0, -d.depth / 2).multiply(at(0, 0, 0, e * Math.PI / 2)); m.wall(g, slab(d.depth, -0.1, h + 0.12), [], WALL); block(m, f, e * (w - 0.16) - 0.16, e * (w - 0.16) + 0.16, 0.25, h - 0.05, 0, 0.09, TRIM);
    const o: P2[] = [[0, -0.05], [0.72, -0.05], [0.66, 0.16], [0.4, 0.34], [0.2, 0.75], [0.12, 1.3], [0, 1.35]].map(([a, b]): P2 => [e * (w + a), b]), q = e > 0 ? o : [...o].reverse(); m.plate(f, q, [], -0.3, 0.04, TRIM, true); m.reveal(f, q, -0.3, 0.04, TRIM); m.fine(() => volute(m, tr(f, e * (w + 0.36), 0.14, 0.03), 0.2, 0.07, TRIM, 1.3, e)); }
  block(m, f, -w - 0.1, w + 0.1, -0.12, 0.2, 0, 0.12, TRIM); m.trim(f, [...arc].reverse(), [[-0.24, 0], [-0.2, 0.08], [-0.1, 0.16], [-0.04, 0.3], [0, 0.32], [0.04, 0]], TRIM);
  for (let i = 1; i < arc.length; i++) { const P = (q: P2, c: number) => V(q[0], q[1] + 0.04, c).applyMatrix4(f), a = arc[i - 1], b = arc[i]; m.quad(P(a, 0.38), P(b, 0.38), P(b, -d.depth - 0.3), P(a, -d.depth - 0.3), TILES); m.quad(P([a[0], a[1] - 0.09], 0.38), P([b[0], b[1] - 0.09], 0.38), P(b, 0.38), P(a, 0.38), TILES); }
  m.fine(() => { // rokajová koruna oválu, členění okna
    for (const e of [-1, 1]) { volute(m, turn(tr(f, e * 0.34, 2.42, 0.03), e * 0.5), 0.21, 0.12, PINK, 1.3, e); bud(m, turn(tr(f, e * 0.55, 2.35, 0.03), Math.PI - e * 0.5), 0.16, 0.42, 0.1, PINK); volute(m, turn(tr(f, e * 0.24, 0.62, 0.03), e * 2.6), 0.15, 0.09, PINK, 1.1, -e); bud(m, turn(tr(f, e * (w - 0.17), h - 0.15, 0.09), Math.PI), 0.24, 0.5, 0.09, PINK); }
    bud(m, tr(f, 0, 2.2, 0.05), 0.3, 0.55, 0.14, PINK); block(m, f, -0.03, 0.03, 0.8, 2.1, -0.26, -0.2, SASH); block(m, f, -0.5, 0.5, 1.25, 1.31, -0.26, -0.2, SASH); block(m, f, -0.45, 0.45, 1.68, 1.73, -0.26, -0.2, SASH);
  });
}

function roofs(m: Mason): void {
  const v = (p: P3) => V(...p), draw = (list: P3[][]) => { for (const q of list.map(up)) { m.tri(v(q[0]), v(q[1]), v(q[2]), TILES); if (q.length === 4) m.tri(v(q[0]), v(q[2]), v(q[3]), TILES); } }; draw(LOWER.flatMap(bend)); draw(UPPER); draw(REAR);
  // hřebenáče na hřebeni, nárožích a zlomu
  const lines: [P3, P3][] = [[UPPER[0][3], UPPER[0][2]], [UPPER[0][0], UPPER[0][3]], [UPPER[0][1], UPPER[0][2]], [UPPER[2][0], UPPER[2][2]], [UPPER[3][1], UPPER[3][2]]]; for (const [a, b] of lines) m.rod(v(a), v(b), 0.13, TILES, 7);
  for (const q of LOWER) if (q[2] !== q[3]) m.rod(v(q[3]), v(q[2]), 0.09, TILES, 6);
  for (const [x, z, yaw] of HATCHES) { const f = at(x, 0, z, yaw), P = (a: number, y: number, c: number) => V(a, y, c).applyMatrix4(f); m.panel(f, slab(1.4, 21, 22.3), 0, SHADE); m.panel(f, slab(0.8, 21.55, 22.15), 0.03, GLASS); m.trim(f, slab(0.8, 21.55, 22.15), [[0, 0], [0, 0.06], [0.08, 0.06], [0.1, 0]], WOOD, true); m.quad(P(-1, 22.32, 0.2), P(1, 22.32, 0.2), P(0.8, 23.4, -3), P(-0.8, 23.4, -3), TILES); for (const e of [-1, 1]) { const t = [P(e * 0.7, 21, 0), P(e * 0.7, 22.32, 0), P(e * 0.75, 23.4, -3)]; if (e > 0) m.tri(t[0], t[2], t[1], LEAD); else m.tri(t[0], t[1], t[2], LEAD); } }
  for (const [x, z, y, w, d] of CHIMNEYS) { const c: P2[] = [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]]; m.box(x, z, w, d, y - 6, y - 0.4, WALL); m.course(c, [[0, 0], [0.06, 0.03], [0.14, 0.16], [0.16, 0.4], [0, 0.42]], y - 0.45, TILES); m.box(x, z, w * 0.75, d * 0.75, y - 0.4, y - 0.02, SHADE); }
}

export function kinsky(m: Mason, st: Statues): void {
  for (const f of FACES) side(m, f);
  corners(m); returns(m); cornices(m); balcony(m); crown(m, st); roofs(m);
  for (const c of PORTALS) { pediment(m, st, c); portal(m, c); }
  for (const d of DORMERS) dormer(m, d);
}
