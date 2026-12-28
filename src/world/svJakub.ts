// Staroměstská bazilika sv. Jakuba Většího. Barokní přestavba Jana Šimona Pánka,
// tři štuková pole Ottavia Mosta tu mají jen nefigurální reliéf. Podklady: docs/visuals/sv-jakub.md.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

// Metry v rámci landmarkRules: +x k presbytáři, +z k Jakubské. Zjednodušený vnější obrys
// trojlodí (28517340 a jeho části); žádný opsaný kvádr přes odsazení u presbytáře.
export const LOWER = [
  -37.2, -14.1, -6.19, -13.8, -2.45, -14.03, 2.45, -13.85, 2.42, -7.3,
  9.16, -7.34, 9.13, -12.19, 11.66, -12.32, 11.82, -8.89, 12.52, -8.82, 12.55, -7.11,
  16.27, -7.15, 16.25, -8.96, 17.47, -9.04, 17.5, -7.33, 21.53, -7.43, 21.59, -9.14,
  23.11, -9.19, 23.03, -7.39, 26.76, -7.52, 26.64, -9.35, 27.75, -9.44, 27.78, -7.63,
  31, -7.71, 30.88, -9.53, 31.78, -9.54, 31.69, -7.54, 34.04, -7.45,
  35.2, -8.41, 38.43, -4.57, 38.98, -3.01, 38.98, 0.1, 36.83, 4.62, 35.83, 5.52, 34.58, 3.99,
  32.65, 4.21, 32.87, 7.04, 31.35, 7.19, 31.14, 5.26, 28.71, 5.43, 28.72, 7.34,
  27.4, 7.51, 27.28, 5.59, 23.86, 5.66, 23.96, 7.77, 22.33, 7.92, 22.23, 5.9,
  18.79, 6.16, 18.89, 8.18, 17.37, 8.33, 17.17, 6.31, 13.52, 6.65, 13.69, 10.99,
  2.84, 13.04, -29.76, 13.05, -29.76, 13.46, -37.77, 13.18, -37.94, 12.86, -37.66, 4.95,
  -38.24, 4.69, -38.2, -6.1, -37.39, -6.08,
];
// Severní hodinová věž sdílí zeď s konventem. Líc sleduje lom OSM namísto opsaného kvádru.
export const NORTH = [2.41, -13.34, 9.16, -13.29, 9.16, -7.25, 2.4, -7.25];
// Lom osy kněžiště k severu je vidět v šikmé linii okapů i na hřebeni.
export const HIGH = [-37.08, -6.64, 11.3, -6.73, 31.69, -7.54, 35.22, -6.7,
  36.8, -5.34, 38.27, -2.98, 38.41, -0.25, 37.9, 1.81, 34.82, 3.51, 10.93, 5.39, -37.08, 5.31];
export const H = { aisle: 15, eave: 24.6, ridge: 31.5, west: 39.8, westTop: 50.5, north: 46, northTop: 60.5, stump: 24.5, first: 15.4, second: 25.3 };
// Fotografie 2010 a novější: smetanové průčelí, okrovější boční loď, šedý štuk a pískovcové portály.
const WALL = '#e6d9bb', AISLE = '#d3b98d', LIGHT = '#f1e8d2', STONE = '#a08c70', STUCCO = '#c3b8a2', RELIEF = '#d8ceb9', BASE = '#a39781';
const TILE = '#a35039', COPPER = '#588077', DARK = '#37332e';

// Pata říms věže a průčelí z poměrů na snímku (čtyři výšky na jedné hraně), římsy vrchu podle rastru IPR.
export const WEST = { x: -33.96, z: 9.09, w: 7.53, d: 7.38 }, CLOCK = { x: 5.785, z: -10.29, w: 6.78, d: 6.12 };
export const NORTH_BAY = [-37.23, -9.95];

type Point = [number, number, number];

