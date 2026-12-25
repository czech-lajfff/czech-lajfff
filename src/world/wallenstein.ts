// Valdštejnský palác v nízké až vysoké úrovni. Rozměry jsou ve wallensteinPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import { centerKit } from './modelCenter';
import type { TowerKit } from './towerModels';
import { frame } from './nationalTheatrePlan';
import { fill, plane, put, type Frame } from './newTownHall';
import { quads } from './nationalTheatre';
import { CENTER, CHIMNEYS, DORMER, EAVES, LOW, ROOF, SALA, SMALL, SOLIDS, WALLS, WINDOW, Y, arched, type P3, type Wall, type XZ } from './wallensteinPlan';

const plaster = '#ece6da', trim = '#c4b29b', stone = '#b89d7a', tiles = '#b65a3c', lip = '#a04c33', glass = '#47332d', dark = '#2b2320', door = '#6b3b2a', stucco = '#d5cbb9', chimney = '#efebe2';

/** rámec stěny: počátek v bodě a, délka a natočení; místní x = −s */
export function base(a: XZ, b: XZ): Frame & { len: number; u: number; v: number } { const f = frame(a, b); return { x: a[0], z: a[1], yaw: f.yaw, len: f.len, u: f.u, v: f.v }; }
const tris = (k: TowerKit, list: P3[][], c: string): void => {
  const v = list.flatMap((q) => (q.length === 3 ? [q] : [[q[0], q[1], q[2]], [q[0], q[2], q[3]]])).flat(2), g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals(); k.add(g, c);
};

function opening(k: TowerKit, f: Frame, s: number, y: number, far: boolean): void {
  const { w, h } = WINDOW;
  if (k.lod) { if (!far || k.lod < 2) plane(k, f, -s, y, y + h - 0.2, w, 0.05, glass); return; }
  fill(k, f, [[-w / 2 - 0.36, y - 0.35], [w / 2 + 0.36, y - 0.35], [w / 2 + 0.42, y + h - 0.35], [w / 2 + 0.55, y + h - 0.1], [0.45, y + h + 0.42], [-0.45, y + h + 0.42], [-w / 2 - 0.55, y + h - 0.1], [-w / 2 - 0.42, y + h - 0.35]], -s, 0.05, trim);
  fill(k, f, arched(w, h, 4).map(([a, b]): XZ => [a, b + y]), -s, 0.09, glass);
}
/** vikýř s trojúhelným štítem; `s` osa od začátku stěny */
function dormer(k: TowerKit, f: Frame & { u: number; v: number }, s: number, deep = 3.4): void {
  const d = DORMER, w = d.w / 2, y = Y.eaves + d.back * 0.95 - 0.2, top = y + d.h, z = -d.back, o: Frame = f;
  if (k.lod > 1) return;
  fill(k, o, [[-w, y - 0.6], [w, y - 0.6], [w, top], [0, top + d.rise], [-w, top]], -s, z, trim);
  plane(k, o, -s, y + 0.75, y + 2.1, 0.85, z + 0.05, dark);
  const P = (x: number, h: number, q: number): number[] => { const X = x - s; return [f.x + X * Math.cos(f.yaw) + q * Math.sin(f.yaw), h, f.z - X * Math.sin(f.yaw) + q * Math.cos(f.yaw)]; }, e = w + 0.3, r = z + 0.3;
  quads(k, [[...P(-e, top - 0.1, r), ...P(0, top + d.rise + 0.12, r), ...P(0, top + d.rise + 0.12, z - deep - 1), ...P(-e, top - 0.1, z - deep)], [...P(0, top + d.rise + 0.12, r), ...P(e, top - 0.1, r), ...P(e, top - 0.1, z - deep), ...P(0, top + d.rise + 0.12, z - deep - 1)]], tiles);
  if (k.lod) return;
  quads(k, [[...P(w, y - 0.6, z), ...P(w, y - 0.6, z - 0.4), ...P(w, top, z - deep + 0.3), ...P(w, top, z)], [...P(-w, y - 0.6, z - 0.4), ...P(-w, y - 0.6, z), ...P(-w, top, z), ...P(-w, top, z - deep + 0.3)]], plaster);
  for (const q of [-1, 1]) fill(k, o, (q > 0 ? [[w, y - 0.3], [w + 0.48, y - 0.2], [w + 0.2, y + 1.6], [w, y + 2]] : [[-w, y + 2], [-w - 0.2, y + 1.6], [-w - 0.48, y - 0.2], [-w, y - 0.3]]) as XZ[], -s, z - 0.02, stone);
  put(o, k.add(new THREE.ConeGeometry(0.16, 0.8, 5), stone), -s, top + d.rise + 0.45, z);
}

