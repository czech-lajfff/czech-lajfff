// Prašná brána v nízké až vysoké úrovni. Rozměry jsou v powderPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { quads, skirt } from './nationalTheatre';
import { AXIS, BODY, BRIDGE, DORMERS, EAVES, FACES, GATE, ORIEL, RIDGE, STAIR, TOP_ARCHES, TURRETS, TURRET_R, WALK_TOP, Y, gateArch, ogee, roofSideX, type XZ } from './powderPlan';

const stone = '#5e5a53', sand = '#80776a', light = '#71695d', dark = '#423f3a', deep = '#3d362f', slate = '#40454a', glass = '#2e3339', gold = '#cfa648', iron = '#3d3431';
type Face = (typeof FACES)[number];
const box = (x: number, z: number, w: number, d: number): XZ[] => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

/** otevřený hranol nebo jehlan bez podstav */
const cone = (k: TowerKit, x: number, z: number, y0: number, y1: number, r: number, top: number, n: number, colour: string, metal = 0): THREE.Mesh =>
  k.add(new THREE.CylinderGeometry(top, r, y1 - y0, n, 1, true).rotateY(Math.PI / n).translate(x, (y0 + y1) / 2, z), colour, metal);
/** díl v rovině stěny: x doprava, y nahoru, z ven */
const put = (f: Face, m: THREE.Mesh, u = 0, y = 0, out = 0): void => {
  m.rotation.y = f.yaw;
  m.position.set(f.x + u * Math.cos(f.yaw) + out * Math.sin(f.yaw), y, f.z - u * Math.sin(f.yaw) + out * Math.cos(f.yaw));
};
const plane = (k: TowerKit, f: Face, u: number, y0: number, y1: number, w: number, out: number, colour: string): void => put(f, k.add(new THREE.PlaneGeometry(w, y1 - y0), colour), u, (y0 + y1) / 2, out);
/** pás podél lomené čáry v rovině stěny (archivolta) */
function strip(k: TowerKit, f: Face, path: XZ[], u: number, width: number, out: number, colour: string): void {
  const outer = path.map(([x, y], i): XZ => {
    const p = path[Math.max(0, i - 1)], q = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [x + (q[1] - p[1]) / l * width, y - (q[0] - p[0]) / l * width];
  });
  put(f, quads(k, path.slice(1).map((q, i) => { const p = path[i], a = outer[i], b = outer[i + 1]; return [p[0], p[1], 0, a[0], a[1], 0, b[0], b[1], 0, q[0], q[1], 0]; }), colour), u, 0, out);
}
/** plocha pod obloukem */
const fill = (k: TowerKit, f: Face, path: XZ[], u: number, y0: number, out: number, colour: string): void =>
  put(f, k.add(new THREE.ShapeGeometry(new THREE.Shape([[path[path.length - 1][0], y0], [path[0][0], y0], ...path].map(([x, y]) => new THREE.Vector2(x, y)))), colour), u, 0, out);
function figure(k: TowerKit, f: Face, u: number, y: number, h: number, wings = false): void {
  const at = (r: number, top: number, y0: number, y1: number, n = 3): void => put(f, k.add(new THREE.CylinderGeometry(top, r, y1 - y0, n, 1, true).translate(0, (y0 + y1) / 2, 0), deep), u, y, 0.32);
  at(0.05, h * 0.2, -h * 0.35, 0); at(h * 0.17, h * 0.13, 0, h * 0.82, 5); at(h * 0.08, h * 0.05, h * 0.8, h);
  if (wings) plane(k, f, u, y + h * 0.55, y + h * 1.25, h * 0.3, 0.12, gold);
}

/** tělesa pro kolize, stejná ve všech úrovních; průjezd zůstává volný */
function solids(k: TowerKit): void {
  const { x, z } = BODY;
  k.wall([-x, GATE.z1, x, GATE.z1, x, z, -x, z], Y.band);
  k.wall([-x, -z, x, -z, x, GATE.z0, -x, GATE.z0], Y.band);
  k.wall(box(STAIR.x, STAIR.z, 2.3, 2.3).flat(), Y.stairs);
  const { x0, x1, z0, z1, arch: a } = BRIDGE;
  k.wall([x0, a.z1, x1, a.z1, x1, z1, x0, z1], a.hs); k.wall([x0, z0, x1, z0, x1, a.z0, x0, a.z0], a.hs);
}

