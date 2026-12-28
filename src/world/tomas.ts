// Kostel svatého Tomáše v nízké až vysoké úrovni. Rozměry jsou v tomasPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { fill, plane, put, type Frame } from './newTownHall';
import { quads } from './nationalTheatre';
import { ledge, poly } from './stateOpera';
import { AISLE_ROOF, AISLE_WIN, AXIS, BAY, BELL, BUTTRESSES, CORNERS, CROSS, CROSS_GABLE, DOME, FACES, GABLE, LIDS, NAVE_ROOF, NICHE, PIERS, PORCH, PORCH_COLUMNS, PORCH_PIERS, PYLON, ROUND, SCROLL, SOLIDS, SOUTH_Z, SPIRE, TOWER, TOWER_FACES, TURRET, UP, WEST, WING, WING_END, Y, outward, type Face, type Win, type XZ } from './tomasPlan';

const wall = '#ecd8ae', trim = '#c5c5c7', mean = '#e2d2b4', red = '#b0695c', glass = '#3a3d42', dark = '#2f2a27', tile = '#6f4c42', low = '#a5573f', copper = '#86ab9b', spire = '#66897e', gold = '#c99a3c', stone = '#8f7a6c', bronze = '#37322e', black = '#34332f';
const frame = (f: { at: XZ; yaw: number }): Frame => ({ x: f.at[0], z: f.at[1], yaw: f.yaw });
const WESTWARD: Frame = { x: AXIS, z: 0, yaw: 0 }, SOUTHWARD: Frame = { x: 0, z: SOUTH_Z, yaw: Math.PI / 2 };
const arch = (r: number, spring: number, base: number, n: number, x = 0): XZ[] => [[x - r, base], [x + r, base], ...Array.from({ length: n + 1 }, (_, i): XZ => { const t = i / n * Math.PI; return [x + r * Math.cos(t), spring + r * Math.sin(t)]; })];
const oval = (a: number, b: number, y: number, n: number): XZ[] => Array.from({ length: n }, (_, i): XZ => { const t = i / n * Math.PI * 2; return [a * Math.cos(t), y + b * Math.sin(t)]; });
const flip = (p: XZ[]): XZ[] => p.map(([x, y]): XZ => [-x, y]).reverse();

/** svislý pás podél lomené čáry a římsa, která ho kopíruje */
function band(k: TowerKit, p: XZ[], y0: number, y1: number, c: string): void { quads(k, p.slice(1).map((b, i) => { const a = p[i]; return [a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1]]; }), c); }
function crown(k: TowerKit, p: XZ[], y0: number, y1: number, d: number, c: string): void {
  const o = outward(p, d), h = k.lod ? y1 : y0 + (y1 - y0) * 0.55, out: number[][] = [];
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], e = o[i - 1], g = o[i]; out.push([a[0], y0, a[1], b[0], y0, b[1], g[0], h, g[1], e[0], h, e[1]], [e[0], y1, e[1], g[0], y1, g[1], b[0], y1, b[1], a[0], y1, a[1]]); if (!k.lod) out.push([e[0], h, e[1], g[0], h, g[1], g[0], y1, g[1], e[0], y1, e[1]]); }
  quads(k, out, c);
}
/** hranolek před stěnou v místním rámci */
const slab = (k: TowerKit, f: Frame, x: number, w: number, y0: number, y1: number, z0: number, z1: number, c: string): void => put(f, k.add(new THREE.BoxGeometry(w, y1 - y0, z1 - z0), c), x, (y0 + y1) / 2, (z0 + z1) / 2);
const extrude = (k: TowerKit, f: Frame, p: XZ[], x: number, z: number, d: number, c: string): void => put(f, k.add(new THREE.ExtrudeGeometry(new THREE.Shape(p.map(([a, b]) => new THREE.Vector2(a, b))), { depth: d, bevelEnabled: false }), c), x, 0, z);

