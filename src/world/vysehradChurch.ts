// Kostel sv. Petra a Pavla na Vyšehradě v nízké až vysoké úrovni. Rozměry jsou ve vysehradPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { bar, quads, skirt } from './nationalTheatre';
import {
  AISLES, AISLE_WINDOWS, ANNEX, ANNEX_Y, AXIS, DORMERS, DORMER_Y, EAVES, FLECHE, FRONT, GABLE, HX, HZ, NAVE, NICHES, NORTH_WINDOWS, OPEN, SPLAY, STAIR, STEPS, TOWERS_Z, TOWER_FRONT, TOWER_X, WALLS, Y, roofY, type Lancet, type XZ,
} from './vysehradPlan';

const stone = '#5e5a52', pale = '#867c6b', dark = '#36342f', plaster = '#cfc09b', dress = '#a2937a', slate = '#4c4f54', copper = '#53705f', glass = '#454c55', louvre = '#6b5444', mosaic = '#b99a55', door = '#5a3f3b', figure = '#4f483e', gold = '#d9ae4c';
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rect = (x: number, z: number, hx: number, hz: number): XZ[] => [[x - hx, z - hz], [x + hx, z - hz], [x + hx, z + hz], [x - hx, z + hz]];

/** lomený otvor se středem prahu v počátku a lícem k +z; `n` úseků na polovinu oblouku */
function lancet({ w, h }: { w: number; h: number }, n: number, grow = 0): THREE.BufferGeometry {
  const a = w / 2 + grow, rise = Math.min(h * 0.45, w * 0.86) + grow, foot = h + grow - rise, r = (a * a + rise * rise) / (2 * a), c = r - a, top = Math.atan2(rise, c), s = new THREE.Shape().moveTo(-a, 0).lineTo(a, 0);
  for (let i = 0; i <= n; i++) s.lineTo(r * Math.cos(top * i / n) - c, foot + r * Math.sin(top * i / n));
  for (let i = n - 1; i >= 0; i--) s.lineTo(c - r * Math.cos(top * i / n), foot + r * Math.sin(top * i / n));
  return new THREE.ShapeGeometry(s);
}
/** vloží díl do stěny s vnější normálou (nx, nz) */
const face = (g: THREE.BufferGeometry, x: number, y: number, z: number, nx: number, nz: number, out = 0.06): THREE.BufferGeometry => g.rotateY(Math.atan2(nx, nz)).translate(x + nx * out, y, z + nz * out);

export function vysehradChurch(k: TowerKit): void {
  for (const z of TOWERS_Z) tower(k, z);
  body(k);
  front(k);
  if (k.lod < 2) windows(k);
  fleche(k);
  k.wall(WALLS.flat(), NAVE.eave);
  for (const a of AISLES) k.wall(rect((a.x0 + a.x1) / 2, (a.z + a.in) / 2, (a.x1 - a.x0) / 2, Math.abs(a.z - a.in) / 2 - 0.2).flat(), a.eave);
  for (const a of ANNEX) k.wall(rect((a.x0 + a.x1) / 2, (a.z + a.in) / 2, (a.x1 - a.x0) / 2, Math.abs(a.z - a.in) / 2).flat(), ANNEX_Y.eave);
  for (const z of TOWERS_Z) k.wall(rect(TOWER_X, z, HX, HZ).flat(), Y.top);
  k.wall(STAIR.flat(), 11);
  // opěráky průčelí vystupují před věže
  const [, out, width] = STEPS[0];
  for (const z of TOWERS_Z) for (const e of [-1, 1]) k.wall(rect(TOWER_FRONT - out / 2, z + e * (HZ - 0.62), out / 2, width / 2).flat(), STEPS[STEPS.length - 1][0]);
}