function front(k: TowerKit, f: Face): void {
  strip(k, f, gateArch(0.05, k.lod ? 3 : 5), f.gate, 0.7, 0.08, dark);
  for (const e of [-1, 1]) {
    const arch: XZ[] = [], n = k.lod ? 4 : 6, a = AXIS.lowW / 2;
    for (let i = 0; i <= n; i++) arch.push([a * Math.cos(Math.PI * i / n), Y.lowSpring + (Y.lowTop - Y.lowSpring) * Math.sin(Math.PI * i / n)]);
    fill(k, f, arch, e * AXIS.low, Y.bandTop, 0.03, light);
    strip(k, f, arch, e * AXIS.low, 0.35, 0.12, dark);
    for (const u of AXIS.niche) {
      const o = ogee(AXIS.nicheW, Y.nicheSpring, Y.nicheTop, k.lod ? 3 : 5);
      if (!k.lod) strip(k, f, o, e * u, 0.24, 0.12, dark);
      if (!k.lod) figure(k, f, e * u, 18, 1.35, true); else plane(k, f, e * u, 17.7, 19.9, 0.6, 0.1, deep);
    }
    plane(k, f, e * AXIS.pier, 17, 26, 0.45, 0.2, dark);
    plane(k, f, e * AXIS.upper, Y.upper, Y.upperTop, AXIS.upperW, 0.06, glass);
    if (!k.lod) {
      plane(k, f, e * AXIS.upper, Y.upper, Y.upperTop, 0.16, 0.1, dark);
      figure(k, f, e * AXIS.low, 13, 1.7); figure(k, f, e * AXIS.upper, 28.2, 1.2, true); figure(k, f, e * 6.6, 28.7, 1.8);
      strip(k, f, [[0.35, Y.string], [-2.35, Y.string + 1.9]].map(([x, y]): XZ => [e > 0 ? x : -x, y]).sort((p, q) => q[0] - p[0]), e * 6.4, 0.2, 0.12, dark);
    }
  }
  for (const u of AXIS.saints) if (!k.lod) figure(k, f, u, u ? 27.6 : 27.2, 2);
  // okno prostředního patra s rámem a štítem
  plane(k, f, 0, Y.window - 0.5, Y.windowTop + 0.5, 3, 0.1, dark);
  plane(k, f, 0, Y.window, Y.windowTop, AXIS.win, 0.16, glass);
  if (!k.lod) plane(k, f, 0, Y.window, Y.windowTop, 0.16, 0.2, dark);
  fill(k, f, [[1.5, Y.windowTop + 0.5], [0, Y.gable], [-1.5, Y.windowTop + 0.5]], 0, Y.windowTop + 0.5, 0.12, dark);
  strip(k, f, ogee(4.8, Y.string - 1.4, Y.peak, k.lod ? 3 : 6), 0, 0.3, 0.16, dark);
}

function sides(k: TowerKit, f: Face): void {
  const u = f.z > 0 ? -AXIS.side : AXIS.side;
  for (const [y0, y1, w] of [[13.8, 17.5, 1.3], [Y.upper, Y.upperTop, 1.4]]) { if (!k.lod) plane(k, f, u, y0 - 0.25, y1 + 0.25, w + 0.5, 0.04, dark); plane(k, f, u, y0, y1, w, 0.08, glass); }
  if (f.z < 0) { // arkýř nad schodišťovou věžičkou
    const m = k.add(new THREE.BoxGeometry(1.5, ORIEL.y1 - ORIEL.y0, 0.7), stone); put(f, m, ORIEL.u, (ORIEL.y0 + ORIEL.y1) / 2, 0.35);
    if (!k.lod) put(f, k.add(new THREE.CylinderGeometry(0, 0.9, ORIEL.top - ORIEL.y1, 4, 1, true).rotateY(Math.PI / 4), dark), ORIEL.u, (ORIEL.y1 + ORIEL.top) / 2, 0.2);
  }
}

/** horní arkáda, římsa a cimbuří jedné stěny */
function crown(k: TowerKit, f: Face): void {
  const step = (f.w - 1) / TOP_ARCHES;
  if (k.lod) plane(k, f, 0, Y.pendant + 0.4, Y.tip - 0.6, f.w - 1, 0.1, '#504c46');
  else for (let i = 0; i < TOP_ARCHES; i++) {
    const u = (i - (TOP_ARCHES - 1) / 2) * step;
    strip(k, f, ogee(step * 0.94, Y.spring, Y.tip, 3), u, 0.2, 0.18, dark);
    if (i) plane(k, f, u - step / 2, Y.pendant, Y.spring + 0.5, 0.5, 0.22, dark);
  }
  // cimbuří: pole s kružbou střídají průhledné otvory
  const n = 5, cell = (f.w - 1.4) / n, pane = (u: number, y0: number, y1: number, w: number, colour: string): void => { for (const back of [0, 1]) put(f, k.add(new THREE.PlaneGeometry(w, y1 - y0).rotateY(back * Math.PI), colour), u, (y0 + y1) / 2, back ? 0.02 : 0.35); };
  if (k.lod) { for (let i = 0; i < n; i++) plane(k, f, (i - (n - 1) / 2) * cell, 36.75, 37.75, cell * 0.6, 0.4, '#59605f'); return; }
  pane(0, Y.cornice, 36.75, f.w, stone); pane(0, 37.75, Y.parapet, f.w, stone);
  for (let i = 0; i <= n; i++) pane((i - n / 2) * cell, 36.75, 37.75, cell * 0.42, stone);
  put(f, k.add(new THREE.PlaneGeometry(f.w, 0.33).rotateX(-Math.PI / 2), stone), 0, Y.parapet, 0.185);
}

