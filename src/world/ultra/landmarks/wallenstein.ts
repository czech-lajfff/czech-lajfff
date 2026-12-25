// Valdštejnský palác v Ultra (Andrea Spezza, Niccolò Sebregondi, Giovanni Pieroni 1623–1630): průčelí o devatenácti osách,
// čestný dvůr s polosloupy, vikýře s volutami a sala terrena na sdružených sloupech. Rozměry sdílí s běžným modelem
// wallensteinPlan.ts; malby klenby a štuky lodžie jsou jen naznačené obecnými poli.
import * as THREE from 'three';
import { centerMason } from '../../modelCenter';
import { CENTER, CHIMNEYS, DORMER, EAVES, LOW, ROOF, SALA, SMALL, WALLS, WINDOW, Y, type P3, type Wall, type XZ } from '../../wallensteinPlan';
import { CLEAR as GLASS, IRON, shield, slab } from './gothic';
import { KIND, LAYER, at, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, turned, volute } from './ornament';
import { V, block, palace, tr, wallFrame } from './palace';

const PLASTER: Stone = { color: '#ebe6db', layer: LAYER.stucco, rough: 0.93, soot: 0.06 }, TRIM: Stone = { color: '#c8b7a0', soot: 0.12 }, STONE: Stone = { color: '#b7a07f', soot: 0.24 }, STUCCO: Stone = { color: '#d4cbbb', layer: LAYER.stucco, soot: 0.1 };
const TILES: Stone = { color: '#b9583a', layer: LAYER.tile, rough: 0.86 }, RIDGE: Stone = { color: '#a9553c', layer: LAYER.stucco, rough: 0.9 }, WOOD: Stone = { color: '#5d3226', layer: LAYER.wood, rough: 0.6 }, DOOR: Stone = { color: '#7a4630', layer: LAYER.wood, rough: 0.65 };
const DARK: Stone = { color: '#1d1916', kind: KIND.paint }, LOUVRE: Stone = { color: '#3d2d25', layer: LAYER.wood }, SHAFT: Stone = { color: '#e4dccb', soot: 0.1 }, FIELD: Stone = { color: '#8a6f56', kind: KIND.paint, rough: 0.95 }, VAULT: Stone = { color: '#b3a895', layer: LAYER.stucco, rough: 0.95 }, LIME: Stone = { color: '#efece4', layer: LAYER.stucco, soot: 0.08 };
const { gable, scroll, rail } = palace({ rustic: STONE, trim: TRIM });
type M4 = THREE.Matrix4;
const MOULD: Profile = [[0, 0], [0.03, 0.1], [0.12, 0.26], [0.19, 0.28], [0.23, 0.05], [0.23, 0]], LINE: Profile = [[0, 0], [0, 0.07], [0.1, 0.09], [0.15, 0]];
const half = (r: number, cx: number, cy: number, n = 14): P2[] => Array.from({ length: n + 1 }, (_, i): P2 => [cx + r * Math.cos(Math.PI * i / n), cy + r * Math.sin(Math.PI * i / n)]);

