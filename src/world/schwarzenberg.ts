// Schwarzenberský palác v nízké až vysoké úrovni. Rozměry jsou ve schwarzenbergPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import { centerKit } from './modelCenter';
import type { TowerKit } from './towerModels';
import { frame } from './nationalTheatrePlan';
import { fill, plane, put, type Frame } from './newTownHall';
import { quads } from './nationalTheatre';
import { CENTER, ATTIC, BLOCK, CELLAR, CHIMNEYS, COURT, COVE, DOOR, DORMERS, GABLES, GATE, LINK, LODGE, ROOF, SOLIDS, STABLE, STABLE_ROOF, TERRACE, WALLS, Y, blockBase, blocks, courtFloor, coveMesh, gableHalf, gablePilasters, rowsClear, type Gable, type P3, type Wall, type XZ } from './schwarzenbergPlan';

const light = '#d0c8b7', mean = '#b7ad9c', dark = '#948979', vine = '#938a7c', cove = '#847b6e', stone = '#b39f7f', glass = '#3a2d26', slate = '#5d6166', gablec = '#9e9081', cornice = '#887d70', vase = '#4b443b', ashlar = '#d5ccb9', ochre = '#c8b592', tiles = '#b5573a', wood = '#6b4027', paving = '#a9a294';

/** rámec stěny: počátek v bodě a; místní x = −s */
type Base = Frame & { len: number };
export function base(a: XZ, b: XZ): Base { const f = frame(a, b); return { x: a[0], z: a[1], yaw: f.yaw, len: f.len }; }
const point = (f: Frame, x: number, y: number, z: number): number[] => [f.x + x * Math.cos(f.yaw) + z * Math.sin(f.yaw), y, f.z - x * Math.sin(f.yaw) + z * Math.cos(f.yaw)];
const tris = (k: TowerKit, v: number[], c: string): void => { if (!v.length) return; const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); k.add(g, c); };
const poly = (k: TowerKit, list: P3[][], c: string): void => tris(k, list.flatMap((q) => (q.length === 3 ? [q] : [[q[0], q[1], q[2]], [q[0], q[2], q[3]]])).flat(2), c);
/** tmavé půlky psaníček v rovině stěny */
function sgraffito(k: TowerKit, f: Base, len: number, y0: number, y1: number, clear: number[][], s0 = 0): void {
  const v: number[] = [], h = (y1 - y0) / Math.max(1, Math.round((y1 - y0) / BLOCK.h));
  for (const [a, b, y] of blocks(len, y0, y1, clear)) {
    const x0 = -s0 - b + 0.09, x1 = -s0 - a - 0.09;
    v.push(...point(f, x0, y + 0.07, 0.03), ...point(f, x1, y + 0.07, 0.03), ...point(f, (x0 + x1) * 0.5, y + h * 0.5, 0.03));
  }
  tris(k, v, dark);
}
const arch = (w: number, h: number, n: number): XZ[] => [[-w / 2, 0], [w / 2, 0], ...Array.from({ length: n + 1 }, (_, i): XZ => [w / 2 * Math.cos(Math.PI * i / n), h - w / 2 + w / 2 * Math.sin(Math.PI * i / n)])];

