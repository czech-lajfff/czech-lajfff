// Historická fasáda sv. Voršily: půdorys a výšky vycházejí z OSM way 28517376 a části 642220815.
// Reliéfy i sochy jsou obecné siluety; fotografie ani jednotlivá díla se nepřenášejí.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import {
  BACK, BAYS, BIG, CORNERS, EAST, FOOTPRINT, FRONT, GABLE_CENTER, PAIRS, ST_URSULA_EAVE_HEIGHT, ST_URSULA_HEIGHT, WEST, gableOutline, roofTriangles,
  type FrontPoint, type V3,
} from './stUrsulaLayout';

const plaster = '#ddd9d2';
const salmon = '#c98573';
const stone = '#e6e2da';
const paleStone = '#f2efe9';
const roof = '#3e4444';
const tile = '#8d5a49';
const statue = '#554b42';
const portalStone = '#9a8a75';
const shadow = '#4d4743';
const glass = '#363b3d';
const gold = '#d6ad50';

type FacadeFrame = { x: number; z: number; nx: number; nz: number };
/** rovina štítu */
const GABLE: FacadeFrame = { x: GABLE_CENTER, z: -9.88, nx: 0, nz: -1 };

function pointAt(points: FrontPoint[], x: number): FacadeFrame {
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[i + 1];
    if (x >= Math.min(x0, x1) - 1e-6 && x <= Math.max(x0, x1) + 1e-6) {
      const t = (x - x0) / (x1 - x0);
      const dx = x1 - x0, dz = z1 - z0, length = Math.hypot(dx, dz);
      return { x, z: z0 + (z1 - z0) * t, nx: dz / length, nz: -dx / length };
    }
  }
  throw new RangeError(`Bod x=${x} neleží na průčelí.`);
}

function backPointAt(x: number): FacadeFrame {
  const frame = pointAt(BACK, x);
  return { ...frame, nx: -frame.nx, nz: -frame.nz };
}

function markFacade<T extends THREE.Mesh>(mesh: T, frame: FacadeFrame, floor?: 0 | 1): T {
  mesh.userData.facadePlane = { x: frame.x, z: frame.z, nx: frame.nx, nz: frame.nz };
  if (floor !== undefined) mesh.userData.windowFloor = floor;
  return mesh;
}

function shapeArch(width: number, height: number, segment: boolean): THREE.Shape {
  const half = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(half, 0);
  if (segment) {
    const rise = Math.min(0.42, height * 0.18, width * 0.23);
    shape.lineTo(half, height - rise);
    shape.quadraticCurveTo(half * 0.92, height, 0, height);
    shape.quadraticCurveTo(-half * 0.92, height, -half, height - rise);
  } else {
    const radius = half;
    const spring = height - radius;
    shape.lineTo(half, spring);
    shape.absarc(0, spring, radius, 0, Math.PI, false);
  }
  shape.closePath();
  return shape;
}

function faceShape(k: TowerKit, frame: FacadeFrame, cx: number, y: number, shape: THREE.Shape,
  colour: string, offset: number, floor?: 0 | 1): THREE.Mesh {
  const mesh = k.add(new THREE.ShapeGeometry(shape, k.lod === 0 ? 5 : 3), colour);
  mesh.position.set(cx + frame.nx * offset, y, frame.z + frame.nz * offset);
  mesh.rotation.y = Math.atan2(frame.nx, frame.nz);
  return markFacade(mesh, { ...frame, x: cx }, floor);
}

function boxOnFrame(k: TowerKit, frame: FacadeFrame, cx: number, y0: number, y1: number,
  width: number, depth: number, colour: string, offset: number): THREE.Mesh {
  const box = new THREE.BoxGeometry(width, y1 - y0, depth), index = box.index!.array;
  // zadní stěna leží ve zdi, u vysokých dříků ani podstava a vršek nejsou vidět (pořadí stěn: +x, −x, +y, −y, +z, −z)
  box.setIndex([...index.slice(0, y1 - y0 > 3 ? 12 : 24), ...index.slice(24, 30)]);
  const mesh = k.add(box, colour);
  mesh.position.set(cx + frame.nx * offset, (y0 + y1) / 2, frame.z + frame.nz * offset);
  mesh.rotation.y = Math.atan2(frame.nx, frame.nz);
  return markFacade(mesh, { ...frame, x: cx });
}

