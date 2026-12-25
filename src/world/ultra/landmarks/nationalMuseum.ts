// Národní muzeum podrobně (Josef Schulz 1885–1891). Půdorys, výšky a osy sdílí s běžným modelem přes world/nationalMuseumPlan.ts,
// takže prolnutí obou modelů nemění siluetu. Bosované přízemí, korintské kolonády na pavlačích, konzolová římsa, kuželková
// atika, zlacená prosklená báň s lucernou, břidlicové báně pavilonů, rampa s kašnou a sochy ze sady `muzeum`.
import * as THREE from 'three';
import {
  ATTIC, BASINS, CORNER, CORNERS, DOME, DOME_AT, PIANO, PLAN, RAMP, ROOF, SIDES, TOWER, TOWER_BAYS, URNS, WIN, Y, box as ring, frame, outset, type Side, type Win, type WinKind, type XZ,
} from '../../nationalMuseumPlan';
import { CLEAR as GLASS, GOLD, SLATE, hipRoof, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, ngon, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, turned, volute } from './ornament';
import { FRAME, V, block, bud, palace, scaled, tr, wallFrame } from './palace';
import { place, type Statues } from './statues';

const STONE: Stone = { color: '#cdbb95', kind: KIND.ashlar, soot: 0.12 }, RUSTIC: Stone = { color: '#c6b48e', soot: 0.16 }, TRIM: Stone = { color: '#d9caa6', soot: 0.14 }, SHAFT: Stone = { color: '#c9b592', soot: 0.18 };
const FIGURE: Stone = { color: '#bca985', soot: 0.3 }, PINK: Stone = { color: '#a68e80', kind: KIND.ashlar, soot: 0.3 }, STEP: Stone = { color: '#a59284', kind: KIND.granite, soot: 0.2 }, PLUM: Stone = { color: '#6a514b', kind: KIND.granite, rough: 0.25 };
const WOOD: Stone = { color: '#75462e', layer: LAYER.wood }, SKY: Stone = { ...GLASS, color: '#44535f' }, LEAD: Stone = { color: '#5b6166', layer: LAYER.slate, rough: 0.55 }, PANE: Stone = { color: '#a9cbbd', kind: KIND.paint, rough: 0.12, metal: 0.15 }, COURT: Stone = { color: '#7ea0b2', kind: KIND.paint, rough: 0.14, metal: 0.2 };
const GREEN: Stone = { color: '#55836f', layer: LAYER.copper, rough: 0.5 }, IRON: Stone = { color: '#33302c', kind: KIND.paint, rough: 0.5, metal: 0.4 }, MARBLE: Stone = { color: '#ddd5c2', rough: 0.5, soot: 0.1 }, WATER: Stone = { color: '#6f8f94', kind: KIND.paint, rough: 0.06, metal: 0.1 };
const { gable, pilaster, rustication, rail, cornice, scroll, obelisk, column } = palace({ rustic: RUSTIC, trim: TRIM });
const turn = (a: number) => new THREE.Matrix4().makeRotationZ(a);
const shape = (w: Win): P2[] => w.top === 'round' ? roundArch(w.w, w.h - w.w / 2, 12) : slab(w.w, 0, w.h);
const span = (a: number, b: number, y0: number, y1: number): P2[] => [[-b, y0], [-a, y0], [-a, y1], [-b, y1]];
const P = (q: XZ, y: number) => V(q[0], y, q[1]);

/** socha s hrubší podobou do dálky; `small` = vysoko nebo drobná, stačí hrubá i zblízka */
function figure(m: Mason, st: Statues, id: string, f: THREE.Matrix4, s: Stone, small = false): void {
  m.fine(() => place(m, st, small ? `${id}~` : id, f, s)); m.far(() => place(m, st, `${id}~`, f, s));
}
/** festony: prověšený svazek listů mezi dvěma úchyty */
function festoon(m: Mason, f: THREE.Matrix4, w: number, drop: number, s: Stone): void {
  const n = 7, p = (i: number) => { const t = i / n * 2 - 1; return V(t * w / 2, -drop * (1 - t * t), 0.06).applyMatrix4(f); };
  for (let i = 0; i < n; i++) m.rod(p(i), p(i + 1), 0.07 + 0.06 * (1 - Math.abs((i + 0.5) / n * 2 - 1)), s, 5);
  for (const e of [-1, 1]) bud(m, tr(f, e * w / 2, 0.08, 0.02).multiply(turn(Math.PI)), 0.24, 0.62, 0.12, s);
}
/** kartuš ve věnci: oválný štít, listy kolem a stuha */
function wreath(m: Mason, f: THREE.Matrix4, r: number, s: Stone): void {
  m.panel(f, ellipse(0, 0, r * 0.62, r * 0.78, 16), 0.09, s); m.trim(f, ellipse(0, 0, r * 0.62, r * 0.78, 16), [[-0.02, 0.09], [0, 0.15], [0.1 * r, 0.15], [0.12 * r, 0]], s, true);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; bud(m, f.clone().multiply(turn(-a)).multiply(at(0, r * 0.76, 0.01)), r * 0.42, r * 0.42, 0.14, s); }
}

