// Rudolfinum podrobně (Josef Zítek a Josef Schulz 1876–1884). Půdorys, výšky a osy sdílí s běžným modelem přes
// world/rudolfinumPlan.ts. Bosované přízemí, iónský řád na lodžiích a na vypjatém průčelí, kuželkové atiky se sochami, síň
// s malovanými poli a černozlatou mříží, měděné střechy, kandelábry s génii. Sochy ze sady `muzeum` (obecné postavy).
import * as THREE from 'three';
import {
  ATTICS, COACH, DOME, HALL, LAMPS, MASTS, PIANO, PIERS, PLAN, PLATEAU, RIVER, ROOF, SIDES, STATUES, STEPS, WIN, Y, box as ring, frame, outset, type Side, type Win, type WinKind, type XZ,
} from '../../rudolfinumPlan';
import { COPPER, CLEAR as GLASS, GOLD, IRON, hipRoof, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, leaf, star, turned, volute } from './ornament';
import { FRAME, V, block, bud, palace, scaled, tr, wallFrame } from './palace';
import { place, type Statues } from './statues';

const STONE: Stone = { color: '#c1b9a8', kind: KIND.ashlar, soot: 0.14 }, RUSTIC: Stone = { color: '#b5ad9c', soot: 0.2 }, TRIM: Stone = { color: '#c9c2b1', soot: 0.18 }, SHAFT: Stone = { color: '#b1a897', soot: 0.24 };
const GRANITE: Stone = { color: '#a29c92', kind: KIND.granite, soot: 0.2 }, FIGURE: Stone = { color: '#6d6558', soot: 0.45 }, BRONZE: Stone = { color: '#4f4a3e', kind: KIND.bronze, metal: 0.55, rough: 0.5 };
const WOOD: Stone = { color: '#4a3026', layer: LAYER.wood }, LEAD: Stone = { color: '#6b7276', layer: LAYER.slate, rough: 0.5 }, PANE: Stone = { color: '#8ba3ae', kind: KIND.paint, rough: 0.14, metal: 0.2 }, FIELD: Stone = { color: '#81725f', kind: KIND.paint, rough: 0.95 }, PATTERN: Stone = { color: '#cec4b1', soot: 0.1 }, LAMP: Stone = { color: '#efe6cc', kind: KIND.glass, rough: 0.15, soot: 1 };
const { gable, rustication, rail, cornice } = palace({ rustic: RUSTIC, trim: TRIM });

const turn = (a: number) => new THREE.Matrix4().makeRotationZ(a);
const shape = (w: Win): P2[] => w.top === 'round' ? roundArch(w.w, w.h - w.w / 2, 14) : slab(w.w, 0, w.h);
const span = (len: number, y0: number, y1: number): P2[] => [[-len, y0], [0, y0], [0, y1], [-len, y1]];
const P = (q: XZ, y: number) => V(q[0], y, q[1]);
const lerp = (p: XZ[], q: XZ[], t: number): XZ[] => p.map(([x, z], i) => [x + (q[i][0] - x) * t, z + (q[i][1] - z) * t]);
const skirt = (m: Mason, low: XZ[], y0: number, high: XZ[], y1: number, s: Stone): void => low.forEach((p, i) => { const j = (i + 1) % low.length; m.quad(P(p, y0), P(high[i], y1), P(high[j], y1), P(low[j], y0), s); });
/** socha s hrubší podobou do dálky; `small` = vysoko, stačí hrubá i zblízka */
function figure(m: Mason, st: Statues, id: string, f: THREE.Matrix4, s: Stone, small = false): void {
  m.fine(() => place(m, st, small ? `${id}~` : id, f, s)); m.far(() => place(m, st, `${id}~`, f, s));
}
const urn = (m: Mason, x: number, z: number, y: number): void => { m.box(x, z, 0.56, 0.56, y, y + 0.18, TRIM); turned(m, x, z, y + 0.18, [[0.2, 0], [0.1, 0.1], [0.12, 0.16], [0.3, 0.3], [0.4, 0.5], [0.4, 0.62], [0.28, 0.72], [0.36, 0.8], [0.34, 0.86], [0.08, 0.92], [0.05, 1.02]], TRIM, 14); };

