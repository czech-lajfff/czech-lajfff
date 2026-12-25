// Chrám svatého Mikuláše na Malé Straně a městská zvonice v nízké až vysoké úrovni. Rozměry a původ výšek: mikulasPlan.ts.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { BELL, CENTRE, CHOIR, COLUMN, COLUMNS, DOME, FLECHE, GABLE, LINK, LOWER, MIDDLE, NAVE, ROOF, SIDE_BAY, UPPER, WAVE, Y } from './mikulasPlan';
import { quads } from './nationalTheatre';
import { fill, plane, put, type Frame } from './newTownHall';
import type { XZ } from './newTownHallPlan';
import { outward as open } from './tomasPlan';

const wall = '#e3d8c1', trim = '#cdbd9f', stone = '#d2bf9d', sand = '#a08a6c', shade = '#a8987c', glass = '#3d4245', wood = '#4b3f35', copper = '#7fb3a0', dark = '#5f8f80', tile = '#6f3c31', gold = '#cfa03c', bronze = '#6f6350';
type P3 = [number, number, number];
/** odsazení čáry ven; uzavřený obrys (poslední bod = první) má spojitý i začátek */
const outward = (p: XZ[], d: number): XZ[] => { const n = p.length - 1; if (p[0][0] !== p[n][0] || p[0][1] !== p[n][1]) return open(p, d); return open([p[n - 1], ...p, p[1]], d).slice(1, -1); };
const WEST: Frame = { x: 0, z: 0, yaw: -Math.PI / 2 }, SOUTH: Frame = { x: 0, z: NAVE.z, yaw: 0 }, NORTH: Frame = { x: 0, z: -NAVE.z, yaw: Math.PI };
/** průčelí [u, d] → půdorys [x, z] */
const west = (p: XZ[]): XZ[] => p.map(([u, d]): XZ => [-d, u]);
const arch = (r: number, y0: number, top: number, n: number): XZ[] => [[-r, y0], [r, y0], ...Array.from({ length: n + 1 }, (_, i): XZ => { const t = i / n * Math.PI; return [r * Math.cos(t), top - r + r * Math.sin(t)]; })];
const at = (line: XZ[], u: number): number => { for (let i = 1; i < line.length; i++) if (u <= line[i][0] && line[i][0] > line[i - 1][0]) { const [a, b] = [line[i - 1], line[i]]; return a[1] + (b[1] - a[1]) * Math.max(0, (u - a[0]) / (b[0] - a[0])); } return line[line.length - 1][1]; };