/** Plochý, ale přesně rovnoběžný článek pro střední LOD; ušetří objemné kvádry, nečlenění fasády. */
function planeOnFrame(k: TowerKit, frame: FacadeFrame, cx: number, y0: number, y1: number,
  width: number, colour: string, offset: number): THREE.Mesh {
  const mesh = k.add(new THREE.PlaneGeometry(width, y1 - y0), colour);
  mesh.position.set(cx + frame.nx * offset, (y0 + y1) / 2, frame.z + frame.nz * offset);
  mesh.rotation.y = Math.atan2(frame.nx, frame.nz);
  return markFacade(mesh, { ...frame, x: cx });
}

function addOpening(k: TowerKit, frame: FacadeFrame, x: number, y: number, width: number, height: number,
  floor: 0 | 1, segment: boolean, casing = true): void {
  if (k.lod >= 2) return;
  const outer = shapeArch(width + 0.42, height + 0.34, segment);
  if (casing) faceShape(k, frame, x, y - 0.17, outer, paleStone, 0.16, floor).userData.windowAxis = x;
  faceShape(k, frame, x, y, shapeArch(width, height, segment), glass, 0.23, floor).userData.windowAxis = x;
  if (k.lod === 0) {
    boxOnFrame(k, frame, x, y + 0.05, y + height - 0.08, 0.065, 0.07, stone, 0.3).userData.windowAxis = x;
    boxOnFrame(k, frame, x, y + height * 0.54, y + height * 0.54 + 0.065,
      width - 0.12, 0.07, stone, 0.3).userData.windowAxis = x;
    boxOnFrame(k, frame, x, y - 0.29, y - 0.14, width + 0.54, 0.34, paleStone, 0.3).userData.windowAxis = x;
  }
}

function ovalShape(width: number, height: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, width / 2, height / 2, 0, Math.PI * 2, false, 0);
  return shape;
}

function addOval(k: TowerKit, frame: FacadeFrame, x: number, y: number): void {
  if (k.lod >= 2) return;
  faceShape(k, frame, x, y, ovalShape(0.9, 0.64), paleStone, 0.16, 1).userData.windowAxis = x;
  faceShape(k, frame, x, y, ovalShape(0.58, 0.38), glass, 0.23, 1).userData.windowAxis = x;
  if (k.lod === 0) boxOnFrame(k, frame, x, y - 0.035, y + 0.035, 0.58, 0.055, stone, 0.3).userData.windowAxis = x;
}

/** článek průčelí: zblízka kvádr od líce, ve středním LOD jen jeho čelní plocha */
function band(k: TowerKit, frame: FacadeFrame, x: number, y0: number, y1: number, width: number, depth: number, colour: string): void {
  if (k.lod === 0) boxOnFrame(k, frame, x, y0, y1, width, depth, colour, depth / 2 - 0.02);
  else if (k.lod === 1) planeOnFrame(k, frame, x, y0, y1, width, colour, depth);
}
const front = (x: number): FacadeFrame => pointAt(FRONT, x);