/** iónská hlavice: hrdlo, vejcovec, dva páry volut a abakus; `y1` spodek kladí */
function ionic(m: Mason, x: number, z: number, y1: number, r: number, yaw: number): void {
  const f = at(x, y1, z, yaw);
  m.loft(x, z, [[r, y1 - 0.62], [r * 1.02, y1 - 0.42], [r * 1.3, y1 - 0.24], [r * 1.2, y1 - 0.16]], 16, TRIM);
  m.box(x, z, r * 2.75, r * 2.75, y1 - 0.12, y1, TRIM, yaw); m.box(x, z, r * 2.5, r * 2.2, y1 - 0.24, y1 - 0.12, TRIM, yaw);
  m.fine(() => { for (const q of [0, Math.PI]) for (const e of [-1, 1]) volute(m, f.clone().multiply(at(0, 0, 0, q)).multiply(at(e * r * 1.12, -0.36, r * 1.02)), r * 0.5, 0.12, TRIM, 1.5, e); });
}
/** sloup hlavního řádu na podstavci: patka, dřík s kanelurami, iónská hlavice */
function column(m: Mason, x: number, z: number, yaw: number, r = 0.4): void {
  const foot = Y.base + r * 0.92, neck = Y.order - 0.6, n = 40;
  m.box(x, z, r * 2.6, r * 2.6, Y.floor, Y.base - 0.12, TRIM, yaw); m.box(x, z, r * 3, r * 3, Y.base - 0.14, Y.base, TRIM, yaw); turned(m, x, z, Y.base, ATTIC_BASE, TRIM, 18, r);
  const p = (k: number, y: number, i: number) => { const t = i / n * Math.PI * 2, q = r * k * (i % 2 ? 0.92 : 1); return V(x + Math.sin(t) * q, y, z + Math.cos(t) * q); };
  for (let i = 0; i < n; i++) m.quad(p(1, foot, i), p(1, foot, i + 1), p(0.86, neck, i + 1), p(0.86, neck, i), SHAFT);
  ionic(m, x, z, Y.order, r * 0.86, yaw);
}
/** bosovaný sloup přízemí: střídavě vystouplé a zapuštěné bubny */
function banded(m: Mason, x: number, z: number, y0: number, y1: number, r: number, yaw: number): void {
  m.box(x, z, r * 2.7, r * 2.7, y0, y0 + 0.3, TRIM, yaw); m.box(x, z, r * 2.6, r * 2.6, y1 - 0.22, y1, TRIM, yaw);
  const n = Math.round((y1 - y0 - 0.6) / 0.55), h = (y1 - y0 - 0.6) / n, prof: P2[] = [[r * 1.2, y0 + 0.3], [r * 1.1, y0 + 0.38]];
  for (let i = 0; i < n; i++) { const y = y0 + 0.38 + i * h, q = r * (i % 2 ? 1.1 : 0.96); prof.push([q, y + 0.02], [q, y + h - 0.03]); }
  m.loft(x, z, [...prof, [r * 1.15, y1 - 0.22]], 18, SHAFT, 0, true);
}
/** pilastr s iónskou hlavicí */
function pilaster(m: Mason, w: THREE.Matrix4, s: number, width = 0.72): void {
  const f = tr(w, -s, 0), z = 0.14, h = width / 2;
  block(m, f, -h - 0.12, h + 0.12, Y.floor, Y.base - 0.12, 0, z + 0.12, TRIM); block(m, f, -h - 0.16, h + 0.16, Y.base - 0.12, Y.base, 0, z + 0.16, TRIM);
  block(m, f, -h - 0.08, h + 0.08, Y.base, Y.base + 0.26, 0, z + 0.08, TRIM); block(m, f, -h, h, Y.base + 0.26, Y.order - 0.12, 0, z, TRIM); block(m, f, -h - 0.14, h + 0.14, Y.order - 0.12, Y.order, 0, z + 0.14, TRIM);
  m.fine(() => { for (const e of [-1, 1]) volute(m, tr(f, e * h * 0.95, Y.order - 0.34, z), 0.2, 0.1, TRIM, 1.5, e); m.trim(tr(f, 0, Y.order - 0.62), [[-h, 0], [h, 0]], [[0, z], [0.03, z + 0.05], [0.07, z + 0.05], [0.1, z]], TRIM); });
}

/** okno nebo dveře jedné osy; vrátí otvor do stěny */
function opening(m: Mason, f0: THREE.Matrix4, s: number, kind: WinKind): P2[] | null {
  const w: Win = WIN[kind], o = shape(w), f = tr(f0, -s, w.y), h = w.h, W = w.w / 2, depth = kind === 'door' ? 0.7 : 0.38;
  if (kind === 'blind') { m.trim(f, o, [[-0.06, 0], [-0.04, 0.05], [0.05, 0.05], [0.07, 0]], TRIM, true); return null; }
  m.reveal(f, o, 0, -depth, TRIM); m.panel(f, o, -depth + 0.02, kind === 'door' ? WOOD : GLASS);
  if (kind === 'ground' || kind === 'door') { // klenáky v bosáži
    m.fine(() => { const n = 9; for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * Math.PI, g = f.clone().multiply(at(0, h - W, 0)).multiply(turn(a - Math.PI / 2)), k = W * Math.PI / n * 0.92, key = i === 4; block(m, g, -k / 2, k / 2, W + 0.03, W + (key ? 0.72 : 0.56), 0, key ? 0.2 : 0.13, key ? TRIM : RUSTIC); } });
    m.far(() => m.trim(f, jambs(o).slice(1, -2), [[0, 0], [0, 0.13], [0.55, 0.13], [0.57, 0]], RUSTIC));
  } else if (kind !== 'cellar') m.trim(f, jambs(o).slice(0, w.top ? -1 : undefined), FRAME, TRIM);
  if (kind === 'ground' || kind === 'piano') block(m, f, -W - 0.32, W + 0.32, -0.28, 0, 0, 0.24, TRIM);
  if (w.hood) { gable(m, tr(f, 0, h + 0.42), w.w + 0.7, 0.6, 0.36); block(m, f, -W - 0.3, W + 0.3, h + 0.24, h + 0.42, 0, 0.16, TRIM); m.fine(() => { for (const e of [-1, 1]) block(m, f, e * (W + 0.17) - 0.11, e * (W + 0.17) + 0.11, h - 0.35, h + 0.3, 0, 0.2, TRIM); }); }
  m.fine(() => {
    const bar = (x0: number, x1: number, y0: number, y1: number, t = 0.07) => block(m, f, x0, x1, y0, y1, -depth, -depth + t, WOOD), spring = w.top ? h - W : h;
    if (kind === 'cellar') { for (let i = 1; i < 7; i++) { const x = -W + i / 7 * w.w; m.rod(V(x, 0, -0.12).applyMatrix4(f), V(x, h, -0.12).applyMatrix4(f), 0.02, IRON, 4); } return; }
    if (kind === 'door') { // prosklená křídla s nadsvětlíkem
      m.panel(f, shift(roundArch(w.w * 0.84, 0, 10), 0, spring + 0.08), -depth + 0.05, GLASS); for (const e of [-1, 1]) m.panel(f, shift(slab(W * 0.66, 1.1, spring - 0.3), e * W * 0.48, 0), -depth + 0.05, GLASS);
      bar(-0.06, 0.06, 0, h - 0.08, 0.12); bar(-W, W, spring - 0.12, spring + 0.06, 0.14); return;
    }
    bar(-0.055, 0.055, 0, h - (w.top ? 0.1 : 0), 0.1); bar(-W, -W + 0.09, 0, spring); bar(W - 0.09, W, 0, spring); bar(-W, W, 0, 0.12);
    if (kind === 'arch' || kind === 'bow') { bar(-W, W, spring - 0.09, spring + 0.09, 0.13); bar(-W, W, h * 0.36, h * 0.36 + 0.07); for (const e of [-1, 1]) bar(e * W * 0.52 - 0.03, e * W * 0.52 + 0.03, 0, spring); } else bar(-W, W, h * 0.6, h * 0.6 + 0.1, 0.1);
  });
  if (kind === 'arch' || kind === 'bow') m.fine(() => { // klenák s hlavicí a rozetami v cviklech
    leaf(m, tr(f, 0, h - 0.1, 0.1), 0.36, 0.62, 0.22, TRIM); block(m, f, -0.17, 0.17, h - 0.06, h + 0.42, 0, 0.17, TRIM);
    if (kind === 'bow') for (const e of [-1, 1]) { m.trim(f, ellipse(e * (W - 0.02), h - 0.16, 0.24, 0.24, 14), [[-0.03, 0], [0, 0.07], [0.05, 0.07], [0.07, 0]], TRIM, true); bud(m, tr(f, e * (W - 0.02), h - 0.32, 0.01), 0.24, 0.32, 0.09, TRIM); }
  });
  return shift(o, -s, w.y);
}