/** svislý pás po lomené čáře; výšky mohou být jiné v každém vrcholu */
function band(k: TowerKit, p: XZ[], y0: number, y1: number | number[], c: string): void {
  const h = (i: number): number => typeof y1 === 'number' ? y1 : y1[i];
  quads(k, p.slice(1).map((b, i) => { const a = p[i]; return [a[0], y0, a[1], b[0], y0, b[1], b[0], h(i + 1), b[1], a[0], h(i), a[1]]; }), c);
}
/** římsa po prostorové čáře: vyložený líc a horní plocha */
function ledge(k: TowerKit, p: XZ[], y: number | number[], h: number, d: number, c: string, back = 0, top = c): void {
  const o = outward(p, d), b = back ? outward(p, -back) : p, t = (i: number): number => typeof y === 'number' ? y : y[i], under: number[][] = [], face: number[][] = [], lid: number[][] = [];
  for (let i = 1; i < p.length; i++) {
    const [A, B, C, D, E, F] = [p[i - 1], p[i], o[i - 1], o[i], b[i - 1], b[i]], s = t(i - 1), e = t(i), low = k.lod ? h * 0.35 : h * 0.45;
    under.push([A[0], s - h, A[1], B[0], e - h, B[1], D[0], e - low, D[1], C[0], s - low, C[1]]);
    if (!k.lod) face.push([C[0], s - low, C[1], D[0], e - low, D[1], D[0], e, D[1], C[0], s, C[1]]);
    const u = k.lod ? low : 0; lid.push([C[0], s - u, C[1], D[0], e - u, D[1], F[0], e, F[1], E[0], s, E[1]]);
  }
  quads(k, [...under, ...face, ...(top === c ? lid : [])], c); if (top !== c) quads(k, lid, top);
}
/** díl před stěnou bez zadní strany (v nízké úrovni jen líc) */
const slab = (k: TowerKit, f: Frame, u: number, w: number, y0: number, y1: number, d0: number, d1: number, c: string, solid = false): void => {
  if (k.lod && !solid) { plane(k, f, u, y0, y1, w, d1, c); return; }
  const g = new THREE.BoxGeometry(w, y1 - y0, d1 - d0); if (!solid) { g.setIndex(Array.from(g.index!.array).slice(0, 30)); g.clearGroups(); } put(f, k.add(g, c), u, (y0 + y1) / 2, (d0 + d1) / 2);
};
const lathe = (k: TowerKit, x: number, z: number, p: readonly XZ[], n: number, c: string, metal = 0): void => {
  const g = new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), n).translate(x, 0, z), v = g.attributes.position, id: number[] = [], same = (a: number, b: number): boolean => Math.hypot(v.getX(a) - v.getX(b), v.getY(a) - v.getY(b), v.getZ(a) - v.getZ(b)) < 1e-4;
  for (let i = 0; i < g.index!.count; i += 3) { const [a, b, q] = [0, 1, 2].map((j) => g.index!.getX(i + j)); if (!same(a, b) && !same(b, q) && !same(a, q)) id.push(a, b, q); }
  g.setIndex(id); k.add(g, c, metal);
};
/** socha: podstavec a oblá postava */
function figure(k: TowerKit, x: number, y: number, z: number, h: number, c = bronze): void {
  if (k.lod > 1) return;
  lathe(k, x, z, (k.lod ? [[0.28, 0], [0.28, 0.65], [0, 1]] : [[0.3, 0], [0.24, 0.35], [0.31, 0.64], [0.13, 0.83], [0.16, 0.93], [0, 1]] as XZ[]).map(([r, t]): XZ => [r * h * 0.55, y + t * h]), k.lod ? 3 : 5, c);
}
/** zlatá hvězda s paprsky na hrotu věže */
function star(k: TowerKit, x: number, z: number, y0: number, y: number, r: number, tip: number): void {
  k.box(x, z, 0.1, 0.1, y0, tip, gold, 0.9);
  if (k.lod > 1) { k.box(x, z, 0.12, 2 * r, y - 0.2, y + 0.2, gold, 0.9); return; }
  for (const a of k.lod ? [Math.PI / 4, -Math.PI / 4] : [0, 1, 2, 3, 4].map((i) => (i + 0.5) * Math.PI / 5)) k.add(new THREE.BoxGeometry(0.07, 0.09, 2 * r).rotateX(a).translate(x, y, z), gold, 0.9);
}
function opening(k: TowerKit, f: Frame, u: number, out: number, w: { w: number; y: number; top: number }, frame = trim, hood = 0, infill = glass): void {
  const r = w.w / 2, near = !k.lod;
  if (k.lod > 1) { plane(k, f, u, w.y, w.top - r * 0.4, w.w, out + 0.05, infill); return; }
  if (near) {
    fill(k, f, arch(r + 0.35, w.y - 0.3, w.top + 0.35, 5), u, out + 0.04, frame);
    if (hood) fill(k, f, hood > 1 ? [[-r - 0.7, w.top + 0.1], [r + 0.7, w.top + 0.1], [r + 0.7, w.top + 0.45], [0.35, w.top + 1.35], [-0.35, w.top + 1.35], [-r - 0.7, w.top + 0.45]] : [[-r - 0.75, w.top - 0.5], [r + 0.75, w.top - 0.5], [r + 0.75, w.top], [r, w.top + 0.75], [0.5, w.top + 1.15], [-0.5, w.top + 1.15], [-r, w.top + 0.75], [-r - 0.75, w.top]], u, out + 0.1, frame);
  }
  fill(k, f, arch(r, w.y, w.top, near ? 5 : 2), u, out + (near && hood ? 0.14 : 0.08), infill);
}

