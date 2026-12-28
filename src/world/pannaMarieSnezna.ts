// Exteriér: vysoký chór, nikoli rekonstrukce zamýšleného trojlodí (docs/visuals/panna-marie-snezna.md).
import * as THREE from 'three';
import { PASSAGE_H } from './passageShape';
import type { TowerKit } from './towerModels';

export const SNOW_CHURCH_HEIGHT = { eave: 35.5, ridge: 43.5, finial: 52 } as const;

type Point = [number, number]; // x, z v rámci památky, +x k závěru
const WALL = '#e4dac4', PLASTER = '#e2d3ab', STONE = '#655c4f', EDGE = '#aa9c83';
const TILE = '#ab482c', OLD_TILE = '#6e4234', COPPER = '#6b9583', GOLD = '#c39a3e', DARK = '#303638', GLASS = '#454d50';
const { eave, ridge, finial } = SNOW_CHURCH_HEIGHT;

// Zjednodušený obrys OSM 421231845: západní ústupek kruchty, rovné boky, lomený závěr.
export const WEST = -17.45;
export const CHOIR: Point[] = [
  [WEST, -7.9], [10.45, -7.95], [16.25, -6.29], [18.75, -2.05],
  [18.75, 1.85], [16.15, 6.06], [11.58, 7.95], [WEST, 7.95],
];
export const SANTUS: Point = [10.41, -0.25];
/** osy opěráků; rytmus polí doložený výstupky vedlejšího klášterního obrysu (38842) */
export const SNOW_BAYS = [-17.2, -12.34, -7.47, -2.72, 2.25, 6.91];
export const ROOF_START = -9.65, ROOF_END = 12.35;

function wall(k: TowerKit, ring: Point[], y0: number, y1: number, color: string): void {
  k.poly(ring.flat(), y0, y1, color);
  k.walls.push({ p: ring.flat(), top: y1 });
}

/** Vnější líc článku v souřadnicích fasády (u, výška), kladné o = směrem ven. */
function panel(k: TowerKit, [x, z]: Point, [nx, nz]: Point, o: number, pts: Point[], color: string): void {
  const shape = new THREE.Shape(pts.map(([u, y]) => new THREE.Vector2(u, y)));
  const geo = new THREE.ShapeGeometry(shape).rotateY(Math.atan2(nx, nz)).translate(x + nx * o, 0, z + nz * o);
  k.add(geo, color);
}

const quad = (u0: number, u1: number, y0: number, y1: number): Point[] =>
  [[u0, y0], [u1, y0], [u1, y1], [u0, y1]];

function pointed(w: number, sill: number, top: number, n: number): Point[] {
  // Dva oblouky v horní části, s vrcholem v ose a patkami ve stejné výšce.
  const a = w / 2, rise = a * 1.27, spring = top - rise;
  const c = (rise ** 2 - a ** 2) / (2 * a), r = a + c, angle = Math.acos(c / r);
  const pts: Point[] = [[-a, sill], [a, sill]];
  for (let i = 0; i <= 2 * n; i++) {
    const j = Math.min(i, 2 * n - i), f = angle * j / n;
    pts.push([i <= n ? r * Math.cos(f) - c : c - r * Math.cos(f), spring + r * Math.sin(f)]);
  }
  return pts;
}

/** Okno v hlubokém poli: kamenný oblouk až pod okapem, pod ním bílá výplň a teprve pak kružba. */
function lancet(k: TowerKit, at: Point, normal: Point, width: number, sill: number): void {
  const arch = eave - 2, top = eave - 3.8;
  const n = k.lod === 0 ? 4 : 2;
  panel(k, at, normal, 0.03, pointed(width + 0.5, sill - 0.3, arch, n), STONE);
  panel(k, at, normal, 0.05, pointed(width + 0.02, top - width, arch - 0.42, n), WALL);
  panel(k, at, normal, 0.07, pointed(width - 0.2, sill, top, n), GLASS);
  if (k.lod !== 0) return;
  for (const sign of [-1, 1]) {
    const x = sign * width / 6;
    panel(k, at, normal, 0.09, quad(x - 0.06, x + 0.06, sill, top - width * 0.62), STONE);
    panel(k, at, normal, 0.09, [[x - 0.06, top - width * 0.62], [x + 0.06, top - width * 0.62],
      [0, top - 0.48], [-sign * 0.10, top - 0.48]], STONE);
  }
  for (const t of [0.3, 0.6]) {
    const y = sill + (top - sill) * t;
    panel(k, at, normal, 0.09, quad(-width / 2 + 0.1, width / 2 - 0.1, y, y + 0.09), DARK);
  }
}