/** okno patra: sloupkové ostění, prohnutá nadokenní římsa, dřevěný kříž; vrátí otvor do stěny */
function win(m: Mason, w: M4, s: number, y: number): P2[] {
  const a = WINDOW.w / 2, h = WINDOW.h, hs = h - a, f = tr(w, -s, y), hole = roundArch(WINDOW.w, hs, 8), b = a + 0.34;
  m.reveal(f, hole, 0.05, -0.32, TRIM); m.panel(f, hole, -0.3, GLASS);
  m.wall(f, [[-b, -0.12], [b, -0.12], [b, h - 0.2], [0.62, h + 0.16], [0, h + 0.3], [-0.62, h + 0.16], [-b, h - 0.2]], [hole], TRIM, 0.05);
  for (const e of [-1, 1]) { block(m, f, e * (a + 0.2) - 0.13, e * (a + 0.2) + 0.13, -0.12, hs + 0.42, 0.05, 0.15, TRIM); block(m, f, e * (a + 0.24) - 0.21, e * (a + 0.24) + 0.21, hs + 0.42, hs + 0.6, 0, 0.21, TRIM); }
  m.trim(f, [[b + 0.32, h - 0.16], [b - 0.12, h - 0.16], [0.6, h + 0.18], [0, h + 0.32], [-0.6, h + 0.18], [-b + 0.12, h - 0.16], [-b - 0.32, h - 0.16]], MOULD, TRIM);
  block(m, f, -b - 0.12, b + 0.12, -0.3, -0.12, 0, 0.24, TRIM);
  m.fine(() => {
    m.trim(f, jambs(hole).slice(1, -2), [[0, 0.05], [0, 0.1], [0.07, 0.1], [0.09, 0.05]], TRIM);
    const bar = (x0: number, x1: number, y0: number, y1: number, t = 0.06) => block(m, f, x0, x1, y0, y1, -0.3, -0.3 + t, WOOD);
    bar(-0.05, 0.05, 0, h - 0.05, 0.1); bar(-a, a, hs - 0.06, hs + 0.05, 0.1); bar(-a, -a + 0.08, 0, hs); bar(a - 0.08, a, 0, hs); bar(-a, a, 0, 0.1);
    for (const q of [1, 2]) bar(-a, a, hs * q / 3 - 0.02, hs * q / 3 + 0.02); for (const e of [-1, 1]) { bar(e * a / 2 - 0.02, e * a / 2 + 0.02, 0, h - 0.18); block(m, f, e * (b - 0.1) - 0.1, e * (b - 0.1) + 0.1, -0.62, -0.3, 0, 0.12, TRIM); }
  });
  return shift(hole, -s, y);
}
/** prosté okno úzkého dvora, kam není z města vidět */
function plain(m: Mason, w: M4, s: number, y: number): P2[] {
  const f = tr(w, -s, y), o = roundArch(WINDOW.w, WINDOW.h - WINDOW.w / 2, 5); m.reveal(f, o, 0, -0.3, TRIM); m.panel(f, o, -0.28, GLASS); m.trim(f, jambs(o).slice(0, -1), LINE, TRIM); m.fine(() => { block(m, f, -0.05, 0.05, 0, WINDOW.h - 0.05, -0.28, -0.2, WOOD); block(m, f, -WINDOW.w / 2, WINDOW.w / 2, 2, 2.1, -0.28, -0.2, WOOD); });
  return shift(o, -s, y);
}
/** přízemní okno s mříží a rovnou římsou */
function small(m: Mason, w: M4, s: number): P2[] {
  const f = tr(w, -s, Y.ground), { w: W, h } = SMALL, hole = slab(W, 0, h);
  m.reveal(f, hole, 0, -0.35, TRIM); m.panel(f, hole, -0.33, GLASS); m.trim(f, hole, [[0, 0], [0, 0.07], [0.2, 0.07], [0.23, 0]], TRIM, true); m.trim(f, [[W / 2 + 0.38, h + 0.22], [-W / 2 - 0.38, h + 0.22]], MOULD, TRIM);
  m.fine(() => { block(m, f, -0.04, 0.04, 0, h, -0.33, -0.25, WOOD); for (let i = 1; i < 6; i++) { const x = -W / 2 + i / 6 * W; m.rod(V(x, 0, -0.08).applyMatrix4(f), V(x, h, -0.08).applyMatrix4(f), 0.016, IRON, 4); } for (let i = 1; i < 5; i++) m.rod(V(-W / 2, i / 5 * h, -0.08).applyMatrix4(f), V(W / 2, i / 5 * h, -0.08).applyMatrix4(f), 0.014, IRON, 4); });
  return shift(hole, -s, Y.ground);
}
/** oblouk přízemí do průjezdu nebo ambitu */
function arch(m: Mason, w: M4, s: number, y: number): P2[] {
  const f = tr(w, -s, y), o = roundArch(1.9, 2.35, 10); m.reveal(f, o, 0, -1.1, PLASTER); m.panel(f, o, -1.05, DARK); m.trim(f, jambs(o).slice(0, -1), LINE, TRIM);
  for (const e of [-1, 1]) block(m, f, e * 1.02 - 0.16, e * 1.02 + 0.16, 2.2, 2.38, -0.1, 0.13, TRIM);
  return shift(o, -s, y);
}
const urn = (m: Mason, x: number, z: number, y: number, k = 1): void => turned(m, x, z, y, ([[0.17, 0], [0.17, 0.1], [0.07, 0.16], [0.08, 0.24], [0.2, 0.36], [0.22, 0.5], [0.15, 0.66], [0.08, 0.72], [0.1, 0.78], [0.01, 0.95]] as P2[]).map(([r, h]): P2 => [r * k, h * k]), STONE, 10);

