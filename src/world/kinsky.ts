// Palác Kinských v nízké až vysoké úrovni. Rozměry jsou v kinskyPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { fill, plane, put, type Frame } from './newTownHall';
import { quads } from './nationalTheatre';
import { ATTIC, BALCONY, CHIMNEYS, DORMER, DORMERS, FACES, FIGURES, FRONT, HALF, HATCHES, LOWER, MASS, PEDIMENT, PORTAL, PORTALS, REAR, UPPER, W, Y, balconyEdge, bend, corner, front, up, type Face, type P3, type XZ } from './kinskyPlan';

const wall = '#e8dfd1', trim = '#dbc7b2', pink = '#c07f6a', mean = '#ddcdbd', stone = '#75634f', tiles = '#a8563a', glass = '#3c3a3a', wood = '#5f3a27', figure = '#4a443d', groove = '#bda68f', lead = '#5e6262';
const frame = (f: Face): Frame => ({ x: f.at[0], z: f.at[1], yaw: f.yaw });
const poly = (k: TowerKit, list: P3[][], c: string): void => {
  const v = list.map(up).flatMap((q) => (q.length === 3 ? [q] : [[q[0], q[1], q[2]], [q[0], q[2], q[3]]])).flat(2), g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); k.add(g, c);
};
/** svislý pás nad lomenou čarou zleva doprava, volitelně vykloněný do čáry `top` */
const band = (k: TowerKit, p: XZ[], y0: number, y1: number, c: string, top = p): void => { quads(k, p.slice(1).map((b, i) => [p[i][0], y0, p[i][1], b[0], y0, b[1], top[i + 1][0], y1, top[i + 1][1], top[i][0], y1, top[i][1]]), c); };
const arch = (w: number, h: number, n: number): XZ[] => [[-w / 2, 0], [w / 2, 0], ...Array.from({ length: n + 1 }, (_, i): XZ => [w / 2 * Math.cos(Math.PI * i / n), h - w / 2 + w / 2 * Math.sin(Math.PI * i / n)])];

function face(k: TowerKit, f: Face): void {
  const F = frame(f), near = !k.lod, c = (f.x0 + f.x1) / 2, w = f.x1 - f.x0;
  plane(k, F, c, -k.under, Y.eaves, w, 0, near ? wall : mean);
  if (f.kind === 'back') { if (k.lod < 2) for (const a of f.axes) for (const [y, h] of [[Y.first, Y.firstH], [Y.second, Y.secondH]]) plane(k, F, a, y, y + h, 1.2, 0.05, glass); return; }
  if (near) { plane(k, F, c, Y.string, Y.first - 0.15, w, 0.04, trim); plane(k, F, c, -0.9, Y.plinth, w, 0.06, trim); }
  for (const a of f.axes) {
    const door = f.kind !== 'side' && f.kind !== 'outer' && a === f.axes[1], ground = f.kind !== 'risalit';
    if (k.lod > 1) { plane(k, F, a, Y.first, Y.first + Y.firstH, W.first, 0.06, glass); plane(k, F, a, Y.second, Y.second + Y.secondH, W.second, 0.06, glass); continue; }
    if (k.lod) { if (ground) plane(k, F, a, Y.ground, Y.ground + Y.groundH, W.ground, 0.06, glass); plane(k, F, a, Y.first, 11, W.first + 0.5, 0.05, '#cf9f8c'); plane(k, F, a, door ? BALCONY.y1 : Y.first, Y.first + Y.firstH, W.first, 0.09, glass); plane(k, F, a, Y.second, Y.second + Y.secondH, W.second, 0.06, glass); continue; }
    if (ground) {
      plane(k, F, a, Y.ground - 0.2, Y.hood, W.ground + 0.5, 0.05, trim); plane(k, F, a, Y.ground, Y.ground + Y.groundH, W.ground, 0.08, glass);
      put(F, k.add(new THREE.BoxGeometry(W.ground + 0.75, 0.22, 0.35), lead), a, Y.hood + 0.1, 0.15);
    }
    // okno prvního patra s kartuší pod prohnutou římsou, okno druhého patra s klenákem a větvičkou pod prahem
    const y0 = door ? BALCONY.y1 : Y.first, t = Y.first + Y.firstH;
    plane(k, F, a, y0, t + 0.2, W.first + 0.4, 0.06, trim); plane(k, F, a, y0, t, W.first, 0.09, glass);
    fill(k, F, [[-0.95, t + 0.1], [-0.55, t + 0.35], [0.55, t + 0.35], [0.95, t + 0.1], [0.85, t + 1.15], [0, t + 1.62], [-0.85, t + 1.15]], a, 0.1, pink); fill(k, F, [[-0.3, t + 0.45], [0.3, t + 0.45], [0.3, t + 1.05], [-0.3, t + 1.05]], a, 0.14, wall);
    for (const e of [-1, 1]) put(F, k.add(new THREE.BoxGeometry(1.05, 0.14, 0.32).rotateZ(-e * 0.42), lead), a + e * 0.48, t + 1.42, 0.16);
    if (!door) plane(k, F, a, Y.string + 0.5, Y.first - 0.25, 1.6, 0.07, pink);
    plane(k, F, a, Y.second - 0.12, Y.second + Y.secondH + 0.15, W.second + 0.4, 0.06, trim); plane(k, F, a, Y.second, Y.second + Y.secondH, W.second, 0.09, glass);
    fill(k, F, [[-0.35, 14.15], [0.35, 14.15], [0.62, 14.75], [0.4, 14.95], [-0.4, 14.95], [-0.62, 14.75]], a, 0.13, pink); fill(k, F, [[-0.75, 11.4], [0, 11.2], [0.75, 11.4], [0.3, 11.62], [-0.3, 11.62]], a, 0.05, pink);
    for (const [y, h] of [[Y.first, Y.firstH], [Y.second, Y.secondH]]) { plane(k, F, a, y, y + h, 0.09, 0.11, wall); plane(k, F, a, y + h * 0.6, y + h * 0.6 + 0.09, W.first, 0.11, wall); }
  }
  if (near && f.kind === 'risalit') for (const x of [f.x0 + 0.5, f.x1 - 0.5]) { plane(k, F, x, Y.first - 0.15, Y.cornice, 0.85, 0.12, trim); plane(k, F, x, 13.2, 14.3, 0.95, 0.16, pink); }
}