function windows(k: TowerKit, f: Face): void {
  const F = frame(f), near = !k.lod;
  for (const w of f.wins) {
    const r = w.w / 2, t = w.y + w.h, n = near ? 6 : 3;
    if (w.kind === 'oval') { if (k.lod > 1) continue; if (near) fill(k, F, oval(r + 0.16, w.h / 2 + 0.16, w.y + w.h / 2, 10), w.x, 0.04, trim); fill(k, F, oval(r, w.h / 2, w.y + w.h / 2, near ? 10 : 5), w.x, 0.07, glass); continue; }
    const c = w.kind === 'blind' ? wall : glass, frameColour = w.kind === 'ear' ? trim : red;
    if (k.lod > 1) { plane(k, F, w.x, w.y, t - 0.3, w.w, 0.05, w.kind === 'blind' ? red : glass); continue; }
    if (w.kind === 'ear') { if (near) fill(k, F, [[-r - 0.55, w.y - 0.4], [r + 0.55, w.y - 0.4], [r + 0.3, w.y + 0.7], [r + 0.3, t - 1.5], [r + 0.55, t - 1.2], [r + 0.4, t - 0.4], [0.5, t + 0.4], [0.45, t + 0.75], [-0.45, t + 0.75], [-0.5, t + 0.4], [-r - 0.4, t - 0.4], [-r - 0.55, t - 1.2], [-r - 0.3, t - 1.5], [-r - 0.3, w.y + 0.7]], w.x, 0.04, trim); }
    else fill(k, F, near ? [[-r - 0.4, w.y - 0.4], [r + 0.4, w.y - 0.4], [r + 0.4, t - 0.6], [r + 0.62, t], [r + 0.55, t + 0.55], [0.6, t + 1], [-0.6, t + 1], [-r - 0.55, t + 0.55], [-r - 0.62, t], [-r - 0.4, t - 0.6]] : [[-r - 0.4, w.y - 0.4], [r + 0.4, w.y - 0.4], [r + 0.5, t + 0.6], [-r - 0.5, t + 0.6]], w.x, 0.05, frameColour);
    if (w.kind === 'red' && near) slab(k, F, w.x, w.w + 1.3, t + 0.5, t + 0.68, 0, 0.32, red);
    const out = k.lod ? 0.25 : 0.09; // v hrubší úrovni dál od rámu, jinak se vrstvy na dálku perou o hloubku
    if (w.kind === 'red' && w.y < 9 || w.kind === 'blind') plane(k, F, w.x, w.y, t, w.w, out, c); else fill(k, F, arch(r, t - r, w.y, n), w.x, out, c);
    if (near && c === glass) { plane(k, F, w.x, w.y, t - 0.1, 0.07, 0.11, black); for (const e of [0.33, 0.64]) plane(k, F, w.x, w.y + w.h * e, w.y + w.h * e + 0.07, w.w, 0.11, black); }
  }
}

const ny = (y: number): number => NICHE.y + (y - NICHE.y) * NICHE.ky;
/** portál s nikou: kamenné ostění, trojúhelný štít, červená edikula a bronzová socha */
function portal(k: TowerKit, F: Frame, z: number, round: boolean): void {
  const Q = (p: XZ[]): XZ[] => p.map(([a, b]): XZ => [a * NICHE.kx, ny(b)]);
  const near = !k.lod; if (k.lod > 1) { plane(k, F, 0, 0, 4, 2.4, z + 0.1, dark); plane(k, F, 0, 5.4, 8.4, 1.7, z + 0.1, red); return; }
  slab(k, F, 0, 4, -k.under, 5, z - 0.1, z + 0.3, stone); fill(k, F, round ? arch(1.2, 2.7, -k.under, near ? 7 : 3) : [[-1.2, -k.under], [1.2, -k.under], [1.2, 4], [-1.2, 4]], 0, z + 0.33, dark);
  extrude(k, F, [[-2.35, 5], [2.35, 5], [0, 6.1]], 0, z - 0.1, near ? 0.7 : 0.5, stone);
  fill(k, F, Q(near ? [[-2, 5.3], [2, 5.3], [2, 6.1], [1.7, 6.8], [1.25, 7], [1.2, 9.1], [0.9, 9.5], [0.95, 9.9], [0, 10.25], [-0.95, 9.9], [-0.9, 9.5], [-1.2, 9.1], [-1.25, 7], [-1.7, 6.8], [-2, 6.1]] : [[-1.7, 5.3], [1.7, 5.3], [1.2, 7], [1, 10], [-1, 10], [-1.2, 7]]), 0, z + 0.14, red);
  if (!near) return;
  slab(k, F, 0, 2.3, ny(9.55), ny(9.72), z, z + 0.42, red); fill(k, F, Q(arch(0.75, 8.35, 6.3, 6)), 0, z + 0.17, '#7d3a31');
  const s = new THREE.LatheGeometry([[0.38, 0], [0.44, 0.25], [0.34, 0.9], [0.4, 1.35], [0.3, 1.66], [0.1, 1.74], [0.17, 1.86], [0.15, 2.02], [0, 2.1]].map(([a, b]) => new THREE.Vector2(a, b * NICHE.ky)), 7); put(F, k.add(s, bronze), 0, ny(6.4), z + 0.3); slab(k, F, -0.42, 0.06, ny(6.4), ny(8.9), z + 0.6, z + 0.66, gold);
}

