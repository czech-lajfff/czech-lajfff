// Rudolfinum v nízké až vysoké úrovni. Půdorys, výšky a osy jsou v rudolfinumPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { outline, quads, skirt } from './nationalTheatre';
import {
  ATTICS, COACH, DOME, EAVES, HALL, HALL_EAVES, LAMPS, MASTS, PIANO, PIERS, PLAN, PLATEAU, RIVER, ROOF, SIDES, STATUES, STEPS, WIN, Y, box, frame, outset, stepsFloor, type Side, type Win, type XZ,
} from './rudolfinumPlan';

const stone = '#c4bbaa', rustic = '#b5ad9c', trim = '#cec6b5', shaft = '#afa695', glass = '#3d4247', dark = '#46352d', band = '#898173', relief = '#958c7d', granite = '#a19b90';
const copper = '#7fb09a', lead = '#6d7478', pane = '#7f97a3', bronze = '#5d564b', iron = '#33363a', pedestal = '#625e57', wreath = '#7a673f', gold = '#d3a94a';
const flatten = (p: XZ[]): number[] => p.flat();
const lerp = (p: XZ[], q: XZ[], t: number): XZ[] => p.map(([x, z], i) => [x + (q[i][0] - x) * t, z + (q[i][1] - z) * t]);
/** vodorovná plocha obrysu */
const lid = (k: TowerKit, p: XZ[], y: number, colour: string): THREE.Mesh => k.add(new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, y, 0), colour);

/** kvádr bez spodní podstavy, kterou není vidět */
const block = (k: TowerKit, x: number, z: number, w: number, d: number, y0: number, y1: number, colour: string): void => { const p = box(x - w / 2, z - d / 2, x + w / 2, z + d / 2); skirt(k, p, y0, p, y1, colour); lid(k, p, y1, colour); };
/** okna, sloupy a pilastry jedné stěny */
function openings(k: TowerKit, s: Side): void {
  const { u, v, yaw, len } = frame(s.a, s.b);
  const put = (m: THREE.Mesh, t: number, y: number, out: number) => { m.rotation.y = yaw; m.position.set(s.a[0] + t * u + out * v, y, s.a[1] + t * v - out * u); };
  for (const [t, kinds] of s.bays) for (const kind of kinds) {
    const w: Win = WIN[kind], back = w.y > Y.floor && !k.lod ? s.recess : 0;
    if (kind === 'blind' || (k.lod && kind === 'cellar')) continue;
    if (!k.lod && w.top) put(k.add(outline(w, 0.22, 3), trim), t, w.y, 0.05 - back);
    if (w.hood && !k.lod) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1.15, 0, 0, 1.15, 0, 0, 0, 0.62, 0], 3)); g.computeVertexNormals(); put(k.add(g, trim), t, w.y + w.h + 0.45, 0.2); }
    put(k.add(k.lod ? new THREE.PlaneGeometry(w.w * 0.94, w.h * 0.94).translate(0, w.h * 0.47, 0) : outline(w, 0, 4), kind === 'door' ? dark : glass), t, w.y, 0.09 - back);
    if (!k.lod && w.h > 3.5) { put(k.add(new THREE.PlaneGeometry(0.12, w.h), dark), t, w.y + w.h / 2, 0.12 - back); put(k.add(new THREE.PlaneGeometry(w.w, 0.14), dark), t, w.y + w.h * 0.62, 0.12 - back); }
  }
  const r = 0.4, low = s.part === 'bow';
  for (const t of s.columns) {
    if (k.lod && (low || s.part === 'gallery') && s.columns.indexOf(t) % 2) continue;
    if (k.lod) { put(k.add(new THREE.PlaneGeometry(0.75, Y.order - Y.base), trim), t, (Y.base + Y.order) / 2, 0.1); continue; }
    put(k.add(new THREE.CylinderGeometry(r * 0.86, r, Y.order - Y.base, 6, 1, true), shaft), t, (Y.base + Y.order) / 2, -0.42);
    put(k.add(new THREE.PlaneGeometry(1, Y.base - Y.floor), trim), t, (Y.base + Y.floor) / 2, 0.04);
    put(k.add(new THREE.PlaneGeometry(1.05, 0.5), trim), t, Y.order - 0.25, 0.05);
    if (low) put(k.add(new THREE.CylinderGeometry(0.44, 0.47, Y.band - Y.string, 5, 1, true), shaft), t, (Y.band + Y.string) / 2, 0.12); // bosované sloupy mezi vchody
  }
  if (s.columns.length) put(k.add(new THREE.PlaneGeometry(len, 1), trim), len / 2, Y.floor + 0.6, k.lod ? 0.12 : -0.12);
  if (!k.lod) for (const t of s.pilasters) put(k.add(new THREE.PlaneGeometry(0.72, Y.order - Y.floor), trim), t, (Y.floor + Y.order) / 2, 0.06);
}

