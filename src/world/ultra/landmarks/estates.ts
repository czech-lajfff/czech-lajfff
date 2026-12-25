// Stavovské divadlo podrobně (Antonín Haffenecker 1781–1783, přestavba Achille Wolfa 1859–1881). Půdorys, výšky a osy sdílí
// s běžným modelem přes world/estatesPlan.ts. Bosované přízemí s otevřeným vjezdem, korintský řád se zlacenými hlavicemi,
// kladí s konzolami a lvími maskami, terasy na volutových konzolách s litinovým balkonem, prohnutá křídla portiku, jevištní věž.
import * as THREE from 'three';
import {
  COLUMNS, CORNICE, FACES, GATE, IRON as BALCONY, MARKET_BAYS, PLAN, PORCH, REAR_GABLE, SIDE_GABLE, STAGE, STAIR, TERRACE, UPPER, VENTS, WIN, Y, roofs, type Kind, type P3, type Win, type XZ,
} from '../../estatesPlan';
import { CLEAR as GLASS, GOLD, IRON, shield, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, leaf, lettering, turned, volute } from './ornament';
import { V, block, bud, capital, palace, tr, wallFrame } from './palace';

const MINT: Stone = { color: '#aebf93', layer: LAYER.stucco, soot: 0.1 }, WHITE: Stone = { color: '#e9e3d2', layer: LAYER.stucco, soot: 0.12 }, RUSTIC: Stone = { color: '#e0d9c6', layer: LAYER.stucco, soot: 0.16 }, OCHRE: Stone = { color: '#cba765', soot: 0.32, rough: 0.7 };
const MARBLE: Stone = { color: '#c9b4a2', kind: KIND.ashlar, soot: 0.2, rough: 0.6 }, PAVING: Stone = { color: '#a9a398', kind: KIND.granite }, TILE: Stone = { color: '#9a4f37', layer: LAYER.tile }, COPPER: Stone = { color: '#7ba08c', layer: LAYER.copper, rough: 0.55 };
const GREEN: Stone = { color: '#274636', layer: LAYER.wood, rough: 0.55 }, SASH: Stone = { color: '#e6e3da', kind: KIND.paint, rough: 0.5 }, DARK: Stone = { color: '#4a453d', soot: 0.6 }, OAK: Stone = { color: '#4b3325', layer: LAYER.wood, rough: 0.5 }, LAMP: Stone = { color: '#efe2bd', kind: KIND.glass, rough: 0.25, soot: 1 }, LOUVRE: Stone = { color: '#6f8d7d', kind: KIND.louvre };
const white = palace({ rustic: RUSTIC, trim: WHITE }), ochre = palace({ rustic: RUSTIC, trim: OCHRE });
const turn = (a: number): THREE.Matrix4 => new THREE.Matrix4().makeRotationZ(a), P = (p: XZ, y: number): THREE.Vector3 => V(p[0], y, p[1]);
const span = (len: number, y0: number, y1: number): P2[] => [[-len, y0], [0, y0], [0, y1], [-len, y1]];
const shape = (w: Win, seg = 14): P2[] => w.top === 'round' ? roundArch(w.w, w.h - w.w / 2, seg) : slab(w.w, 0, w.h);
const lid = (m: Mason, p: XZ[], y: number, s: Stone, up = true): void => m.prism(p, up ? y - 0.02 : y, up ? y : y + 0.02, s, up, !up);

/** dřevěné okno: pevný rám, křídla s příčlemi, u oblouku vějíř nadsvětlíku */
function sash(m: Mason, f: THREE.Matrix4, w: Win, d: number): void {
  const W = w.w / 2, spring = w.top ? w.h - W : w.h, bar = (x0: number, x1: number, y0: number, y1: number, t: number): void => block(m, f, x0, x1, y0, y1, d, d + t, SASH);
  m.panel(f, shape(w), d + 0.01, GLASS);
  m.trim(f, shape(w), [[-0.1, d], [-0.1, d + 0.08], [0, d + 0.08]], SASH, true);
  bar(-0.05, 0.05, 0.08, spring, 0.1); bar(-W, W, spring - (w.top ? 0.06 : 0.09), spring + (w.top ? 0.06 : 0), 0.11);
  const mid = w.top ? spring : w.h, t = mid * (w.top ? 0.68 : 0.64); bar(-W, W, t - 0.06, t + 0.06, 0.11);
  m.fine(() => {
    for (const y of [t / 3, t * 2 / 3, (t + mid) / 2]) bar(-W, W, y - 0.018, y + 0.018, 0.05);
    for (const e of [-1, 1]) bar(e * W / 2 - 0.016, e * W / 2 + 0.016, 0, spring, 0.045);
    if (w.top) { for (let i = 1; i < 6; i++) { const a = i / 6 * Math.PI; m.rod(V(Math.cos(a) * W * 0.24, spring + Math.sin(a) * W * 0.24, d + 0.05).applyMatrix4(f), V(Math.cos(a) * W, spring + Math.sin(a) * W, d + 0.05).applyMatrix4(f), 0.022, SASH, 4); } m.trim(f, shift(roundArch(W * 0.5, 0, 8), 0, spring), [[-0.02, d], [-0.02, d + 0.07], [0.02, d + 0.07], [0.02, d]], SASH); }
  });
}
/** mříž nebo kované vrata ve výřezu */
function grille(m: Mason, f: THREE.Matrix4, w: number, h: number, d: number): void {
  const p = (x: number, y: number): THREE.Vector3 => V(x, y, d).applyMatrix4(f), n = Math.max(3, Math.round(w / 0.32));
  for (const y of [0.08, h]) m.rod(p(-w / 2, y), p(w / 2, y), 0.03, IRON, 5);
  m.far(() => m.panel(f, slab(w, 0.08, h), d, { ...IRON, ao: 0.6 }));
  m.fine(() => { for (let i = 0; i <= n; i++) { const x = -w / 2 + i / n * w; m.rod(p(x, 0.08), p(x, h), 0.016, IRON, 4); if (i < n) for (let y = 0.1; y < h - 0.2; y += 0.42) { m.rod(p(x, y), p(x + w / n, y + 0.42), 0.012, IRON, 4); m.rod(p(x + w / n, y), p(x, y + 0.42), 0.012, IRON, 4); m.ball(...V(x + w / n / 2, y + 0.21, d).applyMatrix4(f).toArray(), 0.03, GOLD, 5); } } });
}