function addWindows(k: TowerKit): void {
  if (k.lod >= 2) return;
  const zone = (name: string, build: () => void): void => {
    const first = k.group.children.length; build();
    for (const mesh of k.group.children.slice(first)) mesh.userData.windowZone = name;
  };
  zone('front', () => {
    for (const x of [...BAYS, EAST, WEST, GABLE_CENTER]) {
      addOpening(k, front(x), x, 10.7, x === WEST ? 1.3 : 1.75, 4.3, 1, true);
      if (x !== GABLE_CENTER) { addOval(k, front(x), x, 17); addOpening(k, front(x), x, 4.9, x === WEST ? 1.2 : 1.7, 1.75, 0, true); }
    }
  });
  zone('back', () => { for (const x of [-15, -6, 3, 13]) { addOpening(k, backPointAt(x), x, 4.9, 1.45, 1.75, 0, true); addOpening(k, backPointAt(x), x, 10.9, 1.65, 3.9, 1, true); } });
  zone('side', () => { for (const e of [-1, 1]) for (const z of [-3.6, 2.6]) { const f = { x: e * 20, z, nx: e, nz: 0 }; addOpening(k, f, f.x, 4.9, 1.45, 1.75, 0, true); addOpening(k, f, f.x, 10.9, 1.65, 3.9, 1, true); } });
}

/** pilastr přes jedno i druhé podlaží s patkou, hlavicí a kusem kladí */
function addPilaster(k: TowerKit, x: number, w = 0.95, frame = front(x)): void {
  const parts: [number, number, number, number, string][] = [[0.4, 1.15, 1.2, 0.42, stone], [1.15, 7.2, 1, 0.32, stone], [7.2, 7.6, 1.2, 0.45, paleStone], [7.6, 8.5, 1, 0.34, stone], [9.3, 10, 1.15, 0.42, stone], [10, 16.8, 0.95, 0.32, stone], [16.8, 17.7, 1.2, 0.48, paleStone], [17.7, 19.2, 1, 0.36, stone]];
  for (const [y0, y1, fw, d, c] of k.lod ? parts.filter((_, i) => i === 1 || i === 2 || i === 5 || i === 6) : parts) band(k, frame, x, y0, y1, w * fw, d, c);
}

/** římsa po celém obvodu ulice a po bocích, s krytím z tašek */
function addCornices(k: TowerKit): void {
  const runs: [FacadeFrame, number][] = FRONT.slice(1).map(([x1, z1], i) => { const [x0, z0] = FRONT[i]; return [front((x0 + x1) / 2), Math.hypot(x1 - x0, z1 - z0) + 0.12]; });
  for (const e of [-1, 1]) runs.push([{ x: e * 20, z: -0.4, nx: e, nz: 0 }, 14.3]);
  for (const [f, l] of runs) {
    band(k, f, f.x, 0, 0.42, l, 0.3, portalStone);
    for (const [y, h] of [[8.5, 0.4], [19.2, 0.45]]) {
      band(k, f, f.x, y, y + h, l, 0.34, paleStone);
      if (!k.lod) band(k, f, f.x, y + h, y + h + 0.32, l + 0.3, 0.58, paleStone);
      band(k, f, f.x, y + h + (k.lod ? 0 : 0.32), y + h + 0.46, l + 0.36, 0.64, tile);
    }
  }
  // zalomení říms nad pilastry
  if (!k.lod) for (const [x, w] of [[BIG[0], 1.5], [BIG[1], 1.5], [GABLE_CENTER - 9, 2.7], [GABLE_CENTER + 9, 2.7]]) for (const [y, h] of [[8.5, 0.4], [19.2, 0.45]]) {
    band(k, front(x), x, y, y + h + 0.32, w - 0.2, 0.78, paleStone); band(k, front(x), x, y + h + 0.32, y + h + 0.48, w, 0.88, tile);
  }
}

function addFields(k: TowerKit): void {
  const field = (x: number, y0: number, y1: number, w: number): void => band(k, front(x), x, y0, y1, w, 0.08, salmon);
  for (const x of BAYS) { field(x, 1.3, 7.7, 2.9); field(x, 10, 18.4, 2.9); }
  field(EAST, 1.3, 7.8, 6.4); field(EAST, 10.2, 18.5, 6.4); field(WEST, 1.3, 7.8, 2.6); field(WEST, 10.2, 18.5, 2.6);
  for (const x of CORNERS) { field(x, 1.5, 7, 1.2); field(x, 10.4, 13.2, 1.2); field(x, 13.9, 16.7, 1.2); }
  field(GABLE_CENTER, 1.3, 8.2, 4.2);
  for (const e of [-1, 1]) for (const [y0, y1] of [[10.3, 12.9], [13.4, 16.6]]) field(GABLE_CENTER + e * 1.95, y0, y1, 0.6);
}