function side(k: TowerKit, w: Wall): void {
  const f = base(w.a, w.b), L = f.len, main = w.id === 'front', near = !k.lod;
  plane(k, f, -L / 2, -k.under, Y.eaves, L, 0, plaster);
  if (near && w.ground !== 'none') for (const [y, h] of [[Y.band, 0.5], [Y.string, 0.4]]) plane(k, f, -L / 2, y, y + h, L, 0.03, trim);
  if (near && w.columns) for (let i = 0; i <= w.axes.length; i++) plane(k, f, -Math.min(L - 0.4, Math.max(0.4, i / w.axes.length * L)), 0, Y.cornice, 0.55, 0.07, trim);
  w.axes.forEach((s, i) => {
    for (const y of [Y.first, Y.second]) {
      if (i === w.relief && y === Y.second) { if (near) { plane(k, f, -s, y - 0.3, y + 3.2, 1.9, 0.05, stone); fill(k, f, arched(0.9, 1.9, 4).map(([a, b]): XZ => [a, b + y + 0.5]), -s, 0.09, '#7f6a50'); } continue; }
      opening(k, f, s, y, !main);
    }
    if (w.ground === 'barred' && !w.portals?.includes(i)) { if (near) plane(k, f, -s, Y.ground - 0.2, Y.ground + SMALL.h + 0.25, SMALL.w + 0.5, 0.04, trim); if (k.lod < 2) plane(k, f, -s, Y.ground, Y.ground + SMALL.h, SMALL.w, 0.07, dark); }
    if (w.ground === 'arches' && k.lod < 2) fill(k, f, arched(1.9, 3.3, near ? 4 : 2).map(([a, b]): XZ => [a, b + (w.id === 'east' ? -0.4 : 0)]), -s, 0.05, dark);
  });
  for (const i of w.portals ?? []) {
    const s = w.axes[i], mid = i === 9, W = mid ? 3 : 2.6, h = mid ? 4.6 : 3.6;
    if (near) { fill(k, f, [[-W / 2 - 0.85, -k.under], [W / 2 + 0.85, -k.under], [W / 2 + 0.95, h], [0.7, h + 1.1], [-0.7, h + 1.1], [-W / 2 - 0.95, h]], -s, 0.22, stone); if (mid) put(f, k.add(new THREE.ConeGeometry(0.35, 2.2, 4), stone), -s, h + 2, 0.3); }
    if (k.lod < 2) fill(k, f, [[-W / 2, -k.under], [W / 2, -k.under], ...arched(W, h, near ? 6 : 3).slice(2)], -s, 0.27, door);
  }
  if (near && main) for (const s of [0.55, L - 0.55]) plane(k, f, -s, 0, Y.cornice, 1.1, 0.04, trim);
  for (const i of w.dormers) dormer(k, f, w.axes[0] + i * (w.axes[1] - w.axes[0]));
}