/** Střešní plochy jsou dvojice pásů a vějíř valby nad polygonálním závěrem. */
export function naveRoofTriangles(): number[] {
  const pos: number[] = [];
  const tri = (a: Point, b: Point, c: Point) => {
    const winding = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
    pos.push(...a, ...(winding > 0 ? c : b), ...(winding > 0 ? b : c));
  };
  const n = HIGH.length / 2;
  const eave = (i: number): Point => [HIGH[2 * i], H.eave, HIGH[2 * i + 1]];
  const ridge: Point[] = [[-37.08, H.ridge, -0.66], [11.1, H.ridge, -0.67], [30.5, H.ridge, -1.85]];
  for (const [a, b, c] of [[0, 1, 2], [10, 9, 8]]) {
    tri(eave(a), eave(b), ridge[1]); tri(eave(a), ridge[1], ridge[0]);
    tri(eave(b), eave(c), ridge[2]); tri(eave(b), ridge[2], ridge[1]);
  }
  for (let i = 2; i < 8; i++) tri(eave(i), eave(i + 1), ridge[2]);
  const west = eave(0), south = eave(n - 1);
  pos.push(...west, ...south, ...ridge[0]); // západní štít (normála −x)
  return pos;
}
function naveRoof(k: TowerKit) {
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(naveRoofTriangles(), 3));
  geo.computeVertexNormals();
  // Hnědočervená krytina ve stejné matné dávce jako omítka.
  k.add(geo, TILE);
}

/** Plochý profil ornamentu nebo výplně v líci −x; [u,y], u roste k jihu. */
function westPanel(k: TowerKit, x: number, z: number, y: number, outline: [number, number][], color: string, depth = 0) {
  const shape = new THREE.Shape(outline.map(([u, h]) => new THREE.Vector2(u, h)));
  const geo = depth
    ? new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
    : new THREE.ShapeGeometry(shape);
  k.add(geo.rotateY(-Math.PI / 2).translate(x, y, z), color);
}

function arched(w: number, h: number, rise: number, steps: number): [number, number][] {
  const pts: [number, number][] = [[-w / 2, 0], [w / 2, 0]];
  for (let i = 0; i <= steps; i++) {
    const a = i * Math.PI / steps;
    pts.push([Math.cos(a) * w / 2, h - rise + Math.sin(a) * rise]);
  }
  return pts;
}

/** Segmentový záklenek na vertikální stěně: podklad ostění a menší tmavá výplň. */
function opening(k: TowerKit, x: number, z: number, y: number, w: number, h: number,
  turn: number, rise: number, color = DARK) {
  const steps = k.lod === 0 ? 5 : 2;
  const panel = (width: number, height: number, arch: number, base: number, offset: number, tint: string) => {
    const shape = new THREE.Shape(arched(width, height, arch, steps).map(([u, v]) => new THREE.Vector2(u, v)));
    k.add(new THREE.ShapeGeometry(shape).translate(0, base, offset).rotateY(turn).translate(x, y, z), tint);
  };
  if (k.lod === 0) panel(w + 0.34, h + 0.32, rise + 0.08, -0.13, 0.035, LIGHT);
  panel(w, h, rise, 0, k.lod ? 0.255 : 0.075, color);
}

/** Kruhové okno v kamenném prstenci; turn otáčí líc z +z. */
function oculus(k: TowerKit, x: number, z: number, y: number, r: number, turn: number) {
  if (k.lod === 2) return;
  const disc = (radius: number, offset: number, tint: string) => k.add(new THREE.CircleGeometry(radius, k.lod ? 6 : 10)
    .scale(1.18, 1, 1).translate(0, 0, offset).rotateY(turn).translate(x, y, z), tint);
  if (k.lod === 0) disc(r + 0.3, 0.05, LIGHT);
  disc(r, k.lod ? 0.28 : 0.09, DARK);
}

/** Lomená slepá arkáda: plochý stín v líci stěny. */
function lancet(k: TowerKit, x: number, z: number, y: number, w: number, h: number, turn: number, color: string) {
  const a = w / 2, rise = w * 0.95;
  const shape = new THREE.Shape([[-a, 0], [a, 0], [a, h - rise], [a * 0.62, h - rise * 0.42], [0, h],
    [-a * 0.62, h - rise * 0.42], [-a, h - rise]].map(([u, v]) => new THREE.Vector2(u, v)));
  k.add(new THREE.ShapeGeometry(shape).translate(0, 0, 0.05).rotateY(turn).translate(x, y, z), color);
}