function side(k: TowerKit, w: Wall): void {
  const f = base(w.a, w.b), L = f.len, near = !k.lod, low = w.batter ? Y.batter : -k.under;
  plane(k, f, -L / 2, low, Y.cove, L, 0, near ? light : mean);
  if (near) { sgraffito(k, f, L, blockBase(w), Y.frieze, rowsClear(w)); plane(k, f, -L / 2, Y.frieze, Y.cove, L, 0.02, vine); }
  // fabion s lunetami; z dálky jen šikmá plocha
  const m = coveMesh(L, k.lod ? [] : w.lunettes, w.ends, 6, k.lod ? 1 : 2), world = (q: P3[]): number[] => q.flatMap(([s, y, d]) => point(f, -s, y, d));
  quads(k, m.cove.map(world), cove);
  if (near) { quads(k, m.vault.map(world), vine); for (const [i, r] of m.face.entries()) fill(k, f, [...r].reverse().map(([s, y]): XZ => [-s, y]).reverse(), 0, 0.01, i % 2 ? vine : '#9e9383'); }
  const e = (i: number, d: number): number => (i ? -L - w.ends[1] * d : w.ends[0] * d);
  quads(k, [[...point(f, e(1, COVE.d), Y.top, COVE.d), ...point(f, e(0, COVE.d), Y.top, COVE.d), ...point(f, e(0, COVE.lip), Y.eaves, COVE.lip), ...point(f, e(1, COVE.lip), Y.eaves, COVE.lip)]], slate);
  for (const r of w.rows) for (const s of r.s) {
    const W = r.pair ? 2 * r.w + 0.36 : r.w;
    if (k.lod) { if (k.lod < 2 || r.h > 2) plane(k, f, -s, r.y, r.y + r.h, W, 0.05, glass); continue; }
    plane(k, f, -s, r.y - 0.2, r.y + r.h + 0.2, W + 0.42, 0.05, stone);
    for (const q of r.pair ? [-1, 1] : [0]) plane(k, f, -s + q * (r.w / 2 + 0.18), r.y, r.y + r.h, r.w, 0.08, glass);
    if (r.hood) put(f, k.add(new THREE.BoxGeometry(W + 0.8, 0.2, 0.3), stone), -s, r.y + r.h + 0.38, 0.12);
  }
  for (const a of w.arches ?? []) if (k.lod < 2) { if (near) fill(k, f, arch(a.w + 0.5, a.top + 0.25, 8), -a.s, 0.03, light); fill(k, f, arch(a.w, a.top, near ? 8 : 3), -a.s, 0.06, glass); }
  if (near && w.arches) { const l = w.id === 'court' ? 18.6 : L; plane(k, f, -l / 2, Y.arcade, Y.string - 0.15, l, 0.05, vine); put(f, k.add(new THREE.BoxGeometry(l, 0.15, 0.25), light), -l / 2, Y.string - 0.07, 0.1); }
  if (near && !w.batter && !w.arches) plane(k, f, -L / 2, -0.6, Y.plinth - 0.25, L, 0.05, stone);
  if (w.id === 'front' && k.lod < 2) { if (near) { plane(k, f, -DOOR.s, 0, DOOR.h + 1.2, DOOR.w + 0.7, 0.07, stone); put(f, k.add(new THREE.BoxGeometry(3, 0.2, 0.4), stone), -DOOR.s, 4.75, 0.17); } plane(k, f, -DOOR.s, DOOR.y, DOOR.y + DOOR.h, DOOR.w, 0.1, wood); }
  if (!w.batter) return;
  // šikmá pata s kvádrovým sgrafitem
  const b = 1.35, y0 = -11.5, c = w.id === 'south' ? [1, 1] : [0, 1];
  quads(k, [[...point(f, -L - c[1] * b, y0, b), ...point(f, c[0] * b, y0, b), ...point(f, 0, Y.batter, 0), ...point(f, -L, Y.batter, 0)]], ashlar);
  if (near) { put(f, k.add(new THREE.BoxGeometry(L + 0.3, 0.22, 0.3), slate), -L / 2, Y.batter, 0.1); if (w.id === 'south') for (const [s, y] of CELLAR) { const d = (Y.batter - y) / 10.3 * b; put(f, k.add(new THREE.BoxGeometry(2.7, 1.9, 0.4), stone), -s, y + 0.6, d); for (const q of [-0.55, 0.55]) plane(k, f, -s + q, y, y + 1.25, 0.7, d + 0.23, glass); } }
  else if (w.id === 'south' && k.lod < 2) for (const [s, y] of CELLAR) plane(k, f, -s, y, y + 1.25, 1.8, 0.7, glass);
}