/** průčelí do Josefské: dva řády, dělené frontony a zvlněný štít */
function west(k: TowerKit): void {
  const near = !k.lod, F = WESTWARD;
  band(k, WEST, -k.under, Y.top, near ? wall : mean);
  if (near) band(k, outward(WEST, 0.09), -k.under, 1, trim);
  for (const p of [...PIERS, ...CORNERS]) band(k, outward(p, 0.03), -k.under, Y.cap, near ? trim : mean); // pilíře jsou šedé, vlys nese triglyfy
  crown(k, WEST, Y.cap, Y.beam, 0.18, trim); crown(k, WEST, Y.cornice, Y.top, 0.8, trim); if (near) band(k, outward(WEST, 0.1), Y.beam, Y.frieze, trim);
  // sloupy před vnitřními hranami pilířů
  if (k.lod < 2) for (const e of [-1, 1]) {
    k.add(new THREE.CylinderGeometry(0.62, 0.72, Y.cap - Y.plinth, near ? 10 : 5, 1, true).translate(AXIS + e * 3.55, (Y.cap + Y.plinth) / 2, 31.05), trim); k.box(AXIS + e * 3.55, 31.05, 1.75, 1.6, -k.under, Y.plinth, trim);
    if (near) for (const u of [3.55, 5.9]) for (const d of [-0.24, 0, 0.24]) slab(k, F, e * u + d, 0.12, Y.frieze + 0.1, Y.cornice - 0.1, (u < 4 ? 31.1 : 30.55), (u < 4 ? 31.35 : 30.8), trim);
  }
  // boční lodě: vysoká okna v červené edikule a horní okénka
  for (const e of [-1, 1]) {
    const w: Win = { ...AISLE_WIN, x: e * AISLE_WIN.x, kind: 'red' }, f: Face = { id: '', at: [AXIS, UP.z + 0.05], yaw: 0, len: 0, y0: 0, top: 0, wins: [w] };
    windows(k, f); if (near) plane(k, F, w.x, 10.35, 11.5, 1.3, UP.z + 0.2, glass);
  }
  portal(k, F, 29.2, true);
  // horní řád
  plane(k, F, 0, Y.top - 0.1, Y.upper, 2 * UP.half, UP.z, near ? wall : mean); for (const e of [-1, 1]) { slab(k, F, e * PYLON.x, PYLON.w, Y.top, Y.upper, 28.4, PYLON.z, trim); if (k.lod < 2) slab(k, F, e * PYLON.x, PYLON.w - 0.4, Y.crown, 26.4, 28.7, 30, trim); if (near) { slab(k, F, e * PYLON.x, PYLON.w, 26.4, 26.65, 28.6, 30.15, trim); fill(k, F, arch(0.42, 17.2, 15.2, 5), e * UP.niche, UP.z + 0.05, '#dcc38f'); slab(k, F, e * PYLON.x, PYLON.w + 0.25, Y.upper - 1.1, Y.upper - 0.15, 28.4, PYLON.z + 0.15, trim); slab(k, F, e * 2.75, 0.4, Y.top, Y.upper, UP.z - 0.1, UP.z + 0.12, trim); } }
  const line: XZ[] = [[AXIS - 6.6, 28.4], [AXIS - 6.5, PYLON.z], [AXIS - 4.2, PYLON.z], [AXIS - 3.6, UP.z + 0.15], [AXIS + 3.6, UP.z + 0.15], [AXIS + 4.2, PYLON.z], [AXIS + 6.5, PYLON.z], [AXIS + 6.6, 28.4]];
  band(k, line, Y.upper - 0.1, Y.crown, trim); crown(k, line, Y.crown - 0.75, Y.crown, 0.55, trim);
  extrude(k, F, GABLE, 0, 28.5, 0.85, near ? trim : mean); if (k.lod > 1) { plane(k, F, 0, 13, 19.5, 2.4, UP.z + 0.1, glass); wings(k); return; }
  fill(k, F, [[-2.3, 24.1], [2.3, 24.1], [1.6, 25.2], [0, 26.2], [-1.6, 25.2]], 0, 29.4, red); if (near) fill(k, F, oval(0.95, 0.38, 24.95, 8), 0, 29.43, dark);
  const u = UP.win, r = u.w / 2, t = u.y + u.h; fill(k, F, [[-r - 0.75, Y.top], [r + 0.75, Y.top], [r + 0.55, t - 1.6], [r + 0.9, t + 0.2], [r + 0.8, t + 0.8], [0.9, t + 0.6], [0, t + 0.95], [-0.9, t + 0.6], [-r - 0.8, t + 0.8], [-r - 0.9, t + 0.2], [-r - 0.55, t - 1.6]], 0, UP.z + 0.1, red); fill(k, F, arch(r, t - r, u.y, near ? 8 : 3), 0, UP.z + 0.15, glass);
  if (near) { for (const e of [-1, 1]) slab(k, F, e * (r + 0.55), 1, t + 0.75, t + 0.95, UP.z, UP.z + 0.55, red); plane(k, F, 0, u.y, t, 0.07, UP.z + 0.18, black); for (const e of [0.25, 0.5, 0.75]) plane(k, F, 0, u.y + u.h * e, u.y + u.h * e + 0.07, u.w, UP.z + 0.18, black); fill(k, F, oval(0.6, 0.45, t + 0.25, 8), 0, UP.z + 0.17, trim); }
  // dělené segmentové frontony: oblá deska s tloušťkou římsy
  for (const e of [-1, 1]) {
    const up = SCROLL, down = SCROLL.map(([a, b], i): XZ => [a - (i ? 0.1 : 0.75), b - (i ? 0.75 : 0)]).reverse(), p = [...up, ...down]; extrude(k, F, e > 0 ? p : flip(p), 0, 29.2, 2.1, trim);
    if (near) extrude(k, F, e > 0 ? [[3.6, 12.4], [6, 12.4], [5.2, 13.8], [3.8, 14.5]] : flip([[3.6, 12.4], [6, 12.4], [5.2, 13.8], [3.8, 14.5]]), 0, 29.2, 1.2, wall);
  }
  wings(k);
}
function wings(k: TowerKit): void {
  for (const e of [-1, 1]) { const p = e > 0 ? WING : flip(WING.map(([x, y]): XZ => [Math.min(x, 11.7), y])); if (k.lod) fill(k, WESTWARD, p, 0, 29.15, mean); else { extrude(k, WESTWARD, p, 0, 28.8, 0.4, wall); } }
  k.box(13.3, 28.9, 2.5, 2.5, Y.top, 13.9, k.lod ? mean : trim); if (!k.lod) k.box(13.3, 28.9, 2.9, 2.9, 13.9, 14.15, low);
}