/** Opěrák sleduje líc stěny; ustupující dřík má šikmo seříznuté čelo. */
function buttress(k: TowerKit, [x, z]: Point, [nx, nz]: Point, reach: number): void {
  const width = 1.05, base = -k.under, shoulder = 26.4, top = eave - 1.6;
  const p: Point[] = k.lod === 0
    ? [[-0.18, base], [reach, base], [reach, shoulder - 0.7], [reach * 0.70, shoulder],
      [reach * 0.70, top - 1.0], [0.12, top], [-0.18, top]]
    : [[-0.18, base], [reach, base], [reach * 0.68, top - 1.0], [0.12, top], [-0.18, top]];
  const angle = Math.atan2(-nz, nx);
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(p.map(([u, y]) => new THREE.Vector2(u, y))), {
    bevelEnabled: false, depth: width,
  }).translate(0, 0, -width / 2).rotateY(angle).translate(x, 0, z);
  k.add(geo, STONE);
  const foot: Point[] = [[-0.18, -width / 2], [reach, -width / 2], [reach, width / 2], [-0.18, width / 2]];
  k.walls.push({ p: foot.flatMap(([u, v]) => [x + u * nx - v * nz, z + u * nz + v * nx]), top });
}

/** Dlouhé sedlo s valbou nad západním čelem a vějířem nad polygonálním závěrem. */
function roof(k: TowerKit): void {
  const ring = CHOIR.map(([x, z]): Point => [x + (x < 0 ? -0.23 : 0.23), z * 1.027]);
  const pos: number[] = [];
  const W = [ROOF_START, ridge, 0], E = [ROOF_END, ridge, 0];
  const vertex = ([x, z]: Point) => [x, eave, z];
  ring.forEach((p, i) => {
    const a = vertex(p), b = vertex(ring[(i + 1) % ring.length]);
    if (i === 0) pos.push(...b, ...a, ...W, ...b, ...W, ...E);
    else if (i === ring.length - 2) pos.push(...b, ...a, ...E, ...b, ...E, ...W);
    else pos.push(...b, ...a, ...(i === ring.length - 1 ? W : E));
  });
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  k.add(geo, TILE);
  if (k.lod === 2) return;
  k.poly(ring.flat(), eave - 0.38, eave, EDGE);
  if (k.lod === 1) return;
  // Malé větrací vikýře na krytině; na dálku zůstává čistá silueta střechy.
  for (const side of [-1, 1]) for (const x of [-8, -2, 4, 10]) {
    const z = side * 4.9, y = ridge - (ridge - eave) * Math.abs(z) / 8.15;
    k.box(x, z, 0.87, 0.66, y - 0.48, y + 0.27, TILE);
    panel(k, [x, z + side * 0.33], [0, side], 0.015, quad(-0.3, 0.3, y - 0.36, y + 0.13), DARK);
  }
}

const arch = (w: number, sill: number, spring: number, n = 8): Point[] => [
  [-w / 2, sill], [w / 2, sill],
  ...Array.from({ length: n + 1 }, (_, i): Point => [w / 2 * Math.cos(i * Math.PI / n), spring + w / 2 * Math.sin(i * Math.PI / n)]),
];

/** Předsíň s kruchtou: plášť přes část OSM 378876449, kterou vede průchod k vlastním dveřím. */
export const PORCH = { x: -26.88, north: -8.7, south: 9.75, eave: 15.8, top: 21.2 } as const;