/** kamenný vikýř: žaluzie v oblouku, pilastry, boční voluty, trojúhelný štít se šiškou */
function dormer(m: Mason, w: M4, s: number, slope = 0.72): void {
  const d = DORMER, a = d.w / 2, y = Y.eaves + d.back * 0.95 - 0.2, f = tr(w, -s, y, -d.back), h = d.h, o = shift(roundArch(0.9, 1.05, 8), 0, 0.62), P = (x: number, yy: number, z: number) => V(x, yy, z).applyMatrix4(f), back = (yy: number) => -((yy + y - Y.eaves) / slope - d.back) - 0.3;
  m.wall(f, slab(d.w, -0.75, h), [o], PLASTER); m.reveal(f, o, 0, -0.3, PLASTER); m.panel(f, o, -0.28, DARK);
  for (const e of [-1, 1]) {
    block(m, f, e * (a - 0.17) - 0.17, e * (a - 0.17) + 0.17, 0.1, h - 0.5, 0, 0.1, TRIM); block(m, f, e * (a - 0.17) - 0.22, e * (a - 0.17) + 0.22, 1.72, 1.86, 0, 0.16, TRIM); block(m, f, e * (a - 0.17) - 0.21, e * (a - 0.17) + 0.21, h - 0.5, h - 0.36, 0, 0.16, TRIM);
    // boční křídlo mezi volutami
    const out: P2[] = [[a, 0.05], [a + 0.52, 0.05], [a + 0.5, 0.42], [a + 0.2, 0.85], [a + 0.12, 1.3], [a + 0.24, 1.75], [a, 1.8]], q = e > 0 ? out : out.map(([x, v]): P2 => [-x, v]).reverse();
    m.panel(f, q, 0, TRIM); m.reveal(f, q.slice(), -0.35, 0, TRIM); m.fine(() => { volute(m, tr(f, e * (a + 0.27), 0.33, 0), 0.25, 0.09, TRIM, 1.4, e); volute(m, tr(f, e * (a + 0.13), 1.62, 0), 0.15, 0.08, TRIM, 1.3, -e); });
    const c = [P(e * a, -0.75, 0), P(e * a, h, 0), P(e * a, h, back(h)), P(e * a, -0.75, back(-0.75) - 0.1)]; if (e > 0) m.quad(c[0], c[3], c[2], c[1], PLASTER); else m.quad(c[0], c[1], c[2], c[3], PLASTER);
  }
  block(m, f, -a - 0.6, a + 0.6, -0.12, 0.08, -0.35, 0.14, TRIM); block(m, f, -a - 0.04, a + 0.04, h - 0.36, h - 0.06, -0.02, 0.05, TRIM); block(m, f, -0.12, 0.12, 2.05, h - 0.36, 0, 0.15, TRIM);
  gable(m, tr(f, 0, h - 0.04), d.w + 0.35, d.rise, 0.3);
  const E = a + 0.38, top = h + d.rise + 0.16, r0 = 0.32; m.quad(P(-E, h - 0.06, r0), P(0, top, r0), P(0, top, back(top)), P(-E, h - 0.06, back(h)), { ...TILES }); m.quad(P(0, top, r0), P(E, h - 0.06, r0), P(E, h - 0.06, back(h)), P(0, top, back(top)), { ...TILES });
  m.rod(P(0, top, r0 - 0.05), P(0, top, back(top)), 0.09, RIDGE, 6); { const q = P(0, top - 0.05, 0.05); urn(m, q.x, q.z, q.y, 0.95); }
  m.fine(() => { for (let i = 0; i < 9; i++) { const v = 0.68 + i * 0.16, k = v > 1.67 ? Math.sqrt(Math.max(0, 0.2025 - (v - 1.67) ** 2)) : 0.45; if (k > 0.08) m.quad(P(-k, v, -0.12), P(k, v, -0.12), P(k, v + 0.12, -0.26), P(-k, v + 0.12, -0.26), LOUVRE); } });
}