/** otevřený hranol nebo jehlan bez podstav */
const cone = (k: TowerKit, x: number, z: number, y0: number, y1: number, r: number, top: number, n: number, colour: string): THREE.Mesh => k.add(new THREE.CylinderGeometry(top, r, y1 - y0, n, 1, true).translate(x, (y0 + y1) / 2, z), colour);
function figure(k: TowerKit, x: number, z: number, y: number, h: number): void {
  if (k.lod) { cone(k, x, z, y, y + h, h * 0.2, 0, 3, bronze); return; }
  cone(k, x, z, y, y + h * 0.62, h * 0.18, h * 0.15, 4, bronze); cone(k, x, z, y + h * 0.62, y + h * 0.84, h * 0.15, 0.06, 4, bronze); cone(k, x, z, y + h * 0.82, y + h, h * 0.07, 0.05, 4, bronze);
}

/** atika: plný pás mezi sloupky; na nárožích sochy, nad sloupy vázy */
function rail(k: TowerKit, s: Side): void {
  if (s.part === 'return' || s.part === 'link') return;
  const { u, v } = frame(s.a, s.b), P = (t: number, o: number, y: number): number[] => [s.a[0] + t * u + o * v, y, s.a[1] + t * v - o * u], L = s.len;
  const faces = [[...P(0, 0, Y.cornice), ...P(L, 0, Y.cornice), ...P(L, 0, Y.rail), ...P(0, 0, Y.rail)], [...P(0, 0, Y.rail), ...P(L, 0, Y.rail), ...P(L, -0.4, Y.rail), ...P(0, -0.4, Y.rail)], [...P(L, -0.4, Y.cornice), ...P(0, -0.4, Y.cornice), ...P(0, -0.4, Y.rail), ...P(L, -0.4, Y.rail)]];
  quads(k, k.lod ? faces.slice(0, 1) : faces, trim);
  if (k.lod) return;
  const urns = s.part === 'gallery' || s.part === 'bow' ? s.columns : s.part === 'rearWing' ? s.pilasters : [];
  for (const t of urns) { const [x, , z] = P(t, -0.2, 0); cone(k, x, z, Y.rail, Y.rail + 0.75, 0.2, 0.42, 5, trim); cone(k, x, z, Y.rail + 0.75, Y.rail + 0.95, 0.42, 0.1, 5, trim); }
}