function westFront(k: TowerKit): void {
  // Hrana sdílená s OSM 378876449 mezi nádvořím a kruchtou.
  const north: Point = [-18.77084, -6.55280], south: Point = [-18.81711, 6.71438];
  const frontAt = (z: number) => north[0] + (south[0] - north[0]) * (z - north[1]) / (south[1] - north[1]);
  const ring: Point[] = [north, [WEST + 0.2, north[1]], [WEST + 0.2, south[1]], south];
  // Průchod z nádvoří končí ve špaletě. Kolize vede až po zasazených dveřích.
  const doorX = -18.12, halfDoor = 1.7, n: Point = [-1, 0];
  const door: Point[] = [...ring, [frontAt(halfDoor), halfDoor], [doorX, halfDoor],
    [doorX, -halfDoor], [frontAt(-halfDoor), -halfDoor]];
  // Hrubá úroveň špaletu za průchodem nekreslí, kolize zůstává ve všech.
  if (k.lod < 2) wall(k, door, -k.under, 6.9, PLASTER);
  else k.walls.push({ p: door.flat(), top: 6.9 });
  if (k.lod < 2) panel(k, [doorX, 0], n, 0.06, quad(-1.6, 1.6, 0.05, 4.4), '#46362a');

  // Do výšky průchodu jen líc zdí, aby průchod zůstal volný; kolizi u země drží budova z OSM.
  const { x, north: zn, south: zs, eave: low, top } = PORCH, head = PASSAGE_H + 0.2, half = 1.3;
  panel(k, [x, 0], n, 0, quad(zn, -half, -k.under, head), PLASTER);
  panel(k, [x, 0], n, 0, quad(half, zs, -k.under, head), PLASTER);
  const back = WEST + 0.1, mid = (x + back) / 2, long = (back - x) / 2;
  panel(k, [mid, zn], [0, -1], 0, quad(-long, long, -k.under, head), PLASTER);
  panel(k, [mid, zs], [0, 1], 0, quad(-long, long, -k.under, head), PLASTER);
  k.poly([x, zn, back, zn, back, zs, x, zs], head, low, PLASTER);
  // Pultová střecha se zvalbenými boky se opírá o vysokou zeď chóru.
  const o = 0.3, tip = 1.5;
  const A = [x - o, low, zn - o], B = [x - o, low, zs + o], C = [back, low, zs + o], D = [back, low, zn - o];
  const E = [back, top, zn + tip], F = [back, top, zs - tip];
  const roofGeo = new THREE.BufferGeometry().setAttribute('position',
    new THREE.Float32BufferAttribute([...A, ...B, ...F, ...A, ...F, ...E, ...B, ...C, ...F, ...D, ...A, ...E], 3));
  roofGeo.computeVertexNormals();
  k.add(roofGeo, OLD_TILE);
  if (k.lod === 2) return;

  k.box(x + 0.1, (zn + zs) / 2, 0.5, zs - zn + 0.4, low - 0.5, low - 0.06, PLASTER);
  const n8 = k.lod === 0 ? 8 : 4;
  // Portál: ostění po stranách průchodu, nad ním dřevěná výplň oblouku a nástavec se dvěma jehlanci.
  for (const s of [-1, 1]) panel(k, [x, 0], n, 0.05, quad(s < 0 ? -2.1 : half, s < 0 ? -half : 2.1, 0, head), STONE);
  panel(k, [x, 0], n, 0.05, quad(-2.1, 2.1, head, 6.2), STONE);
  panel(k, [x, 0], n, 0.08, arch(3, head, 4.1, n8), '#46362a');
  if (k.lod === 0) panel(k, [x, 0], n, 0.05, [[-1.2, 6.2], [1.2, 6.2], [0.7, 6.9], [0.6, 7.5], [0, 7.9], [-0.6, 7.5], [-0.7, 6.9]], STONE);
  if (k.lod === 0) for (const u of [-1.8, 1.8]) panel(k, [x, 0], n, 0.05, [[u - 0.2, 6.2], [u + 0.2, 6.2], [u, 8]], STONE);
  // Zjednodušená mozaika nad portálem (volné dílo Viktora Foerstera, 1911: File:Panna-Marie-Sněžná-Mosaic-Prague2011a.jpg, Public domain).
  panel(k, [x, 0], n, 0.05, quad(-1.9, 1.9, 10, 14.3), '#879296');
  panel(k, [x, 0], n, 0.065, quad(-1.55, 1.55, 10.35, 13.95), '#497a52');
  panel(k, [x, 0], n, 0.08, quad(-1.4, 1.4, 10.5, 13.8), GOLD);
  if (k.lod === 0) {
    // ozdobné střídání zelených a vínových polí v šedém rámu
    for (const [u, y, col] of [
      [-1.72, 10.22, '#3f7349'], [-1.72, 11.4, '#8c3e3a'], [-1.72, 12.85, '#3f7349'], [-1.72, 14.08, '#8c3e3a'],
      [1.72, 10.22, '#8c3e3a'], [1.72, 11.4, '#3f7349'], [1.72, 12.85, '#8c3e3a'], [1.72, 14.08, '#3f7349'],
      [-0.6, 14.12, '#3f7349'], [0.6, 14.12, '#8c3e3a'], [-0.6, 10.18, '#8c3e3a'], [0.6, 10.18, '#3f7349'],
    ] as [number, number, string][]) panel(k, [x, 0], n, 0.072, quad(u - 0.12, u + 0.12, y - 0.12, y + 0.12), col);
    const disc = (u: number, y: number, r: number, o: number, col: string) =>
      k.add(new THREE.CircleGeometry(r, 8).rotateY(Math.atan2(n[0], n[1])).translate(x + n[0] * o, y, u), col);
    disc(-0.02, 12.92, 0.56, 0.095, '#e2c872');
    disc(0.46, 12.35, 0.34, 0.098, '#e2c872');
    panel(k, [x, 0], n, 0.102, [[-0.58, 10.52], [0.58, 10.52], [0.52, 12.0], [0.22, 13.1], [-0.26, 13.1], [-0.52, 12.15]], '#3f739a');
    panel(k, [x, 0], n, 0.108, [[-0.36, 10.52], [0.34, 10.52], [0.24, 11.7], [-0.28, 11.7]], '#9c594c');
    panel(k, [x, 0], n, 0.112, [[0.18, 10.95], [0.68, 10.95], [0.66, 12.1], [0.24, 12.1]], '#b88c99');
    disc(-0.02, 12.82, 0.19, 0.116, '#d8bca0');
    disc(0.46, 12.35, 0.14, 0.118, '#d8bca0');
  }
  for (const u of [-5.1, 5.1]) {
    panel(k, [x, u], n, 0.05, quad(-0.85, 0.85, 5, 6.8), DARK);
    panel(k, [x, u], n, 0.05, arch(2, 10.4, 13.5, n8), STONE);
    panel(k, [x, u], n, 0.08, arch(1.5, 10.6, 13.5, n8), DARK);
  }
  for (const z of [-7.1, 7.1]) k.box(WEST - 0.5, z, 1, 1.1, low + 3, 32.5, STONE);
  const sides = k.lod === 0 ? 16 : 8;
  k.add(new THREE.CircleGeometry(2.05, sides).rotateY(-Math.PI / 2).translate(WEST - 0.035, 27.1, 0), STONE);
  k.add(new THREE.CircleGeometry(1.7, sides).rotateY(-Math.PI / 2).translate(WEST - 0.06, 27.1, 0), DARK);
  if (k.lod === 0) for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 4, dy = 1.72 * Math.cos(a), dz = 1.72 * Math.sin(a);
    k.beam(new THREE.Vector3(WEST - 0.085, 27.1 - dy, -dz), new THREE.Vector3(WEST - 0.085, 27.1 + dy, dz), 0.11, STONE);
  }
}