/** lodě, závěr, přístavky a střechy */
function body(k: TowerKit): void {
  const flat = (p: XZ[]) => p.map(([x, z]): XZ => [x, z]).reverse();
  const u = -k.under;
  quads(k, WALLS.slice(1).map((b, i) => { const a = WALLS[i]; return [a[0], u, a[1], b[0], u, b[1], b[0], NAVE.eave, b[1], a[0], NAVE.eave, a[1]]; }), plaster);
  const { ridge, eave, end, z: rz } = NAVE, e = EAVES, A = [FRONT + 0.3, ridge, rz], B = [end, ridge, rz], p = (i: number) => [e[i][0], eave, e[i][1]];
  quads(k, [[...p(0), ...p(1), ...B, ...A], [...p(4), ...p(5), ...A, ...B], ...[1, 2, 3].map((i) => [...p(i), ...p(i + 1), ...B, ...B])], slate);
  if (k.lod < 2) skirt(k, flat(EAVES), eave - 0.35, flat(EAVES), eave, dress);
  for (const { side, z, in: zi, x0, x1, eave: y0, top } of AISLES) {
    const w = z - side * 0.38, put = (list: number[][], c: string) => quads(k, side > 0 ? list : list.map((q) => [...q.slice(9), ...q.slice(6, 9), ...q.slice(3, 6), ...q.slice(0, 3)]), c), u = -k.under, xe = x1 - 0.4;
    put([[x0, u, w, xe, u, w, xe, y0, w, x0, y0, w]], plaster);
    // východní zeď se šikmou korunou nad střechou
    put([[xe, u, w, xe, u, zi, xe, top + 0.35, zi, xe, y0 + 0.35, w]], plaster);
    put([[x0, y0, z, xe, y0, z, xe, top, zi, x0, top, zi]], slate);
    if (!k.lod) put([[xe - 0.35, y0 + 0.1, w, xe - 0.35, y0 + 0.35, w, xe - 0.35, top + 0.35, zi, xe - 0.35, top, zi], [xe - 0.35, y0 + 0.37, w, xe, y0 + 0.37, w, xe, top + 0.37, zi, xe - 0.35, top + 0.37, zi]], dress);
  }
  for (const { side, z, in: zi, x0, x1 } of ANNEX) {
    const put = (list: number[][], c: string) => quads(k, side > 0 ? list : list.map((q) => [...q.slice(9), ...q.slice(6, 9), ...q.slice(3, 6), ...q.slice(0, 3)]), c), u = -k.under, { eave: y0, top } = ANNEX_Y;
    put([[x0, u, zi, x0, u, z, x0, y0, z, x0, top, zi], [x0, u, z, x1, u, z, x1, y0, z, x0, y0, z], [x1, u, z, x1, u, zi, x1, top, zi, x1, y0, z]], stone);
    put([[x0, y0, z, x1, y0, z, x1, top, zi, x0, top, zi]], slate);
    if (!k.lod) for (const y of [Y.plinth, Y.string1, y0]) k.box((x0 + x1) / 2, z - side * 0.1, x1 - x0 + 0.3, 0.5, y - 0.2, y + 0.12, pale);
  }
  if (k.lod > 1) { // hrubá náhrada opěráků průčelí a závěru a schodišťové věžičky, aby obrys nepoposkočil
    k.box(FRONT - 0.6, AXIS, 1.8, 21, u, 9, stone); k.box(26.9, AXIS, 1.2, 1.6, u, 13, plaster); k.prism(12.43, -13.9, 3.2, 4, u, 11, plaster);
  }
  if (k.lod < 2) {
    const t: XZ[] = STAIR, c: XZ = [12.43, -13.3];
    skirt(k, t, -k.under, t, 11.1, plaster);
    quads(k, t.map((q, i) => { const r = t[(i + 1) % t.length]; return [q[0], 11.1, q[1], c[0], 14.4, c[1], c[0], 14.4, c[1], r[0], 11.1, r[1]]; }), slate);
  }
}