/** okno, dveře, výklenek nebo reliéf jedné osy; `f0` je rámec stěny, `s` poloha osy; vrátí otvor do stěny (reliéfy žádný) */
function opening(m: Mason, st: Statues, f0: THREE.Matrix4, s: number, kind: WinKind, seed: number): P2[] | null {
  const w: Win = WIN[kind], o = shape(w), f = tr(f0, -s, w.y), h = w.h, W = w.w / 2;
  if (kind === 'relief') { // figurální pole ve štukovém rámu
    m.panel(f, o, 0.02, { ...TRIM, ao: 0.8 }); m.trim(f, o, FRAME, TRIM, true);
    m.fine(() => { for (const [x, id, k] of [[-0.95, 'ucenec', 1.12], [-0.1, 'sedici-muz', 1.3], [0.85, 'knize', 1.15]] as const) place(m, st, `${id}~`, tr(f, x, 0.06, 0.02).multiply(new THREE.Matrix4().makeScale(k, k, 0.3 * k)), FIGURE); });
    return null;
  }
  if (kind === 'medal') { m.fine(() => { wreath(m, tr(f, 0, h * 0.42), 0.78, TRIM); festoon(m, tr(f, 0, h * 0.98), 1.5, 0.3, TRIM); }); return null; }
  const door = kind === 'door' || kind === 'side', depth = kind === 'door' ? 1 : kind === 'niche' ? 0.62 : 0.4;
  m.reveal(f, o, 0, -depth, TRIM);
  if (kind === 'niche') {
    m.panel(f, o, -depth, { ...TRIM, ao: 0.7 }); m.trim(f, jambs(o).slice(0, -1), FRAME, TRIM); block(m, f, -0.85, 0.85, -0.42, -0.02, 0, 0.28, TRIM);
    m.fine(() => { place(m, st, seed % 2 ? 'ucenec~' : 'knize~', scaled(tr(f, 0, 0, -0.2), 1.28), FIGURE); leaf(m, tr(f, 0, h - 0.05, 0.08), 0.36, 0.42, 0.2, TRIM); festoon(m, tr(f, 0, h + 1.45), 1.7, 0.35, TRIM); });
    return shift(o, -s, w.y);
  }
  m.panel(f, o, -depth + 0.02, door ? WOOD : SKY);
  const lowRow = kind === 'ground' || kind === 'cellar' || door;
  if (lowRow && w.top) { // klenáky v bosáži
    m.trim(f, jambs(o).slice(1, -2), [[0, 0], [0, 0.13], [0.62, 0.13], [0.64, 0]], RUSTIC);
    m.fine(() => block(m, f, -0.24, 0.24, h - 0.02, h + 0.86, 0, 0.24, TRIM));
  } else if (!lowRow) m.trim(f, jambs(o).slice(0, w.top ? -1 : undefined), FRAME, TRIM);
  m.fine(() => {
    const bar = (x0: number, x1: number, y0: number, y1: number, t = 0.07, q = WOOD) => block(m, f, x0, x1, y0, y1, -depth, -depth + t, q);
    if (kind === 'door') { // prosklená vrata s nadsvětlíkem a zlacenými rozetami
      const t = h - W; m.panel(f, shift(roundArch(w.w * 0.86, 0, 10), 0, t), -depth + 0.04, GLASS); for (const e of [-1, 1]) m.panel(f, shift(slab(W * 0.72, 1.3, 3.2), e * W * 0.48, 0), -depth + 0.06, GLASS); m.panel(f, slab(w.w * 0.86, 3.9, t - 0.15), -depth + 0.05, GLASS);
      bar(-0.05, 0.05, 0, h - 0.1, 0.1); bar(-W, W, 3.55, 3.85, 0.14); bar(-W, W, t - 0.1, t + 0.05, 0.12); return;
    }
    m.trim(tr(f, 0, 0, -depth + 0.02), o, [[-0.12, 0], [-0.12, 0.09], [0.01, 0.09]], WOOD, true);
    if (kind === 'side') { bar(-0.05, 0.05, 0, h, 0.1); return; }
    if (kind === 'cellar') { for (let i = 1; i < 7; i++) { const x = -W + i / 7 * w.w; m.rod(V(x, 0, -0.12).applyMatrix4(f), V(x, h, -0.12).applyMatrix4(f), 0.022, IRON, 4); } return; }
    const wide = kind === 'upper' || kind === 'tower';
    for (const x of wide ? [-W / 3, W / 3] : [0]) bar(x - 0.065, x + 0.065, 0, w.top ? h - 0.12 : h, 0.1); for (const e of wide ? [-2 / 3, 0, 2 / 3] : [-0.5, 0.5]) bar(e * W - 0.025, e * W + 0.025, 0, h * 0.58, 0.05);
    bar(-W, W, h * 0.58, h * 0.58 + 0.16, 0.12); bar(-W, W, h * 0.29 - 0.03, h * 0.29 + 0.04); if (!w.top) bar(-W, W, h * 0.8, h * 0.8 + 0.06);
    bar(-W, -W + 0.08, 0, w.top ? h - W : h); bar(W - 0.08, W, 0, w.top ? h - W : h);
    if (kind === 'piano') { leaf(m, tr(f, 0, h - 0.12, 0.1), 0.42, 0.62, 0.26, TRIM); for (const e of [-1, 1]) bud(m, tr(f, e * (W + 0.1), h - 0.12, 0.02).multiply(turn(-e * 0.8)), 0.4, 0.7, 0.14, TRIM); }
  });
  if (kind === 'upper') { // deska se jménem pod oknem: v modelu bez nápisu, jen zlacená linka
    m.trim(f, [[-W - 0.36, 0], [W + 0.36, 0]], [[-0.24, 0], [-0.2, 0.14], [-0.06, 0.2], [0, 0.2], [0.02, 0]], TRIM);
    block(m, f, -1.25, 1.25, -1.12, -0.5, 0, 0.07, TRIM); m.fine(() => { m.trim(f, slab(2.3, -1.04, -0.58), [[0, 0.07], [0, 0.11], [0.06, 0.11], [0.08, 0.07]], TRIM, true); m.panel(f, slab(1.7, -0.86, -0.76), 0.075, { ...GOLD, rough: 0.5 }); });
  }
  if (kind === 'ground') block(m, f, -W - 0.3, W + 0.3, -0.34, 0, 0, 0.24, TRIM);
  if (kind === 'small' || kind === 'smallUp') block(m, f, -W - 0.35, W + 0.35, -0.24, 0, 0, 0.22, TRIM);
  if (w.hood === 'tri') gable(m, tr(f, 0, h + 0.34), w.w + 0.9, 0.52, 0.32);
  if (w.hood === 'flat') { // segmentový štít
    const R = 1.7, a = Math.asin((W + 0.45) / R), arc = Array.from({ length: 9 }, (_, i): P2 => { const t = a - i / 8 * 2 * a; return [R * Math.sin(t), h + 0.42 + R * (Math.cos(t) - Math.cos(a))]; });
    block(m, f, -W - 0.4, W + 0.4, h + 0.24, h + 0.42, 0, 0.26, TRIM); m.panel(f, [...arc].reverse(), 0.1, TRIM); m.trim(f, arc, [[-0.03, 0.05], [0, 0.2], [0.07, 0.32], [0.14, 0.32], [0.16, 0]], TRIM);
  }
  return shift(o, -s, w.y);
}