function front(k: TowerKit): void {
  const near = !k.lod, line2 = (p: XZ[]): XZ[] => west(k.lod > 1 ? p.filter(([u, d]) => u === 0 || Math.abs(u) === 15.5 || Math.abs(u) === 7 || (Math.abs(u) === 11.1 && d)) : p), low = line2(LOWER), mid = line2(MIDDLE), up = line2(UPPER), S = SIDE_BAY, C = CENTRE, body = near ? stone : '#d5c6a6';
  band(k, low, -k.under, Y.mid, body); if (near) band(k, outward(low, 0.12), -k.under, Y.plinth, sand);
  if (near) ledge(k, mid, Y.frieze, 0.5, 0.15, trim, 0.4); ledge(k, mid, Y.mid, 0.9, 0.65, trim, 0.2);
  if (near) band(k, mid, Y.frieze - 0.1, Y.mid - 0.4, body);
  // podhled a terasa balustrády, na ní čtyři světci
  const inner: XZ[] = [[-7, 15.6], [-3.9, 15.6], [0, 15.5], [3.9, 15.6], [7, 15.6]], rim = MIDDLE.filter(([u]) => Math.abs(u) <= 7 && (k.lod < 2 || Math.abs(u) !== 2));
  for (const y of [Y.cap + 0.4, Y.mid]) if (k.lod < 2 || y === Y.mid) quads(k, rim.slice(1).map((b, i) => { const a = rim[i], c = at(inner, a[0]), d = at(inner, b[0]), q: P3[] = [[-a[1], y, a[0]], [-b[1], y, b[0]], [-d, y, b[0]], [-c, y, a[0]]]; return (y === Y.mid ? q : q.reverse()).flat(); }), trim);
  if (k.lod < 2) { const rail = west(rim.map(([u, d]): XZ => [u, d - 0.15])); band(k, rail, Y.mid, Y.mid + 1.2, near ? shade : trim); if (near) { ledge(k, rail, Y.mid + 1.3, 0.2, 0.12, trim, 0.2); for (const u of [-6.5, -4, -1.6, 1.6, 4, 6.5]) slab(k, WEST, u, 0.45, Y.mid, Y.mid + 1.2, at(MIDDLE, u) - 0.5, at(MIDDLE, u) + 0.02, trim); } }
  for (const [u, d] of COLUMNS) for (const e of [-1, 1]) {
    if (k.lod > 1) { if (u < 5) slab(k, WEST, e * 5.4, 2.4, -k.under, Y.cap + 0.6, 15.6, 17.5, trim); continue; }
    k.add(new THREE.CylinderGeometry(COLUMN * 0.88, COLUMN, Y.cap - 4.6, near ? 9 : 4, 1, true).translate(-d, (Y.cap + 4.6) / 2, e * u), trim);
    if (near) { slab(k, WEST, e * u, 1.45, -k.under, 4.6, d - 0.72, d + 0.72, trim); slab(k, WEST, e * u, 1.35, Y.cap - 0.45, Y.cap + 0.5, d - 0.6, d + 0.62, trim); figure(k, 0.55 - at(MIDDLE, u), Y.mid + 1.1, e * u, 2.6); }
  }
  // horní řád se zvlněnou korunou
  const crowns = [...new Set([...UPPER, ...WAVE].map(([u]) => u))].sort((a, b) => a - b).filter((u) => k.lod < 2 || [-15.5, -11.2, -7, 0, 7, 11.2, 15.5].includes(u)), line = crowns.map((u): XZ => [u, at(UPPER, u)]), tops = crowns.map((u) => at(WAVE, u)), path = west(line);
  band(k, up, Y.mid, Y.crown - 0.5, near ? stone : body); band(k, path, Y.crown - 0.6, tops, body);
  ledge(k, path, tops, 0.75, 0.8, trim, 0.5, tile); if (near) ledge(k, up, Y.frieze2 + 0.25, 0.45, 0.35, trim, 0.1);
  quads(k, path.slice(1).map((b, i) => { const a = path[i]; return [a[0], tops[i], a[1], b[0], tops[i + 1], b[1], -14, Y.crown + 0.3, b[1], -14, Y.crown + 0.3, a[1]]; }), tile);
  // pilastry: kompozitní pilíře nároží a vnitřních dvojic
  if (k.lod < 2) for (const e of [-1, 1]) for (const [u, w, d] of [[14.4, 1.7, 17.2], [7.9, 1.5, 17.3], [5.6, 0.95, 16.95], [4.2, 0.95, 17.05]] as const) {
    const lower = u > 7; for (const [a, b] of [...(lower ? [[Y.plinth, Y.frieze - 0.4]] : []), [Y.mid, Y.frieze2 - 0.2]]) { slab(k, WEST, e * u, w, a, b, d - 0.3, d + 0.1, trim); if (near) { slab(k, WEST, e * u, w + 0.3, b - 1, b, d - 0.3, d + 0.28, shade); slab(k, WEST, e * u, w + 0.3, a, a + (a > 10 ? 1.3 : 0.5), d - 0.3, d + 0.25, trim); } }
  }
  for (const e of [-1, 1]) {
    opening(k, WEST, e * S.u, S.d, S.low, trim, 1); opening(k, WEST, e * S.u, S.d, S.up, trim, 1);
    plane(k, WEST, e * S.u, 0, S.door.top, S.door.w, S.d + 0.12, wood); if (near) { slab(k, WEST, e * S.u, S.door.w + 1.1, 0, S.door.top + 0.4, S.d - 0.3, S.d + 0.08, sand); slab(k, WEST, e * S.u, S.door.w + 1.7, S.door.top + 0.4, S.door.top + 0.8, S.d - 0.3, S.d + 0.5, sand); }
  }
  plane(k, WEST, 0, 0, C.door.top, C.door.w, 15.75, wood); opening(k, WEST, 0, 17.67, { ...C.window }, trim);
  if (near) {
    slab(k, WEST, 0, C.door.w + 1.3, 0, C.door.top + 0.4, 15.3, 15.7, trim); slab(k, WEST, 0, C.door.w + 2, C.door.top + 0.4, C.door.top + 0.85, 15.3, 16.2, trim);
    fill(k, WEST, [[-2.2, 9.5], [2.2, 9.5], [1.6, 11.7], [-1.6, 11.7]], 0, 15.72, trim); plane(k, WEST, 0, 9.8, 11, 2, 15.76, '#4c5136'); fill(k, WEST, [[-1.1, 11.1], [1.1, 11.1], [1.25, 13.3], [0, 14.3], [-1.25, 13.3]], 0, 15.9, sand);
    for (const u of [-0.75, 0, 0.75]) plane(k, WEST, u, C.window.y, C.window.top - 0.6, 0.07, 17.8, shade); fill(k, WEST, [[-0.8, 24.9], [0.8, 24.9], [0.7, 26.2], [0, 26.7], [-0.7, 26.2]], 0, 18.35, sand);
  }
}