export function pannaMarieSnezna(k: TowerKit): void {
  wall(k, CHOIR, -k.under, eave, WALL);
  westFront(k);
  roof(k);
  const [x, z] = SANTUS;
  // Vše matné: sanktusník nesmí založit další dávku ani v dálce, barvu mědi nese geometrie.
  k.lathe([[1.10, 42.8], [0.98, 44.5], [1.40, 44.8], [0.95, 45], [0.95, 46.6],
    [1.40, 46.8], [0.85, 47.4], [1.12, 48.1], [0.95, 48.7], [0.14, 49.6]],
    k.lod === 0 ? 8 : 6, COPPER, 0, x, z);
  k.prism(x, z, 0.10, 4, 49.5, finial, COPPER);
  if (k.lod === 0) k.lathe([[0, 51.1], [0.24, 51.35], [0, 51.6]], 6, GOLD, 0, x, z);
  if (k.lod === 0) for (const [nx, nz] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as Point[]) {
    panel(k, [x, z], [nx, nz], 0.93, quad(-0.3, 0.3, 45.1, 46.5), DARK);
  }

  for (const side of [-1, 1]) {
    const edgeZ = side === 1 ? 7.95 : -7.93, n: Point = [0, side];
    const end = side === 1 ? 11.58 : 10.45;
    const stops = [...SNOW_BAYS, end];
    for (let i = 0; i < stops.length - 1; i++) {
      buttress(k, [stops[i], edgeZ], n, side === 1 ? 1.9 : 1.25);
      if (i > 0 && k.lod < 2) lancet(k, [(stops[i] + stops[i + 1]) / 2, edgeZ], n, 3, 13);
    }
  }

  for (let i = 1; i < 6; i++) {
    const a = CHOIR[i], b = CHOIR[i + 1], dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz), n: Point = [dz / len, -dx / len];
    const [px, pz] = CHOIR[i - 1], l = Math.hypot(a[0] - px, a[1] - pz);
    const nx = n[0] + (a[1] - pz) / l, nz = n[1] - (a[0] - px) / l, h = Math.hypot(nx, nz);
    buttress(k, a, [nx / h, nz / h], 1.35);
    if (k.lod < 2) lancet(k, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n, Math.min(3.1, len - 1.55), 12.4);
  }
  buttress(k, CHOIR[6], [0.28, 0.96], 1.6);
}