function roof(k: TowerKit, low = false): void {
  const { x0, x1, z0, z1 } = RIDGE, a: [number, number, number] = [x1, Y.ridge, z1], b: [number, number, number] = [x0, Y.ridge, z0], E = (i: number): [number, number, number] => [EAVES[i][0], Y.eaves, EAVES[i][1]];
  if (!k.lod) {
    const apron = [...EAVES].reverse();
    skirt(k, apron, WALK_TOP.medium, apron, Y.eaves, slate);
  }
  quads(k, [[...E(7), ...E(0), ...a, ...b], [...E(3), ...E(4), ...b, ...a]], slate);
  const tri = (list: number[][]): void => { const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); g.computeVertexNormals(); k.add(g, slate); };
  tri([[...E(0), ...E(1), ...a], [...E(1), ...E(2), ...a], [...E(2), ...E(3), ...a], [...E(4), ...E(5), ...b], [...E(5), ...E(6), ...b], [...E(6), ...E(7), ...b]]);
  // hřebenová mříž a zlacené koule s korouhvemi
  const top = Y.crest - (low ? 0.4 : 0.7), p = [x0, Y.ridge, z0], q = [x1, Y.ridge, z1], r = [x1, top, z1], t = [x0, top, z0];
  quads(k, [[...p, ...q, ...r, ...t], [...q, ...p, ...t, ...r]], iron);
  for (const [x, z] of [[x0, z0], [x1, z1]]) { cone(k, x, z, Y.ridge, Y.vane, 0.16, 0, 3, gold, 0.6); if (!low && !k.lod) k.prism(x, z, 0.1, 5, 57.4, 57.85, gold, 0.34, 0.6); }
  if (low) return;
  for (const e of [-1, 1]) for (const y of DORMERS) {
    const px = roofSideX(e, y) + e * 0.25;
    if (k.lod) { const m = k.add(new THREE.PlaneGeometry(0.9, 1.9), deep); m.rotation.y = e * Math.PI / 2; m.position.set(px, y + 1, 0.1); continue; }
    k.box(px - e * 0.45, 0.1, 0.9, 0.9, y, y + 1.5, dark); cone(k, px - e * 0.45, 0.1, y + 1.5, y + 2.9, 0.8, 0, 4, slate);
  }
}

function turrets(k: TowerKit, n: number): void {
  for (const [x, z] of TURRETS) {
    const r = TURRET_R;
    if (n > 4) cone(k, x, z, 33.6, Y.cornice - 0.4, 0.2, r, n, dark);
    cone(k, x, z, Y.cornice - 0.4, Y.parapet, r, r, n, stone);
    if (n > 4) cone(k, x, z, Y.parapet - 0.15, Y.parapet + 0.1, r * 1.12, r * 1.12, n, dark);
    cone(k, x, z, Y.parapet, Y.cone, r * 1.1, 0.08, n, slate);
    cone(k, x, z, Y.cone - 0.2, Y.ball, 0.14, 0, 3, gold, 0.6);
    if (n < 5) continue;
    for (const s of [0, 1]) cone(k, x * 1.02 - (s ? 0 : Math.sign(x) * 0.55), z * 1.02 - (s ? Math.sign(z) * 0.55 : 0), 22.5, Y.cornice - 0.4, 0.2, 0.2, 4, dark);
    // nízká sedlová stříška k hlavní střeše
    const tx = x < 0 ? -3.2 : 4.2, tz = z < 0 ? -3.4 : 3.6, l = Math.hypot(tx - x, tz - z), nx = -(tz - z) / l * 0.8, nz = (tx - x) / l * 0.8;
    quads(k, [[x + nx, 36.3, z + nz, tx + nx, 36.3, tz + nz, tx, 37.6, tz, x, 37.6, z], [x, 37.6, z, tx, 37.6, tz, tx - nx, 36.3, tz - nz, x - nx, 36.3, z - nz]], slate);
  }
}