/** okno či vrata jedné osy; vrátí otvor do stěny */
function opening(m: Mason, wall: THREE.Matrix4, s: number, w: Win, kind: Kind | 'market'): P2[] {
  const f = tr(wall, -s, w.y), o = shape(w), W = w.w / 2;
  if (w.y < 1) {
    const deep = kind === 'gate' || kind === 'sideGate' ? 1.4 : 0.35;
    m.reveal(f, o, 0, -deep, kind === 'sideGate' ? RUSTIC : WHITE);
    if (kind === 'gate' || kind === 'sideGate') { m.panel(f, o, -deep + 0.02, DARK); if (kind === 'sideGate') grille(m, f, w.w - 0.06, 2.1, -0.25); }
    else if (kind === 'door' || kind === 'market') {
      m.panel(f, o, -deep + 0.02, GREEN); const top = w.top ? w.h - W : w.h;
      m.fine(() => { block(m, f, -0.04, 0.04, 0, top, -deep, -deep + 0.09, GREEN); for (const e of [-1, 1]) for (const [y, h] of [[0.2, 0.62], [0.95, 0.75], [1.82, top - 2]]) m.trim(tr(f, e * W * 0.5, y, -deep + 0.02), slab(W * 0.72, 0, h), [[-0.05, 0.03], [0, 0.05], [0.05, 0]], GREEN, true); if (w.top) grille(m, tr(f, 0, top), w.w * 0.9, 0.35, -deep + 0.08); });
    } else { m.panel(f, o, -deep + 0.02, GLASS); grille(m, f, w.w - 0.08, w.h - W, -0.15); }
    if (w.top) m.fine(() => { const n = 9; for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * Math.PI, g = f.clone().multiply(at(0, w.h - W, 0)).multiply(turn(a - Math.PI / 2)), k = W * Math.PI / n * 0.9; block(m, g, -k / 2, k / 2, W + 0.03, W + (i === 4 ? 0.62 : 0.48), 0, i === 4 ? 0.18 : 0.12, RUSTIC); } });
    return shift(o, -s, w.y);
  }
  m.reveal(f, o, 0, -0.26, WHITE); sash(m, f, w, -0.24);
  if (kind === 'market') return shift(o, -s, w.y);
  // edikula: úzké pilastry se zlacenou hlavicí, kladí s římsou a parapet
  const lower = w.y < 9, side = 0.24, X = W + 0.16, top = w.h + 0.12;
  if (w.top) m.trim(f, jambs(o).slice(0, -1), [[0, 0], [0, 0.05], [0.09, 0.07], [0.12, 0]], WHITE);
  for (const e of [-1, 1]) {
    const c = e * (X + side / 2 - 0.05);
    block(m, f, c - side / 2, c + side / 2, -0.05, top - 0.42, 0, 0.09, WHITE); block(m, f, c - side / 2 - 0.03, c + side / 2 + 0.03, top - 0.08, top, 0, 0.16, OCHRE);
    m.fine(() => { for (const q of [-0.07, 0.07]) leaf(m, tr(f, c + q, top - 0.42, 0.08), 0.15, 0.32, 0.09, OCHRE); }); m.far(() => block(m, f, c - side / 2, c + side / 2, top - 0.42, top - 0.08, 0, 0.13, OCHRE));
  }
  const R = X + side + 0.02;
  m.trim(f, [[-R, top], [R, top]].reverse() as P2[], [[0, 0], [0, 0.1], [0.16, 0.1], [0.18, 0.13], [lower ? 0.42 : 0.3, 0.13], [lower ? 0.46 : 0.34, 0.3], [lower ? 0.56 : 0.42, 0.33], [lower ? 0.6 : 0.46, 0]], WHITE);
  block(m, f, -R, R, top, top + (lower ? 0.6 : 0.46), 0, 0.1, WHITE); if (lower) block(m, f, -R - 0.12, R + 0.12, top + 0.42, top + 0.58, 0, 0.32, WHITE);
  block(m, f, -R - 0.06, R + 0.06, -0.24, -0.05, 0, 0.22, WHITE); if (!lower) for (const e of [-1, 1]) block(m, f, e * (R - 0.2) - 0.18, e * (R - 0.2) + 0.18, -0.85, -0.24, 0, 0.08, WHITE);
  return shift(o, -s, w.y);
}