/** stupňovitý štít: deska s obrysem volut, římsy, pilastry a vázy */
function gable(k: TowerKit, g: Gable): void {
  const f = base(g.a, g.b), c = -f.len / 2, near = !k.lod, half = gableHalf(g, near ? 5 : 1), out: XZ[] = [...half, ...[...half].reverse().map(([x, y]): XZ => [-x, y])], t = 0.9;
  const shape = new THREE.Shape(out.map(([x, y]) => new THREE.Vector2(x, y)));
  if (k.lod > 1) { put(f, k.add(new THREE.ShapeGeometry(shape), gablec), c, 0, 0); put({ ...f }, k.add(new THREE.ShapeGeometry(shape).rotateY(Math.PI), gablec), c, 0, -t); return; }
  put(f, k.add(new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false }), gablec), c, 0, -t);
  g.tiers.forEach((q, i) => {
    put(f, k.add(new THREE.BoxGeometry(2 * q.half + 0.7, q.y1 - q.y0, t + 0.7), near ? cornice : gablec), c, (q.y0 + q.y1) / 2, -t / 2);
    if (!near) return;
    const y0 = i ? g.tiers[i - 1].y1 : g.y;
    for (const x of gablePilasters(g, i)) for (const e of [-1, 1]) plane(k, f, c + e * x, y0, q.y0, 0.5, 0.05, light);
    const h = g.vase, x = q.half - 0.3; for (const e of [-1, 1]) for (const [r0, r1, y, l] of [[0.32, 0.2, 0, 0.35], [0.2, 0.36, 0.35, 0.4], [0.3, 0.1, 0.75, 0.25]] as const) put(f, k.add(new THREE.CylinderGeometry(r1 * h * 0.75, r0 * h * 0.75, l * h, 5, 1, true), vase), c + e * x, q.y1 + (y + l / 2) * h, -t / 2);
  });
  if (!near) return;
  if (g.box) put(f, k.add(new THREE.BoxGeometry(2.4, 0.35, t + 0.5), cornice), c, g.top - 0.15, -t / 2);
  for (const x of g.windows) { plane(k, f, c + x, g.y + 0.85, g.y + 2, 1.15, 0.06, stone); plane(k, f, c + x, g.y + 1.05, g.y + 1.8, 0.75, 0.09, glass); }
}

/** plechový vikýř s oválným okénkem */
function dormer(k: TowerKit, [x, z, y, yaw]: (typeof DORMERS)[number]): void {
  const f: Frame = { x, z, yaw }; if (k.lod > 1) return;
  put(f, k.add(new THREE.BoxGeometry(1.25, 1.7, 2.6), slate), 0, y + 0.2, -1.3);
  put(f, k.add(new THREE.CylinderGeometry(0, 1.25, 0.75, 4).rotateY(Math.PI / 4), '#4e5358'), 0, y + 1.42, -0.6);
  if (!k.lod) put(f, k.add(new THREE.CircleGeometry(0.4, 8), glass), 0, y + 0.35, 0.03);
}