/** hlavní římsa a předsunutý okap po celé délce lomené čáry */
function eaves(k: TowerKit, path: XZ[], closed: boolean): void {
  const n = path.length, m = closed ? n : n - 1, out = (d: number): XZ[] => path.map((q, i) => {
    const f = i || closed ? frame(path[(i + n - 1) % n], q) : frame(q, path[1]), g = i < n - 1 || closed ? frame(q, path[(i + 1) % n]) : f, t = d / Math.max(0.35, 1 + f.u * g.u + f.v * g.v);
    return [q[0] + (f.v + g.v) * t, q[1] - (f.u + g.u) * t];
  });
  const a = out(0), b = out(0.62), list: number[][] = [], top: number[][] = [];
  for (let i = 0; i < m; i++) { const j = (i + 1) % n, q = (p: XZ[], h: number, l: number): number[] => [p[l][0], h, p[l][1]]; list.push([...q(a, Y.cornice, i), ...q(b, 14.75, i), ...q(b, 14.75, j), ...q(a, Y.cornice, j)].slice()); top.push([...q(b, 14.75, i), ...q(a, Y.eaves, i), ...q(a, Y.eaves, j), ...q(b, 14.75, j)]); }
  const flip = (q: number[]): number[] => [3, 2, 1, 0].flatMap((i) => q.slice(i * 3, i * 3 + 3));
  quads(k, list.map(flip), trim); quads(k, top.map(flip), lip);
}

/** lodžie: tři oblouky na sdružených sloupech, zadní stěna a klenby */
function sala(k: TowerKit): void {
  const f = base(SALA.a, SALA.b), L = f.len, { half: r, spring: h, depth: d } = SALA, near = !k.lod, seg = near ? 8 : 3;
  const s = new THREE.Shape([[-L, Y.garden - 1], [0, Y.garden - 1], [0, Y.eaves], [-L, Y.eaves]].map(([a, b]) => new THREE.Vector2(a, b)));
  if (k.lod < 2) for (const c of SALA.axes) s.holes.push(new THREE.Path([[-r, 0], [r, 0], ...arched(2 * r, h + r, seg).slice(2)].map(([a, b]) => new THREE.Vector2(a - c, b))));
  put(f, k.add(new THREE.ShapeGeometry(s), k.lod > 1 ? stucco : near ? stucco : trim));
  if (k.lod > 1) { for (const c of SALA.axes) fill(k, f, arched(2 * r, h + r, 3), -c, 0.05, '#7d6d58'); }
  else {
    // vnitřek: záda, podlaha a klenby v pokračování oblouků
    for (const c of SALA.axes) {
      const o = arched(2 * r, h + r, seg), g: number[][] = [], P = (i: number, z: number): number[] => { const [a, b] = o[i % o.length], X = a - c; return [f.x + X * Math.cos(f.yaw) + z * Math.sin(f.yaw), b, f.z - X * Math.sin(f.yaw) + z * Math.cos(f.yaw)]; };
      for (let i = 0; i < o.length; i++) g.push([...P(i, 0), ...P(i, -d), ...P(i + 1, -d), ...P(i + 1, 0)]);
      quads(k, g.map((q) => [3, 2, 1, 0].flatMap((i) => q.slice(i * 3, i * 3 + 3))), '#b3a184'); fill(k, f, o, -c, -d + 0.05, '#a08e73');
      if (near) { fill(k, f, arched(1.9, 4.2, 5), -c, -d + 0.1, '#6f5f4c'); for (const q of [-2.5, 2.5]) fill(k, f, arched(1.2, 2.6, 4).map(([a, b]): XZ => [a, b + 1.2]), -c + q, -d + 0.1, '#7d6c57'); }
    }
  }
  if (near) {
    for (const c of SALA.axes) { const o: XZ[] = []; for (let i = 0; i <= 8; i++) o.push([(r + 0.75) * Math.cos(Math.PI * i / 8), h + (r + 0.75) * Math.sin(Math.PI * i / 8)]); for (let i = 8; i >= 0; i--) o.push([r * Math.cos(Math.PI * i / 8), h + r * Math.sin(Math.PI * i / 8)]); fill(k, f, o, -c, 0.05, plaster); }
    const ends = [SALA.axes[0] - r - 1.2, (SALA.axes[0] + SALA.axes[1]) / 2, (SALA.axes[1] + SALA.axes[2]) / 2, SALA.axes[2] + r + 1.2];
    for (const c of ends) {
      put(f, k.add(new THREE.BoxGeometry(2.4, 1.7, 0.8), trim), -c, 9.1, 0.1);
      for (const q of [-SALA.pair, SALA.pair]) put(f, k.add(new THREE.CylinderGeometry(0.36, SALA.r, 7.2, 8, 1, true), plaster), -c + q, 4.6, 0.45), put(f, k.add(new THREE.BoxGeometry(1.05, 1, 1.05), trim), -c + q, 0.5, 0.45);
    }
    for (const c of SALA.axes) put(f, k.add(new THREE.BoxGeometry(2 * r - 0.5, 0.14, 0.3), trim), -c, 0.95, 0.2);
  }
  put(f, k.add(new THREE.BoxGeometry(L, -Y.garden + 1, 2.2), stone), -L / 2, (Y.garden - 1) / 2, 1.05);
  { const g = base(SALA.a, SALA.b); put(g, k.add(new THREE.BoxGeometry(L + 0.8, 0.7, 1), trim), -L / 2, 14.95, 0.1); }
  // boky vysunutého bloku a strana do dvora
  plane(k, base(SALA.b, [34.5, 61.5]), -8.3, Y.garden, Y.eaves, 16.6, 0, plaster); 
  for (const c of SALA.dormers) dormer(k, { ...f }, c, 3);
}