/** opěrák: stupně se šikmými hlavami před stěnou s normálou (nx, nz) */
function buttress(k: TowerKit, x: number, z: number, nx: number, nz: number, from: number, steps: [number, number, number][], colour: string, cap: string): void {
  let y0 = from;
  const pick = k.lod > 1 ? [steps[Math.min(1, steps.length - 1)]] : k.lod && steps.length > 2 ? steps.filter((_, i) => i % 2) : steps;
  for (const [y, out, w] of pick) {
    const P = (t: number, o: number, h: number) => [x + nx * o + nz * t, h, z + nz * o - nx * t], h = w / 2, s = y - out * 0.55;
    quads(k, [[...P(h, 0, y0), ...P(h, 0, y), ...P(h, out, s), ...P(h, out, y0)].map((_, i, q) => q[(3 - Math.floor(i / 3)) * 3 + i % 3]), [...P(-h, 0, y0), ...P(-h, 0, y), ...P(-h, out, s), ...P(-h, out, y0)], [...P(h, out, y0), ...P(h, out, s), ...P(-h, out, s), ...P(-h, out, y0)]], colour);
    quads(k, [[...P(h + 0.06, out + 0.1, s - 0.12), ...P(h + 0.06, 0, y + 0.05), ...P(-h - 0.06, 0, y + 0.05), ...P(-h - 0.06, out + 0.1, s - 0.12)]], cap);
    y0 = y - 0.7;
  }
}

function tower(k: TowerKit, cz: number): void {
  const side = Math.sign(cz), low = rect(TOWER_X, cz, HX, HZ), wide = k.lod < 2;
  skirt(k, low, -k.under, low, Y.top, stone);
  for (const y of k.lod ? wide ? [Y.string2, Y.string3] : [] : [Y.string1, Y.string2, Y.string3]) k.box(TOWER_X, cz, HX * 2 + 0.36, HZ * 2 + 0.36, y - 0.18, y + 0.14, pale);
  k.box(TOWER_X, cz, HX * 2 + 0.75, HZ * 2 + 0.75, Y.top - 0.55, Y.top, dark);
  if (!k.lod) k.box(TOWER_X, cz, HX * 2 + 0.3, HZ * 2 + 0.3, Y.cornice - 0.1, Y.top - 0.5, pale);
  // opěráky průčelí na obou nárožích a dva na vnější straně
  const x = TOWER_FRONT, t = HZ - 0.62;
  if (wide) for (const e of [-1, 1]) buttress(k, x, cz + e * t, -1, 0, -k.under, STEPS, stone, dark);
  if (!k.lod) for (const e of [-1, 1]) buttress(k, TOWER_X + e * (HX - 0.6), cz + side * HZ, 0, side, ANNEX_Y.eave, STEPS.slice(2), stone, dark);
  const put = (g: THREE.BufferGeometry, nx: number, nz: number, s: number, y: number, c: string, out = 0.06) => k.add(face(g, TOWER_X + nx * HX - nz * s, y, cz + nz * HZ + nx * s, nx, nz, out), c);
  const n = k.lod ? 1 : 3, faces: XZ[] = [[-1, 0], [0, -1], [1, 0], [0, 1]];
  for (const [nx, nz] of faces) {
    const outer = nx < 0 || nz === side, inner = nz === -side;
    // zvonice: dvojice oken s žaluziemi v hlubokém ostění
    if (k.lod > 1) { put(new THREE.PlaneGeometry(3.6, 5), nx, nz, 0, 31.9, dark); continue; }
    for (const e of [-1, 1]) {
      if (!k.lod) put(lancet(OPEN.bell, n, 0.42), nx, nz, e * 1.08, OPEN.bell.y - 0.15, pale, 0.05);
      put(lancet(OPEN.bell, n), nx, nz, e * 1.08, OPEN.bell.y, louvre, 0.09);
      if (!k.lod) put(new THREE.PlaneGeometry(0.14, 4.6).translate(0, 2.3, 0), nx, nz, e * 1.08, OPEN.bell.y, pale, 0.12);
    }
    // trojice slepých oblouků s úzkým oknem
    if (!inner) for (const i of k.lod ? [0] : [-1, 0, 1]) {
      const b = nx > 0 ? { ...OPEN.blind, h: 3, y: 24.1 } : OPEN.blind;
      put(k.lod ? new THREE.PlaneGeometry(3.7, b.h - 0.4).translate(0, b.h / 2 - 0.2, 0) : lancet(b, n), nx, nz, i * 1.27, b.y, pale, 0.05);
    }
    if (outer) put(new THREE.PlaneGeometry(OPEN.slit.w, OPEN.slit.h).translate(0, OPEN.slit.h / 2, 0), nx, nz, 0, OPEN.slit.y, glass, 0.1);
    if (nx < 0) for (const s of [OPEN.slitLow, OPEN.slitHigh]) { if (!k.lod) put(lancet(s, 2, 0.2), nx, nz, 0, s.y - 0.1, pale, 0.05); put(lancet(s, n > 1 ? 2 : 1), nx, nz, 0, s.y, glass, 0.1); }
  }
  helm(k, cz);
}