/** Dvořákova síň: zdi s malovanými poli, měděná střecha, plošina s černozlatou mříží */
function hall(k: TowerKit): void {
  skirt(k, HALL, Y.cornice, HALL, Y.hall - 0.8, stone);
  if (k.lod) skirt(k, HALL, Y.hall - 0.8, HALL_EAVES, Y.hall, trim); else { skirt(k, HALL, Y.hall - 0.8, HALL_EAVES, Y.hall - 0.5, trim); skirt(k, HALL_EAVES, Y.hall - 0.5, HALL_EAVES, Y.hall, trim); }
  const top = PLATEAU, rings: [XZ[], number][] = k.lod ? [[HALL_EAVES, Y.hall], [PLATEAU, Y.plateau]] : [[HALL_EAVES, Y.hall], [lerp(HALL_EAVES, PLATEAU, 0.5), Y.hall + 1.75], [PLATEAU, Y.plateau]];
  for (let i = 1; i < rings.length; i++) skirt(k, rings[i - 1][0], rings[i - 1][1], rings[i][0], rings[i][1], copper);
  skirt(k, top, Y.plateau, top, Y.crownRail - 0.35, iron); lid(k, top, Y.crown, lead);
  if (!k.lod) for (const [x, z] of PLATEAU) k.prism(x, z, 0.2, 4, Y.crownRail - 0.35, Y.crownRail + 0.25, gold, 0.1);
  for (const [x, z] of MASTS) cone(k, x, z, Y.crown, Y.mast, 0.12, 0, 3, gold);
  for (const [x, z] of PIERS) { block(k, x, z, 1.7, 1.7, Y.hall, Y.pier, stone); if (!k.lod) k.box(x, z, 2, 2, Y.pier - 0.45, Y.pier, trim); }
  for (let i = 1; i < HALL.length; i++) {
    const a = HALL[i], b = HALL[(i + 1) % HALL.length], { u, v, yaw, len } = frame(a, b), n = Math.max(1, Math.round(len / 5.2));
    if (len < 3.2) continue; // krajní pole čela jsou hladká
    if (k.lod && n > 1) { const m = k.add(new THREE.PlaneGeometry(len * 0.86, 2.6), relief); m.rotation.y = yaw; m.position.set(a[0] + len / 2 * u + 0.05 * v, 24.5, a[1] + len / 2 * v - 0.05 * u); continue; }
    for (let j = 0; j < n; j++) { const t = (j + 0.5) / n * len, m = k.add(new THREE.PlaneGeometry(len / n * 0.78, 3.2), relief); m.rotation.y = yaw; m.position.set(a[0] + t * u + 0.05 * v, 24.5, a[1] + t * v - 0.05 * u); }
  }
}

/** galerie: měděné střechy nad ochozy, světlík, nástavby nároží a mansarda zadního rizalitu */
function gallery(k: TowerKit): void {
  const R = ROOF, D = R.dome, [ax] = R.apex, [c0, , c2] = R.curb;
  skirt(k, R.out, Y.cornice + 0.3, R.curb, Y.curb, lead);
  skirt(k, R.curb, Y.curb, R.curb, Y.glass, stone);
  k.hipRoof(ax, (c0[1] + c2[1]) / 2, c2[0] - c0[0], c2[1] - c0[1], R.glassRidge, Y.glass, Y.glassTop, pane, true);
  skirt(k, R.link, Y.cornice, R.link, R.linkY, stone); k.hipRoof(0, (R.link[0][1] + R.link[2][1]) / 2, 27, 10.2, 18, R.linkY, R.linkTop, lead);
  skirt(k, R.studio, Y.cornice, R.studio, R.studioTop, pane); lid(k, R.studio, R.studioTop, pane);
  const rings = k.lod ? [DOME[0], DOME[2], DOME[4]] : DOME;
  for (let i = 1; i < rings.length; i++) skirt(k, lerp(D.p, D.top, rings[i - 1][0]), rings[i - 1][1], lerp(D.p, D.top, rings[i][0]), rings[i][1], copper);
  if (k.lod) { const q = outset(D.top, 0.35); skirt(k, q, Y.dome, q, Y.domeTop, iron); lid(k, q, Y.domeTop, iron); } else k.poly(flatten(outset(D.top, 0.35)), Y.dome, Y.domeTop, iron);
  for (const p of ATTICS) {
    const cx = (p[0][0] + p[2][0]) / 2, cz = (p[0][1] + p[2][1]) / 2;
    if (k.lod) skirt(k, p, Y.cornice, p, Y.attic, stone); else { skirt(k, p, Y.cornice, p, Y.attic - 0.5, stone); skirt(k, p, Y.attic - 0.5, outset(p, 0.3), Y.attic, trim); }
    k.hipRoof(cx, cz, 7.2, 7.4, 0, Y.attic, Y.atticTop, copper);
    if (!k.lod) for (let i = 0; i < 4; i++) { const f = frame(p[i], p[(i + 1) % 4]), m = k.add(new THREE.PlaneGeometry(3.6, 1.1), relief); m.rotation.y = f.yaw; m.position.set(p[i][0] + f.len / 2 * f.u + 0.05 * f.v, 22.2, p[i][1] + f.len / 2 * f.v - 0.05 * f.u); }
  }
}