/** Římsa krytá prejzy: omítaný profil a tašková hrana, obejde věž nebo jen líc. */
function tiled(k: TowerKit, x: number, z: number, w: number, d: number, y: number) {
  k.box(x, z, w, d, y - 0.5, y, LIGHT);
  if (k.lod === 0) k.box(x, z, w + 0.3, d + 0.3, y, y + 0.16, TILE);
}

function crown(k: TowerKit, x: number, z: number, top: number, crownTop: number, r: number) {
  const height = crownTop - top;
  // Všechny LOD a zástupce mají shodnou siluetu. Prstence bání a lucerny sdílejí hrany.
  const profile = (points: [number, number][], color: string) => {
    const p = points.map(([fraction, h]) => new THREE.Vector2(fraction * r, top + h * height));
    k.add(new THREE.LatheGeometry(p, 8, Math.PI / 8).translate(x, 0, z), color);
  };
  profile([[1.18, 0], [0.92, 0.04], [0.97, 0.12], [0.86, 0.22], [0.42, 0.31], [0.38, 0.36]], COPPER);
  profile([[0.46, 0.36], [0.34, 0.38], [0.34, 0.5], [0.46, 0.53]], '#3a544c');
  profile([[0.46, 0.53], [0.36, 0.56], [0.4, 0.62], [0.12, 0.69], [0.05, 0.74]], COPPER);
  profile([[0.03, 0.74], [0.03, 0.88], [0.12, 0.91], [0.03, 0.94], [0, 1]], '#a08a4c');
}

function westTower(k: TowerKit) {
  const { x, z, w, d } = WEST;
  k.box(x, z, w, d, -k.under, H.west, WALL);
  k.box(x, z, w + 0.7, d + 0.7, H.west - 0.4, H.west, LIGHT);
  crown(k, x, z, H.west, H.westTop, 3.32);
  tiled(k, x, z, w + 0.62, d + 0.62, H.first);
  tiled(k, x, z, w + 0.5, d + 0.5, H.second);
  if (k.lod === 2) return;
  k.box(x, z, w + 0.3, d + 0.3, 29.9, 30.25, LIGHT);
  for (const [fx, fz, turn] of [[x - w / 2, z, -Math.PI / 2], [x, z + d / 2, 0], [x + w / 2, z, Math.PI / 2], [x, z - d / 2, Math.PI]]) {
    // Zvukové okno se segmentovým záklenkem a hnědými žaluziemi.
    opening(k, fx, fz, 33.2, 1.75, 3, turn, 0.45, '#5d4432');
    if (turn > 0) continue; // východní a severní líc kryje pod korunní částí střecha lodi
    oculus(k, fx, fz, 27.1, 0.55, turn);
    lancet(k, fx, fz, H.first + 0.3, 2.7, 5.6, turn, '#d2c09c');
    lancet(k, fx + Math.sin(turn) * 0.03, fz + Math.cos(turn) * 0.03, H.first + 0.3, 2.35, 5.3, turn, WALL);
    // Dolní díl věže předstupuje o tloušťku zdi pod římsou.
    oculus(k, fx - (turn ? 0.12 : 0), fz + (turn ? 0 : 0.55), 13.3, 0.6, turn);
  }
  opening(k, x, z + d / 2 + 0.55, 5.1, 2.05, 2.9, 0, 0.9);
}