/** kamenná křížová kytka na hrotu */
function cross(k: TowerKit, x: number, z: number, y: number, top: number, s: number, colour: string): void {
  k.box(x, z, s * 0.3, s * 0.3, y, top, colour);
  const h = top - s * 0.95;
  if (k.lod < 2) k.box(x, z, s * 1.1, s * 0.3, h, h + s * 0.32, colour);
  if (!k.lod) k.box(x, z, s * 0.3, s * 1.1, h, h + s * 0.32, colour);
}

/** osmiboká prolamovaná helmice se čtyřmi nárožními fiálami */
function helm(k: TowerKit, cz: number): void {
  const ap = 2.5, r = ap / Math.cos(Math.PI / 8), x = TOWER_X;
  // zkosený přechod ze čtverce k osmibokému bubnu
  k.prism(x, cz, (HX + 0.1) * Math.SQRT2, 4, Y.top, Y.top + 1.5, stone, 3 * Math.SQRT2);
  k.prism(x, cz, r + 0.12, 8, Y.top + 1.2, Y.drum, stone);
  if (!k.lod) k.prism(x, cz, r + 0.3, 8, Y.drum - 0.2, Y.drum + 0.12, pale);
  if (k.lod > 1) k.prism(x, cz, r, 8, Y.drum, Y.tip + 1, stone, 0.2);
  else {
    // tělo helmice má vlastní stavbu kolem osy, posune se k věži
    const n = k.group.children.length;
    k.openSpire(r, Y.drum, 57.2, stone, dark, 2);
    for (const m of k.group.children.slice(n)) m.position.set(x, 0, cz);
  }
  k.prism(x, cz, 0.34, 4, Y.tip - 0.3, Y.tip + 0.1, pale);
  cross(k, x, cz, Y.tip, Y.cross, 1.25, dark);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const px = x + sx * 2.85, pz = cz + sz * 2.6;
    if (!k.lod) k.prism(px, pz, 0.85, 4, Y.top + 0.6, Y.drum, stone, 0.62);
    k.spire(px, pz, k.lod ? 0.95 : 0.72, 4, k.lod ? Y.top : Y.drum, 42.9, dark);
    if (!k.lod) cross(k, px, pz, 42.4, 43.4, 0.5, dark);
  }
}

