// Novoměstská radnice v nízké až vysoké úrovni. Rozměry jsou v newTownHallPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { quads, skirt } from './nationalTheatre';
import {
  ATTIC, BELFRY, DOOR, FACES, GABLES, GALLERY, KINK, LANTERN_R, LOWER, LOWER_Y, PORTAL, RIDGE, TOWER, TOWER_WINDOWS, TURRETS, TURRET_R, UPPER, WEST, WING, Y, YARD,
  pointed, steps, wingPoint, type XZ,
} from './newTownHallPlan';

const stone = '#a08660', base = '#84715a', golden = '#ab8b5c', band = '#6d5e4b', plaster = '#ddd3c1', trim = '#b39c7c', tiles = '#a2523a', slate = '#4a4f54';
const wood = '#453b34', dark = '#2c2723', glass = '#3a3f45', grille = '#c9c8c2', gold = '#d9ae45', red = '#a9705c', cap = '#3d3a37';
export interface Frame { x: number; z: number; yaw: number }

const box = (x: number, z: number, hx: number, hz: number): XZ[] => [[x - hx, z - hz], [x + hx, z - hz], [x + hx, z + hz], [x - hx, z + hz]];
/** hrubší úrovně se kreslí stovky metrů daleko, kde hloubka nerozliší ani 20 cm: díly před stěnou tam odstoupí dál (pod půl pixelu) */
const clear = (k: TowerKit, out: number): number => (k.lod && out >= 0.02 ? out + 0.2 : out);
/** díl v rovině stěny: x doprava, y nahoru, z ven */
export const put = (f: Frame, m: THREE.Mesh, u = 0, y = 0, out = 0): void => {
  m.rotation.y = f.yaw; m.position.set(f.x + u * Math.cos(f.yaw) + out * Math.sin(f.yaw), y, f.z - u * Math.sin(f.yaw) + out * Math.cos(f.yaw));
};
export const plane = (k: TowerKit, f: Frame, u: number, y0: number, y1: number, w: number, out: number, c: string): void => put(f, k.add(new THREE.PlaneGeometry(w, y1 - y0), c), u, (y0 + y1) / 2, clear(k, out));
export const fill = (k: TowerKit, f: Frame, path: XZ[], u: number, out: number, c: string): void => put(f, k.add(new THREE.ShapeGeometry(new THREE.Shape(path.map(([x, y]) => new THREE.Vector2(x, y)))), c), u, 0, clear(k, out));
/** jehlany a báně: prstence [poloměr, výška] */
function rings(k: TowerKit, x: number, z: number, list: [number, number][], n: number, c: string, metal = 0): void {
  for (let i = 0; i + 1 < list.length; i++) k.add(new THREE.CylinderGeometry(list[i + 1][0], list[i][0], list[i + 1][1] - list[i][1], n, 1, true).rotateY(Math.PI / n).translate(x, (list[i][1] + list[i + 1][1]) / 2, z), c, metal);
}
const tris = (k: TowerKit, list: number[][], c: string): void => { const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); g.computeVertexNormals(); k.add(g, c); };