/** portál: polosloupy s bosáží, kladí a prohnutý štít; prostřední vyšší s obeliskem, severní je průjezd do dvora */
function portal(m: Mason, w: M4, s: number, mid: boolean, open: boolean): P2[] {
  const W = mid ? 2.9 : 2.5, H = mid ? 4.3 : 3.35, f = tr(w, -s, 0), low = -m.under, arc = roundArch(W, H - W / 2, 12).slice(1).map(([x, y]): P2 => [x, y || low]), o: P2[] = [[-W / 2, low], [W / 2, low], ...arc.slice(arc.findIndex(([, y]) => y > 0))], e0 = W / 2 + 1.05;
  const top = H + 0.42, face: P2[] = [[-e0, low], [e0, low], [e0, top], [-e0, top]];
  m.wall(f, [...face], [o.map(([x, y]): P2 => [x, y === low ? low + 0.01 : y])], STONE, 0.18); m.reveal(f, face, 0, 0.18, STONE); m.reveal(f, o, 0.18, -0.7, STONE); m.panel(f, o, open ? -0.68 : -0.5, open ? DARK : DOOR);
  m.trim(tr(f, 0, 0, 0.18), half(W / 2, 0, H - W / 2), [[0, 0], [0, 0.08], [0.24, 0.1], [0.3, 0]], TRIM);
  for (const e of [-1, 1]) { // polosloup střídavě s bosou
    const c = V(e * (W / 2 + 0.6), 0, 0.28).applyMatrix4(f); m.loft(c.x, c.z, [[0.3, 0.6], [0.26, top - 0.3]], 12, STONE, 0, true); block(m, f, e * (W / 2 + 0.6) - 0.4, e * (W / 2 + 0.6) + 0.4, low, 0.65, 0.18, 0.68, STONE); block(m, f, e * (W / 2 + 0.6) - 0.38, e * (W / 2 + 0.6) + 0.38, top - 0.32, top, 0.18, 0.64, STONE);
    for (let i = 0; i < (mid ? 4 : 3); i++) { const y = 1.05 + i * 0.78; block(m, f, e * (W / 2 + 0.6) - 0.37, e * (W / 2 + 0.6) + 0.37, y, y + 0.36, 0.18, 0.62, STONE); }
  }
  block(m, f, -e0 - 0.08, e0 + 0.08, top, top + 0.34, 0, 0.66, STONE); m.trim(f, [[e0 + 0.1, top + 0.34], [-e0 - 0.1, top + 0.34]], [[0, 0], [0.03, 0.7], [0.12, 0.88], [0.18, 0.88], [0.24, 0]], STONE);
  const rise = mid ? 1.05 : 0.75, y1 = top + 0.58, bow = Array.from({ length: 11 }, (_, i): P2 => { const t = i / 5 - 1; return [-t * (e0 + 0.05), y1 + rise * (1 - t * t)]; });
  m.panel(f, [[-e0, y1], [e0, y1], ...bow.slice(1, -1)], 0.14, STONE); m.trim(f, bow, [[-0.04, 0.12], [0, 0.55], [0.12, 0.72], [0.18, 0.72], [0.22, 0]], STONE);
  if (mid) { const q = V(0, 0, 0.42).applyMatrix4(f); m.box(q.x, q.z, 0.8, 0.8, y1 + rise, y1 + rise + 0.4, STONE); m.loft(q.x, q.z, [[0.36, y1 + rise + 0.4], [0.12, y1 + rise + 2.5], [0, y1 + rise + 2.75]], 4, STONE, Math.PI / 4); }
  m.fine(() => {
    shield(m, tr(f, 0, y1 + 0.42, 0.16), mid ? 0.6 : 0.45, '#a58d6c', '#8a7354', 0); block(m, f, -0.2, 0.2, H - 0.25, H + 0.45, 0.18, 0.42, STONE);
    if (!mid) for (const e of [-1, 1]) { const c = V(e * (e0 - 0.35), 0, 0.3).applyMatrix4(f); m.box(c.x, c.z, 0.55, 0.55, y1 + 0.05, y1 + 0.55, STONE); m.loft(c.x, c.z, [[0.24, y1 + 0.55], [0.1, y1 + 1.6], [0.13, y1 + 1.7], [0, y1 + 1.85]], 6, STONE); volute(m, tr(f, e * (e0 - 0.75), y1 + 0.75, 0.12), 0.24, 0.12, STONE, 1.3, -e); }
    if (!open) { block(m, f, -0.05, 0.05, 0, H - 0.05, -0.5, -0.38, DOOR); block(m, f, -W / 2, W / 2, H - W / 2 - 0.08, H - W / 2 + 0.08, -0.5, -0.38, DOOR); for (const e of [-1, 1]) for (let i = 0; i < 3; i++) m.trim(tr(f, e * W / 4, 0.25 + i * (H - W / 2) / 3.2, -0.5), slab(W * 0.34, 0, (H - W / 2) / 3.8), [[0, 0], [0, 0.05], [0.06, 0.05], [0.09, 0]], DOOR, true); }
  });
  return o;
}