/** jedna stěna: sokl, bosované přízemí, patro s řádem na pavlači */
function wing(m: Mason, st: Statues, s: Side, i: number): void {
  const { f, m: low } = wallFrame(s.a, s.b), pa = PIANO[i], { f: g, m: up } = wallFrame(pa, PIANO[(i + 1) % PIANO.length]), ds = (pa[0] - s.a[0]) * f.u + (pa[1] - s.a[1]) * f.v;
  const lower: P2[][] = [], upper: P2[][] = [], cuts: [number, Win][] = [];
  s.bays.forEach(([t, kinds], j) => { for (const k of kinds) {
    const high = WIN[k].y > Y.floor, o = opening(m, st, high ? up : low, high ? t - ds : t, k, i + j);
    if (o) (high ? upper : lower).push(o);
    if (!high) cuts.push([t, WIN[k]]);
  } });
  m.wall(low, span(0, f.len, -m.under, Y.string), lower, STONE);
  if (g.len > 0.05) m.wall(up, span(0, g.len, Y.floor, Y.order), upper, STONE);
  // hrubá bosáž suterénu a pásová bosáž přízemí
  rustication(m, low, f.len, cuts, Y.plinth, Y.band - 0.4); rustication(m, low, f.len, cuts, Y.band + 0.1, Y.string);
  const pt = (t: number, d: number): XZ => [s.a[0] + t * f.u + d * f.v, s.a[1] + t * f.v - d * f.u], inset = s.part === 'portico' ? -0.45 : -0.5;
  for (const t of s.columns) { const [x, z] = pt(t, inset); column(m, x, z, Y.floor, Y.base, Y.order, 0.44, f.yaw, SHAFT); m.fine(() => leaf(m, at(x + 0.62 * f.v, Y.floor + 0.35, z - 0.62 * f.u, f.yaw), 0.5, 0.85, 0.12, TRIM)); }
  // kuželky pavlače mezi podstavci sloupů
  if (s.columns.length) { const edge = [0.3, ...s.columns, f.len - 0.3]; for (let j = 0; j + 1 < edge.length; j++) if (edge[j + 1] - edge[j] > 2) rail(m, [pt(edge[j] + (j ? 0.62 : 0), inset), pt(edge[j + 1] - (j + 2 < edge.length ? 0.62 : 0), inset)], Y.floor, 1.02, false, TRIM, 0.36); }
  else for (const [t, kinds] of s.bays) if (kinds.includes('piano')) rail(m, [pt(t - 1.35, 0.12), pt(t + 1.35, 0.12)], Y.floor, 0.9, false, TRIM, 0.36);
  for (const t of s.pilasters) { block(m, up, -t + ds - 0.55, -t + ds + 0.55, Y.floor, Y.base, 0, 0.26, TRIM); pilaster(m, up, t - ds, Y.base, Y.order, 0.86, 0.17); }
  // vlysy: festony mezi okny patra a nadokenní rozviliny
  if (s.part === 'pavilion') scroll(m, up, f.len / 2 - ds - 1.6, f.len / 2 - ds + 1.6, 19.25, 0.9);
  if (s.part === 'portico') for (const [t] of s.bays) { scroll(m, up, t - ds - 1.45, t - ds + 1.45, 19.2, 0.95); block(m, up, -t + ds - 1.3, -t + ds + 1.3, 20.5, 21.15, 0, 0.07, TRIM); m.fine(() => m.panel(tr(up, -t + ds, 0), slab(1.8, 20.77, 20.88), 0.075, { ...GOLD, rough: 0.5 })); }
  // atika: kuželky křídel, plné zdi pavilonů
  if (s.part === 'return' || s.part === 'flank' || s.part === 'portico') return;
  if (s.part === 'pavilion') {
    block(m, low, -f.len, 0, Y.cornice, Y.rail - 0.25, -0.5, 0, STONE); block(m, low, -f.len, 0, Y.rail - 0.25, Y.rail, -0.55, 0.12, TRIM); block(m, tr(low, -f.len, 0, -0.5).multiply(at(0, 0, 0, Math.PI)), -f.len, 0, Y.cornice, Y.rail, 0, 0.02, STONE);
    for (const e of [0.7, f.len * 0.32, f.len * 0.68, f.len - 0.7]) block(m, low, -e - 0.55, -e + 0.55, Y.cornice, Y.rail + 0.05, 0, 0.12, TRIM);
  } else {
    rail(m, [pt(0.25, -0.25), pt(f.len - 0.25, -0.25)], Y.cornice, Y.rail - Y.cornice - 0.1, false);
    if (s.part === 'sidePortico') s.columns.forEach((t, j) => { const [x, z] = pt(t, -0.3); m.box(x, z, 0.9, 0.9, Y.cornice, Y.rail + 0.1, TRIM, f.yaw); figure(m, st, j % 2 ? 'ucenec' : 'knize', scaled(at(x, Y.rail + 0.1, z, f.yaw), 1.35), FIGURE, true); });
  }
}

/** osmiboká nárožní báň: tambur s festony, břidlice, zlacená žebra s volutami a makovice */
function corner(m: Mason, x: number, z: number): void {
  const c = Math.cos(Math.PI / 8), curve = new THREE.CatmullRomCurve3(CORNER.map(([r, y]) => V(r / c, y, 0)), false, 'centripetal').getPoints(10).map((p): P2 => [p.x, p.y]);
  m.loft(x, z, [[4.7 / c, Y.cornice], [4.7 / c, Y.drumBand], [4.45 / c, Y.drumBand + 0.12], [4.45 / c, Y.drum - 0.45]], 8, STONE);
  m.course(ngon(x, z, 4.45 / c, 8), [[0, 0], [0.12, 0.04], [0.16, 0.16], [0.42, 0.24], [0.46, 0.42], [0.3, 0.5]], Y.drum - 0.55, TRIM);
  m.course(ngon(x, z, 4.45 / c, 8), [[0.3, 0], [0.56, 0.04], [0.6, 0.14], [0.45, 0.2], [0, 0.22]], Y.drum - 0.1, GREEN);
  m.loft(x, z, curve, 8, SLATE);
  for (let i = 0; i < 8; i++) {
    const f = at(x, 0, z, i * Math.PI / 4), a = (i + 0.5) * Math.PI / 4;
    m.fine(() => { for (const e of [-0.95, 0.95]) festoon(m, tr(f, e, 33.15, 4.47), 1.7, 0.42, TRIM); wreath(m, tr(f, 0, 32.75, 4.47), 0.26, TRIM); });
    for (let j = 0; j + 1 < curve.length; j++) { const p = ([r, y]: P2) => V(x + Math.sin(a) * r, y, z + Math.cos(a) * r); m.rod(p(curve[j]), p(curve[j + 1]), 0.2, GOLD, 7); for (const e of [-0.055, 0.055]) { const q = ([r, y]: P2) => V(x + Math.sin(a + e) * r * 0.997, y, z + Math.cos(a + e) * r * 0.997); m.rod(q(curve[j]), q(curve[j + 1]), 0.055, GREEN, 5); } }
    m.fine(() => { const k = at(x + Math.sin(a) * 5.42, 34.1, z + Math.cos(a) * 5.42, a); leaf(m, k, 0.7, 0.95, 0.2, GOLD); for (const e of [-1, 1]) volute(m, tr(k, e * 0.34, 0.24, 0), 0.24, 0.16, GOLD, 1.3, e); });
  }
  turned(m, x, z, 39.5, [[1.6, 0], [1.62, 0.12], [1.25, 0.2], [1.2, 0.35], [0.75, 0.55], [0.42, 0.95], [0.3, 1.35], [0.24, 1.9], [0.36, 2.05], [0.22, 2.2], [0.2, 2.55], [0.34, 2.75], [0.58, 3.05], [0.63, 3.35], [0.52, 3.65], [0.26, 3.85], [0.12, 4], [0.09, 4.4], [0.05, 5.4], [0.02, Y.spike - 39.5]], GOLD, 18);
}