/** průčelí lodi mezi věžemi: portál, okno s kružbou, štít se sochami a boční portály */
function front(k: TowerKit): void {
  const x = FRONT, a = GABLE.half, z0 = AXIS - a, z1 = AXIS + a, P = (z: number, y: number, o = 0) => [x + o, y, z], n = k.lod ? 2 : 4;
  quads(k, [[...P(z0, -k.under), ...P(z1, -k.under), ...P(z1, GABLE.foot), ...P(z0, GABLE.foot)], [...P(z0, GABLE.foot), ...P(z1, GABLE.foot), ...P(AXIS, GABLE.top), ...P(AXIS, GABLE.top)]], stone);
  // koruna štítu nad střechou
  for (const e of [-1, 1]) if (k.lod < 2) bar(k, V(x + 0.2, GABLE.foot - 0.1, AXIS + e * (a + 0.05)), V(x + 0.2, GABLE.top + 0.1, AXIS), 0.5, dark);
  if (k.lod < 2) cross(k, x + 0.2, AXIS, GABLE.top, GABLE.finial, 1.1, dark);
  const put = (g: THREE.BufferGeometry, z: number, y: number, c: string, out: number) => k.add(face(g, x, y, z, -1, 0, out), c);
  const portal = (z: number, l: Lancet, grow: number, out: number) => {
    if (!k.lod) put(lancet(l, n, grow), z, 0, pale, out + 0.02);
    put(lancet(l, n, k.lod ? grow : grow * 0.66), z, 0, k.lod ? pale : stone, out + 0.05);
    if (!k.lod) put(lancet(l, n, grow * 0.33), z, 0, pale, out + 0.08);
    put(lancet(l, n), z, l.y, mosaic, out + 0.11);
    put(new THREE.PlaneGeometry(l.w * 0.9, l.h * 0.58).translate(0, l.h * 0.29, 0), z, l.y, door, out + 0.14);
  };
  if (k.lod > 1) { put(lancet(OPEN.window, 2), AXIS, OPEN.window.y, glass, 0.1); return; }
  portal(AXIS, OPEN.main, SPLAY.main, 0.1);
  for (const z of TOWERS_Z) portal(z, OPEN.side, SPLAY.side, FRONT - TOWER_FRONT);
  for (const y of k.lod ? [Y.string2] : [Y.naveString, Y.string2]) k.box(x, AXIS, 0.4, a * 2, y - 0.18, y + 0.14, pale);
  const w = OPEN.window;
  put(lancet(w, n, 0.7), AXIS, w.y - 0.3, pale, 0.04); put(lancet(w, n), AXIS, w.y, glass, 0.08);
  if (k.lod) return;
  // kružba: tři pruty, patka oblouku a růžice
  for (const i of [-1, 0, 1]) put(new THREE.PlaneGeometry(0.13, 4.3).translate(0, 2.15, 0), AXIS + i * w.w / 4, w.y, pale, 0.12);
  put(new THREE.PlaneGeometry(w.w, 0.14), AXIS, w.y + 4.3, pale, 0.12);
  put(new THREE.RingGeometry(0.78, 0.98, 12), AXIS, w.y + 5.35, pale, 0.12); put(new THREE.RingGeometry(0.2, 0.34, 8), AXIS, w.y + 5.35, pale, 0.12);
  for (const e of [-1, 1]) put(new THREE.CircleGeometry(0.72, 8), AXIS + e * 2.95, 16.4, mosaic, 0.08);
  for (const [z, y, h] of NICHES) {
    put(lancet({ w: 1.05, h }, 3, 0.12), AXIS + z, y - 0.1, pale, 0.05); put(lancet({ w: 1.05, h }, 3), AXIS + z, y, stone, 0.08);
    const s = Math.min(2.1, h * 0.66); k.prism(x - 0.35, AXIS + z, 0.36, 5, y + 0.35, y + 0.35 + s * 0.85, figure, 0.22); k.prism(x - 0.35, AXIS + z, 0.17, 4, y + 0.3 + s * 0.85, y + 0.35 + s, figure, 0.14);
  }
  put(lancet({ w: 1.15, h: 2.1 }, 3), AXIS, 25.2, pale, 0.08);
}