function gable(k: TowerKit): void {
  const near = !k.lod, G = GABLE, body = near ? stone : '#d5c6a6';
  const extrude = (p: XZ[], d0: number, d1: number, c: string): void => put(WEST, k.add(new THREE.ExtrudeGeometry(new THREE.Shape(p.map(([a, b]) => new THREE.Vector2(a, b))), { depth: d1 - d0, bevelEnabled: false }), c), 0, 0, d0);
  const arc = k.lod ? G.arc.filter((_, i) => i % 2 === 0) : G.arc;
  extrude([[-G.half, Y.crown], [G.half, Y.crown], [G.half, 35.4], ...arc.map(([u, y]): XZ => [u * 0.93, y - 0.35]).reverse(), [-G.half, 35.4]], G.back, G.d, body);
  for (const e of [-1, 1]) { const v = k.lod > 1 ? [0, 1, 2, 4, 7].map((i) => G.volute[i]) : G.volute, p = v.map(([u, y]): XZ => [e * u, y]); extrude(e > 0 ? p : p.reverse(), 13.6, 15.4, body); }
  const line = west(arc.map(([u]): XZ => [u, G.d])), tops = arc.map(([, y]) => y); ledge(k, line, tops, 0.6, 0.6, trim, 2.6);
  k.box(-15.6, 0, 1.3, 1.3, Y.top - 0.3, Y.top + 0.7, trim); k.box(-15.6, 0, 0.16, 0.22, Y.top + 0.7, Y.cross, gold, 0.9); k.box(-15.6, 0, 0.16, 1.5, 41.9, 42.12, gold, 0.9);
  // atikové balustrády vedle štítu a jejich nárožní sochy
  for (const e of [-1, 1]) {
    slab(k, WEST, e * 11, 7.4, Y.crown, Y.attic, 14.2, 15.2, body); slab(k, WEST, e * 11, 6, Y.attic, Y.rail, 14.5, 14.9, near ? shade : trim, near);
    if (near) slab(k, WEST, e * 11, 6.2, Y.rail - 0.25, Y.rail, 14.35, 15.05, trim);
    for (const u of [14.6, 7.5]) { if (k.lod < 2) slab(k, WEST, e * u, 1.3, Y.crown, Y.rail + 0.3, 14.1, 15.5, trim); figure(k, -14.8, Y.rail + 0.3, e * u, 2.9); }
    for (const [u, y0, y1] of G.vases) if (k.lod < 2) lathe(k, -15.6, e * u, near ? [[0.4, y0], [0.32, y0 + 0.9], [0.55, y0 + 1.5], [0.25, y0 + 1.9], [0.38, y0 + 2.4], [0.18, y0 + 2.8], [0, y1]] : [[0.45, y0], [0.4, y0 + 1.8], [0, y1]], 4, trim);
  }
  if (k.lod > 1) return;
  for (const e of [-1, 1]) for (const u of [5.4, 3.3]) { slab(k, WEST, e * u, 1.1, 28.4, 35.3, G.d - 0.2, G.d + 0.12, trim); if (near) slab(k, WEST, e * u, 1.3, 34.3, 35.3, G.d - 0.2, G.d + 0.26, shade); }
  fill(k, WEST, arch(1.7, 30, 35.6, near ? 6 : 3), 0, G.d + 0.05, shade);
  if (!near) return;
  figure(k, -G.d - 0.35, 30.9, 0, 3.4, sand); slab(k, WEST, 0, 1.3, 29, 30.9, G.d - 0.2, G.d + 0.5, trim);
  for (const [u, w, y0, y1] of [[-0.62, 0.14, 36.7, 38], [0, 0.14, 36.3, 38.7], [-0.3, 0.14, 36.7, 38], [0.3, 0.14, 36.7, 38], [0, 0.75, 37.3, 37.45], [0, 0.6, 38.25, 38.4], [0.65, 0.4, 36.7, 36.85], [0.65, 0.4, 37.85, 38], [0.65, 0.4, 37.28, 37.42]]) plane(k, WEST, u, y0, y1, w, G.d + 0.08, gold);
}