/** pilastr hlavního řádu se zlacenou korintskou hlavicí */
function pilaster(m: Mason, wall: THREE.Matrix4, s: number, w = 0.8, z = 0.16): void {
  const f = tr(wall, -s, 0), h = w / 2;
  block(m, f, -h - 0.1, h + 0.1, Y.floor - 0.12, Y.floor + 0.22, 0, z + 0.12, WHITE); block(m, f, -h - 0.05, h + 0.05, Y.floor + 0.22, Y.floor + 0.36, 0, z + 0.06, OCHRE); block(m, f, -h, h, Y.floor + 0.36, Y.order, 0, z, WHITE);
  block(m, f, -h, h, Y.order, Y.capital - 0.12, 0, z + 0.02, OCHRE); block(m, f, -h - 0.14, h + 0.14, Y.capital - 0.13, Y.capital, 0, z + 0.18, OCHRE);
  m.fine(() => {
    for (const x of [-0.29, 0, 0.29]) leaf(m, tr(f, x * w / 0.8, Y.order, z + 0.02), 0.27, 0.46, 0.17, OCHRE); for (const x of [-0.16, 0.16]) leaf(m, tr(f, x * w / 0.8, Y.order + 0.2, z + 0.02), 0.26, 0.56, 0.2, OCHRE);
    for (const e of [-1, 1]) { volute(m, tr(f, e * h * 0.98, Y.capital - 0.32, z), 0.18, 0.16, OCHRE, 1.4, e); volute(m, tr(f, e * 0.13, Y.capital - 0.3, z), 0.1, 0.1, OCHRE, 1.2, -e); } m.ball(...V(0, Y.capital - 0.1, z + 0.17).applyMatrix4(f).toArray(), 0.08, OCHRE, 6);
  });
}
/** sloup: atická patka, hladký dřík s entazí, korintská hlavice */
function column(m: Mason, x: number, z: number, r: number, foot: number): void {
  m.box(x, z, r * 2.9, r * 2.9, foot - 0.18, foot, WHITE); turned(m, x, z, foot, ATTIC_BASE, OCHRE, 22, r * 0.94);
  const a = foot + r * 0.8, h = Y.order - a; m.loft(x, z, Array.from({ length: 7 }, (_, i): P2 => { const t = i / 6; return [r * (1 - 0.15 * t * t), a + h * t]; }), 28, WHITE, 0, true);
  m.fine(() => capital(m, x, z, Y.order, r * 0.85, Y.capital - Y.order, OCHRE)); m.far(() => m.loft(x, z, [[r * 0.9, Y.order], [r * 1.5, Y.capital]], 4, OCHRE, Math.PI / 4));
}

/** svislý pás soklu nebo bosáže přerušený otvory */
function plinth(m: Mason, w: THREE.Matrix4, len: number, cuts: P2[]): void {
  let s = 0; for (const [a, b] of [...cuts, [len, len] as P2].sort((p, q) => p[0] - q[0])) { if (a - s > 0.08) { block(m, w, -a, -s, -m.under, Y.plinth - 0.1, 0, 0.16, MARBLE); block(m, w, -a, -s, Y.plinth - 0.1, Y.plinth, 0, 0.12, MARBLE); } s = Math.max(s, b); }
}

/** jedna strana půdorysu: přízemí a patro */
function side(m: Mason, i: number): void {
  const j = (i + 1) % PLAN.length, { f, m: low } = wallFrame(PLAN[i], PLAN[j]), up = wallFrame(UPPER[i], UPPER[j]), lower: P2[][] = [], upper: P2[][] = [], cuts: [number, Win][] = [], same = (p: XZ, q: XZ): boolean => p[0] === q[0] && p[1] === q[1];
  const face = FACES.find((q) => same(q.a, UPPER[i]) && same(q.b, UPPER[j])), rear = f.v === 0 && f.u > 0 && PLAN[i][1] < -37, gate = PLAN[i][1] > 38 && PLAN[j][1] > 38;
  for (const [t, kinds] of face?.bays ?? []) for (const kind of kinds) { const w: Win = WIN[kind], o = opening(m, w.y < 1 ? low : up.m, t, w, kind); if (w.y < 1) { lower.push(o); cuts.push([t, w]); } else upper.push(o); }
  if (rear) {
    const x0 = PLAN[i][0], x1 = PLAN[j][0], inside = (x: number): boolean => x > x0 && x < x1;
    for (const x of MARKET_BAYS.portals) if (inside(x)) { const w: Win = { y: 0.1, w: 1.95, h: 4, top: 'round' }; lower.push(opening(m, low, x - x0, w, 'market')); cuts.push([x - x0, w]); }
    for (const x of MARKET_BAYS.windows) if (inside(x)) for (const w of [{ y: 6.35, w: 1.7, h: 2.55 }, { y: 9.95, w: 1.75, h: 3.3, top: 'round' }] as Win[]) upper.push(opening(m, up.m, x - x0, w, 'market'));
    market(m, up.m, x0, inside);
  }
  if (gate) { const w = 2 * GATE.half, o: P2[] = shift(slab(w, -m.under + 0.05, Y.band - 0.1), -f.len / 2, 0); lower.push(o); m.reveal(low, o, 0, GATE.z - 38.3, RUSTIC); entrance(m); cuts.push([f.len / 2, { y: 0, w: w - 0.04, h: 9 }]); }
  m.wall(low, span(f.len, -m.under, Y.floor), lower, RUSTIC); m.wall(up.m, span(up.f.len, Y.floor, Y.capital + 0.02), upper, MINT);
  if (f.len > 0.7) { white.rustication(m, low, f.len, cuts, Y.plinth + 0.02, Y.band); plinth(m, low, f.len, cuts.map(([t, w]): P2 => [t - w.w / 2, t + w.w / 2])); }
  for (const t of face?.pilasters ?? []) pilaster(m, up.m, t, face?.part === 'portico' || face?.part === 'curve' ? 0.7 : 0.8);
}