/** portál s nikou nad ním a kartuše nad středním oknem */
function addPortal(k: TowerKit): void {
  const c = GABLE_CENTER, f = GABLE;
  band(k, f, c, 0.2, 4, 2.9, 0.3, portalStone); faceShape(k, f, c, 0.25, shapeArch(1.7, 3.5, true), shadow, 0.34);
  band(k, f, c, 4, 4.4, 3.4, 0.55, portalStone);
  faceShape(k, f, c, 4.9, shapeArch(2.2, 3.4, false), paleStone, 0.2); faceShape(k, f, c, 5, shapeArch(1.5, 2.9, false), shadow, 0.26);
  faceShape(k, f, c, 15.55, new THREE.Shape([[-1.35, 0], [1.35, 0], [1.15, 1.6], [0.6, 2.2], [0, 2.75], [-0.6, 2.2], [-1.15, 1.6]].map(([x, y]) => new THREE.Vector2(x, y))), paleStone, 0.24);
  faceShape(k, f, c, 16.75, ovalShape(1.05, 1.35), salmon, 0.28);
  if (k.lod) { k.prism(c, f.z - 0.42, 0.34, 4, 5, 7.2, statue, 0.12); return; }
  for (const e of [-1, 1]) boxOnFrame(k, f, c + e * 1.2, 4.4, 4.8, 0.9, 0.45, portalStone, 0.25);
  boxOnFrame(k, f, c, 0.4, 3.6, 0.06, 0.06, portalStone, 0.36);
  figure(k, c, f.z - 0.4, 5, 1.55, false); band(k, f, c, 8, 8.4, 2, 0.45, paleStone);
}

/** Obecná silueta sochy: roucho, hlava, případně křídla anděla. Není kopií konkrétního díla. */
function figure(k: TowerKit, x: number, z: number, y: number, scale: number, wings = true): void {
  if (k.lod) { k.prism(x, z, 0.3 * scale, 4, y, y + 1.35 * scale, statue, 0.1 * scale); return; }
  k.prism(x, z, 0.32 * scale, 5, y, y + 0.55 * scale, statue, 0.22 * scale);
  k.prism(x, z, 0.22 * scale, 5, y + 0.55 * scale, y + 1.08 * scale, statue, 0.13 * scale);
  const head = k.add(new THREE.SphereGeometry(0.12 * scale, 5, 4), statue); head.position.set(x, y + 1.22 * scale, z);
  if (wings) for (const e of [-1, 1]) { const w = k.add(new THREE.BoxGeometry(0.2 * scale, 0.74 * scale, 0.06 * scale), statue); w.position.set(x + e * 0.22 * scale, y + 0.86 * scale, z + 0.14 * scale); w.rotation.z = e * 0.12; }
}

const gableShape = (): THREE.Shape => { const s = new THREE.Shape(), g = gableOutline(); s.moveTo(-3.6, 0); s.lineTo(3.6, 0); s.lineTo(3.6, 5.9); for (const [cx, cy, x, y] of g) s.quadraticCurveTo(cx, cy, x, y); s.closePath(); return s; };
/** nízké křídlo s volutou mezi štítem a atikou */
function wingShape(): THREE.Shape {
  const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(2.2, 0); s.lineTo(2.2, 1.35); s.quadraticCurveTo(0.7, 1.35, 0, 3); s.closePath();
  return s;
}