/** jižní portál: sloupové pilíře, kladí s triglyfy, dělený fronton a zlatý kříž */
function south(k: TowerKit): void {
  const near = !k.lod, F = SOUTHWARD;
  band(k, PORCH, -k.under, Y.top, near ? wall : mean); crown(k, PORCH, Y.cornice, Y.top, 0.7, trim); if (k.lod < 2) crown(k, PORCH, Y.cap, Y.beam, 0.2, trim); portal(k, F, 13.95, false);
  if (k.lod > 1) return; if (near) { band(k, outward(PORCH, 0.1), Y.beam, Y.frieze, trim); for (const p of PORCH_PIERS) band(k, outward(p, 0.03), -k.under, Y.cap, trim); }
  for (const e of [-1, 1]) {
    for (const [u, x, r] of PORCH_COLUMNS) { k.add(new THREE.CylinderGeometry(r * 0.88, r, Y.cap - Y.plinth, near ? 9 : 4, 1, true).translate(x, (Y.cap + Y.plinth) / 2, SOUTH_Z - e * u), trim); if (near) k.box(x, SOUTH_Z - e * u, 2.2 * r, 2.2 * r, -k.under, Y.plinth, trim); }
    const p: XZ[] = [[4.1, 12.4], [3.9, 13.4], [3.2, 14.2], [2.2, 14.5], [1.7, 14.2], [2.2, 13.8], [2.9, 13.4], [3.2, 12.4]]; extrude(k, F, e > 0 ? p : flip(p), 0, 13.6, 1.7, trim); if (near) { extrude(k, F, e > 0 ? [[0.9, 12.4], [3.2, 12.4], [2.6, 13], [1.4, 12.8]] : flip([[0.9, 12.4], [3.2, 12.4], [2.6, 13], [1.4, 12.8]]), 0, 13.7, 0.4, trim); for (const u of [0.55, 1.7]) fill(k, F, oval(0.34, 0.36, 10.9, 6), e * u, 14.1, gold); }
  }
  slab(k, F, 0, 1.1, 12.4, 14, 13.6, 14.7, trim); slab(k, F, 0, 0.14, 14, 16.4, 14.1, 14.24, gold); slab(k, F, 0, 1.1, 15.5, 15.64, 14.1, 14.24, gold); if (near) fill(k, F, oval(0.42, 0.42, 15.57, 8), 0, 14.26, gold);
}