/** vjezd pod portikem: zadní stěna s obloukem, kovaná vrata, prosklené dveře vestibulu, zlacené konzoly */
function entrance(m: Mason): void {
  const f = at(0, 0, GATE.z), o = opening(m, f, 0, WIN.gate, 'gate'); m.wall(f, slab(2 * GATE.half, -m.under, Y.band - 0.1), [o], RUSTIC); grille(m, tr(f, 0, 0.1), WIN.gate.w - 0.06, 2.1, -0.3);
  const d = at(0, 0.1, GATE.z - 1.36); for (const e of [-1, 0, 1]) { m.panel(tr(d, e * 0.85, 0, 0.03), slab(0.72, 0.15, 2.5), 0, OAK); m.panel(tr(d, e * 0.85, 0, 0.05), slab(0.5, 0.8, 2.35), 0, LAMP); }
  lid(m, [[-GATE.half, GATE.z - 1.4], [GATE.half, GATE.z - 1.4], [GATE.half, 38.3], [-GATE.half, 38.3]], 0.12, PAVING);
  const g = at(0, 0, 38.3); block(m, g, -GATE.half, GATE.half, Y.band - 0.12, Y.band, -1.2, 0.02, WHITE);
  m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(g, e * (GATE.half - 0.3), 5.75, 0.14), 0.3, 0.16, OCHRE, 1.6, e); leaf(m, tr(g, e * (GATE.half - 0.3), 5.0, 0.12), 0.36, 0.7, 0.2, OCHRE); for (let k = 0; k < 5; k++) bud(m, tr(g, e * (0.25 + k * 0.28), 5.55 - 0.3 * Math.cos(k * 0.36), 0.14), 0.3, 0.34, 0.12, OCHRE); } });
  // lucerny a tabulky na pilířích
  for (const e of [-1, 1]) lantern(m, tr(g, e * 3.45, 4.35, 0.12));
}
/** nástěnná lucerna na kovaném rameni */
function lantern(m: Mason, f: THREE.Matrix4): void {
  const p = (x: number, y: number, z: number): THREE.Vector3 => V(x, y, z).applyMatrix4(f), q = p(0, -0.55, 0.62);
  m.rod(p(0, 0, 0), p(0, 0.28, 0.62), 0.025, IRON, 5); m.rod(p(0, 0.28, 0.62), p(0, 0, 0.62), 0.015, IRON, 4); m.loft(q.x, q.z, [[0.1, q.y - 0.12], [0.2, q.y + 0.32]], 6, LAMP); m.loft(q.x, q.z, [[0.26, q.y + 0.3], [0.1, q.y + 0.5], [0.02, q.y + 0.58]], 6, OCHRE); m.loft(q.x, q.z, [[0.03, q.y - 0.2], [0.13, q.y - 0.11]], 6, OCHRE);
}

/** průčelí na Ovocný trh: slepé kazety, vlysy s rozvilinami, balkonky, sloupy a pilastry */
function market(m: Mason, w: THREE.Matrix4, x0: number, inside: (x: number) => boolean): void {
  const S = (x: number): number => x - x0;
  for (const x of MARKET_BAYS.windows) if (inside(x)) {
    const f = tr(w, -S(x), 0); block(m, f, -1.12, 1.12, 9.6, 9.85, 0, 0.35, WHITE); block(m, f, -1.05, 1.05, 9.05, 9.25, 0, 0.16, WHITE); for (const e of [-1, 1]) { block(m, f, e * 1.02 - 0.12, e * 1.02 + 0.12, 6.3, 9.05, 0, 0.1, WHITE); block(m, f, e * 1.0 - 0.1, e * 1.0 + 0.1, 9.85, 12.4, 0, 0.1, WHITE); }
    m.trim(tr(f, 0, 9.95), jambs(roundArch(1.75, 2.425, 14)).slice(0, -1), [[0, 0], [0, 0.08], [0.18, 0.12], [0.22, 0]], WHITE); m.fine(() => { leaf(m, tr(f, 0, 13.1, 0.1), 0.34, 0.6, 0.16, OCHRE); for (const e of [-1, 1]) volute(m, tr(f, e * 0.85, 13.35, 0.03), 0.24, 0.08, OCHRE, 1.4, e); });
    grille(m, tr(f, 0, 9.85), 1.9, 0.85, 0.28);
  }
  for (const x of MARKET_BAYS.blind) if (inside(x)) for (const [y, h] of [[6.5, 2.2], [9.9, 3.3]]) { const f = tr(w, -S(x), y); m.trim(f, slab(2.5, 0, h), [[-0.05, 0], [-0.02, 0.05], [0.1, 0.05], [0.14, 0.1], [0.18, 0]], WHITE, true); if (h > 3) block(m, f, -1.45, 1.45, h + 0.12, h + 0.3, 0, 0.24, WHITE); }
  const a = inside(0) ? -5.4 : MARKET_BAYS.blind.find(inside)! - 1.5, b = inside(0) ? 5.4 : a + 3;
  block(m, w, -S(b), -S(a), 13.75, 13.95, 0, 0.1, OCHRE); ochre.scroll(m, w, S(a), S(b), 14.0, 0.72, 0.03); m.far(() => block(m, w, -S(b), -S(a), 14.0, 14.7, 0, 0.06, OCHRE));
  block(m, w, -S(b), -S(a), 9.3, 9.42, 0, 0.14, WHITE);
  for (const x of MARKET_BAYS.pilasters) if (inside(x)) pilaster(m, w, S(x), 0.95, 0.24);
  for (const x of MARKET_BAYS.columns) if (inside(x)) column(m, x, -38.3 - 0.42, 0.46, Y.floor);
}