function clockTower(k: TowerKit) {
  const { x, z, w, d } = CLOCK, mid = H.north - 8.6;
  k.poly(NORTH, -k.under, H.north, WALL);
  k.box(x, z, w + 0.6, d + 0.6, H.north - 0.4, H.north, LIGHT);
  k.box(x, z, w + 0.4, d + 0.4, mid - 0.35, mid, LIGHT);
  crown(k, x, -10.24, H.north, H.northTop, 2.75);
  if (k.lod === 2) return;
  for (const [fx, fz, turn, along] of [[x - w / 2, z, -Math.PI / 2, d], [x + w / 2, z, Math.PI / 2, d], [x, z + d / 2, 0, w], [x, z - d / 2, Math.PI, w]]) {
    // Trojice hrotitých slepých oken ve dvou patrech; na severu a jihu je nahoře ciferník.
    const clock = turn === 0 || turn === Math.PI;
    for (let i = -1; i <= 1; i++) {
      const u = i * along * 0.235, lx = fx + Math.cos(turn) * u, lz = fz - Math.sin(turn) * u;
      lancet(k, lx, lz, mid + 0.35, along * 0.15, 7.2, turn, '#d6c194');
      if (k.lod === 0) lancet(k, lx, lz, mid - 8.1, along * 0.15, 7, turn, '#d6c194');
    }
    if (!clock) continue;
    const plate = (r: number, off: number, tint: string) => k.add(new THREE.PlaneGeometry(2 * r, 2.15 * r)
      .translate(0, 0, off).rotateY(turn).translate(fx, H.north - 3.7, fz), tint);
    plate(1.75, 0.16, '#23262b');
    if (k.lod === 0) {
      const hands = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
        -0.09, 0, 0, 0.09, 0, 0, -0.95, 0.85, 0, 0, -0.09, 0, 0.75, 0.6, 0, 0, 0.09, 0], 3));
      hands.computeVertexNormals();
      k.add(hands.translate(0, 0, 0.2).rotateY(turn).translate(fx, H.north - 3.7, fz), LIGHT);
      k.add(new THREE.RingGeometry(1.25, 1.5, 12).translate(0, 0, 0.19).rotateY(turn).translate(fx, H.north - 3.7, fz), '#8d8a7c');
    }
  }
}

/** Obrys štukového pole: rozevřené dole kolem okna, k vrcholu užší. Jen shluk hmot, bez postav (Ultra). */
export const reliefOutline = (rx: number, h: number): [number, number][] => {
  const half: [number, number][] = [[0.55, 0.0], [0.95, 0.05], [1, 0.15], [0.84, 0.24], [0.9, 0.36], [0.76, 0.46],
    [0.86, 0.58], [0.8, 0.72], [0.55, 0.82], [0.5, 0.92], [0.2, 1]];
  return [...half.map(([u, v]): [number, number] => [u * rx, v * h]),
    ...half.slice().reverse().map(([u, v]): [number, number] => [-u * rx * 0.96, v * h])];
};

/** Oblý obrys štukového pole s mělkými laloky: dole širší kolem okna, k vrcholu užší. Bez postav. */
export const stuccoOutline = (rx: number, h: number, n: number, lobes = 0): [number, number][] => Array.from({ length: n }, (_, i) => {
  const a = i * 2 * Math.PI / n, v = 0.5 + 0.5 * Math.sin(a);
  const r = 1 - lobes * Math.abs(Math.cos(3 * (a + Math.PI / 2)));
  return [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75 * rx * (1.02 - 0.4 * v * v) * r, h / 2 + (v - 0.5) * h * r];
});

/** Mělký oblý štuk v líci −x: prstence od obrysu (hloubka 0) k mírně vypouklému středu, normály přes hrany hladké. */
function stucco(k: TowerKit, x: number, z: number, y: number, outline: [number, number][], depth: number, color: string, rings: number[]) {
  const n = outline.length, cy = outline.reduce((sum, p) => sum + p[1], 0) / n, pos: number[] = [], index: number[] = [];
  for (const f of [0, ...rings]) for (const [u, v] of outline) pos.push(u * (1 - f), cy + (v - cy) * (1 - f), depth * Math.sin(f * Math.PI / 2));
  pos.push(0, cy, depth);
  for (let r = 0; r < rings.length; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + (i + 1) % n; index.push(a, b, b + n, a, b + n, a + n);
  }
  for (let i = 0; i < n; i++) index.push(rings.length * n + i, rings.length * n + (i + 1) % n, pos.length / 3 - 1);
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(index);
  geo.computeVertexNormals(); k.add(geo.rotateY(-Math.PI / 2).translate(x, y, z), color);
}