function addGable(k: TowerKit): void {
  const c = GABLE_CENTER, base = ST_URSULA_EAVE_HEIGHT, f = GABLE, curve = [6, 3, 2][k.lod];
  // štít je čelem příčné střechy, která sahá k hřebeni
  const shell = k.add(new THREE.ExtrudeGeometry(gableShape(), { depth: 0.5, bevelEnabled: false, curveSegments: curve }), plaster);
  shell.position.set(c, base, f.z + 0.3); shell.rotation.y = Math.PI; shell.userData.gableSilhouette = true;
  const back = f.z + 0.3, hx = 3.3, eave = base + 4.6, top = base + 6.6;
  if (k.lod < 2) k.poly([c - hx, back, c + hx, back, c + hx, -2.5, c - hx, -2.5], base - 0.5, eave, plaster);
  for (const e of [-1, 1]) {
    const a: V3 = [c + e * (hx + 0.2), eave - 0.1, back], b: V3 = [a[0], a[1], -4], t: V3 = [c, top, back], u: V3 = [c, top, -1.5];
    k.add(tris(e < 0 ? [[a, u, t], [a, b, u]] : [[a, t, u], [a, u, b]]), roof);
  }
  // atika s podstavci soch
  for (const e of [-1, 1]) {
    const wing = k.add(new THREE.ExtrudeGeometry(wingShape(), { depth: 0.3, bevelEnabled: false, curveSegments: curve }), e > 0 ? paleStone : paleStone);
    wing.position.set(c + e * 3.5, base, f.z + (e < 0 ? 0.1 : 0.4)); if (e < 0) wing.rotation.y = Math.PI; else { wing.position.z = f.z + 0.1; }
    if (k.lod >= 2) continue;
    const x0 = c + e * 5.6, x1 = c + e * 10.3, m = (x0 + x1) / 2, a = front(m);
    slab(k, a, m, base, base + 1, 4.8, 0.3, plaster); band(k, { ...a, x: m, z: a.z + 0.0 }, m, base + 0.3, base + 0.75, 2.6, 0.06, salmon);
    slab(k, a, m, base + 1, base + 1.12, 4.9, 0.42, tile);
    for (const o of [8.1, 9.7]) { const x = c + e * o, p = front(x); band(k, p, x, base, base + 1.45, 0.85, 0.2, paleStone); figure(k, x, p.z + 0.05, base + 1.45, 1.45); }
    k.prism(c + e * 5.3, f.z - 0.05, 0.3, k.lod ? 4 : 6, base + 1.35, base + 2.2, statue, 0.1);
  }
  if (k.lod >= 2) { k.prism(c, f.z - 0.1, 0.4, 3, base + 7.2, base + 9.2, statue, 0.1); return; }
  const at = (dx: number, y0: number, y1: number, w: number, d: number, col: string): void => band(k, f, c + dx, base + y0, base + y1, w, d, col);
  at(0, 0.1, 0.55, 7.3, 0.42, paleStone);
  for (const e of [-1, 1]) {
    at(e * 3.05, 0.55, 4.55, 0.85, 0.55, stone); at(e * 3.05, 4.55, 5.05, 1.1, 0.66, paleStone);
    at(e * 2.1, 0.55, 4.55, 0.4, 0.4, stone); at(e * 1.4, 0.8, 4.3, 0.8, 0.27, salmon);
    if (!k.lod) for (const y of [2.6]) at(e * 1.4, y, y + 0.1, 0.8, 0.3, stone);
  }
  at(0, 5.05, 5.5, 7.1, 0.5, paleStone); for (const e of [-1, 1]) at(e * 3.05, 5.05, 5.75, 1.3, 0.76, paleStone);
  faceShape(k, f, c, base + 0.7, shapeArch(1.75, 3.9, false), paleStone, 0.32); faceShape(k, f, c, base + 1, shapeArch(1.2, 3.2, false), shadow, 0.36);
  figure(k, c, f.z - 0.5, base + 1, 1.7, false);
  faceShape(k, f, c, base + 6.25, ovalShape(1.9, 1.1), paleStone, 0.26); faceShape(k, f, c, base + 6.25, ovalShape(1.05, 0.7), salmon, 0.3);
  // krytina oblouku štítu
  const edge = gableShape().getPoints(curve).filter((p) => p.y > 5.5), cover: V3[][] = [];
  for (let i = 1; i < edge.length; i++) { const [a, b] = [edge[i - 1], edge[i]], y = base + 0.1, q = (p: THREE.Vector2, z: number, u = 0): V3 => [c - p.x * 1.03, y + p.y + u, z]; for (const t of [[q(a, -10.6), q(b, -9.4), q(b, -10.6)], [q(a, -10.6), q(a, -9.4), q(b, -9.4)], [q(a, -10.6, -0.2), q(b, -10.6, -0.2), q(b, -10.6)], [q(a, -10.6, -0.2), q(b, -10.6), q(a, -10.6)]]) cover.push(t); }
  k.add(tris(cover), tile);
  figure(k, c, f.z + 0.1, base + 7.4, 1.5);
  if (!k.lod) for (const e of [-1, 1]) { k.prism(c + e * 2.6, f.z + 0.05, 0.22, 6, base + 6.9, base + 7.5, statue, 0.1); k.prism(c + e * 2.6, f.z + 0.05, 0.12, 4, base + 7.5, base + 8.2, gold, 0.02); }
}
/** plochy z trojúhelníků, oboustranně viditelné jen podle pořadí vrcholů */
function tris(list: V3[][]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list.flat(2)), 3)); g.computeVertexNormals(); return g;
}
/** kvádr stojící za lícem */
function slab(k: TowerKit, frame: FacadeFrame, x: number, y0: number, y1: number, w: number, d: number, colour: string): void {
  const m = k.add(new THREE.BoxGeometry(w, y1 - y0, d), colour); m.position.set(x, (y0 + y1) / 2, frame.z + 0.15); m.rotation.y = Math.atan2(frame.nx, frame.nz);
}