function tower(k: TowerKit): void {
  const { x, z } = TOWER, levels = [Y.plinth, ...Y.bands, Y.walk];
  k.box(0, 0, 2 * x + 0.5, 2 * z + 0.5, -k.under, Y.plinth, base);
  for (let i = 0; i + 1 < levels.length; i++) { const p = box(0, 0, x, z); skirt(k, p, levels[i], p, levels[i + 1], i < 2 ? base : i < 3 ? stone : golden); }
  if (k.lod < 2) for (const y of Y.bands) { const a = box(0, 0, x + 0.02, z + 0.02), b = box(0, 0, x + 0.24, z + 0.24); skirt(k, a, y - 0.14, b, y + 0.02, band); skirt(k, b, y + 0.02, a, y + 0.2, band); }
  for (const f of FACES) {
    const bell = [[-BELFRY.w / 2, BELFRY.y], [BELFRY.w / 2, BELFRY.y], ...pointed(BELFRY.w, BELFRY.spring, BELFRY.apex, k.lod ? 1 : 3)] as XZ[];
    if (!k.lod) fill(k, f, bell.map(([a, b]): XZ => [a * 1.42, b > BELFRY.spring ? b + 0.35 : b - (b === BELFRY.y ? 0.35 : 0)]), 0, 0.03, stone);
    fill(k, f, bell, 0, 0.06, dark);
    if (k.lod > 1) continue;
    for (const w of TOWER_WINDOWS[f.side]) {
      if (!k.lod) { plane(k, f, w.u, w.y - 0.2, w.y + w.h + 0.2, w.w + 0.5, 0.03, trim); if (w.hood) put(f, k.add(new THREE.BoxGeometry(w.w + 0.8, 0.22, 0.3), band), w.u, w.y + w.h + 0.35, 0.15); }
      plane(k, f, w.u, w.y, w.y + w.h, w.w, 0.07, w.grille ? '#8b8d8c' : glass);
      if (w.grille && !k.lod) for (const e of [-0.5, 0, 0.5]) plane(k, f, w.u + e * w.w * 0.8, w.y, w.y + w.h, 0.1, 0.12, grille);
    }
    if (f.side === 'S' && !k.lod) { plane(k, f, 0, 13.3, 17.1, 1.7, 0.1, '#8a7252'); plane(k, f, 0, 7.3, 9, 1.15, 0.08, trim); }
    if (f.side === 'E') { const p = [[-PORTAL.w / 2, 0], [PORTAL.w / 2, 0], ...pointed(PORTAL.w, PORTAL.hs, PORTAL.apex, k.lod ? 1 : 3)] as XZ[]; if (!k.lod) fill(k, f, p.map(([a, b]): XZ => [a * 1.25, b ? b + 0.3 : -k.under]), PORTAL.u, 0.27, trim); fill(k, f, p, PORTAL.u, 0.3, dark); }
  }
}