/** loď, presbytář a jejich boční průčelí ve dvou řádech */
function nave(k: TowerKit): void {
  const near = !k.lod, N = NAVE, south: XZ[] = [[N.x0, N.z], [N.x1, N.z]], north: XZ[] = [[28, -N.z + 0.2], [N.x0, -N.z]];
  for (const p of [[...south, ...CHOIR.slice(1)], north]) {
    band(k, p, -k.under, Y.plinth, near ? sand : shade); band(k, p, Y.plinth, Y.attic, wall);
    ledge(k, p, Y.crown, 0.8, 0.75, k.lod ? wall : trim, 0, copper); if (near || k.lod < 2 && p !== north) ledge(k, p, Y.mid, 0.9, 0.6, k.lod ? wall : trim);
  }
  // spojovací křídlo k sousední fakultě uzavírá mezeru vedle průčelí
  const L = LINK, [l0, l1, l2, l3] = L.line; band(k, L.line, -k.under, [L.top, L.eave, L.eave, L.top], wall);
  quads(k, [[l3[0], L.top, l3[1], l0[0], L.top, l0[1], l1[0], L.eave, l1[1], l2[0], L.eave, l2[1]]], tile);
  if (near) for (const [y0, y1, rise] of L.window.rows) for (const [d, out, c] of [[0.15, 0.05, trim], [0, 0.13, glass]] as const) {
    const a = L.window.w / 2 + d, h = a * rise, arc = Array.from({ length: 5 }, (_, i): XZ => { const t = i * Math.PI / 4; return [a * Math.cos(t), y1 + d - h + h * Math.sin(t)]; });
    fill(k, WEST, [[-a, y0 - d], [a, y0 - d], ...arc], L.window.x, out - l3[0], c);
  }
  // atika s balustrádou nad jižním průčelím
  slab(k, SOUTH, 13, 54, Y.attic, Y.rail, -0.6, near ? -0.25 : 0.01, k.lod ? wall : shade, true);
  if (near) { slab(k, SOUTH, 13, 54, Y.rail - 0.22, Y.rail, -0.7, -0.1, trim); for (const x of N.piers) slab(k, SOUTH, x, 1, Y.crown, Y.rail + 0.05, -0.75, 0.06, wall); }
  if (k.lod < 2) for (const x of N.piers) {
    slab(k, SOUTH, x, 1.05, Y.plinth, Y.frieze, 0, 0.22, near ? '#eae0cb' : wall); slab(k, SOUTH, x, 1.05, Y.mid, Y.frieze2, 0, 0.22, near ? '#eae0cb' : wall);
    if (near) { slab(k, SOUTH, x, 1.3, Y.cap, Y.frieze, 0, 0.38, trim); slab(k, SOUTH, x, 1.35, Y.cap2 - 0.2, Y.frieze2, 0, 0.42, trim); }
  }
  for (const x of N.axes) for (const w of [N.low, N.up]) if (k.lod < 2 || w === N.up) opening(k, SOUTH, x, 0, w, trim, 1);
  if (near) { for (const x of N.axes) plane(k, SOUTH, x, 0.4, 2, 1.1, 0.03, wood); opening(k, NORTH, -4, 0, { w: 1.8, y: 18, top: 22.5 }, trim); figure(k, 32.4, Y.rail, N.z - 0.4, 2.9); }
  // střechy: sedlová nad lodí až k tamburu, nižší nad presbytářem
  const R = ROOF, e = R.half, lx = DOME.x - 9, C = 28.6, roof: number[][] = [
    [R.x0, Y.eave, e, lx, Y.eave, e, lx, Y.ridge, 0, R.x0, Y.ridge, 0], [lx, Y.eave, -e, R.x0, Y.eave, -e, R.x0, Y.ridge, 0, lx, Y.ridge, 0],
    [lx, Y.eave, e, 40.5, Y.eave, e, 40.5, R.choir, 0, lx, R.choir, 0], [40.5, Y.eave, e, 48.8, Y.eave, 6.3, 45.5, R.choir, 0, 40.5, R.choir, 0], [48.8, Y.eave, 6.3, 48.8, Y.eave, -18.8, 45.5, R.choir, -6, 45.5, R.choir, 0], [48.8, Y.eave, -18.8, C, Y.eave, -18.8, C, R.choir, -6, 45.5, R.choir, -6],
  ];
  quads(k, roof, tile);
  quads(k, [[R.x0 - 0.4, Y.attic, N.z, N.x1, Y.attic, N.z, N.x1, Y.eave, e - 0.2, R.x0 - 0.4, Y.eave, e - 0.2], [N.x1, Y.attic, -N.z, R.x0 - 0.4, Y.attic, -N.z, R.x0 - 0.4, Y.eave, -e + 0.2, N.x1, Y.eave, -e + 0.2]], copper);
  // boky atiky vedle štítu zevnitř
  for (const s of [-1, 1]) band(k, s > 0 ? [[R.x0, N.z - 0.02], [N.x0, N.z - 0.02]] : [[N.x0, 0.02 - N.z], [R.x0, 0.02 - N.z]], Y.crown, Y.attic, wall);
  // střechy nedosahují k tamburu ani k zalomené atice závěru: spáry zakryje plochá krytina pod nimi
  for (const p of [[[R.x0, N.z], [N.x1, N.z], [N.x1, -N.z], [R.x0, -N.z]], CHOIR] as XZ[][]) k.add(new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, Y.attic - 0.1, 0), copper);
  if (near) for (const [x, t] of [[-6, 0.62], [0, 0.62], [6, 0.62], [12, 0.62], [-2, 0.3], [9, 0.3]]) for (const s of [-1, 1]) { const y = Y.eave + (Y.ridge - Y.eave) * t; k.box(x, s * e * (1 - t), 1.1, 0.9, y - 0.3, y + 0.45, tile); }
  // sanktusník
  const F = FLECHE; lathe(k, F.x, F.z, [[F.r * 0.8, F.y0], [F.r * 0.8, F.open - 3.2], [F.r, F.open - 3], [F.r * 0.62, F.open - 2.3]], near ? 8 : 4, copper);
  if (k.lod < 2) lathe(k, F.x, F.z, [[0.85, F.open - 2.3], [0.85, F.open]], near ? 8 : 4, '#3b4a45');
  lathe(k, F.x, F.z, [[F.r * 0.62, F.open], [1.55, F.open + 0.3], [0.8, F.open + 1.2], [0.6, F.open + 1.8], [1.05, F.open + 2.7], [0.85, F.open + 3.5], [0.25, F.open + 4.2], [0.35, F.open + 5]].filter((_, i) => !k.lod || i % 2 === 0) as XZ[], near ? 8 : 4, copper);
  k.box(F.x, F.z, 0.12, 0.12, F.open + 4, F.y1, gold, 0.9);
  // kolize: loď s průčelím, presbytář
  k.wall([...west(MIDDLE.filter(([u]) => Math.abs(u) !== 2)), [N.x1, N.z], [N.x1, -N.z], [-14, -N.z]].flat(), Y.crown); k.wall([...CHOIR.flat()], Y.crown); k.wall([...L.line.flat()], L.eave);
}

