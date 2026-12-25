// Kostel svatého Tomáše v Ultra: dvojí řád průčelí s dělenými frontony, červené edikuly, portály s nikami, zvlněný štít,
// věž s osmibokou jehlou a kupole s lucernou. Rozměry sdílí s běžným modelem tomasPlan.ts. Sochy v nikách jsou obecné postavy.
import * as THREE from 'three';
import { AISLE_ROOF, AISLE_WIN, AXIS, BAY, BELL, BUTTRESSES, CORNERS, CROSS, CROSS_GABLE, DOME, FACES, GABLE, LIDS, NAVE_ROOF, NICHE, PIERS, PORCH, PORCH_COLUMNS, PORCH_PIERS, PYLON, ROUND, SCROLL, SOUTH_Z, SPIRE, TOWER, TOWER_FACES, TURRET, UP, WEST, WING, WING_END, Y, outward, up, type Face, type P3, type Win, type XZ } from '../../tomasPlan';
import { COPPER, GLASS, IRON, slab } from './gothic';
import { KIND, LAYER, at, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, leaf, star, turned, volute } from './ornament';
import { V, block, bud, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#ecd7ab', layer: LAYER.stucco, rough: 0.94, soot: 0.08 }, TRIM: Stone = { color: '#bfc0c3', layer: LAYER.stucco, rough: 0.92, soot: 0.16 }, RED: Stone = { color: '#a9665a', layer: LAYER.stucco, rough: 0.92, soot: 0.12 }, STONE: Stone = { color: '#8f786a', rough: 0.85, soot: 0.2 };
const TILES: Stone = { color: '#6f4c42', layer: LAYER.tile, rough: 0.88 }, LOW: Stone = { color: '#a5573f', layer: LAYER.tile, rough: 0.86 }, SPIRE_CU: Stone = { ...COPPER, color: '#64877c' }, ROOF_CU: Stone = { ...COPPER, color: '#86ab9b' }, SHADE: Stone = { color: '#2a2622', kind: KIND.paint }, DOOR: Stone = { color: '#3c3a3e', kind: KIND.paint, metal: 0.3, rough: 0.6 };
const GOLD: Stone = { color: '#e0ae45', kind: KIND.paint, metal: 0.85, rough: 0.35 }, BRONZE: Stone = { color: '#3a3531', rough: 0.6, soot: 0.3 }, BLACK: Stone = { color: '#33322e', layer: LAYER.copper, rough: 0.6 }, WOOD: Stone = { color: '#4b4038', layer: LAYER.wood, rough: 0.8 };
type M4 = THREE.Matrix4;
const frame = (f: { at: XZ; yaw: number }): M4 => at(f.at[0], 0, f.at[1], f.yaw), WESTWARD = at(AXIS, 0, 0, 0), SOUTHWARD = at(0, 0, SOUTH_Z, Math.PI / 2);
const wallAt = (a: XZ, b: XZ): { g: M4; len: number } => ({ g: at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), len: Math.hypot(b[0] - a[0], b[1] - a[1]) });
const rect = (x0: number, x1: number, y0: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const flip = (p: XZ[]): P2[] => p.map(([x, y]): P2 => [-x, y]).reverse(), side = (p: XZ[], e: number): P2[] => (e > 0 ? p : flip(p));
const ring = (a: number, b: number, y: number, n: number, x = 0): P2[] => Array.from({ length: n }, (_, i): P2 => { const t = i / n * Math.PI * 2; return [x + a * Math.cos(t), y + b * Math.sin(t)]; });
/** oblouk nad zadaným prahem */
const arched = (w: number, h: number, y = 0): P2[] => shift(roundArch(w, h - w / 2, 10), 0, y);
/** polovina středního pole: zeď s výřezem pro vrata a niku u osy portálu */
const notch = (m: Mason, len: number, left: boolean): P2[] => { const p: P2[] = [[0, -m.under], [len - 1.9, -m.under], [len - 1.9, 4.9], [len, 4.9], [len, 6], [len - 0.72, 6], [len - 0.72, 8.45], [len, 8.45], [len, Y.top], [0, Y.top]]; return left ? p : p.map(([x, y]): P2 => [len - x, y]).reverse(); };
/** římsa a svislý pás podél lomené čáry zleva doprava */
const run = (m: Mason, line: XZ[], profile: Profile, y: number, s: Stone): void => m.course([...line].reverse(), profile, y, s, false);
const band = (m: Mason, p: XZ[], y0: number, y1: number, s: Stone): void => { for (let i = 1; i < p.length; i++) { const { g, len } = wallAt(p[i - 1], p[i]); m.panel(g, rect(0, len, y0, y1), 0, s); } };
const FRAME: Profile = [[0, 0], [0, 0.07], [0.09, 0.1], [0.17, 0.16], [0.22, 0.13], [0.24, 0]], THIN: Profile = [[0, 0], [0.02, 0.06], [0.08, 0.06], [0.1, 0]];
const PLINTH = (m: Mason): Profile => [[0.03, 0], [0.16, 0], [0.16, Y.plinth + m.under - 0.15], [0.03, Y.plinth + m.under]];
const cornice = (h: number, d: number): Profile => [[0, 0], [0.08, h * 0.05], [0.1, h * 0.2], [d * 0.35, h * 0.3], [d * 0.4, h * 0.45], [d * 0.85, h * 0.52], [d * 0.85, h * 0.72], [d, h * 0.9], [d, h], [-0.1, h]];
const DORIC: P2[] = [[1, 0], [1.1, 0.02], [1.1, 0.12], [1, 0.14], [1, 0.42], [1.12, 0.46], [1.32, 0.68], [1.32, 0.74]];

/** olověné zasklení s příčlemi */
function glazing(m: Mason, f: M4, w: number, h: number, round: boolean, z: number): void {
  m.panel(f, round ? arched(w, h) : rect(-w / 2, w / 2, 0, h), z, GLASS);
  m.fine(() => {
    const top = (x: number): number => (round ? h - w / 2 + Math.sqrt(Math.max(0, w * w / 4 - x * x)) : h);
    for (const x of [-w / 6, w / 6]) m.rod(V(x, 0, z + 0.03).applyMatrix4(f), V(x, top(x), z + 0.03).applyMatrix4(f), 0.028, IRON, 4);
    for (let i = 1; i < 6; i++) { const y = i / 6 * h, half = round && y > h - w / 2 ? Math.sqrt(Math.max(0, w * w / 4 - (y - h + w / 2) ** 2)) : w / 2; m.rod(V(-half, y, z + 0.03).applyMatrix4(f), V(half, y, z + 0.03).applyMatrix4(f), 0.022, IRON, 4); }
  });
}
/** zvlněná korunní římsa edikuly nad oknem nebo nikou: ramena, volutky a klenák */
function hood(m: Mason, f: M4, half: number, y: number, s: Stone): void {
  const p: P2[] = [[half + 0.5, y], [half + 0.45, y + 0.16], [half * 0.62, y + 0.3], [half * 0.42, y + 0.62], [0, y + 0.78], [-half * 0.42, y + 0.62], [-half * 0.62, y + 0.3], [-half - 0.45, y + 0.16], [-half - 0.5, y]];
  m.panel(f, [[-half - 0.3, y - 0.45], [half + 0.3, y - 0.45], ...p], 0.12, s); m.trim(f, p, [[-0.04, 0.06], [0, 0.26], [0.07, 0.42], [0.15, 0.42], [0.18, 0]], s); m.trim(f, [[-half - 0.5, y - 0.12], [half + 0.5, y - 0.12]], [[0, 0], [0.03, 0.2], [0.1, 0.32], [0.12, 0]], s);
  m.fine(() => { for (const e of [-1, 1]) volute(m, tr(f, e * (half + 0.22), y - 0.42, 0.06), 0.2, 0.14, s, 1.4, -e); bud(m, tr(f, 0, y - 0.3, 0.14), 0.42, 0.6, 0.16, TRIM); for (const e of [-1, 1]) leaf(m, tr(f, e * half * 0.55, y - 0.36, 0.12), 0.28, 0.34, 0.12, s); });
}
/** okno podle druhu: vrátí otvor do stěny */
function win(m: Mason, g: M4, w: Win): P2[] | null {
  const r = w.w / 2;
  if (w.kind === 'oval') { const o = ring(r, w.h / 2, w.y + w.h / 2, 18, w.x); m.reveal(g, o, 0, -0.3, TRIM); m.panel(g, o, -0.28, GLASS); m.trim(g, o, FRAME, TRIM, true); return o; }
  const f = tr(g, w.x, w.y), round = w.kind === 'ear' || w.y > 9 || w.kind === 'red', o = round ? arched(w.w, w.h) : rect(-r, r, 0, w.h);
  if (w.kind === 'blind') { m.trim(f, o, FRAME, RED, true); m.trim(f, rect(-r + 0.18, r - 0.18, 0.18, w.h - 0.18), THIN, WALL, true); hood(m, f, r, w.h + 0.55, RED); m.fine(() => bud(m, tr(f, 0, -0.75, 0), 0.9, 0.6, 0.16, RED)); return null; }
  const s = w.kind === 'ear' ? TRIM : RED; m.reveal(f, o, 0, -0.42, s); glazing(m, f, w.w, w.h, round, -0.38);
  if (w.kind === 'ear') {
    const e = 0.32, q: P2[] = [[-r - 0.6, -0.42], [-r - 0.5, 0.3], [-r - e, 0.75], [-r - e, w.h - 1.7], [-r - 0.55, w.h - 1.45], [-r - 0.45, w.h - 0.7], [-r * 0.72, w.h + 0.1], [-0.5, w.h + 0.5], [-0.45, w.h + 0.85], [0.45, w.h + 0.85], [0.5, w.h + 0.5], [r * 0.72, w.h + 0.1], [r + 0.45, w.h - 0.7], [r + 0.55, w.h - 1.45], [r + e, w.h - 1.7], [r + e, 0.75], [r + 0.5, 0.3], [r + 0.6, -0.42]];
    m.plate(f, [...q].reverse(), [o], -0.02, 0.07, TRIM); m.fine(() => { m.trim(f, [[0.55, w.h + 0.85], [0, w.h + 1.08], [-0.55, w.h + 0.85]], [[0, 0], [0.02, 0.2], [0.08, 0.2], [0.1, 0]], TRIM); for (const k of [-1, 1]) volute(m, tr(f, k * (r + 0.42), w.h - 1.2, 0.05), 0.16, 0.08, TRIM, 1.3, k); });
  } else {
    const q: P2[] = [[-r - 0.55, -0.5], [r + 0.55, -0.5], [r + 0.42, 0.2], [r + 0.42, w.h - 1.3], [r + 0.62, w.h - 1.1], [r + 0.5, w.h + 0.2], [-r - 0.5, w.h + 0.2], [-r - 0.62, w.h - 1.1], [-r - 0.42, w.h - 1.3], [-r - 0.42, 0.2]];
    m.plate(f, q, [o], -0.02, 0.1, RED); m.trim(tr(f, 0, 0, 0.1), o, [[0.04, 0], [0.06, 0.05], [0.14, 0.05], [0.16, 0]], RED, true); hood(m, tr(f, 0, 0, 0.03), r, w.h + 0.55, RED); block(m, f, -r - 0.6, r + 0.6, -0.62, -0.46, 0, 0.24, RED);
    m.fine(() => { for (const k of [-1, 1]) volute(m, tr(f, k * (r + 0.5), w.h - 1.3, 0.08), 0.17, 0.1, RED, 1.4, k); });
  }
  return shift(o, w.x, w.y);
}

/** toskánský sloup na soklu */
function column(m: Mason, x: number, z: number, r: number, yaw: number): void {
  m.box(x, z, r * 2.5, r * 2.5, -m.under, Y.plinth - 0.3, TRIM, yaw); m.box(x, z, r * 2.75, r * 2.75, Y.plinth - 0.3, Y.plinth - 0.12, TRIM, yaw); turned(m, x, z, Y.plinth - 0.12, ATTIC_BASE, TRIM, 24, r);
  const h = Y.beam - Y.plinth, neck = Y.beam - 0.76 * r * 1.35; m.loft(x, z, [[r, Y.plinth + 0.4], [r * 0.985, Y.plinth + h * 0.35], [r * 0.87, neck]], 24, TRIM, 0, true); turned(m, x, z, neck, DORIC, TRIM, 24, r * 0.87); m.box(x, z, r * 2.5, r * 2.5, Y.beam - 0.17, Y.beam, TRIM, yaw);
}
/** triglyf s kapkami a zlatý reliéf v metopě */
function triglyph(m: Mason, f: M4): void {
  for (const d of [-0.22, 0, 0.22]) block(m, f, d - 0.075, d + 0.075, Y.frieze + 0.06, Y.cornice - 0.04, 0, 0.13, TRIM); block(m, f, -0.36, 0.36, Y.frieze - 0.05, Y.frieze + 0.06, 0, 0.17, TRIM);
  m.fine(() => { for (let i = 0; i < 6; i++) block(m, f, -0.3 + i * 0.11, -0.25 + i * 0.11, Y.frieze - 0.16, Y.frieze - 0.05, 0, 0.14, TRIM); });
}
function emblem(m: Mason, f: M4, cross: boolean): void {
  m.fine(() => { const g = tr(f, 0, 10.88, 0.05); if (cross) { star(m, scaled(g, 0.36), 1, GOLD, 12, 0.4); block(m, g, -0.06, 0.06, -0.38, 0.42, 0.02, 0.1, GOLD); block(m, g, -0.27, 0.27, 0.08, 0.19, 0.02, 0.1, GOLD); } else for (const e of [-1, 1]) { leaf(m, tr(g, e * 0.16, -0.32).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.35)), 0.3, 0.62, 0.12, GOLD); volute(m, tr(g, e * 0.3, -0.2), 0.12, 0.07, GOLD, 1.3, e); } });
}
/** portál: kamenné ostění, kovaná vrata, štít, červená edikula s nikou a socha */
function portal(m: Mason, st: Statues, F: M4, z: number, id: string, round: boolean): void {
  const f = tr(F, 0, 0, z), o = round ? shift(roundArch(2.4, 2.7 + m.under, 12), 0, -m.under) : rect(-1.2, 1.2, -m.under, 4); m.plate(f, rect(-2, 2, -m.under, 4.95), [o], -0.1, 0.24, STONE); m.reveal(f, o, 0.24, -0.45, STONE); m.panel(f, o, -0.42, DOOR);
  m.trim(tr(f, 0, 0, 0.24), o.slice(1).concat([o[0]]), [[0.02, 0], [0.04, 0.05], [0.2, 0.08], [0.24, 0]], STONE); for (const e of [-1, 1]) { block(m, f, e * 1.78 - 0.24, e * 1.78 + 0.24, -m.under, 4.2, 0, 0.38, STONE); block(m, f, e * 1.78 - 0.3, e * 1.78 + 0.3, 4.2, 4.95, 0, 0.44, STONE); }
  const top = tr(f, 0, 5, 0.2); m.panel(top, [[-2.2, 0], [2.2, 0], [0, 1.05]], 0, WALL); m.trim(top, [[2.45, 0], [0, 1.12], [-2.45, 0]], [[-0.05, 0], [0, 0.3], [0.08, 0.5], [0.18, 0.5], [0.22, -0.2]], STONE); m.trim(top, [[-2.45, -0.1], [2.45, -0.1]], [[0, 0], [0.03, 0.32], [0.12, 0.48], [0.18, 0]], STONE);
  m.fine(() => { // vrata: svlak, rozviliny a mřížky
    const d = -0.4; block(m, f, -0.05, 0.05, 0, 4, d, d + 0.06, IRON); block(m, f, -1.2, 1.2, 2.55, 2.67, d, d + 0.07, IRON);
    for (const e of [-1, 1]) for (let i = 0; i < 5; i++) { const y = 0.45 + i * 0.7; for (const q of [-1, 1]) volute(m, tr(f, e * 0.6 + q * 0.25, y, d + 0.02), 0.24, 0.04, IRON, 1.6, q * (i % 2 ? 1 : -1)); }
  });
  // edikula s nikou, stlačená pod vlys
  const e0 = f.clone().multiply(new THREE.Matrix4().makeTranslation(0, NICHE.y, 0)).multiply(new THREE.Matrix4().makeScale(NICHE.kx, NICHE.ky, 1)).multiply(new THREE.Matrix4().makeTranslation(0, -NICHE.y, 0)), ny = (y: number): number => NICHE.y + (y - NICHE.y) * NICHE.ky;
  const q: P2[] = [[-1.95, 5.35], [1.95, 5.35], [1.95, 6.05], [1.2, 6.1], [1.1, 7.2], [1.05, 8.95], [0.85, 9.35], [0.85, 9.65], [-0.85, 9.65], [-0.85, 9.35], [-1.05, 8.95], [-1.1, 7.2], [-1.2, 6.1], [-1.95, 6.05]], n = arched(1.5, 2.8, 6.3), k = 0.12;
  m.plate(e0, q, [n], -0.02, k, RED); m.reveal(e0, n, k, -0.62, RED); m.panel(e0, n, -0.6, { ...RED, ao: 0.75 }); block(m, e0, -2.02, 2.02, 6.02, 6.16, 0, 0.3, RED); m.trim(tr(e0, 0, 0, k), n.slice(1).concat([n[0]]), THIN, RED); hood(m, tr(e0, 0, 0, 0.1), 0.85, 9.95, RED);
  for (const e of [-1, 1]) volute(m, tr(e0, e * 1.5, 6.62, 0.02), 0.46, 0.2, RED, 2, e);
  m.fine(() => { const c = tr(e0, 0, 8.35, -0.5); for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * Math.PI * 0.94; leaf(m, c.clone().multiply(new THREE.Matrix4().makeRotationZ(a)), 0.24, 0.72, 0.3, RED); } for (const e of [-1, 1]) for (let i = 0; i < 3; i++) bud(m, tr(e0, e * 0.9, 9 - i * 0.24, k), 0.14, 0.22, 0.08, RED); });
  block(m, e0, -0.42, 0.42, 6.3, 6.52, -0.5, 0.2, RED); const s = st.get(id); if (s) { const h = 1.75 / (s.max.y - s.min.y); place(m, st, id, tr(f, 0, ny(6.52) - s.min.y * h, -0.1).multiply(new THREE.Matrix4().makeScale(h, h, h)), BRONZE); }
}
/** iónský pilastr: patka, dřík a hlavice s volutami */
function pilaster(m: Mason, f: M4, w: number, y0: number, y1: number, d: number): void {
  block(m, f, -w / 2 - 0.12, w / 2 + 0.12, y0, y0 + 0.5, 0, d + 0.1, TRIM); block(m, f, -w / 2, w / 2, y0 + 0.5, y1 - 0.2, 0, d, TRIM); block(m, f, -w / 2 - 0.12, w / 2 + 0.12, y1 - 0.2, y1, 0, d + 0.14, TRIM);
  m.fine(() => { for (const e of [-1, 1]) volute(m, tr(f, e * w * 0.42, y1 - 0.48, d - 0.02), Math.min(0.27, w * 0.24), 0.16, TRIM, 1.8, e); if (w > 0.8) { bud(m, tr(f, 0, y1 - 0.75, d), w * 0.5, 0.45, 0.12, TRIM); m.trim(tr(f, 0, 0, d), rect(-w / 2 + 0.17, w / 2 - 0.17, y0 + 0.8, y1 - 1.1), THIN, TRIM, true); } });
}