/** jehlan na nároží tamburu: zlacený košík, štíhlý dřík, koule */
function spire(m: Mason, x: number, z: number): void {
  m.box(x, z, 1.35, 1.35, Y.towerCornice, Y.towerRail + 0.15, TRIM); m.box(x, z, 1.5, 1.5, Y.towerRail + 0.15, Y.towerRail + 0.4, TRIM);
  turned(m, x, z, Y.towerRail + 0.4, [[0.34, 0], [0.62, 0.3], [0.66, 0.6], [0.5, 0.85], [0.56, 0.95], [0.4, 1.05]], GOLD, 12);
  m.loft(x, z, [[0.44, 48.8], [0.24, 51.6]], 4, TRIM, Math.PI / 4); m.course(ring(x - 0.17, z - 0.17, x + 0.17, z + 0.17), [[0, 0], [0.1, 0.04], [0.1, 0.14], [0, 0.18]], 51.5, GOLD); turned(m, x, z, 51.65, [[0.1, 0], [0.09, 0.15], [0.24, 0.38], [0.2, 0.55], [0.04, 0.68], [0.01, 0.9]], GOLD, 12);
}

/** tambur, klášterní báň ze skla ve zlacené mříži a lucerna */
function tower(m: Mason, st: Statues): void {
  void st;
  m.prism(ATTIC, Y.cornice, Y.attic, STONE); m.course(ATTIC, [[0, 0], [0.14, 0.04], [0.14, 0.3], [0, 0.4]], Y.cornice + 0.02, TRIM); m.course(ATTIC, [[0, 0], [0.1, 0.03], [0.14, 0.2], [0.46, 0.3], [0.5, 0.55], [0, 0.6]], Y.attic - 0.6, TRIM);
  for (let i = 0; i < 4; i++) {
    const a = TOWER[i], b = TOWER[(i + 1) % 4], { f, m: w } = wallFrame(a, b), c = f.len / 2;
    const holes = TOWER_BAYS.map((x) => opening(m, st, w, c + x, 'tower', 0)!);
    m.wall(w, span(0, f.len, Y.attic, Y.towerCornice), holes, STONE);
    block(m, w, -c - 2.9, -c + 2.9, Y.attic, Y.towerSill, 0, 0.35, TRIM);
    for (const e of [-2.12, 2.12]) { const [x, z] = [a[0] + (c + e) * f.u + 0.32 * f.v, a[1] + (c + e) * f.v - 0.32 * f.u]; m.box(x, z, 0.95, 0.75, Y.towerSill, Y.towerSill + 0.5, TRIM, f.yaw); turned(m, x, z, Y.towerSill + 0.5, [[0.44, 0], [0.45, 0.14], [0.36, 0.24], [0.4, 0.34], [0.34, 0.42], [0.35, 2.4], [0.3, 5], [0.36, 5.06], [0.3, 5.14], [0.42, 5.34], [0.42, 5.5]], TRIM, 16); m.box(x, z, 0.95, 0.75, Y.towerOrder - 0.35, Y.towerOrder, TRIM, f.yaw); }
    for (const e of [0.95, f.len - 0.95]) { block(m, w, -e - 0.85, -e + 0.85, Y.towerSill, Y.towerOrder, 0, 0.12, TRIM); m.fine(() => { wreath(m, tr(w, -e, 42.3, 0.12), 0.62, TRIM); leaf(m, tr(w, -e, 41.5, 0.12).multiply(turn(Math.PI)), 0.5, 0.9, 0.14, TRIM); }); }
    // kladí se zalomením nad sloupy a štít
    block(m, w, -c - 2.75, -c + 2.75, Y.towerOrder, Y.towerCornice - 0.9, 0, 0.62, TRIM);
    gable(m, tr(w, -c, Y.towerCornice + 0.02, 0.45), 5.7, 1.35, 0.5); block(m, w, -c - 2.95, -c + 2.95, Y.towerCornice, Y.towerCornice + 0.04, -0.6, 0.6, TRIM); m.fine(() => scroll(m, tr(w, -c, 0, 0.5), -1.3, 1.3, Y.towerCornice + 0.12, 0.62));
    const e = outset(TOWER, 0.25), q = e[i], r = e[(i + 1) % 4], k = frame(q, r), along = (t: number): XZ => [q[0] + t * k.u, q[1] + t * k.v];
    rail(m, [along(0.8), along(k.len / 2 - 2.6)], Y.towerCornice, Y.towerRail - Y.towerCornice, false); rail(m, [along(k.len / 2 + 2.6), along(k.len - 0.8)], Y.towerCornice, Y.towerRail - Y.towerCornice, false); { const [x, z] = along(k.len / 2); m.box(x - 0.5 * k.v, z + 0.5 * k.u, 5.2, 0.5, Y.towerCornice, Y.towerRail + 0.1, STONE, k.yaw); }
  }
  m.course(TOWER, [[0, 0], [0.12, 0.05], [0.16, 0.3], [0.34, 0.36], [0.36, 0.5], [0, 0.6]], Y.towerSill - 0.55, TRIM); m.course(TOWER, [[0, 0], [0.1, 0.02], [0.1, 0.25], [0.2, 0.32], [0, 0.4]], Y.towerOrder - 0.1, TRIM);
  cornice(m, TOWER, Y.towerCornice - 0.95, Y.towerCornice, 0.75, 0.62); m.prism(outset(TOWER, 0.4), Y.towerCornice - 0.1, Y.towerCornice, LEAD);
  for (const [x, z] of outset(TOWER, 0.2)) spire(m, x, z);

  // báň: křivka IPR zjemněná, plochy skla, široká zlacená nároží, šest svislých polí
  const [cx, cz] = DOME_AT, curve = new THREE.CatmullRomCurve3(DOME.map(([h, y]) => V(h, y, 0)), false, 'centripetal').getPoints(14).map((p): P2 => [p.x, p.y]), n = 6;
  for (let i = 0; i < 4; i++) {
    const f = at(cx, 0, cz, i * Math.PI / 2), at3 = (t: number, [h, y]: P2, out = 0) => V(t * h, y, h + out).applyMatrix4(f);
    for (let j = 0; j + 1 < curve.length; j++) {
      const a = curve[j], b = curve[j + 1];
      m.quad(at3(-1, a), at3(1, a), at3(1, b), at3(-1, b), PANE);
      for (const e of [-1, 1]) { const strip = (t0: number, t1: number, o: number, s: Stone) => { const [l, r] = e < 0 ? [e * t0, e * t1] : [e * t1, e * t0]; m.quad(at3(l, a, o), at3(r, a, o), at3(r, b, o), at3(l, b, o), s); }; strip(1.0, 0.89, 0.07, GOLD); m.rod(at3(e * 0.89, a, 0.06), at3(e * 0.89, b, 0.06), 0.09, GOLD, 6); }
      m.rod(at3(1, a, 0.03), at3(1, b, 0.03), 0.17, GOLD, 8);
      for (let k = 1; k < n; k++) m.rod(at3((k / n * 2 - 1) * 0.89, a, 0.02), at3((k / n * 2 - 1) * 0.89, b, 0.02), 0.05, GOLD, 5);
    }
    // vodorovné pásy: ornament u paty a ve dvou třetinách, tenké pruty mezi nimi
    const near = (y: number): P2 => { let q = curve[0]; for (let j = 0; j + 1 < curve.length; j++) if (curve[j][1] <= y && curve[j + 1][1] >= y) { const t = (y - curve[j][1]) / (curve[j + 1][1] - curve[j][1]); q = [curve[j][0] + t * (curve[j + 1][0] - curve[j][0]), y]; } return q; };
    for (const [y, r] of [[46.35, 0.12], [47.7, 0.09], [49.6, 0.04], [51.7, 0.09], [52.5, 0.09], [54.2, 0.04], [56.3, 0.12]]) { const q = near(y); m.rod(at3(-0.95, q, 0.03), at3(0.95, q, 0.03), r, GOLD, 6); }
    m.fine(() => { for (const [y, h, c0] of [[46.5, 1.05, 8], [51.78, 0.62, 10]] as const) for (let k = 0; k < c0; k++) { const q = near(y + h / 2), up = near(y + h), dn = near(y), tilt = Math.atan2(dn[0] - up[0], up[1] - dn[1]), g = f.clone().multiply(at(((k + 0.5) / c0 * 2 - 1) * 0.86 * q[0], q[1], q[0] + 0.05)).multiply(new THREE.Matrix4().makeRotationX(-tilt)); volute(m, g, h * 0.42, 0.07, GOLD, 1.4, k % 2 ? 1 : -1); leaf(m, tr(g, q[0] * 0.86 / c0, -h * 0.4), h * 0.45, h * 0.85, 0.08, GOLD); } });
    m.fine(() => { for (let j = 1; j + 1 < curve.length; j++) for (const e of [-0.945, 0.945]) { const q = curve[j]; m.ball(...at3(e, q, 0.1).toArray(), 0.13, GOLD, 6, 0.7); } });
  }
  // lucerna: konzolová římsa, kuželky, sdružené sloupky v nárožích, okna, měděná stříška
  const sq = (h: number) => ring(cx - h, cz - h, cx + h, cz + h);
  m.course(sq(2.2), [[0.1, -0.4], [0.3, -0.2], [0.3, 0], [0.62, 0.25], [0.66, 0.5], [0, 0.55]], Y.lanternFoot + 0.15, GREEN); m.prism(sq(2.3), Y.lanternFoot - 0.3, Y.lanternFoot + 0.7, GREEN);
  rail(m, sq(2.3), Y.lanternFoot + 0.7, 1.15, true, GOLD, 0.34); m.prism(sq(1.75), Y.lanternFoot, Y.lantern, GREEN);
  for (let i = 0; i < 4; i++) { const f = at(cx, 0, cz, i * Math.PI / 2 ), o = shift(roundArch(1.35, 2.2, 10), 0, Y.lantern + 0.25), w = tr(f, 0, 0, 1.45); m.wall(w, slab(2.9, Y.lantern, Y.lanternTop - 0.5), [o], GREEN); m.reveal(w, o, 0, -0.25, GREEN); m.panel(w, o, -0.23, GLASS); m.trim(w, jambs(o).slice(0, -1), [[0, 0], [0, 0.07], [0.12, 0.09], [0.16, 0]], GOLD); gable(m, tr(f, 0, Y.lanternTop + 0.02, 1.75), 2.2, 0.62, 0.3); }
  for (const [ex, ez] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (const [dx, dz] of [[1.72, 1.2], [1.2, 1.72]]) turned(m, cx + ex * dx, cz + ez * dz, Y.lantern - 0.6, [[0.26, 0], [0.26, 0.6], [0.2, 0.66], [0.2, 0.8], [0.17, 0.86], [0.15, 3.7], [0.2, 3.78], [0.24, 4.1], [0.27, 4.3]], GOLD, 10);
  m.prism(sq(1.95), Y.lanternTop - 0.6, Y.lanternTop, GREEN); m.course(sq(1.95), [[0, 0], [0.08, 0.04], [0.1, 0.25], [0.32, 0.34], [0.36, 0.55], [0, 0.6]], Y.lanternTop - 0.6, GOLD);
  m.loft(cx, cz, [[1.8, Y.lanternTop], [1.72, 63.35], [1.45, 63.95], [1.0, 64.5], [0.5, 64.9]], 8, GREEN); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, c: P2[] = [[1.8, Y.lanternTop], [1.72, 63.35], [1.45, 63.95], [1.0, 64.5], [0.5, 64.9]]; for (let j = 0; j < 4; j++) { const p = ([r, y]: P2) => V(cx + Math.sin(a) * r, y, cz + Math.cos(a) * r); m.rod(p(c[j]), p(c[j + 1]), 0.07, GOLD, 5); } }
  turned(m, cx, cz, 64.8, [[0.6, 0], [0.5, 0.12], [0.24, 0.25], [0.2, 0.55], [0.3, 0.62], [0.48, 0.85], [0.46, 1.1], [0.2, 1.3], [0.08, 1.4], [0.05, 1.75], [0.01, Y.top - 64.8]], GOLD, 16);
}