/** krytý most do Obecního domu: segmentový oblouk nad ulicí, lodžie a cimbuří */
function bridge(k: TowerKit): void {
  const { x0, x1, z0, z1, arch: a } = BRIDGE, cx = (x0 + x1) / 2, zc = (z0 + z1) / 2, len = x1 - x0;
  k.arch(cx, len, a.z0, a.z1, a.hs, a.crown, BRIDGE.cornice, sand);
  for (const [p, q] of [[z0, a.z0], [a.z1, z1]]) k.box(cx, (p + q) / 2, len, q - p, -k.under, BRIDGE.cornice, sand);
  if (k.lod > 1) { k.box(cx, zc, len, z1 - z0, BRIDGE.cornice, BRIDGE.parapet, dark); return; }
  k.box(cx, zc, len + 0.3, z1 - z0, BRIDGE.cornice, BRIDGE.cornice + 0.3, dark);
  k.box(cx, zc, len, z1 - z0, BRIDGE.cornice + 0.3, BRIDGE.parapet - (k.lod ? 0 : 0.35), dark);
  for (const e of [-1, 1]) {
    const f = { x: e > 0 ? x1 : x0, z: zc, yaw: e * Math.PI / 2, w: z1 - z0, rich: false, gate: 0 };
    for (const i of [-1, 0, 1]) {
      plane(k, f, i * BRIDGE.bay, BRIDGE.sill, BRIDGE.spring + (k.lod ? 0.4 : 0), BRIDGE.w, 0.03, glass);
      if (!k.lod) { put(f, k.add(new THREE.CircleGeometry(BRIDGE.w / 2, 6, 0, Math.PI), glass), i * BRIDGE.bay, BRIDGE.spring, 0.03); plane(k, f, i * 1.6, BRIDGE.parapet - 0.35, BRIDGE.parapet, 1.0, 0, dark); }
    }
    if (k.lod) continue;
    plane(k, f, 0, BRIDGE.sill - 0.35, BRIDGE.sill - 0.1, z1 - z0, 0.05, dark);
    for (const s of [-1, 1]) plane(k, f, s * 2.75, BRIDGE.cornice, BRIDGE.parapet + 0.2, 1.2, 0.16, dark);
  }
}

export function powderTower(k: TowerKit): void {
  const { x, z } = BODY, low = k.lod > 1;
  solids(k);
  k.box(0, (GATE.z1 + z) / 2, 2 * x, z - GATE.z1, -k.under, Y.band, stone); k.box(0, (GATE.z0 - z) / 2, 2 * x, z + GATE.z0, -k.under, Y.band, stone);
  k.arch(0, 2 * x, GATE.z0, GATE.z1, GATE.hs, GATE.apex, Y.band, stone);
  k.box(0, 0, 2 * x, 2 * z, Y.band, Y.cornice, stone);
  cone(k, STAIR.x, STAIR.z, -k.under, Y.stairs, STAIR.r, STAIR.r, low ? 4 : 8, stone);
  cone(k, STAIR.x, STAIR.z, Y.stairs, Y.stairs + 1.6, STAIR.r * 1.05, 0, low ? 4 : 8, slate);
  bridge(k);
  // římsy a cimbuří
  const ring = (o: number, y0: number, y1: number, colour: string): void => { const p = box(0, 0, 2 * (x + o), 2 * (z + o)); skirt(k, p, y0, p, y1, colour); };
  const wall = box(0, 0, 2 * x, 2 * z), out = box(0, 0, 2 * x + 0.7, 2 * z + 0.7);
  skirt(k, wall, Y.cornice - 0.7, out, Y.cornice, dark);
  if (k.lod) ring(0.35, Y.cornice, Y.parapet, stone);
  k.add(new THREE.PlaneGeometry(2 * x + 0.7, 2 * z + 0.7).rotateX(-Math.PI / 2).translate(0, k.lod ? WALK_TOP.distant : WALK_TOP.medium, 0), slate);
  if (!low) { k.box(0, 0, 2 * x + 0.24, 2 * z + 0.24, Y.band, Y.bandTop, dark); k.box(0, 0, 2 * x + 0.3, 2 * z + 0.3, Y.string - 0.2, Y.string + 0.15, dark); }
  roof(k, low); turrets(k, low ? 4 : 6);
  if (low) {
    for (const f of FACES) if (f.rich) { plane(k, f, 0, Y.window, Y.gable - 1.6, 2.6, 0.08, deep); for (const e of [-1, 1]) plane(k, f, e * AXIS.upper, Y.upper, Y.upperTop, AXIS.upperW, 0.08, glass); }
    return;
  }
  for (const f of FACES) { if (f.rich) front(k, f); else sides(k, f); crown(k, f); }
}