function west(m: Mason, st: Statues): void {
  const F = WESTWARD, z = UP.z;
  // dolní líc po úsecích, okna bočních lodí a portál
  for (let i = 1; i < WEST.length; i++) {
    const { g, len } = wallAt(WEST[i - 1], WEST[i]), mid = (WEST[i - 1][0] + WEST[i][0]) / 2 - AXIS, holes: P2[][] = [];
    if (len > 2.5 && Math.abs(Math.abs(mid) - AISLE_WIN.x) < 0.5) { const o = win(m, g, { ...AISLE_WIN, x: len / 2, y: AISLE_WIN.y, kind: 'red' }); if (o) holes.push(o); const s = shift(rect(-0.65, 0.65, 10.3, 11.5), len / 2, 0); holes.push(s); m.reveal(g, s, 0, -0.4, TRIM); m.panel(g, s, -0.38, GLASS); }
    m.wall(g, Math.abs(mid) < 2 ? notch(m, len, mid < 0) : rect(0, len, -m.under, Y.top), holes, WALL);
  }
  portal(m, st, F, 29.22, 'biskup', true);
  for (const p of [...PIERS, ...CORNERS]) band(m, outward(p, 0.04), -m.under, Y.cap, TRIM); for (const p of [WEST.slice(0, 10), WEST.slice(11)]) run(m, p, PLINTH(m), -m.under, TRIM);
  run(m, WEST, [[0.03, 0], [0.14, 0.1], [0.2, 0.45], [0.28, 0.6], [0.28, 0.7], [0, 0.7]], Y.cap, TRIM); run(m, WEST, [[0, 0], [0.1, 0], [0.1, 0.32], [0.15, 0.34], [0.15, 0.6], [0.2, 0.64], [0.2, 0.7], [0, 0.7]], Y.beam, TRIM); run(m, WEST, cornice(Y.top - Y.cornice, 0.85), Y.cornice, TRIM);
  for (const e of [-1, 1]) {
    column(m, AXIS + e * 3.55, 31.05, 0.7, 0);
    for (const [a, b] of [[4.5, 6.2], [6.2, 8.2]] as const) { // triglyfy a zlacené znaky na šikmém líci pilíře
      const l = (x: number): XZ => { const p = PIERS[1], i = a < 6 ? 1 : 2, t = (x - p[i][0]) / (p[i + 1][0] - p[i][0]); return [AXIS + e * (x - AXIS), p[i][1] + t * (p[i + 1][1] - p[i][1])]; }, q = l(e > 0 ? a : b), r = l(e > 0 ? b : a), { g, len } = wallAt(q, r); triglyph(m, tr(g, a < 6 ? (e > 0 ? 0.42 : len - 0.42) : len / 2, 0, 0.02)); if (a < 6) emblem(m, tr(g, e > 0 ? 1.25 : len - 1.25, 0, 0), e < 0);
    }
    // dělený fronton: oblá římsa s volutou a zděnou výplní
    const p = side([...SCROLL, ...SCROLL.map(([a, b], i): XZ => [a - (i ? 0.08 : 0.6), b - (i ? 0.55 : 0)]).reverse()], e); m.plate(F, p, [], z, 31.1, TRIM); m.trim(tr(F, 0, 0, 31.0), side(SCROLL, e), [[-0.35, 0], [-0.3, 0.12], [-0.1, 0.2], [-0.02, 0.42], [0.1, 0.45], [0.14, 0]], TRIM); for (let i = 1; i < SCROLL.length; i++) { const [a, b] = SCROLL[i - 1], [c, d] = SCROLL[i], P = (x: number, y: number, q: number) => V(e * x, y + 0.13, q).applyMatrix4(F); const t = [P(a, b, 31.4), P(c, d, 31.4), P(c, d, z), P(a, b, z)]; if (e > 0) m.quad(t[0], t[1], t[2], t[3], TRIM); else m.quad(t[3], t[2], t[1], t[0], TRIM); }
    m.plate(F, side([[3.5, 12.4], [6, 12.4], [5.3, 13.8], [3.9, 14.4]], e), [], z, 30.5, WALL); volute(m, tr(F, e * 3.75, 13.25, 30.45), 0.55, 0.35, TRIM, 2, -e); m.fine(() => { for (let i = 0; i < 3; i++) leaf(m, tr(F, e * (4.7 + i * 0.35), 12.5, 30.5), 0.4, 0.95 - i * 0.2, 0.2, TRIM); });
    // zvlněná zeď nad boční lodí
    const w = side(e > 0 ? WING : WING.map(([x, y]): XZ => [Math.min(x, 11.7), y]), e); m.plate(F, w, [], 28.75, 29.2, WALL, true); m.trim(tr(F, 0, 0, 29.2), e > 0 ? w.slice(2) : w.slice(0, -1).slice(0, 7), [[-0.05, 0], [0, 0.18], [0.1, 0.22], [0.16, -0.5]], TRIM); if (e > 0) volute(m, tr(F, 9.3, 14, 29.2), 0.42, 0.14, TRIM, 1.8, 1);
  }
  m.box(13.3, 28.9, 2.5, 2.5, Y.top, 13.6, TRIM); m.box(13.3, 28.9, 2.9, 2.9, 13.6, 13.9, TRIM); m.loft(13.3, 28.9, [[2.15, 13.9], [0, 14.6]], 4, LOW, Math.PI / 4);
  // horní řád: okno, niky, pilíře a kladí
  const u = UP.win, f = tr(F, 0, u.y, z), o = arched(u.w, u.h), r = u.w / 2, holes = [shift(o, 0, u.y)], plate: P2[] = [[-r - 0.75, -0.7], [r + 0.75, -0.7], [r + 0.55, 1], [r + 0.5, u.h - 1.9], [r + 0.85, u.h - 1.2], [r + 0.75, u.h + 0.4], [-r - 0.75, u.h + 0.4], [-r - 0.85, u.h - 1.2], [-r - 0.5, u.h - 1.9], [-r - 0.55, 1]];
  m.reveal(f, o, 0, -0.5, RED); glazing(m, f, u.w, u.h, true, -0.45); m.plate(f, plate, [o], -0.02, 0.14, RED); m.trim(tr(f, 0, 0, 0.14), o, FRAME, RED, true); hood(m, tr(f, 0, 0, 0.1), r + 0.2, u.h + 0.95, RED); m.fine(() => { bud(m, tr(f, 0, u.h + 0.1, 0.2), 1, 1, 0.24, TRIM); for (const e of [-1, 1]) { volute(m, tr(f, e * 0.55, u.h + 0.45, 0.2), 0.22, 0.14, TRIM, 1.5, e); for (let i = 0; i < 4; i++) bud(m, tr(f, e * (r + 0.6), u.h - 2 - i * 0.3, 0.14), 0.2, 0.3, 0.1, TRIM); } });
  for (const e of [-1, 1]) {
    const n = shift(arched(0.84, 2.4, 15.2), e * UP.niche, 0); holes.push(n); m.reveal(tr(F, 0, 0, z), n, 0, -0.35, WALL); m.panel(tr(F, 0, 0, z), n, -0.33, { ...WALL, ao: 0.8 }); m.trim(tr(F, 0, 0, z), n, THIN, TRIM, true); pilaster(m, tr(F, e * 2.85, 0, z), 0.45, Y.top + 0.1, Y.upper, 0.14);
    const x0 = e * PYLON.x; block(m, F, x0 - PYLON.w / 2, x0 + PYLON.w / 2, Y.top, Y.upper, 28.4, PYLON.z, TRIM); for (const d of [-0.55, 0.62]) pilaster(m, tr(F, x0 + e * d, 0, PYLON.z), 0.85, Y.top + 0.1, Y.upper, d * 1 > 0 ? 0.12 : 0.24); pilaster(m, at(AXIS + e * 6.5, 0, 29.3, e * Math.PI / 2), 0.9, Y.top + 0.1, Y.upper, 0.12);
    block(m, F, x0 - 0.95, x0 + 0.95, Y.crown, 26.3, 28.7, 30, TRIM); block(m, F, x0 - 1.15, x0 + 1.15, 26.3, 26.65, 28.5, 30.2, TRIM); m.trim(tr(F, 0, 0, 30), rect(x0 - 0.7, x0 + 0.7, 24.2, 26), THIN, TRIM, true);
  }
  m.wall(tr(F, 0, 0, z), rect(-UP.half, UP.half, Y.top - 0.1, Y.upper), holes, WALL);
  const line: XZ[] = [[AXIS - 6.6, 28.4], [AXIS - 6.55, PYLON.z + 0.1], [AXIS - 4.2, PYLON.z + 0.1], [AXIS - 3.7, z + 0.15], [AXIS + 3.7, z + 0.15], [AXIS + 4.2, PYLON.z + 0.1], [AXIS + 6.55, PYLON.z + 0.1], [AXIS + 6.6, 28.4]];
  band(m, line, Y.upper - 0.05, Y.crown, TRIM); run(m, line, [[0, 0], [0.08, 0.04], [0.08, 0.35], [0.14, 0.4], [0.14, 0.55], [0, 0.6]], Y.upper, TRIM); run(m, line, cornice(0.85, 0.7), Y.crown - 0.85, TRIM);
  // zvlněný štít s červeným polem
  m.plate(F, GABLE, [ring(0.95, 0.38, 24.95, 18)], 28.5, 29.4, TRIM, true); m.trim(tr(F, 0, 0, 29.4), GABLE.slice(2), [[-0.32, 0], [-0.28, 0.1], [-0.1, 0.16], [-0.04, 0.38], [0.08, 0.42], [0.12, -0.9]], TRIM); const eye = ring(0.95, 0.38, 24.95, 18), fld = tr(F, 0, 0, 29.4); m.plate(fld, [[-2.4, 24.15], [2.4, 24.15], [1.7, 25.05], [0, 25.95], [-1.7, 25.05]], [eye], -0.02, 0.07, RED); m.reveal(fld, eye, 0.07, -0.4, RED); m.panel(fld, eye, -0.38, SHADE); m.trim(tr(fld, 0, 0, 0.07), eye, THIN, RED, true);
  for (const e of [-1, 1]) volute(m, tr(F, e * 4.05, 24.45, 29.42), 0.5, 0.24, TRIM, 2, -e); m.fine(() => { bud(m, tr(fld, 0, 25.35, 0.07), 0.5, 0.5, 0.16, RED); });
}