/** trojúhelný štít s reliéfem a krátkou sedlovou stříškou */
function pediment(k: TowerKit, c: number): void {
  const p = PEDIMENT, h = HALF + 0.75, F: Frame = { x: c, z: p.z, yaw: 0 }, z1 = p.z + 0.75, y = Y.eaves, z2 = 7.6;
  fill(k, F, [[-h, p.y], [h, p.y], [h, y], [0, p.apex], [-h, y]], 0, 0.3, k.lod ? mean : trim);
  if (!k.lod) { fill(k, F, [[-3.5, 16], [3.5, 16], [0, 17.75]], 0, 0.34, wall); fill(k, F, [[-2.7, 16.1], [2.7, 16.1], [0.9, 17.1], [0, 17.5], [-0.9, 17.1]], 0, 0.38, pink); fill(k, F, [[-1.1, 16.15], [1.1, 16.15], [0.5, 16.9], [-0.4, 17]], 0, 0.42, wall); }
  poly(k, [[[c - h, y, z1], [c, p.apex, z1], [c, p.apex, z2], [c - h, y, z2]], [[c, p.apex, z1], [c + h, y, z1], [c + h, y, z2], [c, p.apex, z2]]], tiles);
  quads(k, [[c - h, y - 0.3, z1, c, p.apex - 0.3, z1, c, p.apex, z1, c - h, y, z1], [c, p.apex - 0.3, z1, c + h, y - 0.3, z1, c + h, y, z1, c, p.apex, z1]], k.lod ? mean : trim);
}

/** zděný vikýř s oválným oknem a vlnitou stříškou */
function dormer(k: TowerKit, [x, z, yaw]: (typeof DORMERS)[number]): void {
  const d = DORMER, F: Frame = { x, z, yaw }, w = d.half, y0 = d.sill;
  put(F, k.add(new THREE.BoxGeometry(2 * w, d.top - y0, d.depth), k.lod ? mean : wall), 0, (y0 + d.top) / 2, -d.depth / 2);
  if (k.lod > 1) { put(F, k.add(new THREE.BoxGeometry(2 * w + 0.4, 0.5, d.depth), tiles), 0, d.top + 0.25, -d.depth / 2 + 0.2); return; }
  const g = new THREE.Shape([[-w - 0.35, d.top - 0.1], [w + 0.35, d.top - 0.1], [w + 0.35, d.top + 0.1], [w * 0.55, d.top + 0.42], [0, d.top + 0.72], [-w * 0.55, d.top + 0.42], [-w - 0.35, d.top + 0.1]].map(([a, b]) => new THREE.Vector2(a, b)));
  put(F, k.add(new THREE.ExtrudeGeometry(g, { depth: d.depth + 0.2, bevelEnabled: false }), tiles), 0, 0, -d.depth);
  if (!k.lod) { fill(k, F, [[-1.65, y0], [1.65, y0], [w, y0 + 1], [w, y0], [-w, y0], [-w, y0 + 1]], 0, 0.02, trim); put(F, k.add(new THREE.CircleGeometry(0.72, 10).scale(1, 1.2, 1), trim), 0, y0 + 1.5, 0.04); fill(k, F, [[-0.75, y0 + 2.3], [0.75, y0 + 2.3], [0.4, y0 + 2.8], [-0.4, y0 + 2.8]], 0, 0.05, pink); }
  put(F, k.add(new THREE.CircleGeometry(0.5, k.lod ? 6 : 10).scale(1, 1.25, 1), glass), 0, y0 + 1.5, 0.08);
}