/** schodiště, sedící sochy, kandelábry, říční portik se lvy a krytý nájezd */
function forecourt(k: TowerKit): void {
  const s = STEPS, low = -k.under, r = RIVER, c = COACH;
  const X = s.x, n = k.lod ? 0 : 14, d = (s.end - s.top) / 14, h = (Y.string - s.foot) / 14, treads = [[-X, Y.string, s.top, X, Y.string, s.top, X, Y.string, 45.4, -X, Y.string, 45.4], [-X, low, s.end, X, low, s.end, X, s.foot, s.end, -X, s.foot, s.end]];
  if (k.lod) treads.push([-X, s.foot, s.end, X, s.foot, s.end, X, Y.string, s.top, -X, Y.string, s.top]);
  for (let i = 0; i < n; i++) { const z = s.top + i * d, y = Y.string - (i + 1) * h; treads.push([-X, y, z, X, y, z, X, y + h, z, -X, y + h, z], [-X, y, z + d, X, y, z + d, X, y, z, -X, y, z]); }
  quads(k, treads, granite);
  for (const e of [-1, 1]) {
    block(k, e * s.plinth, (s.plinthZ[0] + s.plinthZ[1]) / 2, 2.2, s.plinthZ[1] - s.plinthZ[0], low, Y.string + 0.3, trim);
    cone(k, e * s.plinth, 50.2, Y.string + 0.3, k.lod ? 7.5 : 6, 0.95, k.lod ? 0 : 0.55, k.lod ? 4 : 5, bronze); if (!k.lod) { cone(k, e * s.plinth, 49.9, 6, 7, 0.5, 0.3, 5, bronze); cone(k, e * s.plinth, 49.9, 6.9, 7.5, 0.24, 0.1, 5, bronze); }
  }
  for (const [x, z] of LAMPS) {
    if (k.lod) { cone(k, x, z, low, 3.4, 1.1, 0.9, 3, pedestal); cone(k, x, z, 3.4, 11.4, 0.55, 0.5, 3, shaft); cone(k, x, z, 4.1, 4.65, 0.4, 1.9, 3, wreath); cone(k, x, z, 11.4, Y.lamp, 0.6, 0, 3, bronze); continue; }
    k.box(x, z, 1.7, 1.7, low, 3.4, pedestal); k.prism(x, z, 0.45, 8, 3.4, 10.6, shaft, 0.36); k.prism(x, z, 0.4, 6, 10.6, 11.4, shaft, 0.75);
    k.prism(x, z, 0.45, 8, 4.1, 4.65, wreath, 1.9);
    for (let i = 0; i < 10; i++) { const low = i < 6, a = i / (low ? 6 : 4) * Math.PI * 2, q = low ? 1.65 : 0.85, y = low ? 4.75 : 5.7; cone(k, x + Math.sin(a) * q, z + Math.cos(a) * q, y, y + 0.55, 0.15, 0.27, 3, '#e6dcc0'); }
    figure(k, x, z, 11.4, Y.lamp - 11.4); quads(k, [[x - 0.2, 12.9, z - 0.1, x - 1.1, 14, z - 0.5, x - 0.9, 12.9, z - 0.5, x - 0.2, 12.4, z - 0.1], [x + 0.2, 12.4, z - 0.1, x + 0.9, 12.9, z - 0.5, x + 1.1, 14, z - 0.5, x + 0.2, 12.9, z - 0.1]], bronze);
  }
  // říční portik: čtyři bosované sloupy nesou balkon, schody mezi lvy
  const rx = (r.x0 + r.x1) / 2, rz = (r.z0 + r.z1) / 2, rw = r.x0 - r.x1, rd = r.z1 - r.z0;
  k.box(rx, rz, rw, rd, Y.porch, Y.floor, trim);
  quads(k, [[r.step, 0, r.z0, r.step, 0, r.z1, r.x0 - 0.6, Y.string, r.z1, r.x0 - 0.6, Y.string, r.z0]], granite);
  quads(k, [[r.step, 0, r.z1, r.step, low, r.z1, r.x0, low, r.z1, r.x0 - 0.6, Y.string, r.z1], [r.x0 - 0.6, Y.string, r.z0, r.x0, low, r.z0, r.step, low, r.z0, r.step, 0, r.z0]], granite);
  for (const z of r.columns) { cone(k, r.x1 + 0.7, z, low, Y.porch, 0.62, 0.55, k.lod ? 3 : 8, shaft); }
  quads(k, [[r.x1, Y.floor, r.z0, r.x1, Y.floor, r.z1, r.x1, Y.floor + 1, r.z1, r.x1, Y.floor + 1, r.z0], ...(k.lod ? [] : [[r.x1 + 0.05, Y.floor + 1, r.z0, r.x1 + 0.05, Y.floor + 1, r.z1, r.x1 + 0.05, Y.floor, r.z1, r.x1 + 0.05, Y.floor, r.z0]])], iron);
  for (const z of r.lions) {
    block(k, r.x1 - 0.9, z, 3.6, 1.6, low, 2.1, granite);
    if (!k.lod) { k.box(r.x1 - 0.6, z, 2.2, 0.8, 2.1, 2.9, bronze); k.prism(r.x1 - 1.6, z, 0.5, 6, 2.3, 3.6, bronze, 0.4); k.box(r.x1 - 1.95, z, 0.9, 0.7, 2.1, 2.4, bronze); }
  }
  // krytý nájezd k 17. listopadu: pilíře s oblouky, nahoře terasa
  const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
  k.box(cx, cz, c.x1 - c.x0, c.z1 - c.z0, Y.porch, Y.floor, rustic);
  { const p = box(c.x0, c.z0, c.x1, c.z1); quads(k, [0, 1, 2].map((i) => { const [a, b] = [p[i], p[i + 1]]; return [a[0], Y.floor, a[1], b[0], Y.floor, b[1], b[0], Y.floor + 1.1, b[1], a[0], Y.floor + 1.1, a[1]]; }), trim); quads(k, [0, 1, 2].map((i) => { const [b, a] = [p[i], p[i + 1]]; return [a[0], Y.floor, a[1], b[0], Y.floor, b[1], b[0], Y.floor + 1.1, b[1], a[0], Y.floor + 1.1, a[1]]; }), trim); }
  for (const z of c.piers) {
    k.box(c.x1 - 0.6, z, 1.2, 1.2, low, Y.porch, rustic);
    if (!k.lod && z < 29) { const m = k.add(new THREE.PlaneGeometry(1.95, 1.2), rustic); m.rotation.y = Math.PI / 2; m.position.set(c.x1 - 0.3, Y.porch - 0.5, z + 1.6); }
  }
}