function south(m: Mason, st: Statues): void {
  const F = SOUTHWARD; band(m, PORCH.slice(0, 5), -m.under, Y.top, WALL); band(m, PORCH.slice(5), -m.under, Y.top, WALL); { const { g, len } = wallAt(PORCH[4], PORCH[5]), c = len / 2; m.wall(g, rect(0, len, -m.under, Y.top), [shift(rect(-1.22, 1.22, -m.under + 0.01, 4.9), c, 0), shift(rect(-0.72, 0.72, 6, 8.45), c, 0)], WALL); } portal(m, st, F, 13.95, 'kniha', false);
  for (const p of PORCH_PIERS) band(m, outward(p, 0.04), -m.under, Y.cap, TRIM); for (const p of [PORCH.slice(0, 5), PORCH.slice(5)]) run(m, p, PLINTH(m), -m.under, TRIM);
  run(m, PORCH, [[0.03, 0], [0.14, 0.1], [0.2, 0.45], [0.28, 0.6], [0.28, 0.7], [0, 0.7]], Y.cap, TRIM); run(m, PORCH, [[0, 0], [0.1, 0], [0.1, 0.32], [0.15, 0.34], [0.15, 0.6], [0.2, 0.64], [0.2, 0.7], [0, 0.7]], Y.beam, TRIM); run(m, PORCH, cornice(Y.top - Y.cornice, 0.75), Y.cornice, TRIM);
  for (const e of [-1, 1]) {
    for (const [u, x, r] of PORCH_COLUMNS) column(m, x, SOUTH_Z - e * u, r, 0);
    const p: XZ[] = [[4.2, 12.4], [4, 13.4], [3.3, 14.2], [2.4, 14.5], [1.7, 14.3]], q = side([...p, ...p.map(([a, b], i): XZ => [a - (i < 3 ? 0.45 : 0.1), b - (i ? 0.45 : 0)]).reverse()], e); m.plate(F, q, [], 13.4, 15.1, TRIM); m.trim(tr(F, 0, 0, 15.05), side(p, e), [[-0.32, 0], [-0.1, 0.16], [0, 0.34], [0.1, 0.36], [0.13, -1.6]], TRIM); volute(m, tr(F, e * 2.3, 13.75, 14.85), 0.5, 0.35, TRIM, 2, -e); m.plate(F, side([[1, 12.4], [3.9, 12.4], [3, 13.4], [1.6, 12.9]], e), [], 13.6, 14.3, TRIM);
    triglyph(m, tr(F, e * 3.4, 0, 15.3)); for (const [u, c] of [[0.6, true], [1.75, false]] as const) emblem(m, tr(F, e * u, 0, 13.98), c);
  }
  m.loft(14.15, SOUTH_Z, [[0.95, 12.4], [0.85, 12.7], [0.6, 13], [0.52, 13.8], [0.68, 13.9], [0.68, 14.05]], 4, TRIM, Math.PI / 4); const c = tr(F, 0, 15.6, 14.15); block(m, c, -0.08, 0.08, -1.55, 0.95, -0.06, 0.06, GOLD); block(m, c, -0.62, 0.62, -0.08, 0.08, -0.06, 0.06, GOLD); star(m, scaled(c, 0.55), 1, GOLD, 16, 0.45); star(m, scaled(c, 0.55).multiply(new THREE.Matrix4().makeRotationY(Math.PI)), 1, GOLD, 16, 0.45);
  // štít hlavní lodě nad portálem
  const g = tr(F, 0, 0, 8.2), b = BAY.half, w: Win = { x: 0, y: 15, w: 2.2, h: 5, kind: 'red' }, o = win(m, g, w)!; m.wall(g, [[-b, 12.4], [b, 12.4], [b, 21.9], [0, BAY.gable], [-b, 21.9]], [o], WALL); for (const e of [-1, 1]) { m.panel(at(8.2, 0, SOUTH_Z - e * b, e > 0 ? Math.PI : 0), rect(0, 1.2, 12.4, 21.9).map(([x, y]): P2 => [e > 0 ? x : -x, y]), 0, WALL); for (const u of [3.5, 2.6]) pilaster(m, tr(g, e * u, 0, 0), 0.55, 12.5, 21.3, 0.12); }
  m.trim(g, [[-b - 0.3, 21.25], [b + 0.3, 21.25]], [[0, 0], [0.1, 0.12], [0.25, 0.2], [0.4, 0.5], [0.6, 0.55], [0.65, 0]], TRIM); m.trim(g, [[b + 0.4, 21.9], [0, BAY.gable + 0.05], [-b - 0.4, 21.9]], [[-0.3, 0], [-0.25, 0.15], [-0.05, 0.3], [0.05, 0.55], [0.18, 0.55], [0.22, 0]], TRIM);
  star(m, scaled(tr(g, 0, 22.75, 0.03), 0.62), 1, GOLD, 24, 0.35); m.panel(tr(g, 0, 0, 0.1), ring(0.36, 0.36, 22.75, 18), 0, GOLD); m.fine(() => { for (const [x, h] of [[-0.18, 0.3], [0, 0.36], [0.18, 0.3]]) block(m, tr(g, x, 22.75, 0.1), -0.025, 0.025, -h / 2, h / 2, 0, 0.05, RED); });
}