const rect = (u0: number, u1: number, y0: number, y1: number): [number, number][] => [[u0, y0], [u1, y0], [u1, y1], [u0, y1]];

function portalBay(k: TowerKit, z: number, x: number, w: number, y: number, h: number) {
  // Portál z pískovce s nadpražím, nad ním štukové pole Ottavia Mosta s vloženým oknem.
  k.box(x + 0.1, z, 0.62, w + 1.3, 0, w * 1.42 + 0.7, STONE);
  // Dvoukřídlá vrata: rám křídel, kazety a spára.
  const top = w * 1.42;
  westPanel(k, x - 0.26, z, 0, rect(-w / 2, w / 2, 0, top), k.lod ? '#3f2f25' : '#54402f');
  if (k.lod === 0) {
    for (const e of [-1, 1]) for (const [y0, y1] of [[0.25, top * 0.36], [top * 0.36 + 0.18, top - 0.2]]) {
      const u = [e * 0.14, e * (w / 2 - 0.14)].sort((p, q) => p - q); westPanel(k, x - 0.31, z, 0, rect(u[0], u[1], y0, y1), '#382a20');
    }
    westPanel(k, x - 0.31, z, 0, rect(-0.03, 0.03, 0, top), '#1f1813');
  }
  k.box(x, z, 1.05, w + 1.8, w * 1.42 + 0.7, w * 1.42 + 1.1, STONE);
  const field = k.lod ? stuccoOutline(w * 0.86, h, 12) : stuccoOutline(w * 0.9, h, 24, 0.07);
  stucco(k, x - 0.01, z, y, field, 0.12, STUCCO, k.lod ? [0.25] : [0.15]);
  if (k.lod === 0) {
    // Kartuše nad oknem: světlejší lem podél obrysu a oválný medailon. Skoro v rovině zdi.
    const oval = (rx: number, ry: number): [number, number][] => Array.from({ length: 10 }, (_, i) => [Math.cos(i * Math.PI / 5) * rx * w, (0.68 + Math.sin(i * Math.PI / 5) * ry) * h]);
    const band = (outer: [number, number][], inner: [number, number][], o: number) => {
      const pos = outer.flatMap((_, i) => {
        const h0 = (i || outer.length) - 1, [a, b, c, d] = [outer[h0], outer[i], inner[i], inner[h0]];
        return [a, b, c, a, c, d].flatMap(([u, v]) => [u, v, o]);
      });
      const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals(); k.add(geo.rotateY(-Math.PI / 2).translate(x, y, z), RELIEF);
    };
    const scale = (f: number): [number, number][] => field.map(([u, v]) => [u * f, h * 0.5 + (v - h * 0.5) * f]);
    band(scale(0.93), scale(0.83), 0.07); band(oval(0.33, 0.13), oval(0.25, 0.095), 0.14);
  }
  opening(k, x - 0.13, z, y + 0.35, w * 0.72, h * 0.3, -Math.PI / 2, w * 0.3);
}

/** Pilastr bez skrytých stran: líc a dvě boční hrany. */
function pilaster(k: TowerKit, x: number, z: number, w: number, y0: number, y1: number) {
  const a = z - w / 2, b = z + w / 2, back = x + 0.2;
  const quad = (p: Point, q: Point) => [p[0], y0, p[2], q[0], y0, q[2], q[0], y1, q[2], p[0], y0, p[2], q[0], y1, q[2], p[0], y1, p[2]];
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
    ...quad([back, 0, a], [x, 0, a]), ...quad([x, 0, a], [x, 0, b]), ...quad([x, 0, b], [back, 0, b])], 3));
  geo.computeVertexNormals();
  k.add(geo, LIGHT);
}