/** jedna stěna: sokl s okny suterénu, bosované přízemí, patro s řádem, atika */
function wing(m: Mason, s: Side, i: number): void {
  const { f, m: low } = wallFrame(s.a, s.b), pa = PIANO[i], { f: g, m: up } = wallFrame(pa, PIANO[(i + 1) % PIANO.length]), ds = (pa[0] - s.a[0]) * f.u + (pa[1] - s.a[1]) * f.v;
  const lower: P2[][] = [], upper: P2[][] = [], cuts: [number, Win][] = [];
  for (const [t, kinds] of s.bays) for (const k of kinds) { const high = WIN[k].y > Y.floor, o = opening(m, high ? up : low, high ? t - ds : t, k); if (o) (high ? upper : lower).push(o); if (!high) cuts.push([t, WIN[k]]); }
  m.wall(low, span(f.len, -m.under, Y.band), lower, STONE); m.wall(up, span(g.len, Y.floor, Y.order), upper, STONE);
  rustication(m, low, f.len, cuts, Y.string + 0.12, Y.band - 0.2);
  for (const y of [2.35, 3.05]) if (f.len > 2) m.fine(() => { let x = 0; for (const [c, w] of [...cuts.filter(([, w]) => w.y < 3).sort((p, q) => p[0] - q[0]), [f.len + 1, { w: 2, y: 0, h: 0 }] as [number, Win]]) { const a = c - w.w / 2 - 0.05; if (a - x > 0.2) block(m, low, -Math.min(a, f.len), -x, y, y + 0.05, 0, 0.025, RUSTIC); x = c + w.w / 2 + 0.05; } });
  const pt = (t: number, d: number): XZ => [s.a[0] + t * f.u + d * f.v, s.a[1] + t * f.v - d * f.u], inset = -0.42;
  for (const t of s.columns) { const [x, z] = pt(t, inset); column(m, x, z, f.yaw); if (s.part === 'bow') { const [q, r] = pt(t, 0.14); banded(m, q, r, Y.string, Y.band - 0.02, 0.44, f.yaw); } }
  if (s.columns.length) { const e = [...new Set([0, ...s.columns, f.len])].sort((p, q) => p - q); for (let j = 0; j + 1 < e.length; j++) if (e[j + 1] - e[j] > 1.4) rail(m, [pt(e[j] + 0.52, inset), pt(e[j + 1] - 0.52, inset)], Y.floor, 1.1, false, TRIM, 0.32); }
  for (const t of s.pilasters) pilaster(m, up, t - ds);
  // atika: kuželky mezi sloupky, vázy nad sloupy a pilastry
  if (s.part === 'return' || s.part === 'link') { if (f.len > 1.5) rail(m, [pt(0.3, -0.25), pt(f.len - 0.3, -0.25)], Y.cornice, Y.rail - Y.cornice, false); return; }
  rail(m, [pt(0.25, -0.25), pt(f.len - 0.25, -0.25)], Y.cornice, Y.rail - Y.cornice - 0.05, false, TRIM, 0.36);
  if (s.part === 'gallery' || s.part === 'bow' || s.part === 'rearWing') for (const t of s.part === 'rearWing' ? s.pilasters : s.columns) { const [x, z] = pt(t, -0.25); m.box(x, z, 0.62, 0.62, Y.cornice, Y.rail + 0.02, TRIM, f.yaw); urn(m, x, z, Y.rail); }
}