/** profil kladí a hlavní římsy od spodku architrávu po okap */
const ENTABLATURE: Profile = [[0.02, 0], [0.04, 0.02], [0.04, 0.22], [0.08, 0.24], [0.08, 0.44], [0.16, 0.5], [0.16, 0.55], [0.04, 0.57], [0.04, 1.2], [0.1, 1.24], [0.12, 1.32], [0.2, 1.36], [0.2, 1.68], [0.27, 1.74], [0.29, 1.84], [0.29, 2.14], [0.62, 2.18], [0.62, 2.48], [0.67, 2.52], [0.69, 2.86], [0.75, 3.02], [0.75, 3.2], [-0.25, 3.22]];
/** zubořez, akantové konzoly a lví masky podél úseku; `f` má počátek ve spodku kladí */
function enrich(m: Mason, f: THREE.Matrix4, len: number, base: number): void {
  const n = Math.max(1, Math.round(len / 0.62)), k = n * 3;
  m.fine(() => {
    for (let i = 0; i < k; i++) { const x = -(i + 0.5) / k * len; block(m, f, x - 0.06, x + 0.06, base + 1.4, base + 1.66, 0.19, 0.29, WHITE); }
    for (let i = 0; i < n; i++) { const x = -(i + 0.5) / n * len, g = tr(f, x, base + 1.88, 0.28); block(m, g, -0.11, 0.11, 0.08, 0.28, 0, 0.32, OCHRE); bud(m, tr(g, 0, -0.06, 0.02), 0.2, 0.36, 0.26, OCHRE); const h = tr(f, x, base + 2.7, 0.69); m.mesh(new THREE.SphereGeometry(0.09, 6, 4), h, OCHRE, true); bud(m, tr(h, 0, -0.13), 0.24, 0.26, 0.05, OCHRE); }
  });
  m.far(() => { block(m, f, -len, 0, base + 1.86, base + 2.14, 0.28, 0.5, OCHRE); });
}

/** štít nad kladím: pole, stoupající římsy se zubořezem a konzolami */
function gable(m: Mason, f: THREE.Matrix4, half: number, rise: number, d: number, deep: number): void {
  const L = Math.hypot(half, rise), a = Math.atan2(rise, half), T = rise - 0.62 * L / half;
  m.panel(f, [[-half * T / rise, 0], [half * T / rise, 0], [0, T]], 0.04, WHITE);
  m.trim(f, [[half + 0.02, 0], [0, rise], [-half - 0.02, 0]], [[-0.66, 0.02], [-0.6, 0.1], [-0.42, 0.14], [-0.36, 0.2], [-0.24, 0.22], [-0.22, d - 0.12], [-0.06, d - 0.08], [0.02, d], [0.06, d]], WHITE);
  m.trim(f, [[half + 0.02, 0], [0, rise], [-half - 0.02, 0]], [[0.03, d], [0.03, d + 0.05], [0.09, d + 0.05], [0.1, -deep]], COPPER);
  for (const e of [-1, 1]) { // rámec stoupá od rohu k vrcholu
    const g = tr(f, e * half, 0).multiply(turn(e > 0 ? Math.PI - a : a)), n = Math.round((L - 0.8) / 0.62), up = e > 0 ? -1 : 1;
    m.fine(() => { for (let i = 0; i < n; i++) { const x = 0.7 + (i + 0.5) / n * (L - 0.9); for (const q of [-0.2, 0, 0.2]) block(m, g, x + q - 0.055, x + q + 0.055, Math.min(up * -0.58, up * -0.4), Math.max(up * -0.58, up * -0.4), 0.1, 0.22, WHITE); block(m, g, x - 0.1, x + 0.1, Math.min(up * -0.36, up * -0.22), Math.max(up * -0.36, up * -0.22), 0.2, d - 0.16, OCHRE); m.mesh(new THREE.SphereGeometry(0.08, 6, 4), tr(g, x, up * -0.1, d - 0.04), OCHRE, true); } });
  }
}