function tower(k: TowerKit): void {
  const near = !k.lod, T = TOWER;
  for (const f of TOWER_FACES) {
    const F = frame(f), c = f.len / 2, inner = f.id === 'tower1'; plane(k, F, c, f.y0 < 0 ? -k.under : f.y0, f.top, f.len, 0, near ? wall : mean); ledge(k, f, Y.tower - 0.3, Y.spire, 0.55, trim);
    if (k.lod > 1) { plane(k, F, c, BELL.y, 33.2, BELL.w, 0.05, dark); continue; }
    if (near) for (const [a, b, d] of [[Y.belt - 0.3, Y.belt + 0.2, 0.25], [Y.bell - 0.3, Y.bell + 0.2, 0.25]]) ledge(k, f, a, b, d, trim);
    else plane(k, F, c, Y.bell - 0.25, Y.bell + 0.2, f.len, 0.05, trim);
    for (const e of [0.55, f.len - 0.55]) { plane(k, F, e, Y.bell, Y.tower, 1, 0.07, trim); if (near) { plane(k, F, e, Y.belt, Y.bell, 1.1, 0.07, trim); slab(k, F, e, 1.2, Y.tower - 1.2, Y.tower - 0.95, 0, 0.2, trim); } }
    if (near) fill(k, F, [[-1.45, 29.6], [1.45, 29.6], [1.35, 32.3], [1.05, 33.6], [0.5, 34.2], [-0.5, 34.2], [-1.05, 33.6], [-1.35, 32.3]], c, 0.04, trim), plane(k, F, c, BELL.panel, BELL.y - 0.2, BELL.w, 0.06, wall);
    fill(k, F, arch(BELL.w / 2, BELL.spring, BELL.y, near ? 6 : 3), c, 0.08, dark);
    if (near && !inner) fill(k, F, oval(ROUND.r + 0.3, ROUND.r + 0.3, ROUND.y, 12), c, 0.05, trim); fill(k, F, oval(ROUND.r, ROUND.r, ROUND.y, near ? 12 : 6), c, 0.08, glass);
  }
  if (near) for (const [x, z, a] of [[T.x0, T.z1, -1], [T.x0, T.z0, -1], [T.x1, T.z1, 1]]) { k.box(x + a * 0.2, z - 0.1, 0.9, 1.1, Y.belt, 24.6, trim); k.box(x + a * 0.2, z - 0.1, 1, 1.2, 24.6, 24.75, copper); }
  poly(k, SPIRE.slice(0, 8), copper); poly(k, SPIRE.slice(8), spire);
  k.add(new THREE.CylinderGeometry(0.05, 0.12, CROSS.ball - T.apex + 0.6, 4, 1, true).translate(T.cx, (CROSS.ball + T.apex - 0.6) / 2, T.cz), spire); k.add(new THREE.SphereGeometry(CROSS.r, near ? 8 : 4, near ? 6 : 3).translate(T.cx, CROSS.ball, T.cz), gold); k.box(T.cx, T.cz, 0.07, 0.07, CROSS.ball, CROSS.top, gold); if (k.lod < 2) k.box(T.cx, T.cz, 1, 0.07, 61.5, 61.6, gold);
}