/** malované pole síně: tmavá plocha, světlý rám, věnec a rozviliny */
function painted(m: Mason, f: THREE.Matrix4, w: number, h: number, seed: number): void {
  m.panel(f, slab(w, 0, h), 0.02, FIELD); m.trim(f, slab(w, 0, h), [[-0.04, 0], [0, 0.07], [0.12, 0.07], [0.16, 0]], TRIM, true);
  m.fine(() => {
    m.trim(f, slab(w - 0.5, 0.25, h - 0.25), [[0, 0.02], [0.01, 0.045], [0.07, 0.045], [0.08, 0.02]], PATTERN, true);
    const c = tr(f, 0, h / 2, 0.03);
    if (seed % 2) { const o: P2[] = [[-0.42, 0.4], [-0.36, -0.12], [0, -0.52], [0.36, -0.12], [0.42, 0.4]]; m.panel(c, o, 0.02, PATTERN); for (const e of [-1, 1]) volute(m, tr(c, e * 0.3, 0.66), 0.22, 0.05, PATTERN, 1.3, e); }
    else { m.trim(c, ellipse(0, 0, 0.5, 0.5, 20), [[0, 0], [0.01, 0.05], [0.12, 0.05], [0.13, 0]], PATTERN, true); m.panel(c, ellipse(0, 0, 0.27, 0.33, 14), 0.03, PATTERN); }
    // vnitřní pás s růžicemi a úponky s listy po obou stranách medailonu
    m.trim(f, slab(w - 1.02, 0.52, h - 0.52), [[0, 0.02], [0.005, 0.035], [0.03, 0.035], [0.035, 0.02]], PATTERN, true);
    for (let i = 0; i < 9; i++) { const x = (i / 8 - 0.5) * (w - 0.76); for (const y of [0.385, h - 0.385]) star(m, tr(f, x, y, 0.03), 0.075, PATTERN, 4, 0.5); }
    for (let i = 1; i < 8; i++) { const y = 0.385 + i / 8 * (h - 0.77); for (const e of [-1, 1]) star(m, tr(f, e * (w - 0.76) / 2, y, 0.03), 0.075, PATTERN, 4, 0.5); }
    for (const e of [-1, 1]) for (const q of [-1, 1]) {
      volute(m, tr(c, e * w * 0.29, q * h * 0.2), 0.25, 0.05, PATTERN, 1.5, e * q); volute(m, tr(c, e * w * 0.17, q * h * 0.285), 0.15, 0.045, PATTERN, 1.3, -e * q);
      for (const [x, y, a, k] of [[0.2, 0.13, 0.7, 0.42], [0.37, 0.09, 1.5, 0.3], [0.33, 0.3, 2.3, 0.3], [0.08, 0.31, 0.2, 0.32]] as const) leaf(m, tr(c, e * w * x, q * h * y).multiply(turn(-e * (q > 0 ? a : Math.PI - a))), k * 0.5, k, 0.05, PATTERN);
    }
  });
}

/** Dvořákova síň: zdi s malovanými poli, římsa, měděná střecha, plošina s černozlatou mříží, nárožní pilíře */
function hall(m: Mason): void {
  for (let i = 0; i < HALL.length; i++) {
    const a = HALL[i], b = HALL[(i + 1) % HALL.length], { f, m: w } = wallFrame(a, b), n = Math.max(1, Math.round(f.len / 5.2));
    m.wall(w, span(f.len, Y.cornice, Y.hall - 0.6), [], STONE);
    if (i && f.len > 3.2) for (let j = 0; j < n; j++) painted(m, tr(w, -(j + 0.5) / n * f.len, 22.85), Math.min(3.1, f.len / n * 0.82), 3.35, i + j);
    for (let j = 0; j < (n > 1 ? n + 1 : 1); j++) { const x = Math.min(f.len - 0.4, Math.max(n > 1 ? 0.4 : 0, j / n * f.len)); block(m, w, -x - 0.3, -x + 0.3, 21.9, Y.hall - 0.7, 0, 0.1, TRIM); }
  }
  m.course(HALL, [[0, 0], [0.1, 0.03], [0.14, 0.2], [0.24, 0.3], [0, 0.4]], 21.9, TRIM); m.course(HALL, [[0, 0], [0.06, 0.03], [0.06, 0.2], [0, 0.22]], 26.35, TRIM);
  cornice(m, HALL, Y.hall - 0.85, Y.hall, 0.6, 0.62);
  const e0 = outset(HALL, 0.55), curve: [number, number][] = [[0, Y.hall], [0.22, Y.hall + 0.95], [0.5, Y.hall + 1.8], [0.78, Y.hall + 2.42], [1, Y.plateau]];
  for (let i = 1; i < curve.length; i++) skirt(m, lerp(e0, PLATEAU, curve[i - 1][0]), curve[i - 1][1], lerp(e0, PLATEAU, curve[i][0]), curve[i][1], COPPER);
  // stojaté drážky plechu a akroterie nad římsou
  m.fine(() => { for (let i = 0; i < e0.length; i++) { const j = (i + 1) % e0.length, len = frame(e0[i], e0[j]).len, n = Math.max(1, Math.round(len / 1.3)); for (let k = 0; k < n; k++) for (let c = 1; c < curve.length; c++) { const p = (r: number) => { const q = lerp(e0, PLATEAU, curve[r][0]), t = k / n; return V(q[i][0] + (q[j][0] - q[i][0]) * t, curve[r][1] + 0.02, q[i][1] + (q[j][1] - q[i][1]) * t); }; m.rod(p(c - 1), p(c), 0.03, COPPER, 4); } } });
  for (let i = 1; i < HALL.length; i++) { const { f, m: w } = wallFrame(HALL[i], HALL[(i + 1) % HALL.length]), n = Math.max(1, Math.round(f.len / 5.2)); for (let j = 0; j < n; j++) m.fine(() => { const g = tr(w, -(j + 0.5) / n * f.len, Y.hall + 0.42, 0.42); m.trim(g, ellipse(0, 0, 0.26, 0.26, 12), [[-0.02, 0.02], [0, 0.12], [0.12, 0.12], [0.14, 0.02]], IRON, true); m.ball(...V(0, 0, 0.05).applyMatrix4(g).toArray(), 0.16, GOLD, 8); for (let q = 0; q < 7; q++) bud(m, g.clone().multiply(turn((q - 3) * 0.6)).multiply(at(0, 0.3, 0)), 0.16, 0.24, 0.07, q % 2 ? GOLD : IRON); }); }
  m.prism(PLATEAU, Y.plateau - 0.2, Y.crown, IRON); m.course(PLATEAU, [[0, 0], [0.12, 0.05], [0.16, 0.2], [0, 0.26]], Y.crown - 0.26, IRON);
  for (let i = 0; i < PLATEAU.length; i++) {
    const { f, m: w } = wallFrame(PLATEAU[i], PLATEAU[(i + 1) % PLATEAU.length]), n = Math.max(1, Math.round(f.len / 1.75)), L = f.len, p = (x: number, y: number) => V(-x, y, 0).applyMatrix4(w), y0 = Y.crown + 0.12, y1 = Y.crownRail - 0.12;
    m.rod(p(0, y0), p(L, y0), 0.05, IRON, 5); m.rod(p(0, y1), p(L, y1), 0.06, IRON, 5); m.far(() => m.panel(w, span(L, y0, y1), 0, IRON));
    for (let j = 0; j < n; j++) { const c = L / n, x = (j + 0.5) * c; m.box(...(([q, , r]) => [q, r] as [number, number])(p(j * c, 0).toArray()), 0.14, 0.14, Y.crown, Y.crownRail, IRON, f.yaw);
      m.fine(() => { for (const e of [-1, 1]) volute(m, tr(w, -x + e * c * 0.22, (y0 + y1) / 2), c * 0.2, 0.06, GOLD, 1.6, e); m.rod(p(x - c / 2, y0), p(x + c / 2, y1), 0.025, IRON, 4); m.rod(p(x - c / 2, y1), p(x + c / 2, y0), 0.025, IRON, 4); }); }
    turned(m, ...PLATEAU[i], Y.crownRail, [[0.12, 0], [0.09, 0.08], [0.2, 0.25], [0.16, 0.42], [0.03, 0.55]], GOLD, 10);
  }
  for (const [x, z] of MASTS) { turned(m, x, z, Y.crownRail, [[0.16, 0], [0.12, 0.2], [0.22, 0.45], [0.12, 0.7], [0.06, 1.1], [0.05, 1.3]], GOLD, 10); m.rod(V(x, Y.crown, z), V(x, Y.mast, z), 0.045, IRON, 6, 0.012); }
  m.prism(ring(-4.3, 22.6, 4.3, 26.5), Y.crown, 32.4, LEAD); hipRoof(m, 0, 24.55, 8.6, 3.9, 5, 32.4, 32.95, PANE);
  for (const [x, z] of PIERS) { m.box(x, z, 1.6, 1.6, Y.hall - 0.2, Y.pier - 0.3, STONE); m.box(x, z, 1.85, 1.85, Y.hall, Y.hall + 0.35, TRIM); m.course(ring(x - 0.8, z - 0.8, x + 0.8, z + 0.8), [[0, 0], [0.08, 0.04], [0.12, 0.2], [0.28, 0.3], [0.3, 0.45], [-0.8, 0.5]], Y.pier - 0.5, TRIM); turned(m, x, z, Y.pier, [[0.42, 0], [0.4, 0.12], [0.2, 0.3], [0.06, 0.36]], IRON, 12); m.rod(V(x, Y.pier, z), V(x, Y.pier + 2.3, z), 0.03, IRON, 5, 0.01); }
}