/** nejhrubší úroveň: zjednodušený obrys, střechy a přístavby; kolize a rozměry stejné jako u podrobnějších */
function far(k: TowerKit): void {
  const low = -k.under, side: XZ[] = [[27.3, -46.55], [27.3, 2.55], [21.35, 2.55], [21.35, 11.15], [27.5, 11.15], [27.5, 37.7], [21.45, 37.7], [21.45, 45.9], [7.3, 46.26]];
  const plan = [...side, ...side.map(([x, z]): XZ => [-x, z]).reverse()], eaves = outset(plan, 0.85), R = ROOF, c = COACH, r = RIVER;
  skirt(k, plan, low, plan, Y.frieze, stone); skirt(k, plan, Y.frieze, eaves, Y.cornice, trim); lid(k, eaves, Y.cornice, trim);
  for (const s of SIDES) if (s.part === 'gallery' || s.part === 'bow') { const f = frame(s.a, s.b), P = (t: number, y: number) => [s.a[0] + t * f.u + 1.1 * f.v, y, s.a[1] + t * f.v - 1.1 * f.u]; quads(k, [[...P(s.len - 0.5, 11.6), ...P(0.5, 11.6), ...P(0.5, 15.6), ...P(s.len - 0.5, 15.6)]], band); }
  skirt(k, R.out, Y.cornice, R.curb, Y.curb, lead); skirt(k, R.curb, Y.curb, R.curb, Y.glass, stone); k.hipRoof(0, R.apex[1] + 0.25, 27.8, 27.1, R.glassRidge, Y.glass, Y.glassTop, pane, true);
  { const p = box(-13, -7.7, 13, 10.9); skirt(k, p, Y.cornice, p, 24, lead); lid(k, p, 24, lead); }
  skirt(k, R.dome.p, Y.cornice, lerp(R.dome.p, R.dome.top, 0.2), 24.2, copper); skirt(k, lerp(R.dome.p, R.dome.top, 0.2), 24.2, R.dome.top, Y.domeTop, copper); lid(k, R.dome.top, Y.domeTop, iron);
  for (const p of ATTICS) { skirt(k, p, Y.cornice, p, Y.attic, stone); k.hipRoof((p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2, 7.2, 7.4, 0, Y.attic, Y.atticTop, copper); }
  const pick = (p: XZ[]): XZ[] => [p[0], p[1], p[2], p[4], p[9], p[11]], hall = pick(HALL), top = pick(PLATEAU);
  skirt(k, hall, Y.cornice, hall, Y.hall, stone); skirt(k, outset(hall, 0.6), Y.hall, top, Y.plateau, copper); skirt(k, top, Y.plateau, top, Y.crownRail - 0.35, iron); lid(k, top, Y.crownRail - 0.35, iron);
  for (const [x, z] of MASTS) cone(k, x, z, Y.crown, Y.mast, 0.2, 0, 3, iron);
  for (const [x, z] of LAMPS) cone(k, x, z, low, Y.lamp, 1.5, 0, 4, shaft);
  // schodiště, říční portik a krytý nájezd jen obrysem
  const slab = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, colour: string) => { const p = box(x0, z0, x1, z1); skirt(k, p, y0, p, y1, colour); lid(k, p, y1, colour); };
  slab(-9.8, 45.4, 9.8, 49.5, low, Y.string, granite); quads(k, [[-9.8, 1, 53.2, 9.8, 1, 53.2, 9.8, Y.string, 49.5, -9.8, Y.string, 49.5]], granite);
  slab(r.step, r.z0, r.x0, r.z1, Y.porch, Y.floor, trim); slab(c.x0, c.z0, c.x1, c.z1, Y.porch, Y.floor + 1.1, trim);
}
/** kolize schodiště, portiku, nájezdu a kandelábrů, ve všech úrovních stejné */
function solids(k: TowerKit): void {
  const s = STEPS, r = RIVER, c = COACH, wall = (x0: number, z0: number, x1: number, z1: number, top: number) => k.wall(flatten(box(x0, z0, x1, z1)), top);
  k.floorAt = stepsFloor;
  k.wall(flatten(PLAN), Y.cornice);
  for (const e of [-1, 1]) wall(e * s.plinth - 1.1, s.plinthZ[0], e * s.plinth + 1.1, s.plinthZ[1], Y.string + 0.3);
  for (const [x, z] of LAMPS) wall(x - 0.9, z - 0.9, x + 0.9, z + 0.9, 4);
  for (const z of r.columns) wall(r.x1 + 0.1, z - 0.6, r.x1 + 1.3, z + 0.6, Y.floor);
  for (const z of r.lions) wall(r.x1 - 2.7, z - 0.8, r.x1 + 0.9, z + 0.8, 3);
  for (const z of c.piers) wall(c.x1 - 1.2, z - 0.6, c.x1, z + 0.6, Y.floor);
}