/** dřevěný ochoz, nárožní věžičky a střecha */
function crown(k: TowerKit): void {
  const { x, z } = GALLERY, near = !k.lod, outer = box(0, 0, x, z), wall = box(0, 0, TOWER.x, TOWER.z), eaves = box(0, 0, x + 0.3, z + 0.3);
  skirt(k, wall, Y.walk - 0.45, outer, Y.walk, band);
  skirt(k, outer, Y.walk, outer, near ? Y.rail : Y.arch, near ? wood : dark);
  if (near) {
    const inner = box(0, 0, 5, 4.9); skirt(k, inner, Y.walk, inner, Y.eaves, dark);
    quads(k, [[-x, Y.rail, z, x, Y.rail, z, x, Y.rail, -z, -x, Y.rail, -z]], dark);
    for (const f of FACES) {
      const w = f.side === 'S' || f.side === 'N' ? 2 * x : 2 * z, o = { x: f.x ? Math.sign(f.x) * x : 0, z: f.z ? Math.sign(f.z) * z : 0, yaw: f.yaw }, cw = w / GALLERY.arches, s = new THREE.Shape([[-w / 2, Y.rail], [w / 2, Y.rail], [w / 2, Y.arch], [-w / 2, Y.arch]].map(([a, b]) => new THREE.Vector2(a, b)));
      for (let i = 0; i < GALLERY.arches; i++) { const c = (i + 0.5) * cw - w / 2, r = cw * 0.38; s.holes.push(new THREE.Path([[c - r, Y.rail + 0.02], [c + r, Y.rail + 0.02], [c + r, 40.3], [c + r * 0.7, 40.75], [c, 40.95], [c - r * 0.7, 40.75], [c - r, 40.3]].map(([a, b]) => new THREE.Vector2(a, b)))); }
      put(o, k.add(new THREE.ShapeGeometry(s), wood));
      plane(k, o, 0, 38.45, 38.9, w - 1, 0.03, dark);
    }
  } else for (const f of FACES) { const s = f.side === 'S' || f.side === 'N', o = { x: f.x ? Math.sign(f.x) * x : 0, z: f.z ? Math.sign(f.z) * z : 0, yaw: f.yaw }; plane(k, o, 0, Y.walk, Y.rail, s ? 2 * x : 2 * z, 0.03, wood); }
  skirt(k, outer, Y.arch, eaves, Y.eaves, wood);
  // nízký náběh střechy a strmý jehlan s hřebenem
  const E = eaves, q = (p: XZ, y: number): number[] => [p[0], y, p[1]], [a, b] = [[-RIDGE.x, RIDGE.z], [RIDGE.x, RIDGE.z]] as XZ[], K = KINK;
  quads(k, [
    [...q(E[3], Y.eaves), ...q(E[2], Y.eaves), ...q(K[2], Y.kink), ...q(K[3], Y.kink)], [...q(E[2], Y.eaves), ...q(E[1], Y.eaves), ...q(K[0], Y.kink), ...q(K[1], Y.kink)],
    [...q(E[1], Y.eaves), ...q(E[0], Y.eaves), ...q(K[6], Y.kink), ...q(K[7], Y.kink)], [...q(E[0], Y.eaves), ...q(E[3], Y.eaves), ...q(K[4], Y.kink), ...q(K[5], Y.kink)],
    [...q(K[3], Y.kink), ...q(K[2], Y.kink), ...q(b, Y.ridge), ...q(a, Y.ridge)], [...q(K[7], Y.kink), ...q(K[6], Y.kink), ...q(a, Y.ridge), ...q(b, Y.ridge)],
  ], slate);
  tris(k, [
    [...q(E[2], Y.eaves), ...q(K[1], Y.kink), ...q(K[2], Y.kink)], [...q(E[1], Y.eaves), ...q(K[7], Y.kink), ...q(K[0], Y.kink)], [...q(E[0], Y.eaves), ...q(K[5], Y.kink), ...q(K[6], Y.kink)], [...q(E[3], Y.eaves), ...q(K[3], Y.kink), ...q(K[4], Y.kink)],
    [...q(K[2], Y.kink), ...q(K[1], Y.kink), ...q(b, Y.ridge)], [...q(K[1], Y.kink), ...q(K[0], Y.kink), ...q(b, Y.ridge)], [...q(K[0], Y.kink), ...q(K[7], Y.kink), ...q(b, Y.ridge)],
    [...q(K[4], Y.kink), ...q(K[3], Y.kink), ...q(a, Y.ridge)], [...q(K[5], Y.kink), ...q(K[4], Y.kink), ...q(a, Y.ridge)], [...q(K[6], Y.kink), ...q(K[5], Y.kink), ...q(a, Y.ridge)],
  ], slate);
  const n = near ? 8 : k.lod === 1 ? 6 : 4, r = LANTERN_R, c = RIDGE.z;
  rings(k, 0, c, [[r * 1.02, 50.6], [r, Y.lantern]], n, slate);
  rings(k, 0, c, near ? [[r * 0.82, Y.lantern], [r * 0.82, 56.6]] : [[r * 0.9, Y.lantern], [r * 0.9, 56.6]], n, dark);
  if (near) for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4 + Math.PI / 8; k.box(Math.sin(t) * r * 0.95, c + Math.cos(t) * r * 0.95, 0.26, 0.26, Y.lantern, 56.6, wood); }
  rings(k, 0, c, [[r, 56.4], [r * 1.32, Y.lanternTop]], n, wood);
  rings(k, 0, c, near ? [[r * 1.3, Y.lanternTop], [r * 0.95, 57.9], [r * 1.18, 58.9], [r * 0.85, 59.9], [0.22, Y.onion], [0.2, Y.neck], [0.62, 61.5], [0.2, 62.9], [0.1, Y.ball]] : [[r * 1.3, Y.lanternTop], [r * 1.1, 59.1], [0.2, Y.onion], [0.08, Y.ball]], n, wood);
  k.prism(0, c, 0.5, near ? 6 : 4, Y.ball - 0.45, Y.ball + 0.45, gold, 0.3, 0.6);
  rings(k, 0, c, [[0.3, Y.ball + 0.4], [0.02, Y.top]], 3, gold, 0.6);
  for (const e of [-1, 1]) { rings(k, e * RIDGE.x, c, [[0.12, Y.ridge], [0.06, Y.crest]], 3, wood); if (k.lod < 2) k.prism(e * RIDGE.x, c, 0.36, near ? 6 : 4, Y.crest - 0.3, Y.crest + 0.35, gold, 0.22, 0.6); }
  for (const [tx, tz] of TURRETS) {
    const R = TURRET_R, m = near ? 8 : 4;
    if (k.lod < 2) rings(k, tx, tz, [[0.15, Y.console], [R, Y.walk + 0.1]], m, band);
    rings(k, tx, tz, [[R, Y.walk + 0.1], [R, Y.turretTop - 0.5]], m, wood);
    if (near) rings(k, tx, tz, [[R * 1.02, 39.7], [R * 1.02, 40.9]], 8, dark), rings(k, tx, tz, [[R, Y.turretTop - 0.6], [R * 1.25, Y.turretTop]], 8, wood);
    rings(k, tx, tz, near ? [[R * 1.25, Y.turretTop], [R * 0.72, 42.5], [R * 0.95, 43.3], [0.14, Y.turretOnion], [0.34, 45.1], [0.06, Y.turretBall]] : [[R * 1.1, Y.turretTop - 0.5], [R * 0.85, 43.3], [0.1, Y.turretOnion], [0.05, Y.turretBall]], near ? 6 : 4, wood);
    if (k.lod < 2) k.prism(tx, tz, 0.32, 4, Y.turretBall - 0.3, Y.turretBall + 0.3, gold, 0.2, 0.6);
    if (near) rings(k, tx, tz, [[0.12, Y.turretBall], [0.03, Y.turretVane]], 3, gold, 0.6);
  }
}