/** kladí po obvodu a čtyři štíty */
function crown(m: Mason): void {
  m.course(PLAN, ENTABLATURE, Y.capital, WHITE);
  for (let i = 0; i < PLAN.length; i++) { const { f, m: w } = wallFrame(PLAN[i], PLAN[(i + 1) % PLAN.length]); if (f.len > 0.9) enrich(m, w, f.len, Y.capital); }
  lid(m, [[-5, 38.3], [5, 38.3], [5.15, 35.1], [-5.15, 35.1]], Y.capital, WHITE, false); lid(m, [[-5, 38.3], [5, 38.3], [5.15, 35.1], [-5.15, 35.1]], Y.floor + 0.02, PAVING);
  // portikus: nápis, znak v poli štítu
  const f = at(0, Y.eaves, 38.34); gable(m, f, 5.75, Y.portico - Y.eaves + 0.05, 0.75, 0.4);
  lettering(m, at(0, 15.98, 38.36), 'PATRIAE ET MUSIS', 0.44, OCHRE, 0.13, 0.02);
  shield(m, tr(f, 0, 0.62, 0.06), 0.72, '#8c3029', '#e8e4da', 2); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(f, e * 0.5, 0.85, 0.06), 0.2, 0.09, OCHRE, 1.4, e); for (let k = 0; k < 4; k++) leaf(m, tr(f, e * (0.45 + k * 0.38), 0.12, 0.05).multiply(turn(-e * (1.1 + k * 0.08))), 0.26, 0.62, 0.12, OCHRE); } for (let k = 0; k < 5; k++) bud(m, tr(f, (k - 2) * 0.13, 1.06, 0.1), 0.13, 0.26, 0.1, OCHRE); });
  // boky a Ovocný trh
  const S = SIDE_GABLE; for (const e of [-1, 1]) { const g = at(e * 12.79, Y.eaves, S.z, e * Math.PI / 2); gable(m, g, S.half, S.top - Y.eaves, 0.75, 0.4); }
  const r = at(0, Y.eaves, -38.34, Math.PI), h = REAR_GABLE.top - Y.eaves + 0.05; gable(m, r, REAR_GABLE.half + 0.7, h, 0.75, 0.5);
  for (const [x, y] of [[0, h], [-REAR_GABLE.half - 0.3, 0.12], [REAR_GABLE.half + 0.3, 0.12]]) { const g = tr(r, x, y, 0.35); block(m, g, -0.45, 0.45, -0.1, 0.25, -0.35, 0.35, WHITE); m.fine(() => { for (let k = 0; k < 7; k++) for (const q of [0, Math.PI]) leaf(m, tr(g, 0, 0.25).multiply(at(0, 0, 0, q)).multiply(turn((k - 3) * 0.36)), 0.3, 1.15 - Math.abs(k - 3) * 0.13, 0.16, OCHRE); }); m.far(() => bud(m, tr(g, 0, 0.25), 0.9, 1.15, 0.2, OCHRE)); }
}