function side(m: Mason, w: Wall): void {
  const { f, m: g } = wallFrame(w.a, w.b), L = f.len, low = -m.under, holes: P2[][] = [], cut: number[] = [], open = (s: number, y: number): P2[] => (w.id.startsWith('court2') ? plain(m, g, s, y) : win(m, g, s, y));
  w.axes.forEach((s, i) => {
    holes.push(open(s, Y.first));
    if (i === w.relief) { // reliéf s nikou mezi okny druhého patra
      const c = tr(g, -s, Y.second - 0.2), n = shift(roundArch(0.95, 1.4, 8), 0, 0.75); m.wall(c, slab(1.9, 0, 3.25), [n], STONE, 0.12); m.reveal(c, slab(1.9, 0, 3.25), 0, 0.12, STONE); m.reveal(c, n, 0.12, -0.28, STONE); m.panel(c, n, -0.27, STONE);
      m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(c, e * 0.7, 2.85, 0.12), 0.2, 0.09, STONE, 1.3, e); volute(m, tr(c, e * 0.7, 0.4, 0.12), 0.2, 0.09, STONE, 1.3, -e); leaf(m, tr(c, e * 0.72, 1.2, 0.12), 0.3, 0.8, 0.14, STONE); } });
      const q = V(0, 0, -0.05).applyMatrix4(c); m.loft(q.x, q.z, [[0.22, Y.second + 0.6], [0.26, Y.second + 1], [0.2, Y.second + 1.45], [0.08, Y.second + 1.55]], 8, STONE, 0, true); m.ball(q.x, Y.second + 1.7, q.z, 0.13, STONE, 8);
    } else holes.push(open(s, Y.second));
    if (w.ground === 'arches') holes.push(arch(m, g, s, w.id === 'east' ? -0.4 : 0));
    else if (w.ground === 'barred' && !w.portals?.includes(i)) holes.push(small(m, g, s));
  });
  for (const i of w.portals ?? []) { const s = w.axes[i]; holes.push(shift(portal(m, g, s, i === 9, i === 16).map(([x, y]): P2 => [x, Math.max(y, low + 0.01)]), -s, 0)); cut.push(s); }
  m.wall(g, [[-L, low], [0, low], [0, Y.eaves], [-L, Y.eaves]], holes, PLASTER);
  if (w.ground === 'none') return;
  const run = (y: number, profile: Profile, gaps: number[] = []): void => { let s0 = 0; for (const c of [...gaps].sort((p, q) => p - q)) { m.trim(g, [[-s0, y], [-c + 2.35, y]].map(([x, v]): P2 => [x, v]), profile, TRIM); s0 = c + 2.35; } m.trim(g, [[-s0, y], [-L, y]], profile, TRIM); };
  run(Y.band, [[0, 0], [0.02, 0.06], [0.34, 0.06], [0.38, 0.16], [0.46, 0.2], [0.52, 0]], cut); run(Y.string, [[0, 0], [0.02, 0.06], [0.24, 0.06], [0.28, 0.14], [0.36, 0.18], [0.42, 0]]);
  if (w.id === 'front') run(0.02, [[-3, 0.08], [0.55, 0.08], [0.6, 0]], cut);
  if (w.columns) for (let i = 0; i <= w.axes.length; i++) { // polosloupy tří řádů nad sebou
    const s = Math.min(L - 0.35, Math.max(0.35, i / w.axes.length * L)), c = V(-s, 0, 0.08).applyMatrix4(g);
    for (const [y0, y1, r] of [[0, Y.band, 0.32], [Y.band + 0.55, Y.string, 0.27], [Y.string + 0.45, Y.cornice, 0.25]]) { m.loft(c.x, c.z, [[r * 1.05, y0 + 0.42], [r * 0.9, y1 - 0.34]], 10, TRIM, 0, true); block(m, tr(g, -s, 0), -r * 1.3, r * 1.3, y0, y0 + 0.42, 0, r + 0.2, TRIM); block(m, tr(g, -s, 0), -r * 1.3, r * 1.3, y1 - 0.34, y1, 0, r + 0.2, TRIM); }
  }
  for (const i of w.dormers) dormer(m, g, w.axes[0] + i * (w.axes[1] - w.axes[0]), w.id === 'front' ? 0.86 : 0.7);
}

/** konzolová římsa, žlab a předsunutá řada tašek */
function eaves(m: Mason, path: XZ[], closed: boolean): void {
  const n = path.length, mid: XZ = [(path[n - 1][0] + path[0][0]) / 2, (path[n - 1][1] + path[0][1]) / 2], p = closed ? [mid, ...path, mid] : path, y = Y.cornice, h = 14.92 - y;
  m.course(p, [[0, 0], [0.06, 0.03], [0.08, 0.2], [0.16, 0.24], [0.18, 0.62], [0.26, 0.68], [0.28, h * 0.72], [0.62, h * 0.76], [0.64, h * 0.9], [0.74, h * 0.94], [0.76, h]], y, TRIM, false); m.course(p, [[0.72, 0], [0.82, 0.05], [0, 0.38]], 14.92, TILES, false);
  for (let i = 0; i + 1 < p.length; i++) { const { f, m: w } = wallFrame(p[i], p[i + 1]), k = Math.round(f.len / 0.72); if (f.len > 1) m.fine(() => { for (let j = 0; j < k; j++) { const x = -(j + 0.5) / k * f.len; block(m, w, x - 0.12, x + 0.12, y + 0.68, y + h * 0.75, 0.2, 0.56, TRIM); } }); }
}