function dome(k: TowerKit): void {
  const near = !k.lod, D = DOME, n = [24, 12, 8][k.lod], { x, z } = D;
  const ring = (r: number): XZ[] => Array.from({ length: 17 }, (_, j): XZ => { const i = j % 16, s = Math.floor(i / 2), a = -(s * Math.PI / 4) + (i % 2 ? 0.27 : -0.27) * -1 + Math.PI; return [x + r * Math.cos(a), z + r * Math.sin(a)]; });
  const plan = ring(D.r); // osm širokých okenních polí a osm užších s dvojicí pilastrů
  band(k, plan, D.base, D.attic, k.lod ? '#e0d4bc' : wall); ledge(k, plan, D.cornice, 1, 0.8, near ? trim : wall, 0, copper); ledge(k, plan, D.attic, 0.5, 0.45, near ? trim : wall, 0.5);
  if (near) ledge(k, plan, D.order + 1.2, 0.35, 0.25, trim);
  k.wall(ring(9.5).slice(1).flat(), D.attic);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, face: Frame = { x: x + (D.r * Math.cos(0.27) - 0.02) * Math.sin(a), z: z + (D.r * Math.cos(0.27) - 0.02) * Math.cos(a), yaw: a };
    opening(k, face, 0, 0, D.window, trim, i % 2 ? 1 : 2);
    if (k.lod < 2) {
      const b = a + Math.PI / 8, corner: Frame = { x: x + D.r * Math.cos(Math.PI / 8 - 0.27) * Math.sin(b), z: z + D.r * Math.cos(Math.PI / 8 - 0.27) * Math.cos(b), yaw: b };
      for (const u of near ? [-1.05, 1.05] : [0]) { slab(k, corner, u, near ? 0.75 : 1.6, D.window.y - 1.5, D.cornice - 1, -0.3, 0.28, near ? '#eae0cb' : wall); if (near) slab(k, corner, u, 0.95, D.order - 1.1, D.order + 0.9, -0.2, 0.4, trim); }
      if (near) { for (const y of [36.6, 42.2]) plane(k, corner, 0, y, y + 0.9, 0.6, 0.03, glass); fill(k, corner, [[-0.5, 46.5], [0.5, 46.5], [0.5, 47.1], [-0.5, 47.1]], 0, 0.04, glass); if (i % 2) figure(k, x + (D.r + 0.9) * Math.sin(b), 34, z + (D.r + 0.9) * Math.cos(b), 3); }
      // oválné vikýře s kartuší a měděná žebra
      const o: Frame = { x: x + 10.35 * Math.sin(a), z: z + 10.35 * Math.cos(a), yaw: a };
      if (near) put(o, k.add(new THREE.CylinderGeometry(0.95, 1.1, 1.5, 9).rotateX(Math.PI / 2), dark, 0.3), 0, D.dormer, 0);
      put(o, k.add(new THREE.CircleGeometry(near ? 0.55 : 0.8, near ? 8 : 4).scale(1, 1.25, 1), '#2f3b38'), 0, D.dormer, near ? 0.78 : 0.75);
    }
  }
  lathe(k, x, z, k.lod > 1 ? D.shell.filter((_, i) => i % 2 === 0) : D.shell, n, copper, 0.3);
  if (near) for (let i = 0; i < 16; i++) { const a = (i + 0.5) * Math.PI / 8, u = Math.sin(a), v = Math.cos(a); quads(k, D.shell.slice(1).map(([r1, y1], j) => { const [r0, y0] = D.shell[j], q = (r: number, y: number, s: number): number[] => [x + (r + 0.08) * u + s * v, y + 0.05, z + (r + 0.08) * v - s * u]; return [...q(r0, y0, -0.16), ...q(r0, y0, 0.16), ...q(r1, y1, 0.13), ...q(r1, y1, -0.13)]; }), dark); }
  // ochoz se zábradlím, lucerna s osmi okny a měděná stříška
  const L = D.lantern, m = [16, 8, 5][k.lod];
  lathe(k, x, z, [[4.6, D.gallery - 0.1], [4.6, D.gallery + 0.15], [L.r, D.gallery + 0.2], [L.r, L.top], [L.r + 0.55, L.top + 0.6], [3.7, 61.5]], m, wall);
  if (k.lod < 2) lathe(k, x, z, [[4.4, D.gallery + 0.15], [4.4, D.rail], [4.25, D.rail]], near ? 16 : 6, '#5b5646', 0.4);
  if (k.lod < 2) for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, f: Frame = { x: x + L.r * Math.sin(a), z: z + L.r * Math.cos(a), yaw: a };
    if (near) { opening(k, f, 0, -0.03, { w: 0.95, y: 57.4, top: 60 }, trim, 0, '#33393a'); lathe(k, x + 4.4 * Math.sin(a + 0.39), z + 4.4 * Math.cos(a + 0.39), [[0.2, D.rail], [0.26, D.rail + 0.5], [0, D.rail + 1.2]], 4, copper, 0.3); }
    else plane(k, f, 0, 57.4, 59.8, 1, 0.02, '#33393a');
  }
  lathe(k, x, z, k.lod > 1 ? [D.cap[0], D.cap[2], D.cap[4], D.cap[6], D.cap[8]] : k.lod ? D.cap.filter((_, i) => i !== 1 && i !== 3 && i !== 6) : D.cap, [16, 8, 5][k.lod], copper, 0.3);
  lathe(k, x, z, near ? [[0.45, D.crown[0]], [0.85, D.crown[0] + 0.3], [0.7, D.crown[0] + 0.7], [0.4, D.crown[0] + 1], [0.62, D.crown[0] + 1.4], [0.15, D.crown[1]]] : [[0.5, D.crown[0]], [0.8, D.crown[0] + 0.5], [0.15, D.crown[1]]], near ? 8 : 4, gold, 0.9);
  star(k, x, z, D.crown[1] - 0.2, D.star, D.starR, D.tip);
}