function low(k: TowerKit): void {
  const f = base(LOW.a, LOW.b), L = f.len, near = !k.lod, [ax, az] = LOW.a, [bx, bz] = LOW.b, x = LOW.back;
  plane(k, f, -L / 2, Y.garden - 1, LOW.parapet, L, 0, plaster);
  const flat = (x0: number, z0: number, x1: number, x2: number, z1: number, y0: number, y1 = y0): number[] => [x0, y0, z1, x2, y1, z1, x1, y1, z0, x0, y0, z0];
  quads(k, [flat(x, az, ax, bx, bz, LOW.top), flat(x, 61.6, 50, 50.1, 66.3, LOW.top), flat(ax - 0.35, az, ax, bx, bz, LOW.parapet), [ax - 0.35, LOW.top, az, bx - 0.35, LOW.top, bz, bx - 0.35, LOW.parapet, bz, ax - 0.35, LOW.parapet, az]], '#b9a98f');
  plane(k, base(LOW.b, [28, 84.5]), -10.7, Y.garden - 1, LOW.top, 21.4, 0, plaster); plane(k, base([50.1, 66.2], LOW.a), -0.8, Y.garden - 1, LOW.top, 1.6, 0, plaster); plane(k, base([50, 61.6], [50.1, 66.2]), -2.3, Y.garden - 1, LOW.top, 4.6, 0, plaster);
  plane(k, base([28, 84.5], [27.4, 62.8]), -10.85, -k.under, LOW.top, 21.7, 0, plaster); plane(k, base([24.4, 62.8], [43.6, 62.8]), -9.6, -k.under, LOW.top, 19.2, 0, plaster);
  if (k.lod > 1) return;
  for (let i = 0; i < LOW.bays; i++) { const s = (i + 0.5) / LOW.bays * L; fill(k, f, arched(LOW.w, LOW.spring - Y.garden, near ? 5 : 2).map(([a, b]): XZ => [a, b + Y.garden]), -s, 0.05, near ? '#d8cfbd' : stucco); plane(k, f, -s, LOW.y - 1.1, LOW.y - 0.2, 0.9, 0.05, glass); if (near) plane(k, f, -i / LOW.bays * L - 0.3, Y.garden, LOW.ledge - 0.5, 0.5, 0.07, trim); }
  if (near) { plane(k, f, -L / 2, LOW.ledge - 0.5, LOW.ledge, L, 0.08, trim); put(f, k.add(new THREE.BoxGeometry(L, 0.25, 0.5), tiles), -L / 2, LOW.tile, 0.2); }
}

export function wallenstein(k: TowerKit): void {
  for (const s of SOLIDS) k.wall(s.p.flat(), s.top);
  for (const w of WALLS) side(k, w);
  tris(k, ROOF, tiles);
  for (const e of EAVES) eaves(k, e.path, e.closed);
  sala(k); low(k);
  for (const [x, z, y, w, d] of CHIMNEYS) k.box(x, z, w, d, y - 4.5, y, chimney);
  centerKit(k, CENTER);
}