function tower(m: Mason): void {
  const T = TOWER, base: XZ[] = [[T.x0, T.z0], [T.x1, T.z0], [T.x1, T.z1], [T.x0, T.z1]];
  for (const f of TOWER_FACES) {
    const g = frame(f), c = f.len / 2, h = ring(ROUND.r, ROUND.r, ROUND.y, 24, c), b = shift(arched(BELL.w, BELL.spring + BELL.w / 2 - BELL.y, BELL.y), c, 0); m.wall(g, rect(0, f.len, f.y0 < 0 ? -m.under : f.y0, f.top), [h, b], WALL);
    m.reveal(g, h, 0, -0.35, TRIM); m.panel(g, h, -0.32, GLASS); m.trim(g, h, [[0, 0], [0.02, 0.1], [0.16, 0.14], [0.3, 0.1], [0.32, 0]], TRIM, true); m.fine(() => { for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4, x = Math.cos(a) * ROUND.r, y = Math.sin(a) * ROUND.r; m.rod(V(c - x, ROUND.y - y, -0.28).applyMatrix4(g), V(c + x, ROUND.y + y, -0.28).applyMatrix4(g), 0.035, WOOD, 4); } for (const e of [-1, 1]) bud(m, tr(g, c, ROUND.y + e * 1.25 - 0.2, 0.05), 0.4, 0.42, 0.14, TRIM); });
    m.reveal(g, b, 0, -0.5, TRIM); m.panel(g, b, -0.48, SHADE); m.fine(() => { for (let i = 0; i < 9; i++) block(m, tr(g, c, BELL.y + 0.05 + i * 0.25), -BELL.w / 2, BELL.w / 2, 0, 0.05, -0.42, -0.2, WOOD); });
    const q: P2[] = [[-1.4, 29.55], [1.4, 29.55], [1.3, 32], [1.4, 32.5], [1, 33.5], [0.45, 34], [-0.45, 34], [-1, 33.5], [-1.4, 32.5], [-1.3, 32]]; m.plate(tr(g, c, 0), q, [shift(b, -c, 0), rect(-0.75, 0.75, BELL.panel, BELL.y - 0.25)], -0.02, 0.09, TRIM); m.trim(tr(g, c, 0, 0.05), [[1, 33.5], [0.45, 34.05], [-0.45, 34.05], [-1, 33.5]], [[0, 0], [0.03, 0.2], [0.1, 0.24], [0.13, 0]], TRIM); block(m, tr(g, c, 0), -1.55, 1.55, 29.45, 29.6, 0, 0.24, TRIM);
    for (const e of [0.6, f.len - 0.6]) { pilaster(m, tr(g, e, 0), 0.95, Y.bell + 0.2, Y.tower, 0.12); block(m, tr(g, e, 0), -0.55, 0.55, Y.belt + 0.2, Y.bell - 0.3, 0, 0.1, TRIM); m.fine(() => m.trim(tr(g, e, 0, 0.1), ring(0.26, 0.42, 26.6, 14), THIN, TRIM, true)); }
  }
  for (const [y, h, d] of [[Y.belt - 0.3, 0.5, 0.32], [Y.bell - 0.35, 0.55, 0.34], [Y.tower - 0.35, Y.spire - Y.tower + 0.35, 0.6]]) m.course(base, cornice(h, d), y, TRIM);
  for (const [x, z, a] of [[T.x0, T.z1, -1], [T.x0, T.z0, -1], [T.x1, T.z1, 1]]) { const f = at(x + a * 0.05, 0, z - 0.1, a * Math.PI / 2); m.plate(f, [[-0.5, Y.belt], [0.5, Y.belt], [0.5, 24.3], [-0.5, 24.3]], [], 0, 0.7, TRIM); m.loft(x + a * 0.4, z - 0.1, [[0.75, 24.3], [0.35, 24.9], [0.1, 25.6]], 4, ROOF_CU, Math.PI / 4); }
  // jehla: plechy se stojatými drážkami a dvě řady vikýřků
  for (const [i, p] of SPIRE.entries()) sheet(m, p, i < 8 ? ROOF_CU : SPIRE_CU);
  m.fine(() => { for (const p of SPIRE.slice(8)) if (p.length === 4) for (const [a, b] of [[p[0], p[3]], [p[1], p[2]]]) m.rod(V(...a), V(...b), 0.05, SPIRE_CU, 4); else m.rod(V(...p[0]), V(...p[2]), 0.045, SPIRE_CU, 4); });
  for (const [a, y, s] of [[0, 38.6, 0.8], [1, 38.6, 0.8], [2, 38.6, 0.8], [3, 38.6, 0.8], [0, 45.2, 0.55]]) { const yaw = a * Math.PI / 2, d = T.octagon * (T.apex - y) / (T.apex - T.y1) - 0.1, f = at(T.cx, 0, T.cz, yaw).multiply(at(0, y, d)); block(m, f, -s / 2, s / 2, 0, s * 0.75, -0.3, 0.45 * s, SPIRE_CU); m.panel(f, rect(-s * 0.34, s * 0.34, s * 0.1, s * 0.62), 0.45 * s + 0.01, SHADE); block(m, f, -s * 0.62, s * 0.62, s * 0.75, s * 0.83, -0.4, 0.6 * s, SPIRE_CU); }
  m.loft(T.cx, T.cz, [[0.16, T.apex - 1.2], [0.07, CROSS.ball - CROSS.r + 0.05]], 10, SPIRE_CU, 0, true); m.ball(T.cx, CROSS.ball, T.cz, CROSS.r, GOLD, 16); ironCross(m, at(T.cx, CROSS.ball + CROSS.r, T.cz), CROSS.top - CROSS.ball - CROSS.r);
}
/** prolamovaný kovový kříž */
function ironCross(m: Mason, f: M4, h: number): void {
  const r = h * 0.032, p = (x: number, y: number) => V(x * h, y * h, 0).applyMatrix4(f); m.rod(p(0, 0), p(0, 1), r, GOLD, 5); m.rod(p(-0.32, 0.6), p(0.32, 0.6), r, GOLD, 5);
  m.fine(() => { for (const e of [-1, 1]) for (const [x, y] of [[0.13, 0.72], [0.13, 0.48]]) volute(m, tr(f, e * x * h, y * h), h * 0.09, r, GOLD, 1.4, e); m.ball(...p(0, 0.6).toArray(), r * 2.4, GOLD, 8); });
}
/** střešní plocha s vazbou krytiny podle spádu */
function sheet(m: Mason, p: P3[], s: Stone): void {
  const q = up(p).map(([x, y, z]) => V(x, y, z)), n = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).normalize(), u = V(0, 1, 0).cross(n); if (u.lengthSq() < 1e-6) u.set(1, 0, 0); u.normalize(); const v = n.clone().cross(u), uv = (a: THREE.Vector3): P2 => [a.dot(u), a.dot(v)];
  m.tri(q[0], q[1], q[2], s, null, [uv(q[0]), uv(q[1]), uv(q[2])]); if (q[3]) m.tri(q[0], q[2], q[3], s, null, [uv(q[0]), uv(q[2]), uv(q[3])]);
}