export function rudolfinum(k: TowerKit): void {
  const plan = flatten(PLAN), low = -k.under;
  solids(k);
  if (k.lod > 1) { far(k); return; }
  if (k.lod) {
    // římsa šikmo z líce k okapu: uzavřená plocha bez podhledu
    skirt(k, PLAN, low, PLAN, Y.band, rustic); skirt(k, PLAN, Y.band, PLAN, Y.frieze, stone); skirt(k, PLAN, Y.frieze, EAVES, Y.cornice, trim); lid(k, EAVES, Y.cornice, trim);
  } else {
    skirt(k, PLAN, low, PLAN, Y.band, rustic); skirt(k, PIANO, Y.floor, PIANO, Y.order, stone);
    k.poly(flatten(outset(PLAN, 0.3)), Y.band, Y.floor, trim);
    k.poly(plan, Y.order, Y.frieze, trim);
    skirt(k, outset(PLAN, 0.12), Y.string - 0.3, outset(PLAN, 0.12), Y.string, trim); skirt(k, outset(PLAN, 0.2), low, outset(PLAN, 0.02), Y.plinth, granite);
    k.poly(flatten(EAVES), Y.frieze, Y.cornice, trim);
  }
  for (const s of SIDES) { rail(k, s); openings(k, s); }
  gallery(k);
  hall(k);
  for (const [x, z] of STATUES) figure(k, x, z, Y.rail, 2.55);
  forecourt(k);
}