/** střechy galerie, světlík, nástavby nároží s vavřínem, mansarda zadního rizalitu */
function gallery(m: Mason): void {
  const R = ROOF, D = R.dome, [ax] = R.apex, [c0, , c2] = R.curb, cz = (c0[1] + c2[1]) / 2;
  skirt(m, R.out, Y.cornice + 0.3, R.curb, Y.curb, LEAD); skirt(m, R.curb, Y.curb, R.curb, Y.glass, STONE); m.course(R.curb, [[0, 0], [0.12, 0.05], [0.3, 0.25], [0.32, 0.4], [0, 0.45]], Y.glass - 0.4, TRIM);
  hipRoof(m, ax, cz, c2[0] - c0[0], c2[1] - c0[1], R.glassRidge, Y.glass, Y.glassTop, PANE, true);
  m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i <= 16; i++) { const t = i / 16 * 2 - 1; m.rod(V(ax + e * c2[0], Y.glass + 0.04, cz + t * (c2[1] - c0[1]) / 2), V(ax, Y.glassTop + 0.04, cz + t * R.glassRidge / 2), 0.045, LEAD, 4); m.rod(V(ax + t * c2[0], Y.glass + 0.04, cz + e * (c2[1] - c0[1]) / 2), V(ax, Y.glassTop + 0.04, cz + e * R.glassRidge / 2), 0.045, LEAD, 4); } });
  m.prism(R.link, Y.cornice, R.linkY, STONE); hipRoof(m, 0, (R.link[0][1] + R.link[2][1]) / 2, 27, 10.2, 18, R.linkY, R.linkTop, LEAD); m.prism(R.studio, Y.cornice, R.studioTop, PANE);
  for (let i = 1; i < DOME.length; i++) { const a = lerp(D.p, D.top, DOME[i - 1][0]), b = lerp(D.p, D.top, DOME[i][0]); skirt(m, a, DOME[i - 1][1], b, DOME[i][1], COPPER); m.fine(() => { for (let k = 0; k < 4; k++) for (let q = 0; q < 6; q++) { const t = q / 6, j = (k + 1) % 4, p = (r: XZ[], y: number) => V(r[k][0] + (r[j][0] - r[k][0]) * t, y + 0.02, r[k][1] + (r[j][1] - r[k][1]) * t); m.rod(p(a, DOME[i - 1][1]), p(b, DOME[i][1]), q ? 0.035 : 0.08, COPPER, 5); } }); }
  m.prism(D.top, Y.dome - 0.1, Y.domeTop, IRON); m.course(D.top, [[0, 0], [0.2, 0.05], [0.36, 0.25], [0.4, 0.5], [0, 0.6]], Y.dome + 0.1, IRON);
  for (const p of ATTICS) {
    const cx = (p[0][0] + p[2][0]) / 2, z = (p[0][1] + p[2][1]) / 2;
    m.prism(p, Y.cornice, Y.attic, STONE); m.course(p, [[0, 0], [0.1, 0.03], [0.12, 0.25], [0, 0.35]], 20.6, TRIM); cornice(m, p, Y.attic - 0.6, Y.attic, 0.42, 0.5);
    hipRoof(m, cx, z, 7.2, 7.4, 0, Y.attic, Y.atticTop, COPPER); turned(m, cx, z, Y.atticTop - 0.1, [[0.3, 0], [0.12, 0.2], [0.2, 0.4], [0.05, 0.7], [0.02, 1.6]], IRON, 10);
    p.forEach((a, i) => { const { f, m: w } = wallFrame(a, p[(i + 1) % 4]), c = tr(w, -f.len / 2, 22.1); m.trim(c, slab(f.len - 1.6, -0.95, 0.95), [[-0.03, 0], [0, 0.05], [0.06, 0.05], [0.08, 0]], TRIM, true);
      m.fine(() => { m.trim(c, ellipse(0, 0, 0.42, 0.42, 14), [[0, 0], [0, 0.09], [0.1, 0.09], [0.12, 0]], FIGURE, true); for (const e of [-1, 1]) for (let q = 0; q < 6; q++) for (const d of [-1, 1]) bud(m, tr(c, e * (0.5 + q * 0.27), -0.12 + q * 0.1 * 0.9 - 0.1, 0.01).multiply(turn(-e * (1.25 + d * 0.5))), 0.2, 0.46, 0.09, FIGURE); }); });
  }
}