function balcony(k: TowerKit): void {
  const b = BALCONY, near = !k.lod, edge = balconyEdge(0, near ? 3 : 1), inner = edge.map(([x]): XZ => [x, FRONT.middle]);
  band(k, edge, b.y0, b.y1, stone); quads(k, edge.slice(1).flatMap((q, i) => { const p = edge[i], a = inner[i], c = inner[i + 1]; return [[p[0], b.y1, p[1], q[0], b.y1, q[1], c[0], b.y1, c[1], a[0], b.y1, a[1]], [q[0], b.y0, q[1], p[0], b.y0, p[1], a[0], b.y0, a[1], c[0], b.y0, c[1]]]; }), stone);
  if (k.lod > 1) { band(k, edge, b.y1, b.rail, stone); return; }
  const rail = balconyEdge(0.1, near ? 3 : 1), back = balconyEdge(0.35, near ? 3 : 1);
  band(k, rail, b.rail - 0.18, b.rail, stone); band(k, [...back].reverse(), b.rail - 0.18, b.rail, stone); quads(k, rail.slice(1).map((q, i) => { const p = rail[i], a = back[i], c = back[i + 1]; return [p[0], b.rail, p[1], q[0], b.rail, q[1], c[0], b.rail, c[1], a[0], b.rail, a[1]]; }), stone);
  if (!near) { band(k, rail, b.y1, b.rail - 0.18, figure); return; }
  for (let i = 1; i < rail.length; i++) { // kuželky jako úzké hranoly, v zalomeních sloupky
    const [ax, az] = rail[i - 1], [bx, bz] = rail[i], l = Math.hypot(bx - ax, bz - az), n = Math.round(l / 0.42);
    for (let j = 0; j < n; j++) { const t = (j + 0.5) / n; k.add(new THREE.CylinderGeometry(0.09, 0.09, 0.82, 4, 1, true).translate(ax + (bx - ax) * t, b.y1 + 0.41, az + (bz - az) * t - 0.13), stone); }
  }
  for (const c of PORTALS) for (const x of [-b.half + 0.25, -1.45, 1.45, b.half - 0.25]) k.box(c + x, FRONT.risalit + b.wide - 0.22, 0.42, 0.42, b.y1, b.rail + 0.06, stone);
  for (const x of [-3.2, -1.2, 1.3, 3.3]) k.box(x, FRONT.middle + 0.5, 0.35, 1, b.y0 - 0.55, b.y0, stone);
}

function portal(k: TowerKit, c: number): void {
  const p = PORTAL, F: Frame = { x: c, z: FRONT.risalit, yaw: 0 }, near = !k.lod, y0 = p.floor[c < 0 ? 0 : 1], open = (w: number, h: number, n: number): XZ[] => arch(w, h, n).map(([x, y]): XZ => [x, y || y0]);
  fill(k, F, open(p.w, p.h, near ? 8 : 4), 0, near ? 0.12 : 0.08, wood); if (k.lod > 1) return;
  if (near) { fill(k, F, open(p.w + 0.6, p.h + 0.3, 8), 0, 0.08, stone); put(F, k.add(new THREE.BoxGeometry(0.5, 0.75, 0.5), stone), 0, p.h + 0.35, 0.25); }
  for (const e of [-1, 1]) {
    k.box(c + e * 2.5, FRONT.risalit + 0.9, 1.6, 1.75, -1, p.base, stone); k.box(c + e * 2.5, FRONT.risalit + 0.9, 1.55, 1.7, p.top - 0.35, p.top + 0.12, stone);
    for (const [x, z] of near ? p.columns : p.columns.slice(0, 2)) { k.add(new THREE.CylinderGeometry(p.r * 0.88, p.r, p.top - p.base - 0.7, near ? 8 : 4, 1, true).translate(c + e * x, (p.base + p.top - 0.7) / 2, FRONT.risalit + z), stone); if (near) k.box(c + e * x, FRONT.risalit + z, 0.62, 0.62, p.top - 0.72, p.top - 0.35, stone); }
  }
}