/** předsíň, schodiště, terasa a litinový balkon jednoho boku (s = ±1) */
function terrace(m: Mason, s: 1 | -1): void {
  const T = TERRACE, B = PORCH, wall = 12.75, box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, c: Stone): void => m.box(s * (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0, y1, c);
  // předsíň: dva pilíře, kladí a střecha
  const roof: P2[] = [[s * B.x0, B.z0], [s * B.x1, B.z0], [s * B.x1, B.z1], [s * B.x0, B.z1]]; m.prism(roof, B.beam, B.top - 0.05, WHITE, true, true);
  m.course([[s * B.x0, B.z1], [s * B.x1, B.z1], [s * B.x1, B.z0]].slice(0, 3)[s > 0 ? 'reverse' : 'slice']() as P2[], [[0, 0], [0.05, 0.02], [0.05, 0.28], [0.1, 0.32], [0.24, 0.5], [0.26, 0.72], [0, 0.78]], B.beam, WHITE, false);
  for (const z of [B.z0 + 0.32, B.z1 - 0.32]) { box(B.x1 - 0.62, B.x1, z - 0.31, z + 0.31, 0.75, B.beam, WHITE); box(B.x1 - 0.7, B.x1 + 0.08, z - 0.39, z + 0.39, -m.under, 0.75, MARBLE); box(B.x1 - 0.7, B.x1 + 0.08, z - 0.39, z + 0.39, B.beam - 0.3, B.beam - 0.08, WHITE); }
  { const q = s * (B.x1 - 0.95), z = B.z1 - 0.5; m.rod(V(q, B.beam, z - 1.5), V(q, B.beam - 0.5, z - 1.5), 0.015, IRON, 4); m.loft(q, z - 1.5, [[0.1, B.beam - 0.95], [0.2, B.beam - 0.5], [0.06, B.beam - 0.36]], 6, LAMP); }
  // schody se zděným zábradlím a kovanou brankou
  const n = 27, { z0, z1, foot } = STAIR, dz = (z1 - z0) / n, dy = (Y.terrace - foot) / n;
  for (let i = 0; i < n; i++) box(B.x0, B.x1 - 0.3, z1 - (i + 1) * dz, z1 - i * dz, foot + (i - 2) * dy, foot + (i + 1) * dy, PAVING);
  for (const [x, t, c, cap] of [[B.x1, 0.3, WHITE, 0.95], [B.x1 + 0.05, 0.4, MARBLE, 1.07]] as const) { const lo = cap > 1 ? 0.95 : -9, p: P2[] = [[-z1, Math.max(-m.under, foot + lo)], [-z1, foot + cap], [-z0, Y.terrace + cap], [-z0, Math.max(-m.under, Y.terrace + lo)]], g = new THREE.ExtrudeGeometry(new THREE.Shape(p.map(([a, b]) => new THREE.Vector2(a, b))), { depth: t, bevelEnabled: false }).rotateY(Math.PI / 2); m.mesh(g, at(s > 0 ? x - t : -x, 0, 0), c); }
  grille(m, at(s * (B.x0 + B.x1 - 0.3) / 2, 0.5, z1 + 0.05), B.x1 - B.x0 - 0.35, 1.7, 0);
  // terasa: deska s římsou na volutových konzolách, prolamované zábradlí
  const X = T.x, edge: P2[] = [[s * wall, T.z1], [s * X, T.z1], [s * X, T.z0], [s * wall, T.z0]], out = (s > 0 ? [...edge].reverse() : edge) as P2[];
  box(wall, X, T.z0, T.z1, Y.terrace - 0.3, Y.terrace - 0.02, WHITE); lid(m, edge, Y.terrace, PAVING); m.course(out, [[-0.05, 0], [0.02, 0.02], [0.06, 0.2], [0.16, 0.3], [0.18, 0.42], [-0.1, 0.44]], Y.terrace - 0.42, WHITE, false);
  const ins = out.map(([x, z]): P2 => [x === s * wall ? x : x - s * 0.16, z + (z === T.z1 ? -0.16 : 0.16)]);
  m.balustrade(ins, Y.terrace, Y.rail - Y.terrace, RUSTIC, { closed: false, t: 0.2, cell: 0.62 });
  for (const z of T.posts) {
    box(X - 0.42, X + 0.04, z - 0.24, z + 0.24, Y.terrace, Y.rail + 0.02, WHITE); box(X - 0.48, X + 0.1, z - 0.3, z + 0.3, Y.rail + 0.02, Y.rail + 0.13, MARBLE);
    // konzola: čtvrtkruhový náběh s volutou
    const c = Array.from({ length: 9 }, (_, i): P2 => { const a = i / 8 * Math.PI / 2; return [(X - 0.15 - wall) * (1 - Math.cos(a)), 2.75 + 2.2 * Math.sin(a) * 0.98]; }), g = new THREE.ExtrudeGeometry(new THREE.Shape([...c, [0, 4.95] as P2].reverse().map(([x, y]) => new THREE.Vector2(s * x, y))), { depth: 0.42, bevelEnabled: false }); m.mesh(g, at(s * wall, 0, z - 0.21), RUSTIC);
    m.fine(() => { for (const e of [-1, 1]) volute(m, at(s * (X - 0.55), 4.58, z + e * 0.21, e > 0 ? 0 : Math.PI), 0.26, 0.05, WHITE, 1.6, s * e); });
  }
  // litinový balkon
  const K = BALCONY, y = Y.balcony, rail: P2[] = [[s * (wall + 1.2), K.z1], [s * K.x, K.z1], [s * K.x, K.z0], [s * (wall + 1.2), K.z0]]; box(wall, K.x, K.z0, K.z1, y - 0.12, y, IRON); box(K.x - 0.12, K.x, K.z0, K.z1, y - 0.5, y - 0.12, IRON); for (const z of K.posts) box(wall, K.x - 0.1, z - 0.06, z + 0.06, y - 0.36, y - 0.12, IRON);
  m.fine(() => { for (let z = K.z0 + 0.15; z < K.z1; z += 0.3) { const f = at(s * K.x, y - 0.31, z, s * Math.PI / 2); m.trim(f, slab(0.2, -0.1, 0.1), [[-0.02, 0], [-0.02, 0.03], [0.02, 0.03], [0.02, 0]], OCHRE, true); } });
  for (const z of K.posts) { const x = s * (K.x - 0.14), b = Y.rail + 0.13; turned(m, x, z, b, [[0.24, 0], [0.24, 0.1], [0.15, 0.2], [0.2, 0.42], [0.22, 0.6], [0.12, 0.8], [0.15, 0.95], [0.17, 1.35], [0.1, 1.5], [0.12, 1.6], [0.085, 1.75], [0.075, y - 0.75 - b], [0.12, y - 0.7 - b], [0.2, y - 0.5 - b]], IRON, 12);
    m.fine(() => { for (let i = 0; i < 6; i++) { const f = at(x, 0, z, i * Math.PI / 3); bud(m, f.clone().multiply(at(0, b + 1.0, 0.15)), 0.13, 0.32, 0.05, GOLD); bud(m, f.clone().multiply(at(0, y - 0.74, 0.1)), 0.14, 0.24, 0.09, GOLD); } }); }
  const fence = (p: P2[]): void => { for (let i = 0; i + 1 < p.length; i++) { const [a, b] = [p[i], p[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(L / 0.92)), q = (t: number, h: number): THREE.Vector3 => V(a[0] + (b[0] - a[0]) * t, y + h, a[1] + (b[1] - a[1]) * t); m.rod(q(0, 1), q(1, 1), 0.04, IRON, 5); m.rod(q(0, 0.1), q(1, 0.1), 0.025, IRON, 4);
    for (let c = 0; c <= k; c++) { const [x, , z] = q(c / k, 0).toArray(); m.box(x, z, 0.07, 0.07, y, y + 1.08, IRON); } m.fine(() => { for (let c = 0; c < k * 2; c++) { const u = c / k / 2, v = (c + 1) / k / 2; m.rod(q(u, 0.1), q(v, 1), 0.012, IRON, 4); m.rod(q(v, 0.1), q(u, 1), 0.012, IRON, 4); m.rod(q((u + v) / 2, 0.1), q((u + v) / 2, 1), 0.012, IRON, 4); m.rod(q(u, 0.55), q(v, 0.55), 0.012, IRON, 4); } }); } };
  fence(rail);
  for (const [a, b] of K.wings) { const x = K.small; box(wall, x, a + 0.1, b - 0.1, y - 0.28, y, WHITE); box(wall, x + 0.08, a + 0.02, b - 0.02, y - 0.08, y, IRON); fence([[s * x, b - 0.15], [s * x, a + 0.15]]); fence([[s * wall, a < 0 ? a + 0.15 : b - 0.15], [s * x, a < 0 ? a + 0.15 : b - 0.15]]);
    for (const z of [a + 0.75, b - 0.75]) { const c: P2[] = [[0, 0], [1.05, 0], [1, -0.3], [0.55, -0.55], [0.28, -1], [0, -1.15]], g = new THREE.ExtrudeGeometry(new THREE.Shape((s > 0 ? [...c].reverse() : c).map(([u, v]) => new THREE.Vector2(s * u, v))), { depth: 0.36, bevelEnabled: false }); m.mesh(g, at(s * wall, y - 0.28, z - 0.18), OCHRE); m.fine(() => { for (const e of [-1, 1]) volute(m, at(s * (wall + 0.8), y - 0.52, z + e * 0.18, e > 0 ? 0 : Math.PI), 0.2, 0.05, OCHRE, 1.6, s * e); leaf(m, at(s * (wall + 0.24), y - 1.35, z, s * Math.PI / 2), 0.34, 0.85, 0.5, OCHRE); }); } }
}

/** krytina, jevištní věž a větrací nástavby */
function roof(m: Mason): void {
  for (const { skin, p } of roofs()) for (let i = 1; i + 1 < p.length; i++) { const [a, b, c] = [p[0], p[i], p[i + 1]].map((q: P3) => V(...q)), up = b.clone().sub(a).cross(c.clone().sub(a)).y >= 0; m.tri(a, up ? b : c, up ? c : b, skin === 'tile' ? TILE : COPPER); }
  // podokapní žlab a hřebenáče
  m.course(CORNICE, [[-0.05, 0], [0.08, 0.02], [0.13, 0.1], [0.08, 0.12], [-0.05, 0.1]], Y.eaves + 0.02, COPPER);
  m.rod(V(0, 26.24, -28.2), V(0, 26.24, 20), 0.12, TILE, 6); for (const e of [-1, 1]) { m.rod(V(0, 26.24, 20), V(e * 11.55, 18.56, 32.15), 0.12, TILE, 6); m.rod(V(0, 26.24, -28.2), V(e * 11.75, 18.56, -38.45), 0.12, TILE, 6); }
  for (const v of [STAGE, ...VENTS]) {
    const stage = v === STAGE, s = stage ? WHITE : LOUVRE, [[, z0], , [x, z1]] = v.p; for (let i = 0; i < 4; i++) m.quad(P(v.p[i], v.foot), P(v.p[i], v.eaves), P(v.p[(i + 1) % 4], v.eaves), P(v.p[(i + 1) % 4], v.foot), s);
    m.tri(V(-x, v.eaves, z1), V(x, v.eaves, z1), V(0, v.ridge, z1), s); m.tri(V(x, v.eaves, z0), V(-x, v.eaves, z0), V(0, v.ridge, z0), s); m.rod(V(0, v.ridge + 0.04, z0 - 0.35), V(0, v.ridge + 0.04, z1 + 0.35), stage ? 0.12 : 0.07, stage ? TILE : COPPER, 6);
    for (const e of [-1, 1]) { m.rod(V(e * (x + 0.4), v.eaves - 0.17, z0 - 0.35), V(e * (x + 0.4), v.eaves - 0.17, z1 + 0.35), 0.08, COPPER, 6); if (stage) { const f = at(e * x, 0, (z0 + z1) / 2, e * Math.PI / 2), L = z1 - z0; block(m, f, -L / 2, L / 2, v.eaves - 0.55, v.eaves - 0.2, 0, 0.25, WHITE); for (let k = 0; k < 4; k++) m.trim(tr(f, (k - 1.5) * L / 4, 20.6), slab(L / 4 - 1, 0, 3.4), [[-0.04, 0], [0, 0.05], [0.12, 0.05], [0.16, 0]], WHITE, true); } }
    if (stage) for (const [z, a] of [[z0, Math.PI], [z1, 0]] as const) { const f = at(0, 0, z, a); m.trim(f, ellipse(0, 28, 0.9, 0.9, 20), [[-0.05, 0], [0, 0.08], [0.16, 0.08], [0.2, 0]], WHITE, true); m.panel(f, ellipse(0, 28, 0.9, 0.9, 20), 0.03, LOUVRE); m.trim(f, [[x + 0.2, v.eaves - 0.1], [0, v.ridge - 0.02], [-x - 0.2, v.eaves - 0.1]], [[-0.45, 0], [-0.4, 0.12], [-0.12, 0.2], [0, 0.32], [0.02, 0]], WHITE); }
  }
}

export function estates(m: Mason): void {
  for (let i = 0; i < PLAN.length; i++) side(m, i);
  m.course(PLAN, [[0.1, 0], [0.16, 0.03], [0.2, 0.18], [0.3, 0.26], [0.32, 0.38], [0, 0.44]], Y.band, WHITE); m.course(PLAN, [[0, 0], [0.06, 0.02], [0.12, 0.12], [0.12, 0.2], [0, 0.24]], Y.floor - 0.24, WHITE);
  for (const x of COLUMNS.x) column(m, x, COLUMNS.z, COLUMNS.r, Y.floor + 0.2);
  for (const e of [-1, 1]) m.rod(V(e * 3.1, Y.floor + 0.3, 38.6), V(e * 2.7, 15, 40.2), 0.05, IRON, 6, 0.03); // žerdě vlajek
  crown(m); roof(m); for (const s of [-1, 1] as const) terrace(m, s);
  // nízký přístavek na východním boku
  m.prism([[11, -28], [12.9, -28], [12.9, -22.6], [11, -22.6]], -m.under, Y.string, RUSTIC); m.course([[11, -28], [12.9, -28], [12.9, -22.6], [11, -22.6]], [[0, 0], [0.1, 0.05], [0.24, 0.24], [0.26, 0.36], [0, 0.4]], Y.band, WHITE);
}