/** nižší západní křídlo do náměstí a trakt mezi nádvořím a terasou */
function stable(k: TowerKit): void {
  const s = STABLE, near = !k.lod, wall = near ? light : mean, [e0, e1] = s.eaves, r0 = s.ridge[0], N = base([s.x0, s.z0], [s.x1, s.z0]);
  plane(k, N, -5.5, -k.under, 10.4, 11, 0, wall);
  poly(k, STABLE_ROOF, slate);
  poly(k, [[[s.x1, e0, s.step], [s.rx, r0, s.step], [s.x0, e0, s.step]], [[s.x0, e1 - 0.2, s.step], [s.x1, e1 - 0.2, s.step], [s.x1, e0 + 0.33, s.step], [s.x0, e0, s.step]]], gablec);
  fill(k, base([s.x0, LINK.z1], [s.x0, -1]), [[-6.8, -k.under], [0, -k.under], [0, LINK.eaves + 0.2], [-LINK.z1 + LINK.rz, LINK.ridge], [-5.6, LINK.eaves]], 0, 0.02, wall);
  const E = base([s.x1, s.z0], [s.x1, LINK.z0]), W = base([s.x0, s.z1], [s.x0, s.z0]);
  for (const [z0, z1, e] of [[s.z0, s.step, e0], [s.step, LINK.z0, e1]] as const) plane(k, base([s.x1, z0], [s.x1, z1]), -(z1 - z0) / 2, -k.under, e + 0.33, z1 - z0, 0, wall);
  plane(k, W, -15.3, -k.under, 9.4, 30.6, 0, wall); plane(k, W, -26.9, 9.4, e0, 7.4, 0, wall);
  // trakt s kašnou
  const l = LINK, C = base([s.x1, l.z0], [l.x1, l.z0]), T = base([l.x1, l.z1], [s.x0, l.z1]);
  plane(k, C, -4.5, -k.under, l.eaves + 0.22, 9, 0, wall); plane(k, T, -T.len / 2, -k.under, l.eaves + 0.22, T.len, 0, wall);
  poly(k, [[[l.x1, l.eaves, l.z0 - 0.3], [s.x1, l.eaves, l.z0 - 0.3], [s.rx, l.ridge, l.rz], [l.x1, l.ridge, l.rz]], [[s.x0, l.eaves, l.z1 + 0.3], [l.x1, l.eaves, l.z1 + 0.3], [l.x1, l.ridge, l.rz], [s.x0, l.ridge, l.rz]]], slate);
  if (k.lod > 1) return;
  const win = (f: Base, at: number, y: number, h: number, w: number): void => { if (near) plane(k, f, -at, y - 0.2, y + h + 0.2, w + 0.4, 0.05, stone); plane(k, f, -at, y, y + h, w, 0.08, glass); };
  const front: [number, number, number, number][] = [[2.6, 6.9, 2.1, 1.15], [5.5, 6.9, 2.1, 1.1], [8.6, 6.9, 2.1, 1.1], [2.6, 1.9, 1.6, 1.4]];
  for (const q of front) win(N, ...q); plane(k, N, -7.2, 0.9, 3.3, 1.4, 0.08, wood);
  const yard = [3, 6.5, 10, 13.5, 17, 20.5, 24]; for (const a of yard) win(E, a, 7, 1.5, 0.95);
  for (const a of [5, 12, 18.5]) win(E, a, 2.6, 1.2, 1); for (const a of [2, 5.5, 9, 12.5, 16]) win(T, a, 7, 1.3, 1.1);
  if (!near) return;
  const clear = (list: [number, number, number, number][]): number[][] => list.map(([a, y, h, w]) => [a - w / 2 - 0.3, a + w / 2 + 0.3, y - 0.3, y + h + 0.3]);
  sgraffito(k, N, 11, 1.3, 9.4, [...clear(front), [6.3, 8.1, 0, 3.6]]); sgraffito(k, E, 28.1, 1.3, 5.2, [...clear([[5, 2.6, 1.2, 1], [12, 2.6, 1.2, 1], [18.5, 2.6, 1.2, 1]]), [22.5, 26.5, 0, 4.2]]);
  sgraffito(k, E, 28.1, 6, 9.2, clear(yard.map((a) => [a, 7, 1.5, 0.95]))); sgraffito(k, C, 9, 6, 9.2, []); plane(k, C, -4.5, Y.arcade, Y.string - 0.1, 9, 0.05, vine);
  plane(k, N, -5.5, 9.45, 10.3, 11, 0.04, vine); put(N, k.add(new THREE.BoxGeometry(11.5, 0.3, 0.5), cornice), -5.5, 10.4, 0.15);
  for (const a of [23.6, 25.4]) plane(k, E, -a, 0.5, 2.9, 1.1, 0.06, wood);
  // kašna v edikule mezi dvěma slepými oblouky
  for (const a of [1.6, 7.4]) fill(k, C, arch(2.4, 4.4, 8), -a, 0.05, ashlar); plane(k, C, -4.5, 0, 4.2, 2.9, 0.12, stone); fill(k, C, [[-1.7, 4.2], [1.7, 4.2], [0, 5.1]], -4.5, 0.14, stone); put(C, k.add(new THREE.BoxGeometry(2.2, 0.75, 0.9), stone), -4.5, 0.95, 0.45); plane(k, C, -7.4, 0.5, 2.6, 1, 0.09, wood);
}