/** štít portiku s postavami, nápis, zlacený znak a sousoší géniů */
function front(m: Mason, st: Statues): void {
  const z = 41.35, w = 8.75, rise = Y.apex - Y.cornice - 0.35, f = at(0, 0, z);
  lettering(m, tr(f, 0, 26.02, 0.02), 'MUSEUM · REGNI · BOHEMIAE', 0.7, GOLD, 0.15, 0.05);
  m.panel(tr(f, 0, Y.cornice, 0.05), [[-w, 0], [w, 0], [0, rise]], 0, { ...STONE, ao: 0.75 });
  m.trim(tr(f, 0, Y.cornice), [[w + 0.85, 0], [0, rise + 0.32], [-w - 0.85, 0]], [[-0.12, 0.06], [-0.08, 0.3], [0, 0.34], [0.02, 0.72], [0.14, 0.76], [0.2, 0.86], [0.34, 0.85], [0.36, -1.5]], TRIM);
  // plechová stříška štítu
  for (const e of [-1, 1]) { const A = V(e * (w + 0.9), Y.cornice + 0.3, z + 0.8), B = V(0, Y.apex + 0.3, z + 0.8), C = V(0, Y.apex + 0.3, 39.5), D = V(e * (w + 0.9), Y.cornice + 0.3, 39.5); if (e > 0) m.quad(A, D, C, B, LEAD); else m.quad(A, B, C, D, LEAD); }
  m.fine(() => {
    for (const e of [-1, 1]) for (let i = 0; i < 9; i++) { const t = (i + 0.6) / 9.4, x = e * w * (1 - t), y = Y.cornice + rise * t; m.box(x, z + 0.42, 0.24, 0.62, y + 0.02, y + 0.26, TRIM); }
    place(m, st, 'cechie~', scaled(tr(f, 0, Y.cornice + 0.12, 0.25), 1.05), FIGURE);
    for (const e of [-1, 1]) { place(m, st, 'sedici-zena~', scaled(tr(f, e * 1.75, Y.cornice + 0.1, 0.25), 1.12), FIGURE); place(m, st, 'sedici-muz~', scaled(tr(f, e * 3.3, Y.cornice + 0.1, 0.25), 0.95), FIGURE); place(m, st, e > 0 ? 'vltava~' : 'labe~', scaled(tr(f, e * 4.7, Y.cornice + 0.1, 0.2).multiply(at(0, 0, 0, e * Math.PI / 2)), 0.72), FIGURE); }
  });
  // znak nad štítem: podstavec, štít s korunou, dvě okřídlené postavy
  m.box(0, 41.3, 1.5, 1.1, Y.apex - 0.4, 32.5, TRIM); m.box(0, 41.3, 1.75, 1.3, 32.5, 32.7, TRIM);
  { const g = at(0, 32.7, 41.55), o: P2[] = [[-0.55, 0.7], [-0.42, 0.25], [0, 0], [0.42, 0.25], [0.55, 0.7], [0.55, 1.45], [-0.55, 1.45]]; m.plate(g, o, [], -0.25, 0, GOLD, true); m.reveal(g, [...o].reverse(), 0, -0.25, GOLD); m.trim(g, o, [[-0.08, 0], [-0.06, 0.07], [0.04, 0.07], [0.06, 0]], GOLD, true); turned(m, 0, 41.4, 34.15, [[0.5, 0], [0.52, 0.15], [0.42, 0.2], [0.55, 0.42], [0.3, 0.62], [0.08, 0.72], [0.12, 0.85], [0.02, 0.98]], GOLD, 14); m.fine(() => { for (const e of [-1, 1]) place(m, st, 'genius~', scaled(at(e * 0.95, 32.7, 41.25, e * 0.4), 0.62), GOLD); }); }
  for (const e of [-1, 1]) {
    const x = e * 9.9, g = at(e * 9.2, 0, 39.7);
    m.trim(g, slab(3.9, 29.7, 31.8), [[0, 0], [0, 0.08], [0.12, 0.1], [0.16, 0]], TRIM, true); m.fine(() => { wreath(m, tr(g, 0, 30.75), 0.72, TRIM); for (const k of [-1, 1]) { leaf(m, tr(g, k * 0.75, 30.5, 0.04).multiply(turn(-k * 1.2)), 0.5, 1.05, 0.2, TRIM); volute(m, tr(g, k * 1.45, 30.3, 0.02), 0.32, 0.12, TRIM, 1.4, k); } });
    m.box(x, 37.6, 3.9, 4, Y.attic, 33.05, TRIM); m.box(x, 37.6, 3.6, 3.7, 33.05, 33.4, TRIM);
    m.loft(x, 37.4, [[1.75, 33.4], [1.35, 34], [0.8, 34.7]], 7, FIGURE);
    figure(m, st, 'genius', scaled(at(x, 34.5, 37.3, -e * 0.12), 2.65), FIGURE);
    for (const k of [-1, 1]) figure(m, st, k * e > 0 ? 'sedici-zena' : 'sedici-muz', scaled(at(x + k * 1.05, 33.4, 38.2, k * 0.5), 1.75), FIGURE);
  }
}