function addRoof(k: TowerKit): void {
  k.add(tris(roofTriangles(k.lod < 2)), roof).userData.stUrsulaRoof = true;
}

function addEastRoofStar(k: TowerKit, x: number, z: number, y: number): void {
  k.prism(x, z, 0.06, 4, y - 0.1, y + 0.5, statue);
  const points = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.15 : 0.35, t = -Math.PI / 2 + i * Math.PI / 5; return new THREE.Vector2(Math.cos(t) * r, Math.sin(t) * r); });
  const mesh = k.add(new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth: 0.08, bevelEnabled: false }), gold, 0.9);
  mesh.position.set(x, y + 0.8, z); mesh.rotation.y = Math.PI;
}

export function stUrsula(k: TowerKit): void {
  k.poly(FOOTPRINT, -k.under, ST_URSULA_EAVE_HEIGHT, plaster);
  k.walls.push({ p: FOOTPRINT, top: ST_URSULA_EAVE_HEIGHT });
  addRoof(k); addGable(k);
  if (k.lod >= 2) {
    // z dálky drží barvu průčelí jen lososová pole
    for (const [x, w] of [[GABLE_CENTER, 15], [EAST, 6.4]]) planeOnFrame(k, { ...front(x), nx: 0, nz: -1 }, x, 10, 18.4, w, salmon, 0.3);
    return;
  }
  addFields(k); addWindows(k); addCornices(k); addPortal(k); addEastRoofStar(k, 13, -0.6, ST_URSULA_HEIGHT);
  for (const x of [...BIG, ...PAIRS]) addPilaster(k, x);
  for (const x of [10.4, 18.2, 19.4, -15.3, -19.4]) addPilaster(k, x, 0.8);
  for (const e of [-1, 1]) for (const z of [-6.6, 5.6]) addPilaster(k, e * 20, 0.8, { x: e * 20, z, nx: e, nz: 0 });
}