/** vstupní zeď: psaníčka, pole s ornamentem, lunety a vázy na koruně, kovaná brána v kamenném oblouku */
function entry(k: TowerKit): void {
  const g = GATE, f = base(g.a, g.b), L = f.len, near = !k.lod, B: Frame = { ...f, yaw: f.yaw + Math.PI };
  const s = new THREE.Shape([[-L, -k.under], [-g.s - g.w / 2, -k.under], ...arch(g.w, g.h, near ? 8 : 3).slice(2).reverse().map(([x, y]) => [x - g.s, y]), [-g.s + g.w / 2, -k.under], [0, -k.under], [0, g.top], [-L, g.top]].map(([x, y]) => new THREE.Vector2(x, y)));
  put(f, k.add(new THREE.ExtrudeGeometry(s, { depth: g.t, bevelEnabled: false }), near ? light : mean), 0, 0, -g.t);
  if (k.lod > 1) return;
  if (near) {
    sgraffito(k, f, L, 1.2, g.band - 0.05, [[g.s - g.half, g.s + g.half, 0, 9], [14.1, 15.3, 1.4, 2.9], [21, 22.2, 1.5, 3]]); plane(k, f, -L / 2, -0.4, 0.95, L, 0.04, stone);
    for (const e of [-1, 1]) plane(k, f, -g.s + e * (g.w / 2 + 0.45), 0, g.band + 0.35, 0.9, 0.12, stone); plane(k, f, -g.s, g.h + 0.05, g.band + 0.35, g.w, 0.12, stone);
    for (const a of [14.7, 21.6]) { plane(k, f, -a, 1.6, 2.9, 1.1, 0.05, stone); plane(k, f, -a, 1.8, 2.7, 0.75, 0.08, glass); }
    put(f, k.add(new THREE.BoxGeometry(L, 0.18, 0.2), stone), -L / 2, g.band, 0.05);
    for (let i = 0; i <= 6; i++) put(f, k.add(new THREE.BoxGeometry(0.06, 4.1, 0.06), '#26231f'), -g.s - g.w / 2 + i * g.w / 6, 2.2, -0.4);
  }
  put(f, k.add(new THREE.BoxGeometry(L, 0.3, g.t + 0.5), near ? cornice : gablec), -L / 2, g.top, -g.t / 2);
  g.bounds.forEach((a, i) => {
    const big = i === 5 || i === 6, next = g.bounds[i + 1];
    if (near) { plane(k, f, -Math.min(L - 0.25, Math.max(0.25, a)), g.band + 0.1, g.top - 0.15, 0.4, 0.1, light); const h = big ? 1.5 : 0.85; for (const [r0, r1, y, l] of [[0.24, 0.12, 0, 0.35], [0.12, 0.32, 0.35, 0.35], [0.26, 0.05, 0.7, 0.3]] as const) put(f, k.add(new THREE.CylinderGeometry(r1 * h, r0 * h, l * h, 5, 1, true), vase), -Math.min(L - 0.4, Math.max(0.4, a)), g.top + 0.15 + (y + l / 2) * h, -g.t / 2); }
    if (next === undefined) return;
    const c = -(a + next) / 2, w = next - a, h = g.crest - g.top + (i === 5 ? 0.7 : 0), o: XZ[] = [[-w * 0.4, g.top + 0.1], [w * 0.4, g.top + 0.1], [w * 0.2, g.top + h * 0.75], [0, g.top + h], [-w * 0.2, g.top + h * 0.75]];
    if (near) { plane(k, f, c, g.band + 0.2, g.top - 0.25, w - 0.6, 0.04, vine); plane(k, B, -c, g.band + 0.2, g.top - 0.25, w - 0.6, g.t + 0.02, vine); }
    fill(k, f, o, c, -0.2, gablec); fill(k, B, o.map(([x, y]): XZ => [-x, y]).reverse(), -c, g.t - 0.2, gablec);
  });
  if (near) sgraffito(k, { ...B, ...((p) => ({ x: p[0], z: p[2] }))(point(f, -L, 0, -g.t)), len: L }, L, 1.2, g.band, [[L - g.s - g.half, L - g.s + g.half, 0, 9]]);
}