/** kuželkové zábradlí po rovině i po šikmině mezi body a a b (vlevo od směru chůze je ven) */
function balustrade(m: Mason, a: XZ, b: XZ, ya: number, yb: number, h = 1.02): void {
  const { f, m: w } = wallFrame(a, b), bays = Math.max(1, Math.round(f.len / 4)), y = (s: number) => ya + (yb - ya) * s / f.len;
  const strip = (h0: number, h1: number, d: number, s: Stone) => { const p = (t: number, z: number, q: number) => V(-t, y(t) + q, z).applyMatrix4(w), L = f.len; m.quad(p(L, d, h0), p(0, d, h0), p(0, d, h1), p(L, d, h1), s); m.quad(p(0, -d, h0), p(L, -d, h0), p(L, -d, h1), p(0, -d, h1), s); m.quad(p(L, d, h1), p(0, d, h1), p(0, -d, h1), p(L, -d, h1), s); m.quad(p(0, d, h0), p(L, d, h0), p(L, -d, h0), p(0, -d, h0), s); };
  strip(0, 0.17, 0.2, MARBLE); strip(h - 0.17, h, 0.2, MARBLE);
  for (let j = 0; j <= bays; j++) { const s = j / bays * f.len; m.box(a[0] + s * f.u, a[1] + s * f.v, 0.5, 0.52, y(s) - 0.05, y(s) + h + 0.07, MARBLE, f.yaw); }
  m.far(() => strip(0.17, h - 0.17, 0.07, { ...MARBLE, ao: 0.6 }));
  m.fine(() => { const n = Math.round(f.len / 0.34); for (let i = 0; i < n; i++) { const s = (i + 0.5) / n * f.len, near = Math.abs(s / f.len * bays - Math.round(s / f.len * bays)) * f.len / bays; if (near < 0.36) continue; const q = h - 0.34, y0 = y(s) + 0.17; m.loft(a[0] + s * f.u, a[1] + s * f.v, [[0.07, y0], [0.12, y0 + q * 0.32], [0.05, y0 + q * 0.68], [0.09, y0 + q]], 5, MARBLE, 0, true); } });
}