function wing(k: TowerKit): void {
  const near = !k.lod, F: Frame = { x: WING.x, z: WING.z, yaw: WING.yaw }, P = (x: number, y: number, z: number): number[] => { const [a, b] = wingPoint(x, z); return [a, y, b]; };
  const [fl, fr, br, bl] = WING.plan, mz = WING.ridgeZ, yz = WING.yardZ;
  const at = (z: number): [number, number] => { const t = z / br[1]; return [fr[0] + t * (br[0] - fr[0]), fl[0] + t * (bl[0] - fl[0])]; }, [re, rw] = at(mz), [yr, yl] = at(yz);
  // stěny: jižní do okapu štítů, východní nad severním křídlem, západní pod štítem, dvorní
  quads(k, [
    [...P(fl[0], -k.under, 0), ...P(fr[0], -k.under, 0), ...P(fr[0], GABLES.valley, 0), ...P(fl[0], GABLES.valley, 0)],
    [...P(br[0], -k.under, br[1]), ...P(bl[0], -k.under, bl[1]), ...P(bl[0], WING.yardEaves, bl[1]), ...P(br[0], WING.yardEaves, br[1])],
    [...P(yr, WING.yardEaves, yz), ...P(yl, WING.yardEaves, yz), ...P(yl, WING.back, yz), ...P(yr, WING.back, yz)],
    [...P(fr[0], -k.under, 0), ...P(br[0], -k.under, br[1]), ...P(br[0], WING.yardEaves, br[1]), ...P(fr[0], WING.eaves, 0)],
    [...P(bl[0], -k.under, bl[1]), ...P(fl[0], -k.under, 0), ...P(fl[0], WING.eaves, 0), ...P(bl[0], WING.yardEaves, bl[1])],
  ], plaster);
  // hřeben, střešní roviny a hladký východní štít
  quads(k, [[...P(fl[0], WING.eaves, 0), ...P(fr[0], WING.eaves, 0), ...P(re, WING.ridge, mz), ...P(rw, WING.ridge, mz)], [...P(yr, WING.back, yz), ...P(yl, WING.back, yz), ...P(rw, WING.ridge, mz), ...P(re, WING.ridge, mz)],
    [...P(br[0], WING.yardEaves, br[1] - 0.3), ...P(bl[0], WING.yardEaves, bl[1] - 0.3), ...P(yl, WING.yardRoof, yz), ...P(yr, WING.yardRoof, yz)]], tiles);
  tris(k, [[...P(fr[0], WING.eaves, 0), ...P(yr, WING.back, yz), ...P(re, WING.ridge, mz)], [...P(fr[0], WING.eaves, 0), ...P(br[0], WING.yardEaves, br[1]), ...P(yr, WING.back, yz)], [...P(fl[0], WING.eaves, 0), ...P(yl, WING.back, yz), ...P(bl[0], WING.yardEaves, bl[1])]], plaster);
  // západní stupňovitý štít přes celou hloubku
  const dx = fl[0] - bl[0], rear = Math.hypot(dx, bl[1]) * yz / bl[1], mid = Math.hypot(dx, bl[1]) * mz / bl[1], [gx, gz] = wingPoint(rw, mz), G: Frame = { x: gx, z: gz, yaw: WING.yaw + Math.atan2(bl[1], dx) };
  const west = (n: number): XZ[] => { const r = steps(mid, WING.eaves, WEST.top, n, 0.5).filter(([x]) => x > 0), l = steps(rear - mid, WING.back, WEST.top, n, 0.5).filter(([x]) => x < 0); return [...r, ...l]; };
  const outline = near ? west(WEST.steps) : west(k.lod === 1 ? 5 : 2);
  slab(k, G, outline, 0.5, plaster);
  if (k.lod < 2) put(G, k.box(0, 0, 0.7, 0.7, 0, 1, cap), 0, WEST.top, -0.15);
  // tři štíty průčelí se sedlovými stříškami
  for (const u of GABLES.at) {
    const depthAt = (y: number): number => mz * Math.min(1, (y - WING.eaves) / (WING.ridge - WING.eaves)), zr = depthAt(GABLES.roof), zv = depthAt(GABLES.valley), h = GABLES.half;
    slab(k, F, steps(h, GABLES.valley, GABLES.top, near ? GABLES.steps : k.lod === 1 ? 4 : 1, 0.38), near ? 0.4 : 0, plaster, u);
    tris(k, [[...P(u - h, GABLES.valley, 0), ...P(u, GABLES.roof, 0), ...P(u - h, GABLES.valley, zv)], [...P(u, GABLES.roof, 0), ...P(u, GABLES.roof, zr), ...P(u - h, GABLES.valley, zv)],
      [...P(u + h, GABLES.valley, 0), ...P(u + h, GABLES.valley, zv), ...P(u, GABLES.roof, 0)], [...P(u, GABLES.roof, 0), ...P(u + h, GABLES.valley, zv), ...P(u, GABLES.roof, zr)]], tiles);
    if (k.lod < 2) put(F, k.box(0, 0, 0.6, 0.6, 0, GABLES.finial - GABLES.top, cap), u, GABLES.top, -0.15);
    for (const a of ATTIC.u) if (k.lod < 2) plane(k, F, u + a, ATTIC.y, ATTIC.y + ATTIC.h, ATTIC.w, 0.03, glass);
    if (!near) continue;
    // slepá kružba štítu: svislé pruty a vodorovné pásy
    for (const a of [-1.83, 0, 1.83]) plane(k, F, u + a, 14.3, a ? 20.6 : 24.6, 0.14, 0.05, trim);
    for (const [y, w] of [[14.2, 7.2], [17, 6.6], [19.6, 4.6], [22.2, 2.6]]) plane(k, F, u, y - 0.08, y + 0.08, w, 0.04, trim);
  }
  // krytá římsa mezi patrem a štíty
  const L = (z: number, y: number): number[][] => [P(fl[0], y, z), P(fr[0], y, z)];
  { const [a, b] = L(0.45, WING.ledge - 0.1), [c, d] = L(0, WING.ledge + 0.35); quads(k, [[...a, ...b, ...d, ...c]], tiles); if (near) { const [e, f] = L(0.02, WING.ledge - 0.45); quads(k, [[...e, ...f, ...b, ...a]], trim); } }
  if (k.lod > 1) return;
  for (const u of UPPER.u) {
    if (near) { plane(k, F, u, UPPER.y - 0.25, UPPER.y + UPPER.h + 0.5, UPPER.w + 1, 0.04, trim); put(F, k.add(new THREE.BoxGeometry(UPPER.w + 1.5, 0.3, 0.4), trim), u, 10.1, 0.2); put(F, k.add(new THREE.BoxGeometry(UPPER.w + 1.4, 0.22, 0.35), trim), u, UPPER.y - 0.3, 0.17); }
    plane(k, F, u, UPPER.y, UPPER.y + UPPER.h, UPPER.w, 0.08, glass);
    if (near) { for (const e of [-1, 1]) plane(k, F, u + e * UPPER.w / 6, UPPER.y, UPPER.y + UPPER.h, 0.16, 0.11, trim); plane(k, F, u, UPPER.y + 2.15, UPPER.y + 2.31, UPPER.w, 0.11, trim); }
  }
  for (const w of LOWER) { if (near) plane(k, F, w.u, LOWER_Y.y - 0.2, LOWER_Y.y + LOWER_Y.h + 0.2, w.w + 0.45, 0.04, trim); plane(k, F, w.u, LOWER_Y.y, LOWER_Y.y + LOWER_Y.h, w.w, 0.08, glass); }
  // portál se sloupy a kladím
  if (near) {
    for (const e of [-1, 1]) { put(F, k.add(new THREE.BoxGeometry(0.75, 1.5 + 0.3, 0.75), trim), DOOR.u + e * DOOR.columns, 0.6, 0.35); put(F, k.add(new THREE.CylinderGeometry(0.22, 0.26, DOOR.order - 1.5, 6, 1, true), trim), DOOR.u + e * DOOR.columns, (DOOR.order + 1.5) / 2, 0.4); }
    put(F, k.add(new THREE.BoxGeometry(DOOR.columns * 2 + 0.9, DOOR.top - DOOR.order, 0.75), trim), DOOR.u, (DOOR.order + DOOR.top) / 2, 0.36);
    plane(k, F, DOOR.u, -0.3, DOOR.order, DOOR.columns * 2, 0.05, trim);
  }
  const arch = (w: number, hs: number, n: number): XZ[] => [[-w / 2, -0.3], [w / 2, -0.3], ...Array.from({ length: n + 1 }, (_, i): XZ => [w / 2 * Math.cos(Math.PI * i / n), hs + w / 2 * Math.sin(Math.PI * i / n)])];
  fill(k, F, arch(DOOR.w, DOOR.hs, near ? 6 : 2), DOOR.u, 0.1, '#6b3d46');
  // nádvoří
  const [bx, bz] = wingPoint(0, (br[1] + bl[1]) / 2 - 0.03), B: Frame = { x: bx, z: bz, yaw: WING.yaw + Math.PI };
  for (const u of YARD.windows) { if (near) plane(k, B, -u, YARD.y - 0.25, YARD.y + YARD.h + 0.25, YARD.w + 0.5, 0.05, red); plane(k, B, -u, YARD.y, YARD.y + YARD.h, YARD.w, 0.09, glass); }
  for (const d of [YARD.door, YARD.gate]) { if (near) fill(k, B, arch(d.w + 0.6, d.hs, 6), -d.u, 0.05, trim); fill(k, B, arch(d.w, d.hs, near ? 6 : 2), -d.u, 0.09, dark); }
}
/** štít z obou stran s korunou stupňů */
function slab(k: TowerKit, f: Frame, o: XZ[], t: number, c: string, u = 0): void {
  if (!t) { fill(k, f, o, u, 0.01, c); return; }
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(o.map(([x, y]) => new THREE.Vector2(x, y))), { depth: t, bevelEnabled: false }).translate(0, 0, -t + 0.02); g.computeVertexNormals();
  put(f, k.add(g, c), u);
}

export function newTownHall(k: TowerKit): void {
  k.wall(box(0, 0, TOWER.x + 0.25, TOWER.z + 0.25).flat(), Y.eaves);
  k.wall(WING.plan.map(([x, z]) => wingPoint(x, z)).flat(), WING.eaves);
  tower(k); crown(k); wing(k);
}