/** terasa se slepými arkádami nad svahem a vstupní budova s okrovou zdí */
function outworks(k: TowerKit): void {
  const t = TERRACE, near = !k.lod, f = base([t.x1, t.z1], [t.x0, t.z1]), L = f.len, low = -k.under - 7.5, w = base([t.x0, t.z1], [t.x0, t.z0]);
  plane(k, f, -L / 2, low, t.parapet, L, 0, ochre); plane(k, w, -w.len / 2, low, t.parapet, w.len, 0, ochre);
  quads(k, [[t.x0, t.y, t.z1 - 0.5, t.x1, t.y, t.z1 - 0.5, t.x1, t.y, t.z0, t.x0, t.y, t.z0], [t.x0, t.parapet, t.z1, t.x1, t.parapet, t.z1, t.x1, t.parapet, t.z1 - 0.5, t.x0, t.parapet, t.z1 - 0.5], [t.x1, t.y, t.z1 - 0.5, t.x0, t.y, t.z1 - 0.5, t.x0, t.parapet, t.z1 - 0.5, t.x1, t.parapet, t.z1 - 0.5]], paving);
  if (k.lod < 2) for (let i = 0; i < t.bays; i++) fill(k, f, arch(2.1, 5.6, near ? 6 : 3).map(([x, y]): XZ => [x, y - 6]), -(i + 0.5) / t.bays * L, 0.04, '#b4a280');
  if (near) put(f, k.add(new THREE.BoxGeometry(L, 0.25, 0.4), ochre), -L / 2, 0.7, 0.1);
  const { p, top, wall, bays } = LODGE, n = base(p[0], p[1]), N = n.len;
  p.forEach((a, i) => { const e = base(a, p[(i + 1) % p.length]); if (i !== 4) plane(k, e, -e.len / 2, -k.under - 4, i ? top : wall, e.len, 0, ochre); });
  { const g = new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, top, 0); k.add(g, paving); }
  const P = (s: number, y: number, z: number): number[] => point(n, -s, y, z);
  quads(k, [[...P(N, wall, 0.25), ...P(0, wall, 0.25), ...P(0, wall + 0.35, -0.25), ...P(N, wall + 0.35, -0.25)], [...P(0, wall, -0.75), ...P(N, wall, -0.75), ...P(N, wall + 0.35, -0.25), ...P(0, wall + 0.35, -0.25)], [...P(0, top, -0.6), ...P(N, top, -0.6), ...P(N, wall, -0.6), ...P(0, wall, -0.6)]], tiles);
  if (near) { for (let i = 0; i <= bays; i++) plane(k, n, -Math.min(N - 0.4, Math.max(0.4, i / bays * N)), 0.2, wall - 0.4, 0.65, 0.08, '#baa988'); plane(k, n, -N / 2, wall - 0.4, wall, N, 0.12, '#baa988'); }
}

/** dlažba nádvoří je pochozí a zakrývá propad terénu při jižním křídle */
const inside = (x: number, z: number): boolean => x > -22.2 && x < 2.1 && z > -27.3 && z < 1.1;

export function schwarzenberg(k: TowerKit): void {
  for (const s of SOLIDS) k.wall(s.p.flat(), s.top);
  k.floorAt = (x, z) => (inside(x, z) ? courtFloor(x) : undefined);
  for (const w of WALLS) side(k, w);
  poly(k, ROOF, slate);
  { // atika nad východním nádvořím
    const a = base(ATTIC.a, ATTIC.b), L = a.len; put(a, k.add(new THREE.BoxGeometry(L, ATTIC.y1 - ATTIC.y0, 0.8), gablec), -L / 2, (ATTIC.y0 + ATTIC.y1) / 2, -0.4);
    if (!k.lod) { put(a, k.add(new THREE.BoxGeometry(L, 0.3, 1.2), cornice), -L / 2, ATTIC.y1, -0.4); for (let i = 0; i < ATTIC.merlons; i++) put(a, k.add(new THREE.BoxGeometry(1.1, 0.5, 0.9), gablec), -(i + 0.5) / ATTIC.merlons * L, ATTIC.y1 + 0.35, -0.4); }
  }
  for (const g of GABLES) gable(k, g);
  for (const d of DORMERS) dormer(k, d);
  if (k.lod < 2) for (const [x, z, y, w, d] of CHIMNEYS) { k.box(x, z, w, d, y - 4.5, y, gablec); if (!k.lod) k.box(x, z, w + 0.4, d + 0.4, y - 0.35, y, cornice); }
  stable(k); entry(k); outworks(k);
  if (k.lod < 2) { const g = new THREE.ShapeGeometry(new THREE.Shape(COURT.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) p.setY(i, courtFloor(p.getX(i))); k.add(g, paving); }
  centerKit(k, CENTER);
}