function dome(k: TowerKit): void {
  const near = !k.lod, D = DOME, n = near ? 20 : k.lod > 1 ? 7 : 10, L = (p: XZ[], x: number, z: number, m: number, c: string): void => { k.add(new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), m).translate(x, 0, z), c); };
  L([[D.r, D.y0], [D.r, D.eave]], D.x, D.z, n, near ? wall : mean); L([[D.r, D.eave], [D.r + 0.4, D.top], [5.6, D.top + 0.05]], D.x, D.z, n, trim); L([...D.shell], D.x, D.z, n, copper);
  L([[D.lantern, D.l0 - 0.2], [D.lantern, D.l1]], D.x, D.z, near ? 8 : 5, wall); L(D.cap, D.x, D.z, near ? 10 : 5, copper); k.box(D.x, D.z, 0.09, 0.09, 34.7, D.cross, gold); if (k.lod < 2) { k.add(new THREE.SphereGeometry(0.25, 6, 4).translate(D.x, D.ball, D.z), gold); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4, F: Frame = { x: D.x, z: D.z, yaw: a }; if (near) { fill(k, F, oval(0.95, 0.95, D.round, 10), 0, D.r - 0.02, trim); plane(k, { ...F, yaw: a + Math.PI / 8 }, 0, 22, D.eave, 0.8, D.r + 0.04, trim); plane(k, F, 0, D.l0 + 0.3, D.l1 - 0.3, 0.55, D.lantern + 0.02, dark); } fill(k, F, oval(0.72, 0.72, D.round, near ? 10 : 5), 0, D.r + 0.03, glass); } }
  const T = TURRET; L([[T.r, T.y0], [T.r, T.y1]], T.x, T.z, near ? 8 : 4, black); L(T.onion, T.x, T.z, near ? 8 : 4, copper); k.box(T.x, T.z, 0.07, 0.07, 31.8, T.top, gold);
}

export function tomas(k: TowerKit): void {
  const near = !k.lod;
  for (const s of SOLIDS) k.wall(s.p.flat(), s.top); k.wall([TOWER.x0, TOWER.z1, TOWER.x1, TOWER.z1, TOWER.x1, TOWER.z0, TOWER.x0, TOWER.z0], Y.tower);
  for (const f of FACES) {
    const high = f.top === Y.nave, F = frame(f); plane(k, F, f.len / 2, f.y0 < 0 ? -k.under : f.y0, f.top, f.len, 0, near ? wall : mean); windows(k, f);
    ledge(k, f, f.top, high ? Y.eave : f.top + 0.6, high ? 0.7 : 0.5, trim); if (!near) continue;
    if (high) plane(k, F, f.len / 2, f.top - 0.9, f.top - 0.65, f.len, 0.05, trim); if (f.y0 < 0) plane(k, F, f.len / 2, -k.under, 0.9, f.len, 0.05, trim);
    if (f.id === 'south1') ledge(k, f, 9.2, 9.75, 0.4, trim);
    if (f.id.startsWith('nave')) for (const z of f.id === 'naveS' ? [27.8, 20.9, 20.3, 13.9, 13.1, 7.9, 7.1, 0.5, -0.1, -6.8, -7.4, -16.4, -23.1] : [18.5, 12.4, 5.8, -0.8, -7.4, -16]) plane(k, F, f.id === 'naveS' ? 28.8 - z : z + 29, 12, f.top, 0.5, 0.06, trim);
  }
  west(k); if (k.lod < 2) for (const [z, w, x, h] of BUTTRESSES) { const c = (x + 13.2) / 2; k.box(c, z, x - 13.2, w, -k.under, h, k.lod ? mean : trim); if (near) { k.box(c, z, x - 13, w + 0.4, h, h + 0.3, low); k.box(c - 0.2, z, x - 13.6, w - 0.2, h + 0.3, h + 1.7, trim); } }
  south(k); tower(k); dome(k);
  // štít nad jižním portálem
  { const F = SOUTHWARD, b = BAY.half; fill(k, F, [[-b, 12.5], [b, 12.5], [b, 21.9], [0, BAY.gable], [-b, 21.9]], 0, 8.2, near ? wall : mean); if (k.lod < 2) { fill(k, F, [[-b, 21.4], [b, 21.4], [b, 21.95], [0, BAY.gable], [-b, 21.95]], 0, 8.25, trim); fill(k, F, [[-1.7, 14.6], [1.7, 14.6], [1.6, 19.8], [1.1, 20.7], [-1.1, 20.7], [-1.6, 19.8]], 0, 8.24, red); fill(k, F, arch(1.1, 18.9, 15, near ? 6 : 3), 0, 8.28, glass); } if (near) { fill(k, F, [[-1.5, 22.2], [1.5, 22.2], [0, 23.7]], 0, 8.3, gold); for (const e of [-3.4, -2.6, 2.6, 3.4]) plane(k, F, e, 12.5, 21.4, 0.5, 8.26, trim); slab(k, F, 0, 2 * b + 0.6, 21.3, 21.8, 8.2, 8.7, trim); } }
  poly(k, NAVE_ROOF, tile); poly(k, CROSS_GABLE, tile); poly(k, AISLE_ROOF, low); poly(k, LIDS, trim); fill(k, { x: -10.6, z: 0, yaw: -Math.PI / 2 }, WING_END.map(([, y, z]): XZ => [z, y]), 0, 0, near ? wall : mean);
}