export function mikulas(k: TowerKit): void { front(k); gable(k); nave(k); dome(k); }

/** Svatomikulášská městská zvonice: tři řády nad rustikou, ochoz, štíhlý dřík s hodinami a měděná helmice */
export function lesserBelfry(k: TowerKit): void {
  const near = !k.lod, B = BELL, loop = (p: XZ[]): XZ[] => [...p, p[0]], slim = (p: XZ[]): XZ[] => k.lod > 1 ? p.filter((_, i) => i !== 5 && i !== 1) : p, body = loop(slim(B.body)), upper = loop(B.upper), box = (h: number, c = 0): XZ[] => c ? [[-h, -h + c], [-h, h - c], [-h + c, h], [h - c, h], [h, h - c], [h, -h + c], [h - c, -h], [-h + c, -h], [-h, -h + c]] : [[-h, -h], [-h, h], [h, h], [h, -h], [-h, -h]];
  const pale = near ? wall : '#dccfb5';
  band(k, body, -k.under, B.plinth, near ? sand : shade); band(k, body, B.plinth, B.second[1], pale); band(k, upper, B.second[1], B.third[1], pale);
  for (const [a, b] of [B.first, B.second]) ledge(k, body, b, b - a, 0.65, near ? trim : pale, b === B.second[1] ? 1.6 : 0); if (near) ledge(k, body, B.plinth + 0.2, 0.4, 0.2, sand);
  ledge(k, upper, B.third[1], 1.2, 0.7, near ? trim : pale, 1.6); k.wall(B.body.flat(), B.second[1]); k.wall(box(B.shaft + 0.8).slice(1).flat(), B.brow);
  if (k.lod < 2) { const p = outward(upper, 0.35); band(k, p, B.third[1], B.rail, near ? shade : pale); if (near) ledge(k, p, B.rail, 0.2, 0.1, trim, 0.25); band(k, outward(upper, near ? 0.1 : 0.34).reverse(), B.third[1], B.rail, near ? shade : pale); }
  const faces: [Frame, number][] = [[{ x: 0, z: 6.33, yaw: 0 }, 4.9], [{ x: 6.4, z: 0, yaw: Math.PI / 2 }, 4.9], [{ x: 0, z: -6.12, yaw: Math.PI }, 4.9], [{ x: -6.1, z: 0, yaw: -Math.PI / 2 }, 4.9]];
  faces.forEach(([f, d], i) => {
    const hidden = i > 1, F3: Frame = { x: d * Math.sin(f.yaw), z: d * Math.cos(f.yaw), yaw: f.yaw };
    if (!hidden) { opening(k, f, 0, 0, { w: 2, y: 9.3, top: 13.2 }, trim, 2, shade); if (near) { fill(k, f, arch(1.1, 6.8, 8.6, 5), 0, 0.05, trim); for (const y of [B.plinth + 0.3, B.first[1]]) for (const u of [-3.9, 3.9]) slab(k, f, u, 1.2, y, y < 10 ? B.first[0] : B.second[0], 0, 0.3, '#eae0cb'); } }
    opening(k, f, 0, 0, { w: 2, y: 18, top: 23.6 }, trim, 1, wood); opening(k, F3, 0, 0, { w: 1.7, y: 30, top: 35 }, trim, 1, wood);
    // segmentové štíty nad druhým řádem
    if (near) { const s: XZ[] = [[-3.3, 26.9], [3.3, 26.9], [2.6, 27.9], [1.3, 28.6], [0, 28.8], [-1.3, 28.6], [-2.6, 27.9]]; put(f, k.add(new THREE.ExtrudeGeometry(new THREE.Shape(s.map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.9, bevelEnabled: false }), trim), 0, 0, -0.25); }
    if (near) for (const u of [-3, 3]) { slab(k, F3, u, 1, B.second[1], B.third[0], 0, 0.28, '#eae0cb'); slab(k, F3, u, 1.2, B.third[0] - 1, B.third[0], 0, 0.42, trim); }
  });
  // dřík se zvukovými okny a hodinami
  const h = B.shaft, shaft = k.lod > 1 ? box(h) : box(h, 0.75); band(k, shaft, B.third[1], B.brow, pale); if (near) ledge(k, shaft, B.belt, 0.6, 0.25, near ? trim : pale);
  ledge(k, shaft, B.cornice[1], 0.9, 0.55, near ? trim : pale); ledge(k, shaft, B.brow, 0.7, 0.5, near ? trim : pale, 1);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, f: Frame = { x: h * Math.sin(a), z: h * Math.cos(a), yaw: a };
    opening(k, f, 0, 0, B.window, trim, 0, wood);
    if (near) for (const u of [-2.15, 2.15]) { slab(k, f, u, 0.8, B.belt, B.cornice[0] + 0.2, 0, 0.24, '#eae0cb'); slab(k, f, u, 0.95, B.cornice[0] - 0.8, B.cornice[0] + 0.2, 0, 0.34, trim); }
    // oblouk římsy nad ciferníkem
    if (k.lod < 2) fill(k, f, [[-2.6, B.brow - 0.6], ...(near ? [[2.6, B.brow - 0.6], [2.3, B.brow + 0.1], [1.3, B.brow + 0.75], [0, B.brow + 0.95], [-1.3, B.brow + 0.75], [-2.3, B.brow + 0.1]] : [[2.6, B.brow - 0.6], [0, B.brow + 0.95]]) as XZ[]], 0, 0.5, trim);
    for (const [r, o, c] of [[B.clockR + 0.2, 0.52, gold], [B.clockR, 0.56, '#22262b']] as const) if (near || c !== gold) put(f, k.add(new THREE.CircleGeometry(r, near ? 20 : 8), c), 0, B.clock, o);
    if (near) {
      for (let q = 0; q < 12; q++) { const t = q * Math.PI / 6; put(f, k.add(new THREE.PlaneGeometry(0.1, 0.34).translate(0, 1.38, 0).rotateZ(t), gold), 0, B.clock, 0.58); }
      for (const [len, t] of [[1.25, 0.75], [0.85, -0.5]]) put(f, k.add(new THREE.PlaneGeometry(0.11, len).translate(0, len / 2 - 0.15, 0).rotateZ(t), '#e2c47d'), 0, B.clock, 0.6);
    }
    const s = a + Math.PI / 4; figure(k, (h + 0.45) * Math.SQRT2 * Math.sin(s) * 0.9, B.brow, (h + 0.45) * Math.SQRT2 * Math.cos(s) * 0.9, 3.2);
    const c: Frame = { x: B.copper.half * Math.sin(a), z: B.copper.half * Math.cos(a), yaw: a };
    if (k.lod < 2) { if (near) put(c, k.add(new THREE.CylinderGeometry(1, 1.15, 0.5, 9).rotateX(Math.PI / 2), dark, 0.3), 0, 59, 0.1); put(c, k.add(new THREE.CircleGeometry(near ? 0.62 : 0.8, near ? 8 : 5).scale(1.2, 0.85, 1), '#2b2f2e'), 0, 59, near ? 0.37 : 0.05); }
  }
  const C = B.copper, square = (p: readonly XZ[], c: string): void => { const g = new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r * Math.SQRT2, y)), 4, Math.PI / 4).toNonIndexed(); g.computeVertexNormals(); k.add(g, c, 0.3); };
  square([[C.half, B.brow - 0.2], [C.half, C.y], B.spire[0]], copper); square(k.lod > 1 ? [B.spire[0], B.spire[2], B.spire[4]] : B.spire, copper);
  lathe(k, 0, 0, [[0.9, B.spire[4][1] - 0.05], ...(k.lod ? B.neck.filter((_, i) => i % 2 === 0) : B.neck)], near ? 8 : 4, copper, 0.3);
  k.add(new THREE.SphereGeometry(0.62, near ? 8 : 4, near ? 6 : 3).translate(0, B.ball, 0), gold, 0.9); star(k, 0, 0, B.ball, B.star, B.starR, B.tip);
}