function figures(k: TowerKit): void {
  const a = ATTIC; k.box((a.x0 + a.x1) / 2, a.z, a.x1 - a.x0, 0.3, a.y0 - 0.1, a.y1 - 0.1, stone);
  if (!k.lod) for (let i = 0; i < 4; i++) k.box(a.x0 + 0.35 + i / 3 * (a.x1 - a.x0 - 0.7), a.z, 0.75, 0.65, a.y0 - 0.1, a.y1, stone);
  for (const f of FIGURES) {
    const n = k.lod ? 4 : 6, h = f.h;
    if (f.kind === 'recline') { if (k.lod > 1) continue; k.add(new THREE.SphereGeometry(0.5, n, 4).scale(1.5, 0.85, 0.8).rotateZ(-f.dir * 0.45).translate(f.x, f.y + 0.3, f.z), figure); if (!k.lod) k.add(new THREE.SphereGeometry(0.25, 6, 4).translate(f.x - f.dir * 0.45, f.y + 1.15, f.z), figure); continue; }
    k.add(new THREE.CylinderGeometry(h * 0.1, h * 0.17, h * 0.8, n, 1, true).translate(f.x, f.y + h * 0.4, f.z), figure);
    if (!k.lod) k.add(new THREE.SphereGeometry(h * 0.16, 6, 4).scale(1.35, 0.9, 1).translate(f.x, f.y + h * 0.66, f.z), figure);
    k.add(new THREE.SphereGeometry(h * 0.1, n, 4).translate(f.x, f.y + h * 0.9, f.z), figure);
  }
}

export function kinsky(k: TowerKit): void {
  const near = !k.lod, n = near ? 3 : 1; k.wall(MASS.flat(), Y.eaves);
  for (const f of FACES) face(k, f);
  for (const s of ['south', 'north'] as const) { const c = corner(s, n), o = corner(s, n, 0.03), l = (p: XZ[]) => (s === 'south' ? p : [...p].reverse()); band(k, l(c), -k.under, Y.eaves, near ? trim : mean); if (near) for (let y = 0.6; y < 14.8; y += 0.62) if (Math.abs(y - 5.5) > 0.5) band(k, l(o), y, y + 0.05, groove); }
  // boky rizalitů
  for (const c of PORTALS) for (const e of [-1, 1]) { const z0 = (c < 0) === (e < 0) ? FRONT.outer : FRONT.middle, d = FRONT.risalit - z0; plane(k, { x: c + e * HALF, z: (z0 + FRONT.risalit) / 2, yaw: e * Math.PI / 2 }, 0, -k.under, Y.eaves, d, 0, near ? wall : mean); }
  // hlavní římsa a okap kolem průčelí i boků, římsa nad přízemím
  const S = FACES[5], N = FACES[6], ring = (d: number): XZ[] => { const p = (f: Face, x: number): XZ => [f.at[0] + x * Math.cos(f.yaw) + d * Math.sin(f.yaw), f.at[1] - x * Math.sin(f.yaw) + d * Math.cos(f.yaw)]; return [p(N, N.x0), ...front(d, n), p(S, S.x1)]; };
  band(k, ring(0.02), Y.cornice, Y.eaves, trim, ring(0.72));
  if (near) { band(k, ring(0.75), Y.eaves - 0.12, Y.eaves + 0.03, lead); band(k, ring(0.04), Y.string - 0.2, Y.string, trim, ring(0.22)); band(k, ring(0.22), Y.string, Y.string + 0.18, trim, ring(0.06)); }
  poly(k, near ? LOWER.flatMap(bend) : LOWER, tiles); poly(k, UPPER, tiles); poly(k, REAR, tiles);
  for (const c of PORTALS) { pediment(k, c); portal(k, c); }
  balcony(k); figures(k); for (const d of DORMERS) dormer(k, d);
  for (const [x, z, y, w, d] of CHIMNEYS) { k.box(x, z, w, d, y - 5, y, mean); if (near) k.box(x, z, w + 0.25, d + 0.25, y - 0.5, y - 0.05, tiles); }
  if (k.lod > 1) return;
  if (near) for (const [x, z, yaw] of HATCHES) { const F: Frame = { x, z, yaw }; plane(k, F, 0, 21.2, 22.3, 1.3, 0, glass); quads(k, [([[-0.85, 22.35, 0.1], [0.85, 22.35, 0.1], [0.85, 23.4, -3], [-0.85, 23.4, -3]] as P3[]).flatMap(([u, y, v]) => [x + u * Math.cos(yaw) + v * Math.sin(yaw), y, z - u * Math.sin(yaw) + v * Math.cos(yaw)])], tiles); }
}