function facade(k: TowerKit) {
  const face = -38.24, cz = -0.64;
  k.box(-37.52, cz, 1.44, 11.45, -k.under, H.second, WALL);
  // Štítový nástavec za trojúhelným frontonem: římsa s atikou a segment s volutami po stranách.
  westPanel(k, -37.6, cz, H.second,
    [[-5.7, 0], [5.7, 0], [5.5, 2.6], [4.3, 3.1], [3.7, 4.4], [3.5, 6], [2.2, 7.2], [0, 7.7], [-2.2, 7.2], [-3.5, 6], [-3.7, 4.4], [-4.3, 3.1], [-5.5, 2.6]], WALL, 0.4);
  k.box(face + 0.25, cz, 1.5, 12, H.first + 0.2, H.first + 1.1, LIGHT);
  k.box(face + 0.2, cz, 1.9, 12.4, H.first + 1.1, H.first + 1.3, k.lod === 0 ? TILE : LIGHT);
  k.box(face + 0.25, cz, 1.2, 11.9, H.second - 0.9, H.second, LIGHT);
  westPanel(k, face + 0.3, cz, H.second, [[-5.95, 0], [5.95, 0], [0, 2.3]], LIGHT, 0.45);
  if (k.lod === 2) return;
  if (k.lod === 0) {
    westPanel(k, face - 0.16, cz, H.second + 0.35, [[-4.4, 0], [4.4, 0], [0, 1.6]], WALL);
    // Tašky na šikmých hranách frontonu.
    for (const side of [-1, 1]) westPanel(k, face + 0.3, cz, H.second,
      side > 0 ? [[0, 2.3], [6.2, 0], [6.2, 0.2], [0, 2.52]] : [[-6.2, 0], [0, 2.3], [0, 2.52], [-6.2, 0.2]], TILE, 0.62);
    westPanel(k, -38.0, cz, H.second + 5, [[-3.1, 0], [3.1, 0], [2, 1.1], [0, 1.6], [-2, 1.1]], LIGHT, 0.14);
  }
  // Dvojice pilastrů nese v obou patrech střední pole, krajní pole jen ploché lizény.
  for (const u of [-5.15, -3.7, 3.7, 5.15]) {
    pilaster(k, face - 0.2, cz + u, 1.05, 0.9, H.first - 0.9);
    pilaster(k, face - 0.2, cz + u, 0.95, H.first + 1.3, H.second - 1.7);
    if (k.lod === 0) {
      k.box(face - 0.06, cz + u, 0.62, 1.3, H.first - 2.1, H.first - 0.7, STUCCO);
      k.box(face - 0.04, cz + u, 0.5, 1.15, H.second - 1.75, H.second - 0.9, STUCCO);
      k.box(face - 0.02, cz + u, 0.6, 1.25, 0, 0.9, BASE);
    }
  }
  portalBay(k, cz, face, 2.6, 5.35, 8);
  portalBay(k, NORTH_BAY[1], NORTH_BAY[0] - 0.12, 1.75, 4.8, 7);
  portalBay(k, WEST.z, WEST.x - WEST.w / 2 - 0.1, 1.75, 4.8, 7);
  tiled(k, NORTH_BAY[0] + 0.2, NORTH_BAY[1] - 0.05, 0.9, 7.9, H.first);
  oculus(k, NORTH_BAY[0], NORTH_BAY[1], 13.3, 0.6, -Math.PI / 2);
  opening(k, face, cz, H.first + 2.1, 2.4, 4.7, -Math.PI / 2, 1.15);
  if (k.lod === 0) k.box(face, cz, 0.8, 3.7, H.first + 7.1, H.first + 7.45, LIGHT);
}

// Pult jižní lodi: dlaždice na ustupujícím těle, nikoli jednolitý plochý blok.
// Severní pult vystupuje až k okapu hlavní lodi, prostor mezi věží a zvonicí kryje strmější pult.
const lean = (x0: number, x1: number, z0: number, y0: number, z1: number, y1: number, x2 = x1): number[] =>
  [x0, y0, z0, x1, y0, z0, x2, y1, z1, x0, y0, z0, x2, y1, z1, x0, y1, z1];