function roof(m: Mason): void {
  const v = ([x, y, z]: P3) => V(x, y, z);
  for (const q of ROOF) if (q.length === 4) { m.tri(v(q[0]), v(q[1]), v(q[2]), TILES); m.tri(v(q[0]), v(q[2]), v(q[3]), TILES); } else m.tri(v(q[0]), v(q[1]), v(q[2]), TILES);
  // hřebenáče na hranách, které stoupají nebo leží na hřebeni
  const seen = new Set<string>();
  for (const q of ROOF) q.forEach((a, i) => { const b = q[(i + 1) % q.length], id = [a, b].map((c) => c.join()).sort().join('|'); if (Math.max(a[1], b[1]) < 15.5 && a[1] > 10 || (a[1] === 9.3 && b[1] === 9.3) || seen.has(id)) return; seen.add(id); m.rod(v(a), v(b), 0.12, RIDGE, 6); });
  for (const [x, z, y, w, d] of CHIMNEYS) { // komín se dvěma klenutými hlavami
    const wide = w > d, L = Math.max(w, d), t = Math.min(w, d); m.box(x, z, w, d, y - 5, y - 0.75, LIME); m.course([[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]], [[0, 0], [0.05, 0.04], [0.14, 0.14], [0.14, 0.22], [0, 0.28]], y - 0.95, LIME);
    for (const e of [-1, 1]) { const f = at(x + (wide ? e * L / 4 : 0), y - 0.75, z + (wide ? 0 : e * L / 4), wide ? 0 : Math.PI / 2), o = roundArch(L / 2, 0.4, 8), q = shift(roundArch(L / 2 - 0.22, 0.3, 8), 0, 0.05); m.plate(f, o, [q], -t / 2, t / 2, LIME, true); m.reveal(f, o, -t / 2, t / 2, LIME); }
  }
}