/** ležící lev z oblých těles; osa z vpřed */
function lion(m: Mason, f: THREE.Matrix4, s: Stone): void {
  const blob = (x: number, y: number, z: number, a: number, b: number, c: number, pitch = 0) => m.mesh(new THREE.SphereGeometry(1, 14, 10), f.clone().multiply(new THREE.Matrix4().makeRotationX(pitch).setPosition(x, y, z)).multiply(new THREE.Matrix4().makeScale(a, b, c)), s, true);
  blob(0, 0.48, -0.25, 0.38, 0.4, 1.05); blob(0, 0.62, 0.55, 0.4, 0.5, 0.5); for (const e of [-1, 1]) { blob(e * 0.32, 0.38, -0.85, 0.24, 0.4, 0.5); blob(e * 0.38, 0.13, -0.45, 0.14, 0.13, 0.5); blob(e * 0.25, 0.14, 1.1, 0.13, 0.14, 0.62); blob(e * 0.25, 0.12, 1.68, 0.16, 0.12, 0.2); blob(e * 0.24, 1.42, 0.62, 0.09, 0.12, 0.06); }
  blob(0, 1.02, 0.72, 0.5, 0.56, 0.4, 0.2); blob(0, 1.12, 0.95, 0.3, 0.32, 0.32); blob(0, 0.98, 1.22, 0.18, 0.17, 0.2); blob(0, 0.86, 1.16, 0.14, 0.09, 0.16);
  m.fine(() => { for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; bud(m, f.clone().multiply(at(0, 1.08, 0.86)).multiply(turn(a)).multiply(at(0, 0.26, 0)), 0.24, 0.36, 0.14, s); } });
  m.rod(V(0.2, 0.3, -1.25).applyMatrix4(f), V(0.55, 0.1, -0.7).applyMatrix4(f), 0.06, s, 6);
}

const WREATH: Stone = { color: '#7a673f', kind: KIND.paint, metal: 0.55, rough: 0.5 };
/** kandelábr s lucernami a géniem */
function lampColumn(m: Mason, st: Statues, x: number, z: number): void {
  const g = Math.min(1.6, Math.max(0, m.ground(x, z)));
  m.box(x, z, 2.1, 2.1, -m.under, g + 0.35, GRANITE); m.box(x, z, 1.55, 1.55, g + 0.35, 3.2, BRONZE); m.box(x, z, 1.8, 1.8, g + 0.35, g + 0.6, BRONZE); m.course(ring(x - 0.78, z - 0.78, x + 0.78, z + 0.78), [[0, 0], [0.1, 0.05], [0.16, 0.2], [-0.4, 0.3]], 3.1, BRONZE);
  // dvojitý kovový věnec luceren: spodní široká obruč na rozvilinách, horní užší těsně u dříku
  turned(m, x, z, 3.35, [[0.62, 0], [0.62, 0.12], [0.46, 0.25], [0.42, 0.6], [0.5, 0.78], [0.44, 0.9], [0.44, 2.2], [0.5, 2.3], [0.46, 2.75]], SHAFT, 20);
  turned(m, x, z, 3.35, [[0.44, 0.72], [0.95, 0.95], [1.62, 1.08], [1.86, 1.16], [1.9, 1.3], [1.84, 1.34], [0.46, 1.36]], WREATH, 24); turned(m, x, z, 3.35, [[0.44, 1.98], [0.85, 2.12], [1.04, 2.18], [1.06, 2.28], [0.46, 2.32]], WREATH, 20);
  m.fine(() => { for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, f = at(x + Math.sin(a) * 0.95, 3.98, z + Math.cos(a) * 0.95, a + Math.PI / 2); volute(m, f, 0.36, 0.06, WREATH, 1.5); leaf(m, at(x + Math.sin(a) * 1.84, 4.62, z + Math.cos(a) * 1.84, a), 0.3, 0.3, 0.1, WREATH); } });
  const p = (y: number, i: number, r: number) => { const t = i / 32 * Math.PI * 2, q = r * (i % 2 ? 0.92 : 1); return V(x + Math.sin(t) * q, y, z + Math.cos(t) * q); }; for (let i = 0; i < 32; i++) m.quad(p(6.05, i, 0.42), p(6.05, i + 1, 0.42), p(10.5, i + 1, 0.36), p(10.5, i, 0.36), SHAFT);
  turned(m, x, z, 10.5, [[0.38, 0], [0.42, 0.06], [0.36, 0.12], [0.4, 0.5], [0.62, 0.78], [0.72, 0.8], [0.72, 0.95], [0.5, 1]], SHAFT, 18); m.fine(() => { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; leaf(m, at(x + Math.sin(a) * 0.38, 10.62, z + Math.cos(a) * 0.38, a), 0.28, 0.6, 0.16, SHAFT); } });
  const lantern = (X: number, y: number, Z: number): void => { m.loft(X, Z, [[0.05, y], [0.07, y + 0.12], [0.14, y + 0.16]], 6, BRONZE); m.loft(X, Z, [[0.13, y + 0.16], [0.23, y + 0.62]], 6, LAMP); m.loft(X, Z, [[0.29, y + 0.62], [0.2, y + 0.76], [0.09, y + 0.84], [0.05, y + 0.95], [0, y + 1.02]], 6, BRONZE); };
  for (let i = 0; i < 12; i++) { const a = (i + 0.5) * Math.PI / 6; lantern(x + Math.sin(a) * 1.72, i % 2 ? 4.7 : 4.95, z + Math.cos(a) * 1.72); } for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; lantern(x + Math.sin(a) * 0.9, 5.66, z + Math.cos(a) * 0.9); }
  figure(m, st, 'genius', scaled(at(x, 11.5, z), 1.32), BRONZE);
}