export const LEAN_ROOFS = [...lean(-30, 5, 13, 15.02, 5.3, 19.1), ...lean(2.4, -30, -14, 15.02, -6.7, 24.5), ...lean(-29.85, -36.95, -14.06, 24.5, -6.4, 29.3)];
export const LEAN_SIDES = [-36.95, 24.5, -6.4, -29.85, 24.5, -6.4, -29.85, 29.3, -6.4, -36.95, 24.5, -6.4, -29.85, 29.3, -6.4, -36.95, 29.3, -6.4, -29.85, 24.5, -14.06, -29.85, 29.3, -6.4, -29.85, 24.5, -6.4, -36.95, 24.5, -14.06, -36.95, 24.5, -6.4, -36.95, 29.3, -6.4, 2.4, 15, -14, 2.4, 24.5, -6.7, 2.4, 15, -6.7];

export function svJakub(k: TowerKit): void {
  // Západní díl s věží je smetanový jako průčelí, zbytek boční lodi okrový.
  k.poly([...LOWER.slice(0, 2), -29.8, -14.03, ...LOWER.slice(-14)], -k.under, H.aisle, WALL);
  k.poly([-29.8, -14.03, ...LOWER.slice(2, -14)], -k.under, H.aisle, AISLE);
  k.poly(HIGH, H.aisle - 0.1, H.eave, WALL);
  k.wall(LOWER, H.aisle);
  k.wall(HIGH, H.eave);
  naveRoof(k);
  k.box(-33.4, -10.36, 7.1, 7.4, -k.under, H.stump, WALL);
  k.wall([-36.95, -14.06, -29.85, -14.06, -29.85, -6.66, -36.95, -6.66], H.stump);
  westTower(k);
  clockTower(k);
  k.wall([-37.725, 5.4, -30.195, 5.4, -30.195, 12.78, -37.725, 12.78], H.west);
  k.wall(NORTH, H.north);
  facade(k);
  const side = (faces: number[]) => {
    const roof = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(faces, 3));
    roof.computeVertexNormals(); return roof;
  };
  k.add(side(LEAN_ROOFS), TILE);
  k.add(side(LEAN_SIDES), WALL);
  if (k.lod === 2) return;

  // Nad jižní lodí kruhová okna; v chóru štíhlá okna.
  for (const side of [-1, 1]) {
    const turn = side > 0 ? 0 : Math.PI;
    for (let i = 0; i < 6; i++) {
      const x = -26.3 + i * 6.6;
      if (side > 0) oculus(k, x, 5.36, 21.7, 0.85, turn);
      if (k.lod === 0 && side > 0 && x < 3) {
        opening(k, x, 13.05, 4.35, 2.7, 3.25, turn, 1.15);
        opening(k, x, 13.05, 9.1, 2.9, 4.5, turn, 1.32);
      }
    }
    for (const x of side > 0 ? [16.25, 21, 25.85, 30.2] : [14.8, 19.9, 24.85, 29.5]) {
      const z = side > 0 ? 5.39 - (x - 10.93) * 0.0792 : -6.73 - (x - 11.3) * 0.0397;
      opening(k, x, z, 16.4, 2.25, 6.6, turn + (side > 0 ? 0.079 : -0.04), 1.8);
    }
  }
  if (k.lod === 0) {
    // opěráky presbytáře sahají nad okna, zakončené šikmou krycí deskou
    for (const [x, z] of [[12.3, -8.2], [17.3, -8.3], [22.5, -8.7], [27.2, -8.8], [9.2, 7.8], [14, 7.6], [18.5, 7.3], [23.5, 7], [28.2, 6.6], [32.2, 6.2]])
{
      // Pilíř sahá ke zdi chóru.
      const wall = z > 0 ? 4 : -6.9, outer = z + Math.sign(z) * 0.85;
      k.box(x, (wall + outer) / 2, 1.15, Math.abs(outer - wall), 14.9, 20.6, WALL);
    }
    k.box(-17.05, 12.94, 35, 0.42, 14.52, 14.92, LIGHT);
    k.box(-17.05, 12.96, 35, 0.31, 0.1, 0.78, BASE);
  }
}