function sala(m: Mason): void {
  const { f, m: g } = wallFrame(SALA.a, SALA.b), L = f.len, r = SALA.half, h = SALA.spring, d = SALA.depth, low = Y.garden - 1.2, ent = SALA.entablature, holes: P2[][] = [];
  const ends = [SALA.axes[0] - r - 1.2, (SALA.axes[0] + SALA.axes[1]) / 2, (SALA.axes[1] + SALA.axes[2]) / 2, SALA.axes[2] + r + 1.2];
  for (const c of SALA.axes) {
    const o = roundArch(2 * r, h, 22), q = tr(g, -c, 0); holes.push(shift(o, -c, 0)); m.reveal(q, o, 0, -d, VAULT); m.panel(q, o, -d + 0.02, STUCCO);
    m.trim(q, half(r, 0, h, 24), [[0, 0], [0, 0.12], [0.22, 0.12], [0.26, 0.2], [0.62, 0.2], [0.7, 0.26], [0.78, 0.24], [0.8, 0]], LIME);
    block(m, q, -0.28, 0.28, h + r - 0.15, h + r + 0.85, 0, 0.36, TRIM); m.fine(() => { volute(m, tr(q, 0, h + r + 0.55, 0.36), 0.24, 0.08, TRIM, 1.2); leaf(m, tr(q, 0, h + r - 0.35, 0.34), 0.5, 0.8, 0.2, TRIM); });
    // klenební pasy a štuková pole, obecné lunety místo maleb
    for (const z of [-0.8, -d / 2, -d + 0.35]) m.trim(tr(q, 0, 0, z), half(r - 0.02, 0, h, 18).reverse(), [[0, -0.2], [0.1, -0.2], [0.1, 0.2], [0, 0.2]], STUCCO);
    m.panel(q, [...half(r - 0.55, 0, h + 0.3, 16)], -d + 0.06, FIELD); m.trim(tr(q, 0, 0, -d + 0.02), half(r - 0.55, 0, h + 0.3, 16), LINE, STUCCO); m.trim(tr(q, 0, 0, -d + 0.02), [[r, h - 0.35], [-r, h - 0.35]], [[0, 0], [0.05, 0.1], [0.2, 0.2], [0.35, 0.32], [0.42, 0]], STUCCO);
    // vstup v ose a dvě niky
    const b = tr(q, 0, 0, -d + 0.04), door = roundArch(1.9, 3.2, 10); m.panel(b, door, 0.03, DARK); m.trim(b, jambs(door).slice(0, -1), [[0, 0], [0, 0.14], [0.26, 0.16], [0.32, 0]], TRIM); gable(m, tr(b, 0, 4.75), 2.9, 0.8, 0.35);
    for (const e of [-1, 1]) { const n = shift(roundArch(1.1, 1.7, 8), e * 2.55, 1.5); m.panel(b, n, 0.03, { ...FIELD, color: '#6d5c4a' }); m.trim(b, jambs(n).slice(0, -1), LINE, TRIM); block(m, b, e * 2.55 - 0.8, e * 2.55 + 0.8, 1.2, 1.42, 0, 0.22, TRIM); m.trim(b, slab(1.5, 5, 7.6).map(([x, y]): P2 => [x + e * 2.4, y]), LINE, STUCCO, true); }
    m.fine(() => { m.panel(b, slab(2.6, 6.2, 8.6), 0.03, FIELD); m.trim(b, slab(2.6, 6.2, 8.6), LINE, TRIM, true); for (const e of [-1, 1]) { volute(m, tr(b, e * 1.05, 5.65, 0.05), 0.3, 0.12, TRIM, 1.4, e); scroll(m, q, -r + 0.6, r - 0.6, h - 1.05, 0.6, -d + 0.06); } });
  }
  m.wall(g, [[-L, low], [0, low], [0, Y.eaves], [-L, Y.eaves]], holes, STUCCO);
  for (const [i, c] of ends.entries()) {
    const q = tr(g, -c, 0), W = 1.2;
    block(m, q, -W, W, ent, ent + 0.55, -0.3, 0.62, TRIM); m.trim(tr(q, 0, 0, 0), [[W, ent + 0.55], [-W, ent + 0.55]], [[0, 0.5], [0.5, 0.52], [0.56, 0.62], [0.9, 0.7], [1, 0.95], [1.16, 1], [1.22, 0.6], [1.22, 0]], TRIM); for (const e of [-1, 1]) block(m, q, e * W - 0.02, e * W + 0.02, ent + 0.55, h - 0.25, 0, 0.62, TRIM);
    for (const e of [-1, 1]) for (const z of [0.42]) { const p = V(e * SALA.pair, 0, z).applyMatrix4(q); m.box(p.x, p.z, 1.06, 1.06, 0, 0.86, TRIM, f.yaw); m.box(p.x, p.z, 1.16, 1.16, 0.86, SALA.order, TRIM, f.yaw); turned(m, p.x, p.z, SALA.order, [[0.56, 0], [0.56, 0.12], [0.6, 0.2], [0.54, 0.28], [0.46, 0.32], [SALA.r, 0.4], [0.42, 2.4], [0.36, 6.35], [0.42, 6.42], [0.37, 6.5], [0.38, 6.72], [0.52, 6.92]], SHAFT, 20); m.box(p.x, p.z, 1.12, 1.12, ent - 0.28, ent, TRIM, f.yaw); }
    // štukové cvikly nad sloupy
    if (i && i < 3) m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(q, e * 0.36, 12.6, 0.04), 0.34, 0.12, TRIM, 1.5, e); leaf(m, tr(q, e * 0.95, 13.1, 0.04).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.9)), 0.4, 1, 0.16, TRIM); } shield(m, tr(q, 0, 13.6, 0.05), 0.7, '#cdb695', '#b29a78', 0); });
  }
  // podlaha, zábradlí a schodiště do zahrady
  const mid = SALA.axes[1], P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(g), Z = 2.1; block(m, g, -L, 0, low, 0, 0, Z, STONE); m.trim(tr(g, 0, 0, Z), [[0, -0.3], [-L, -0.3]], [[0, 0], [0.05, 0.08], [0.2, 0.12], [0.3, 0]], TRIM);
  const line = (s0: number, s1: number): XZ[] => [P(-s0, 0, Z - 0.3), P(-s1, 0, Z - 0.3)].map((q): XZ => [q.x, q.z]); rail(m, line(0.4, mid - 3.1), 0, 0.98, false, TRIM, 0.34); rail(m, line(mid + 3.1, L - 0.4), 0, 0.98, false, TRIM, 0.34);
  for (let i = 0; i < 14; i++) block(m, g, -mid - 2.8, -mid + 2.8, low, -(i + 1) * 0.17, Z + i * 0.3, Z + (i + 1) * 0.3, STONE);
  for (const e of [-1, 1]) block(m, g, -mid + e * 2.95 - 0.2, -mid + e * 2.95 + 0.2, low, 0.1, Z, Z + 0.9, STONE);
  const { m: end, f: side1 } = wallFrame(SALA.b, [34.5, 61.5]); m.wall(end, [[-side1.len, low], [0, low], [0, Y.eaves], [-side1.len, Y.eaves]], [], PLASTER);
  m.course([SALA.a, SALA.b, [34.5, 61.5]], [[0, 0], [0.06, 0.05], [0.12, 0.18], [0.3, 0.26], [0.34, 0.4], [0.62, 0.48], [0.66, 0.62], [0, 0.72]], 14.62, TRIM, false);
  for (const c of SALA.dormers) dormer(m, g, c, 0.8);
}