/** rampa: plošina, nájezdy, dvojramenné schodiště, kašna s Čechií, Vltavou a Labem */
function ramp(m: Mason, st: Statues): void {
  const r = RAMP, low = -m.under, foot = (e: number) => Math.min(1.5, Math.max(-0.6, m.ground(e * r.end, 42))) + 0.05;
  const face = (a: XZ, b: XZ, ya: number, yb: number) => { // opěrná zeď s hrubou bosáží; horní hrana sleduje sklon
    const { f, m: w } = wallFrame(a, b), y = (s: number) => ya + (yb - ya) * s / f.len;
    m.panel(w, [[-f.len, low], [0, low], [0, ya], [-f.len, yb]], 0, PINK);
    for (let k = 0; k < 8; k++) { const y0 = 0.1 + k * 0.52, y1 = y0 + 0.45, top = Math.max(ya, yb); if (y0 > top - 0.35) break; // pás končí tam, kde ho protne šikmina
      let s0 = 0, s1 = f.len; const cut = Math.abs(yb - ya) > 0.1 ? (y1 + 0.25 - ya) / (yb - ya) * f.len : -1; if (cut > 0 && cut < f.len) { if (yb > ya) s0 = cut; else s1 = cut; } else if (y1 + 0.2 > y(f.len / 2)) continue; if (s1 - s0 > 0.3) block(m, w, -s1, -s0, y0, y1, 0, 0.09, PINK); }
    const c = (d: number, h: number, s: number) => V(-s, y(s) + h, d).applyMatrix4(w); m.quad(c(0.16, -0.26, f.len), c(0.16, -0.26, 0), c(0.16, 0, 0), c(0.16, 0, f.len), MARBLE); m.quad(c(0.16, 0, f.len), c(0.16, 0, 0), c(-0.4, 0, 0), c(-0.4, 0, f.len), MARBLE); m.quad(c(0, -0.26, f.len), c(0, -0.26, 0), c(0.16, -0.26, 0), c(0.16, -0.26, f.len), MARBLE);
  };
  const plate: XZ[] = [[-r.x, 34.4], [r.x, 34.4], [r.x, r.z], [r.notch, r.z], [r.notch, r.notchZ], [-r.notch, r.notchZ], [-r.notch, r.z], [-r.x, r.z]];
  m.prism(plate, low, Y.deck, STEP); m.prism(ring(-r.landX, r.z, r.landX, r.landZ), low, Y.landing, STEP);
  for (const e of [-1, 1]) {
    const both = (a: XZ, b: XZ, ya: number, yb: number, go: (a: XZ, b: XZ, ya: number, yb: number) => void) => (e > 0 ? go(a, b, ya, yb) : go(b, a, yb, ya)), y0 = foot(e), X = r.x * e, E = r.end * e, S = r.stairX * e, L = r.landX * e, N = r.notch * e;
    const bal = (a: XZ, b: XZ, ya: number, yb: number) => balustrade(m, a, b, ya, yb);
    { const A = V(X, Y.deck, 34.4), B = V(X, Y.deck, r.wall), C = V(E, y0, r.wall), D = V(E, y0, 34.4); if (e > 0) m.quad(A, B, C, D, STEP); else m.quad(A, D, C, B, STEP); }
    both([E, r.wall], [X, r.wall], y0, Y.deck, face); both([X, r.wall], [X, r.z], Y.deck, Y.deck, face); both([X, r.z], [L, r.z], Y.deck, Y.deck, face);
    both([E, r.wall - 0.25], [X, r.wall - 0.25], y0, Y.deck, bal); both([X - 0.25 * e, r.wall], [X - 0.25 * e, r.z - 0.25], Y.deck, Y.deck, bal); both([X - 0.25 * e, r.z - 0.25], [N, r.z - 0.25], Y.deck, Y.deck, bal);
    const n = 18, run = (r.stairX - r.landX) / n; for (let i = 0; i < n; i++) m.box(e * (r.landX + (i + 0.5) * run), (r.z + r.stairZ) / 2, run, r.stairZ - r.z, low, Y.landing * (1 - i / n), STEP);
    both([S, r.stairZ], [L, r.stairZ], 0, Y.landing, face); both([S, r.stairZ - 0.2], [L, r.stairZ - 0.2], 0, Y.landing, bal);
    // sedící socha na nároží podesty a lampy s koulemi na plošině
    m.box(L, r.landZ - 0.6, 1.9, 2.1, low, Y.landing + 1.1, PINK); m.box(L, r.landZ - 0.6, 2.1, 2.3, Y.landing + 1.1, Y.landing + 1.35, MARBLE); figure(m, st, e > 0 ? 'sedici-muz' : 'sedici-zena', scaled(at(L, Y.landing + 1.35, r.landZ - 0.7), 1.6), FIGURE);
    for (const [x, z] of [[X - 0.25 * e, r.z - 0.25], [N + 0.1 * e, r.z - 0.25], [X - 0.25 * e, r.wall]] as XZ[]) { turned(m, x, z, Y.deck + 1.1, [[0.2, 0], [0.2, 0.2], [0.1, 0.3], [0.09, 0.8], [0.14, 0.9], [0.07, 1], [0.05, 2.5], [0.12, 2.6]], IRON, 10); m.ball(x, Y.deck + 3.95, z, 0.24, { ...MARBLE, kind: KIND.glass, rough: 0.15, soot: 1 }, 24); }
  }
  const steps = 9, d = (r.z - r.notchZ) / steps; for (let i = 0; i < steps; i++) m.box(0, r.notchZ + (i + 0.5) * d, 2 * r.notch, d, Y.landing - 0.1, Y.deck - (Y.deck - Y.landing) * i / steps, STEP);
  face([r.landX, r.landZ], [-r.landX, r.landZ], Y.landing, Y.landing); for (const e of [-1, 1]) { const a: XZ = [e * (r.landX - 1), r.landZ - 0.25], b: XZ = [e * 5.4, r.landZ - 0.25]; balustrade(m, ...(e > 0 ? [a, b] : [b, a]) as [XZ, XZ], Y.landing, Y.landing); }
  // kašna: dvě půlkruhové nádrže; každá má kamennou patu, oblý prut, pás z leštěné žuly se spárami a vyložený okraj
  const half = (R: number): XZ[] => Array.from({ length: 33 }, (_, i) => { const a = Math.PI * i / 32; return [R * Math.cos(a), r.landZ + R * Math.sin(a)]; }) as XZ[];
  for (const { R, base, band, rim, top } of BASINS) {
    if (base < 0) m.course(half(R), [[0.34, low], [0.34, base - 0.06], [0.24, base]], 0, PINK, false);
    m.course(half(R), [[0.24, base], [0.24, base + 0.1], [0.14, base + 0.16], [0.14, band - 0.24], [0.26, band - 0.2], [0.3, band - 0.11], [0.26, band - 0.03], [0.1, band]], 0, MARBLE, false);
    m.course(half(R), [[0.02, band - 0.02], [0.02, rim + 0.02]], 0, PLUM, false);
    m.course(half(R), [[0.02, rim], [0.12, rim + 0.03], [0.14, rim + 0.16], [0.24, rim + 0.24], [0.36, top - 0.2], [0.42, top - 0.08], [0.34, top], [-0.3, top], [-0.36, top - 0.2]], 0, MARBLE, false);
    m.fine(() => { const n = Math.round(R * 1.5); for (let i = 1; i < n; i++) { const a = Math.PI * i / n, x = (R + 0.025) * Math.cos(a), z = r.landZ + (R + 0.025) * Math.sin(a); m.rod(V(x, band, z), V(x, rim, z), 0.012, STEP, 4); } });
    const h = half(R - 0.3); for (let i = 0; i + 1 < h.length; i++) m.tri(P([0, r.landZ], top - 0.12), P(h[i + 1], top - 0.12), P(h[i], top - 0.12), WATER);
  }
  m.box(0, r.landZ - 0.1, 10.6, 1.9, Y.landing - 0.3, Y.landing + 1.35, PINK); m.box(0, r.landZ - 0.1, 10.9, 2.15, Y.landing + 1.35, Y.landing + 1.6, MARBLE);
  m.box(0, r.landZ - 0.1, 2.5, 2.5, Y.landing, 6.1, TRIM); m.course(ring(-1.25, r.landZ - 1.35, 1.25, r.landZ + 1.15), [[0, 0], [0.1, 0.05], [0.24, 0.2], [0.26, 0.34], [0, 0.4]], 5.8, TRIM); m.prism(ring(-1.3, r.landZ - 1.4, 1.3, r.landZ + 1.2), 6.1, 6.2, TRIM);
  turned(m, 0, r.landZ + 1.35, 2.75, [[0.45, 0], [0.4, 0.2], [0.75, 0.6], [1.05, 0.95], [1.1, 1.1], [0.95, 1.1]], MARBLE, 20); m.ball(0, 5, r.landZ + 1.2, 0.36, IRON, 14); m.ball(0, 4.86, r.landZ + 1.5, 0.17, IRON, 10); for (const e of [-1, 1]) m.ball(e * 0.13, 5.12, r.landZ + 1.5, 0.07, IRON, 6); m.fine(() => { for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; leaf(m, at(0, 5, r.landZ + 1.2).multiply(turn(a)).multiply(at(0, 0.3, 0)), 0.32, 0.42, 0.16, IRON); } for (const e of [-1, 1]) volute(m, at(e * 0.62, 5.3, r.landZ + 1.18), 0.24, 0.14, IRON, 1.4, e); });
  figure(m, st, 'cechie', scaled(at(0, 6.2, r.landZ - 0.2), 2.1), FIGURE);
  for (const e of [-1, 1]) figure(m, st, e > 0 ? 'vltava' : 'labe', scaled(at(e * 2.9, Y.landing + 1.6, r.landZ - 0.1, e * Math.PI / 2), 1.7), FIGURE);
}