function dome(m: Mason): void {
  const D = DOME; m.loft(D.x, D.z, [[D.r, D.y0], [D.r, D.eave]], 48, WALL, 0, true); m.loft(D.x, D.z, [[D.r, D.eave - 0.3], [D.r + 0.12, D.eave - 0.25], [D.r + 0.14, D.eave], [D.r + 0.4, D.eave + 0.35], [D.r + 0.42, D.top], [D.r - 0.1, D.top + 0.06]], 48, TRIM, 0, true); m.loft(D.x, D.z, D.shell, 48, ROOF_CU, 0, true);
  for (let i = 0; i < 8; i++) {
    const g = at(D.x, 0, D.z, (i + 0.5) * Math.PI / 4), o = ring(0.72, 0.72, D.round, 20), f = tr(g, 0, 0, D.r); m.plate(f, ring(0.98, 0.98, D.round, 20), [o], -0.2, 0.1, TRIM); m.panel(f, o, 0, GLASS); m.trim(tr(f, 0, 0, 0.1), o, THIN, TRIM, true); m.fine(() => { for (const a of [0, 1]) m.rod(V(a ? 0 : -0.7, D.round - (a ? 0.7 : 0), 0.03).applyMatrix4(f), V(a ? 0 : 0.7, D.round + (a ? 0.7 : 0), 0.03).applyMatrix4(f), 0.03, WOOD, 4); });
    const p = at(D.x, 0, D.z, i * Math.PI / 4); block(m, p, -0.5, 0.5, 21.5, D.eave - 0.2, D.r - 0.2, D.r + 0.12, TRIM);
    for (let j = 0; j < 4; j++) { const q = p.clone().multiply(new THREE.Matrix4().makeRotationY(j * Math.PI / 16)); for (let k = 1; k < D.shell.length; k++) { const [a, b] = D.shell[k - 1], [c, d] = D.shell[k]; m.fine(() => m.rod(V(0, b + 0.02, a).applyMatrix4(q), V(0, d + 0.02, c).applyMatrix4(q), j ? 0.025 : 0.05, ROOF_CU, 4)); } }
    const l = at(D.x, 0, D.z, i * Math.PI / 4), w = tr(l, 0, 0, D.lantern * Math.cos(Math.PI / 8)), half = D.lantern * Math.sin(Math.PI / 8), n = arched(0.56, 1.4, D.l0 + 0.35); m.wall(w, rect(-half, half, D.l0 - 0.2, D.l1), [n], WALL); m.reveal(w, n, 0, -0.15, WALL); m.panel(w, n, -0.14, SHADE); m.fine(() => m.trim(w, n, THIN, TRIM, true));
  }
  m.loft(D.x, D.z, [[D.lantern + 0.02, D.l1 - 0.25], [D.lantern + 0.35, D.l1], [D.lantern + 0.3, D.l1 + 0.05]], 24, TRIM, 0, true); m.loft(D.x, D.z, D.cap, 24, ROOF_CU, 0, true); m.ball(D.x, D.ball, D.z, 0.27, GOLD, 12);
  const c = at(D.x, 36.15, D.z, Math.PI / 2); m.rod(V(D.x, 35.5, D.z), V(D.x, 36.2, D.z), 0.04, GOLD, 5); for (const e of [0, Math.PI]) star(m, scaled(c.clone().multiply(new THREE.Matrix4().makeRotationY(e)), 0.6), 1, GOLD, 20, 0.5);
  const T = TURRET; m.loft(T.x, T.z, [[T.r, T.y0], [T.r, T.y1]], 8, SHADE); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; m.rod(V(T.x + Math.sin(a) * 0.78, T.y0, T.z + Math.cos(a) * 0.78), V(T.x + Math.sin(a) * 0.78, T.y1, T.z + Math.cos(a) * 0.78), 0.08, BLACK, 6); } m.loft(T.x, T.z, [[0.98, 27.1], [0.98, 27.3], [0.8, 27.35]], 8, BLACK); m.loft(T.x, T.z, T.onion, 16, ROOF_CU, 0, true); m.ball(T.x, 32.1, T.z, 0.18, GOLD, 8); ironCross(m, at(T.x, 32.2, T.z, Math.PI / 2), T.top - 32.2);
}