function lowWing(m: Mason): void {
  const { f, m: g } = wallFrame(LOW.a, LOW.b), L = f.len, low = Y.garden - 1.2, n = LOW.bays, [ax, az] = LOW.a, [bx, bz] = LOW.b, x = LOW.back, holes: P2[][] = [], hs = LOW.spring - Y.garden - 0.6;
  for (let i = 0; i < n; i++) { const c = tr(g, -(i + 0.5) / n * L, Y.garden), o = shift(roundArch(LOW.w, hs, 12), 0, 0.15); m.reveal(c, o, 0, -0.25, PLASTER); m.panel(c, o, -0.24, LIME); m.trim(c, jambs(o).slice(0, -1), LINE, TRIM); holes.push(shift(o, -(i + 0.5) / n * L, Y.garden));
    const q = tr(g, -(i + 0.5) / n * L, LOW.y - 1.1), p = slab(0.95, 0, 0.9); m.reveal(q, p, 0, -0.25, TRIM); m.panel(q, p, -0.23, GLASS); m.trim(q, p, LINE, TRIM, true); holes.push(shift(p, -(i + 0.5) / n * L, LOW.y - 1.1)); }
  for (let i = 0; i <= n; i++) { const c = tr(g, -Math.min(L - 0.3, Math.max(0.3, i / n * L)), 0); block(m, c, -0.26, 0.26, Y.garden, LOW.ledge - 0.5, 0, 0.12, TRIM); block(m, c, -0.34, 0.34, LOW.ledge - 0.72, LOW.ledge - 0.5, 0, 0.2, TRIM); }
  m.wall(g, [[-L, low], [0, low], [0, LOW.top + 0.3], [-L, LOW.top + 0.3]], holes, PLASTER); m.trim(g, [[0, LOW.ledge - 0.5], [-L, LOW.ledge - 0.5]], [[0, 0], [0.02, 0.14], [0.26, 0.14], [0.36, 0.3], [0.46, 0.34], [0.5, 0]], TRIM); m.trim(g, [[0, LOW.tile - 0.1], [-L, LOW.tile - 0.1]], [[0, 0], [0.02, 0.46], [0.06, 0.48], [0.3, 0]], TILES); m.trim(g, [[0, LOW.top], [-L, LOW.top]], [[0, 0], [0.06, 0.14], [0.2, 0.24], [0.3, 0.26], [0.34, 0]], TRIM);
  // laločnatá koruna zdi
  const k = 12, w = L / k; for (let i = 0; i < k; i++) { const c = tr(g, -(i + 0.5) * w, LOW.top + 0.3), o: P2[] = [[-w / 2, 0], [w / 2, 0], [w / 2, 0.3], ...half(w * 0.36, 0, 0.45, 8), [-w / 2, 0.3]]; m.plate(c, o, [], -0.3, 0, PLASTER, true); m.reveal(c, o, -0.3, 0, TRIM); }
  const flat: Stone = { ...STUCCO, color: '#b9a98f' }; m.quad(V(x, LOW.top, az), V(x, LOW.top, bz), V(bx, LOW.top, bz), V(ax, LOW.top, az), flat); m.quad(V(x, LOW.top, 61.6), V(x, LOW.top, 66.3), V(50.1, LOW.top, 66.3), V(50, LOW.top, 61.6), flat);
  for (const [a, b] of [[LOW.b, [28, 84.5]], [[50.1, 66.2], LOW.a], [[50, 61.6], [50.1, 66.2]], [[28, 84.5], [27.4, 62.8]], [[24.4, 62.8], [43.6, 62.8]]] as [XZ, XZ][]) { const { f: q, m: c } = wallFrame(a, b); m.wall(c, [[-q.len, low], [0, low], [0, LOW.top + 0.05], [-q.len, LOW.top + 0.05]], [], PLASTER); m.trim(c, [[0, LOW.top - 0.4], [-q.len, LOW.top - 0.4]], [[0, 0], [0.06, 0.1], [0.2, 0.24], [0.4, 0.34], [0.44, 0]], TRIM); }
}

export function wallenstein(m: Mason): void {
  centerMason(m, CENTER);
  for (const w of WALLS) side(m, w);
  for (const e of EAVES) eaves(m, e.path, e.closed);
  roof(m); sala(m); lowWing(m);
  // nárožní armatura průčelí do náměstí
  const { f, m: g } = wallFrame(WALLS[0].a, WALLS[0].b), n = 17; for (let i = 0; i < n; i++) { const w = i % 2 ? 0.8 : 1.25, y = 0.75 + i * 0.75; if (y + 0.66 < Y.cornice) { block(m, g, -w, 0, y, y + 0.68, 0, 0.06, TRIM); block(m, g, -f.len, -f.len + w, y, y + 0.68, 0, 0.06, TRIM); } }
}