/** schodiště se sedícími sochami, říční portik se lvy a krytý nájezd */
function forecourt(m: Mason, st: Statues): void {
  const s = STEPS, low = -m.under, n = 18, d = (s.end - s.top) / n, r = RIVER, c = COACH;
  m.box(0, (45.4 + s.top) / 2, 2 * s.x, s.top - 45.4, low, Y.string, GRANITE);
  for (let i = 0; i < n; i++) m.box(0, s.top + (i + 0.5) * d, 2 * s.x, d, low, Y.string + (s.foot - Y.string) * (i + 1) / n, GRANITE);
  for (const e of [-1, 1]) {
    const x = e * s.plinth, z = (s.plinthZ[0] + s.plinthZ[1]) / 2, dz = s.plinthZ[1] - s.plinthZ[0];
    m.box(x, z, 2.1, dz, low, Y.string, STONE); m.box(x, z, 2.35, dz + 0.25, Y.string, Y.string + 0.3, TRIM); m.box(x, z, 2.3, dz + 0.2, low, s.foot + 0.5, GRANITE); m.box(x, 50.2, 1.7, 1.9, Y.string + 0.3, Y.string + 0.55, FIGURE);
    figure(m, st, 'sedici-zena', scaled(at(x, Y.string + 0.55, 50, -e * 0.2), 2.05), FIGURE);
  }
  for (const [x, z] of LAMPS) lampColumn(m, st, x, z);
  // lucerny mezi vchody
  m.fine(() => { for (const x of [-7.3, -2.45, 2.45, 7.3]) { const z = 46.86 - x * x / 92 + 0.75; m.rod(V(x, 7.6, z - 0.4), V(x, 7.9, z), 0.05, BRONZE, 5); m.loft(x, z, [[0.12, 7.1], [0.24, 7.75]], 6, LAMP); m.loft(x, z, [[0.3, 7.75], [0.12, 8], [0.04, 8.25]], 6, BRONZE); volute(m, at(x, 7.4, z - 0.35, Math.PI / 2), 0.24, 0.08, BRONZE, 1.4); } });
  // říční portik
  const rx = (r.x0 + r.x1) / 2, rz = (r.z0 + r.z1) / 2, rd = r.z1 - r.z0, slabP = ring(r.x1, r.z0, r.x0, r.z1), f = at(r.x1, 0, rz, -Math.PI / 2);
  m.prism(slabP, Y.porch, Y.floor, TRIM, true, true); m.course([[r.x0, r.z1], [r.x1, r.z1], [r.x1, r.z0], [r.x0, r.z0]], [[0, 0], [0.06, 0.02], [0.08, 0.4], [0.2, 0.55], [0.4, 0.9], [0.42, 1.2], [0, Y.floor - Y.porch]], Y.porch, TRIM, false);
  for (const z of r.columns) { m.box(r.x1 + 0.7, z, 1.5, 1.5, low, 2.6, STONE); m.box(r.x1 + 0.7, z, 1.65, 1.65, 2.6, 2.85, TRIM); banded(m, r.x1 + 0.7, z, 2.85, Y.porch, 0.58, -Math.PI / 2); block(m, at(r.x0, 0, z, -Math.PI / 2), -0.5, 0.5, Y.string, Y.porch, 0, 0.3, RUSTIC); }
  for (let i = 0, k = 24; i < k; i++) { const x = r.step + (i + 0.5) / k * (r.x0 - r.step); m.box(x, rz, (r.x0 - r.step) / k + 0.01, rd - 0.4, low, Math.min(Y.string, Y.string * (i + 1) / (k - 3)), GRANITE); }
  { const q = (t: number, y: number, o = 0.15) => V(t, y, o).applyMatrix4(f), hw = rd / 2 - 0.15; m.rod(q(-hw, 11.35), q(hw, 11.35), 0.06, IRON, 6); m.rod(q(-hw, 10.4), q(hw, 10.4), 0.05, IRON, 6); for (const e of [-1, 1]) { m.rod(q(e * hw, 11.35), q(e * hw, 11.35, r.x1 - r.x0 + 0.1), 0.06, IRON, 6); m.rod(q(e * hw, 10.4), q(e * hw, 10.4, r.x1 - r.x0 + 0.1), 0.05, IRON, 6); }
    m.fine(() => { for (let i = 0; i <= 44; i++) { const t = (i / 44 * 2 - 1) * hw; m.rod(q(t, Y.floor), q(t, 11.35), i % 11 ? 0.022 : 0.07, IRON, 4); if (i % 11 === 5) for (const e of [-1, 1]) volute(m, tr(f, t + e * 0.35, 10.88, 0.16), 0.24, 0.05, IRON, 1.6, e); } }); m.far(() => m.panel(f, slab(rd - 0.3, 10.4, 11.3), 0.15, IRON)); }
  for (const z of r.lions) { m.box(r.x1 - 0.9, z, 3.6, 1.6, low, 1.9, GRANITE); m.box(r.x1 - 0.9, z, 3.8, 1.8, 1.9, 2.1, GRANITE); lion(m, scaled(at(r.x1 - 0.95, 2.1, z, -Math.PI / 2), 0.98), BRONZE); }
  // krytý nájezd: oblouky na bosovaných pilířích, terasa s kuželkami
  const plan: XZ[] = ring(c.x0, c.z0, c.x1, c.z1), top = Y.porch, w = c.x1 - c.x0, l = c.z1 - c.z0, mz = (c.z0 + c.z1) / 2;
  const arch = (a: number, x: number): P2[] => shift(roundArch(a, top - 0.75 - low - a / 2, 12), x, low + 0.001), face = (f0: THREE.Matrix4, half: number, holes: P2[][], edges: number[]) => {
    m.plate(f0, [[-half, low], [half, low], [half, top], [-half, top]], holes, -1.1, 0, STONE, true);
    m.fine(() => { for (let y = 2.2; y < top - 1.4; y += 0.56) for (let e = 0; e + 1 < edges.length; e += 2) block(m, f0, edges[e], edges[e + 1], y, y + 0.5, 0, 0.09, RUSTIC); });
  };
  { const xs = c.piers.slice(1).map((z, i) => mz - (z + c.piers[i]) / 2).sort((a, b) => a - b), a = 2.1, e = [-l / 2 + 0.05, ...xs.flatMap((x) => [x - a / 2 - 0.04, x + a / 2 + 0.04]), l / 2 - 0.05]; face(at(c.x1, 0, mz, Math.PI / 2), l / 2, xs.map((x) => arch(a, x)), e); }
  for (const q of [0, 1]) face(at((c.x0 + c.x1) / 2, 0, q ? c.z1 : c.z0, q ? 0 : Math.PI), w / 2, [arch(3.2, 0)], [-w / 2 + 0.05, -1.65, 1.65, w / 2 - 0.05]);
  m.prism(plan, top - 0.05, Y.floor, TRIM, true, true); m.course([plan[0], plan[1], plan[2], plan[3]], [[0, 0], [0.08, 0.03], [0.12, 0.3], [0.32, 0.6], [0.36, 0.9], [0, 1.1]], top + 0.15, TRIM);
  rail(m, [[c.x0 + 0.2, c.z0 + 0.25], [c.x1 - 0.25, c.z0 + 0.25], [c.x1 - 0.25, c.z1 - 0.25], [c.x0 + 0.2, c.z1 - 0.25]], Y.floor, 1.05, false, TRIM, 0.34);
}