function roofs(m: Mason): void {
  const skirt = (low: XZ[], y0: number, high: XZ[], y1: number, s: Stone) => low.forEach((p, i) => { const j = (i + 1) % low.length; m.quad(P(p, y0), P(high[i], y1), P(high[j], y1), P(low[j], y0), s); });
  const { out, ridge, inn, y0, y1, y2, spine: S, hall: h, rear: R } = ROOF;
  skirt(out, y0, ridge, y1, SLATE); skirt(ridge, y1, inn, y2, SLATE); m.fine(() => ridge.forEach((p, i) => m.rod(P(p, y1), P(ridge[(i + 1) % 4], y1), 0.1, LEAD, 6)));
  for (const c of ROOF.courts) { // prosklené dvorany s ocelovými příčlemi
    hipRoof(m, c.x, (c.z0 + c.z1) / 2, 2 * c.hw, c.z1 - c.z0, 2 * c.ridge, c.y0, c.y1, COURT, true);
    m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i <= 14; i++) { const z = (c.z0 + c.z1) / 2 + (i / 14 * 2 - 1) * c.ridge; m.rod(V(c.x + e * c.hw, c.y0 + 0.03, z), V(c.x, c.y1 + 0.03, z), 0.05, LEAD, 4); } m.rod(V(c.x, c.y1, (c.z0 + c.z1) / 2 - c.ridge), V(c.x, c.y1, (c.z0 + c.z1) / 2 + c.ridge), 0.1, LEAD, 6); });
  }
  m.prism(S, y0 - 1, ROOF.spineTop, SLATE); hipRoof(m, 0, (h.z0 + h.z1) / 2, h.w, h.z1 - h.z0, h.ridge, ROOF.spineTop, h.y1, SLATE, true); skirt(R.p, R.y0, R.top, R.y1, SLATE); m.prism(R.top, R.y1 - 0.1, R.y1, SLATE);
}

export function nationalMuseum(m: Mason, st: Statues): void {
  SIDES.forEach((s, i) => wing(m, st, s, i));
  // sokl, pás nad suterénem, kordonová římsa s podlahou pavlače, kladí a hlavní římsa
  const sill: Profile = [[0, 0], [0.1, 0.02], [0.14, 0.15], [0.2, 0.3], [0, 0.42]];
  m.course(PLAN, [[0.24, -m.under], [0.24, Y.plinth - 0.12], [0.1, Y.plinth], [0, Y.plinth]], 0, STEP);
  // pás nad suterénem přerušují jen vchody portiku
  { const gate = SIDES.findIndex((s) => s.part === 'portico'), { a, b, len, bays } = SIDES[gate], { f } = wallFrame(a, b), on = (t: number): XZ => [a[0] + t * f.u, a[1] + t * f.v], w = WIN.door.w / 2 + 0.05;
    m.course([...PLAN.slice(gate + 1), ...PLAN.slice(0, gate + 1)], sill, Y.band - 0.38, TRIM, false);
    [0, ...bays.map(([t]) => t + w)].forEach((t, i) => m.course([on(t), on(i < bays.length ? bays[i][0] - w : len)], sill, Y.band - 0.38, TRIM, false)); }
  m.prism(PLAN, Y.string, Y.floor, TRIM); m.course(PLAN, [[0, 0], [0.12, 0.03], [0.14, 0.22], [0.3, 0.34], [0.36, 0.6], [0.38, 0.8], [0, 0.82]], Y.string, TRIM);
  m.prism(PLAN, Y.order, Y.cornice, TRIM, true, true); m.course(PLAN, [[0, 0], [0.05, 0], [0.05, 0.22], [0.1, 0.24], [0.1, 0.48], [0.2, 0.58], [0.2, 0.66], [0, 0.68]], Y.order, TRIM);
  cornice(m, PLAN, Y.frieze - 0.25, Y.cornice, 1.02, 0.8);
  roofs(m);
  for (const [x, z] of CORNERS) corner(m, x, z);
  for (const [x, z] of URNS) { m.box(x, z, 0.95, 0.95, Y.cornice, Y.rail + 0.15, TRIM); turned(m, x, z, Y.rail + 0.15, [[0.42, 0], [0.42, 0.12], [0.3, 0.22], [0.28, 0.4], [0.24, 1.6], [0.3, 1.7], [0.5, 1.95], [0.72, 2.15], [0.72, 2.3], [0.5, 2.35]], TRIM, 14); }
  for (const e of [-1, 1]) obelisk(m, e * 40.8, RAMP.wall + 0.2, 0.2);
  tower(m, st);
  front(m, st);
  ramp(m, st);
}