/** okna bočních lodí a závěru, opěráky závěru a vikýřky */
function windows(k: TowerKit): void {
  const n = k.lod ? 1 : 3, put = (l: Lancet, x: number, z: number, nx: number, nz: number, lights = 2) => {
    if (!k.lod) k.add(face(lancet(l, n, 0.24), x, l.y - 0.1, z, nx, nz, 0.05), dress);
    k.add(face(lancet(l, n), x, l.y, z, nx, nz, 0.09), glass);
    if (k.lod) return;
    const rise = l.w * 0.86;
    for (let i = 1; i < lights; i++) k.add(face(new THREE.PlaneGeometry(0.1, l.h - rise).translate((i / lights - 0.5) * l.w, (l.h - rise) / 2, 0), x, l.y, z, nx, nz, 0.12), dress);
    if (lights > 1) k.add(face(new THREE.RingGeometry(l.w * 0.17, l.w * 0.25, 8).translate(0, l.h - rise * 0.78, 0), x, l.y, z, nx, nz, 0.12), dress);
  };
  for (const [i, xs] of [AISLE_WINDOWS, NORTH_WINDOWS].entries()) {
    const { side, z, in: zi, x1 } = AISLES[i];
    for (const x of xs) put(OPEN.aisle, x, z - side * 0.38, 0, side, 3);
    for (const e of [0.33, 0.67]) put(OPEN.end, x1 - 0.4, zi + (z - zi) * e, 1, 0, 1);
  }
  // stěny závěru: hlavní tři a dvě krátké strany
  for (let i = 0; i < 5; i++) {
    const [ax, az] = WALLS[i], [bx, bz] = WALLS[i + 1], l = Math.hypot(bx - ax, bz - az), long = i === 0 || i === 4;
    put(OPEN.choir, long ? 21.2 : (ax + bx) / 2, (az + bz) / 2, -(bz - az) / l, (bx - ax) / l);
  }
  for (const p of WALLS.slice(1, 5)) { const l = Math.hypot(p[0] - 20, p[1] - AXIS), nx = (p[0] - 20) / l, nz = (p[1] - AXIS) / l; buttress(k, p[0] - nx * 0.2, p[1] - nz * 0.2, nx, nz, -k.under, k.lod ? [[15.6, 1.4, 0.9]] : [[9.5, 1.7, 0.9], [15.6, 1.2, 0.85]], plaster, slate); }
  if (k.lod) return;
  for (const x of DORMERS) for (const side of [1, -1]) {
    let z = NAVE.z + side * 0.5; while (roofY(z) > DORMER_Y + 0.35) z += side * 0.05;
    k.box(x, z - side * 0.15, 0.75, 0.9, DORMER_Y - 0.4, DORMER_Y + 1, copper); k.spire(x, z - side * 0.1, 0.72, 4, DORMER_Y + 1, DORMER_Y + 3.1, copper); k.spire(x, z - side * 0.1, 0.08, 4, DORMER_Y + 3, DORMER_Y + 3.7, gold);
  }
}

/** měděný sanktusník se zlatou makovicí a křížem */
function fleche(k: TowerKit): void {
  const { x, z, r, foot, lantern, roof, tip, cross: top } = FLECHE, n = k.lod > 1 ? 4 : 8;
  k.prism(x, z, r, n, foot, k.lod ? roof : lantern, copper);
  if (!k.lod) { k.prism(x, z, r + 0.14, 8, lantern - 0.25, lantern, copper); for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; k.box(x + Math.cos(a) * r * 0.9, z + Math.sin(a) * r * 0.9, 0.17, 0.17, lantern, roof, copper); } }
  k.prism(x, z, r + 0.12, n, roof - 0.2, tip, copper, 0.09);
  if (k.lod > 1) return;
  k.spire(x, z, 0.14, 4, tip - 0.3, top - 0.6, gold); k.prism(x, z, 0.26, k.lod ? 4 : 6, tip + 0.5, tip + 0.95, gold);
  if (!k.lod) { k.box(x, z, 0.1, 0.1, tip + 1, top, gold); k.box(x, z, 0.1, 1.1, top - 0.85, top - 0.73, gold); }
}