export function rudolfinum(m: Mason, st: Statues): void {
  SIDES.forEach((s, i) => wing(m, s, i));
  m.course(PLAN, [[0.2, -m.under], [0.2, Y.plinth - 0.12], [0.06, Y.plinth], [0, Y.plinth]], 0, GRANITE);
  const sill: Profile = [[0, 0], [0.08, 0.02], [0.12, 0.12], [0.2, 0.24], [0, 0.34]];
  // pás nad suterénem přerušují vchody
  SIDES.forEach((s) => { const { f } = wallFrame(s.a, s.b), on = (t: number): XZ => [s.a[0] + t * f.u, s.a[1] + t * f.v], cuts = s.bays.filter(([, k]) => k.includes('door')).map(([t]) => [t - WIN.door.w / 2, t + WIN.door.w / 2]); let x = 0; for (const [a, b] of [...cuts, [s.len, s.len]]) { if (a - x > 0.05) m.course([on(x), on(a)], sill, Y.string - 0.24, TRIM, false); x = b; } });
  m.prism(PLAN, Y.band, Y.floor, TRIM); m.course(PLAN, [[0, 0], [0.1, 0.03], [0.14, 0.2], [0.34, 0.36], [0.4, 0.55], [0.42, 0.62], [0, 0.72]], Y.band - 0.1, TRIM);
  m.prism(PLAN, Y.order, Y.cornice, TRIM, true, true); m.course(PLAN, [[0, 0], [0.05, 0], [0.05, 0.2], [0.1, 0.22], [0.1, 0.42], [0.2, 0.52], [0.2, 0.6], [0, 0.62]], Y.order, TRIM);
  cornice(m, PLAN, Y.frieze - 0.3, Y.cornice, 0.86, 0.7);
  gallery(m); hall(m); forecourt(m, st);
  STATUES.forEach(([x, z, a], i) => { m.box(x, z, 0.85, 0.85, Y.cornice, Y.rail + 0.05, TRIM); figure(m, st, i % 3 === 1 ? 'knize' : 'ucenec', scaled(at(x, Y.rail + 0.05, z, a), 1.38), FIGURE, true); });
}