/** opěrný pilíř s bosáží a stříškou */
function buttress(m: Mason, z: number, w: number, x: number, h: number): void {
  const n = Math.round((h + 0.2 - Y.plinth) / 0.62), a = 13.1, c = (a + x) / 2, d = x - a; m.box(c, z, d + 0.1, w + 0.2, -m.under, Y.plinth - 0.1, TRIM); m.box(c, z, d - 0.08, w - 0.08, Y.plinth - 0.1, h, TRIM);
  for (let i = 0; i < n; i++) { const y = Y.plinth - 0.05 + i * (h - Y.plinth) / n; m.box(c, z, d, w, y, y + (h - Y.plinth) / n - 0.05, TRIM); }
  const p: P2[] = [[a, z - w / 2], [x, z - w / 2], [x, z + w / 2], [a, z + w / 2]]; m.course(p, cornice(0.4, 0.28), h - 0.05, TRIM); m.loft(c, z, [[Math.min(d, w) * 0.85, h + 0.35], [Math.min(d, w) * 0.5, h + 0.6]], 4, LOW, Math.PI / 4); m.box(c - 0.25, z, d - 0.7, w - 0.35, h + 0.3, h + 1.6, TRIM); m.box(c - 0.25, z, d - 0.45, w - 0.1, h + 1.6, h + 1.8, TRIM);
}

export function tomas(m: Mason, st: Statues): void {
  const eave = (f: Face, y: number, h: number, d: number): void => { const p = (x: number): XZ => { const v = V(x, 0, 0).applyMatrix4(frame(f)); return [v.x, v.z]; }; run(m, [p(0), p(f.len)], cornice(h, d), y, TRIM); };
  for (const f of FACES) {
    const g = frame(f), high = f.top === Y.nave, holes = f.wins.filter((w) => !(f.id === 'naveS' && w.kind === 'red')).map((w) => win(m, g, w)).filter((o): o is P2[] => !!o); m.wall(g, rect(0, f.len, f.y0 < 0 ? -m.under : f.y0, f.top), holes, WALL);
    if (!f.id.startsWith('apse')) eave(f, f.top - 0.1, high ? Y.eave - f.top : 0.65, high ? 0.65 : 0.45); if (f.y0 < 0 && !high) block(m, g, 0, f.len, -m.under, 1, 0, 0.08, TRIM); if (f.id === 'south1') eave(f, 9.2, 0.6, 0.4);
    if (f.id.startsWith('nave')) for (const z of f.id === 'naveS' ? [27.8, 20.95, 20.25, 13.95, 13.15, 7.9, 7.1, 0.55, -0.15, -6.75, -7.45, -16.4, -23.1] : [18.5, 12.4, 5.8, -0.8, -7.4, -16]) { const x = f.id === 'naveS' ? 28.8 - z : z + 29, t = tr(g, x, 0); block(m, t, -0.27, 0.27, 11.5, f.top, 0, 0.1, TRIM); m.fine(() => volute(m, tr(t, 0, f.top - 0.8, 0.08), 0.2, 0.1, TRIM, 1.6, 1)); }
  }
  const apse = FACES.filter((f) => f.id.startsWith('apse')).map((f) => f.at); run(m, [...apse, [-6.2, -29]], cornice(Y.eave - Y.nave, 0.65), Y.nave - 0.1, TRIM);
  west(m, st); south(m, st); tower(m); dome(m); for (const [z, w, x, h] of BUTTRESSES) buttress(m, z, w, x, h);
  for (const p of [...NAVE_ROOF, ...CROSS_GABLE]) sheet(m, p, TILES); for (const p of AISLE_ROOF) sheet(m, p, LOW); for (const p of LIDS) sheet(m, p, TRIM); m.panel(at(-10.6, 0, 0, -Math.PI / 2), WING_END.map(([, y, z]): P2 => [z, y]), 0, WALL);
}
