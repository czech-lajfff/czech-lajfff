// Bazilika sv. Markéty v Břevnově (Kryštof a Kilián Ignác Dientzenhoferovi, 1708–1735): +x k závěru, +z k jihu do klášterního dvora.
// Obrys podle OSM, výšky hřebene, štítů a věže podle IPR 3D, členění podle fotografií. Podklady a meze: docs/visuals/brevnov.md.
import * as THREE from 'three';
import type { TowerKit } from './towerModels';

type P2 = [number, number];
type P3 = [number, number, number];

const WALL = '#e6dfcd', TRIM = '#d9d0ba', STONE = '#a48d6c', BAND = '#75685a', TILE = '#9a4c36';
const GLASS = '#3f464a', DARK = '#2c2a28', DOOR = '#5e2420', COPPER = '#46695c', GILT = '#c89c4a', FIGURE = '#46403a', CREST = '#7d674c';

/** výšky nad patou: okap, hřeben, štíty, vikýře, hrana věže, hrot a kříž */
export const BREVNOV_HEIGHTS = { eaves: 21.8, ridge: 32.3, gable: 32.8, dormer: 28.6, shaft: 33, tip: 56.5, cross: 59 } as const;
const H = BREVNOV_HEIGHTS;
/** osa lodi, líc průčelí, střed jižního štítu, osy prohnutých polí s vikýři a věž */
export const BREVNOV = { axis: -5.6, face: -31.1, gable: -9.05, recess: [-23.5, 5.15] as const, tower: [18.62, -17.63, 10.4, 8.55] as const };
const { axis, face, tower: [tx, tz, tw, td] } = BREVNOV;

/** obrys kostela bez věže; nároží průčelí jsou oblá, dvě pole jižní stěny ustupují */
export const BREVNOV_BODY: P2[] = [
  [0.4, -17.35], [0.4, -15], [13.4, -14.9], [23.85, -14.95], [25.9, -14.8], [27.4, -13.6], [28.2, -10], [28.9, -7.6], [28.9, -4], [28.1, -1.7], [26.2, 1.6], [24, 3.3],
  [11.8, 3.6], [10, 5.2], [7.6, 5.6], [6.95, 3], [3.35, 3.05], [2.6, 5.7], [0.1, 5.3], [-0.6, 6.1],
  [-17.5, 6.1], [-18.1, 5.3], [-20.75, 5.85], [-21.55, 3.25], [-25.4, 3.25], [-26.25, 5.85], [-28.6, 5.3], [-30.2, 4.3], [-31.1, 2.8],
  [face, -13.9], [-30.7, -14.9], [-29.7, -15.9], [-27.6, -16.75], [-23, -17.4]];
/** z dálky bez ústupků a s hrubšími oblouky */
const FAR: P2[] = [[0.4, -17.35], [0.4, -15], [25.9, -14.8], [28.9, -7.6], [28.9, -4], [24, 3.3], [11.8, 3.6], [-0.6, 5.9], [-26.25, 5.9], [-30.2, 4.3], [face, 2], [face, -14], [-27.6, -16.75]];
export const brevnovRing = (lod: number): P2[] => lod === 2 ? FAR : BREVNOV_BODY;

/** obrys posunutý ven o d (rohy na ose úhlu) */
export function outset(ring: readonly P2[], d: number): P2[] {
  return ring.map((p, i) => {
    const a = ring[(i + ring.length - 1) % ring.length], b = ring[(i + 1) % ring.length];
    const n = (s: P2, t: P2): P2 => { const l = Math.hypot(t[0] - s[0], t[1] - s[1]); return [(t[1] - s[1]) / l, -(t[0] - s[0]) / l]; };
    const u = n(a, p), v = n(p, b), k = Math.max(0.5, 1 + u[0] * v[0] + u[1] * v[1]);
    return [p[0] + d * (u[0] + v[0]) / k, p[1] + d * (u[1] + v[1]) / k];
  });
}
const quad = (u0: number, u1: number, y0: number, y1: number): P2[] => [[u0, y0], [u1, y0], [u1, y1], [u0, y1]];

/** plocha v líci stěny: (u, výška), `o` = vysazení ven */
function panel(k: TowerKit, [x, z]: P2, [nx, nz]: P2, o: number, pts: P2[], color: string): void {
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([u, y]) => new THREE.Vector2(u, y))));
  k.add(g.rotateY(Math.atan2(nx, nz)).translate(x + nx * o, 0, z + nz * o), color);
}
/** pravá polovina prohnuté římsy portálu od kraje `a` ke středu `b`, výška `y0`–`y1`, tloušťka `t` */
function hood(a: number, b: number, y0: number, y1: number, t: number, n: number): P2[] {
  const p = Array.from({ length: n + 1 }, (_, i): P2 => { const u = a + (b - a) * i / n; return [u, y0 + (y1 - y0) * Math.sin(Math.PI / 2 * (1 - u / a)) ** 0.9]; });
  return t ? [...p.map(([u, y]): P2 => [u, y + t * 0.2]), ...p.reverse().map(([u, y]): P2 => [u, y - t])] : p;
}
/** okno s půlkruhovým záklenkem */
function round(w: number, sill: number, top: number, n: number): P2[] {
  const r = w / 2, p: P2[] = [[-r, sill], [r, sill]];
  for (let i = 0; i <= n; i++) p.push([r * Math.cos(Math.PI * i / n), top - r + r * Math.sin(Math.PI * i / n)]);
  return p;
}
const oval = (rx: number, ry: number, y: number, n: number): P2[] => Array.from({ length: n }, (_, i) => [rx * Math.cos(2 * Math.PI * i / n), y + ry * Math.sin(2 * Math.PI * i / n)]);

function opening(k: TowerKit, at: P2, n: P2, w: number, sill: number, top: number): void {
  const arc = k.lod ? 3 : 6;
  if (k.lod === 0) { panel(k, at, n, 0.05, round(w + 0.5, sill - 0.05, top + 0.25, arc), TRIM); panel(k, at, n, 0.16, quad(-w / 2 - 0.45, w / 2 + 0.45, sill - 0.35, sill - 0.05), TRIM); }
  panel(k, at, n, 0.09, round(w, sill, top, arc), GLASS);
}
function eye(k: TowerKit, at: P2, n: P2, rx: number, ry: number, y: number, color = GLASS): void {
  if (k.lod === 0) panel(k, at, n, 0.05, oval(rx + 0.24, ry + 0.24, y, 12), TRIM);
  panel(k, at, n, 0.09, oval(rx, ry, y, k.lod ? 6 : 12), color);
}

/** trojúhelníky střechy lícem vzhůru, svislé v pořadí, v jakém přišly */
function roof(k: TowerKit, faces: P3[][], color: string): void {
  const pos: number[] = [];
  for (const f of faces) for (let i = 1; i < f.length - 1; i++) {
    const [a, b, c] = [f[0], f[i], f[i + 1]], up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    pos.push(...a, ...(up < -1e-6 ? c : b), ...(up < -1e-6 ? b : c));
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  k.add(g, color);
}
/** hřeben lodi od průčelí k závěru: ke každé hraně okapu patří nejbližší bod hřebene */
const RIDGE: P2 = [-28.4, 20.8];
/** plochy střechy lícem ven, i svislá nad odskokem severního okapu; první hrana je okap */
export function brevnovRoof(lod: number): P3[][] {
  // hrany ústupků zakrývá římsa, střecha jde rovně přes ně
  const eaves = outset(brevnovRing(lod).filter(([x, z]) => !(z > 2.9 && z < 3.2 && x > -26 && x < 7.2)), 0.75), y = H.eaves;
  const top = ([x]: P2): P3 => [Math.min(RIDGE[1], Math.max(RIDGE[0], x)), H.ridge, axis];
  const out: P3[][] = eaves.map((a, i) => { const b = eaves[(i + 1) % eaves.length], p = top(a), q = top(b), f: P3[] = [[b[0], y, b[1]], [a[0], y, a[1]], p]; if (p[0] !== q[0]) f.push(q); return f; });
  // příčná střecha za jižním štítem: hřeben ve výši lodi, úžlabí k patám štítu
  const g = BREVNOV.gable;
  for (const e of [-1, 1]) { const top: P3 = [g, H.ridge - 0.1, 4.6], foot: P3 = [g + e * 7, y + 0.6, 5.6]; out.push([...(e > 0 ? [top, foot] : [foot, top]), [g, H.ridge, axis]]); }
  return out;
}

/** vlnovka koruny štítu: `w` polovina šířky, `y` vrchol */
export const crown = (w: number, y: number, n: number): P2[] => Array.from({ length: n + 1 }, (_, i) => { const t = 2 * i / n - 1; return [w * t, y - 1.05 * (1 - Math.cos(Math.PI * t)) + 0.35 * t ** 4]; });
/**
 * Vlnovkový štít nad římsou: tělo, vyduté boky k podstavcům soch a vyložená koruna krytá taškami.
 * `at` střed líce, `n` normála; `w` polovina šířky koruny, `foot` polovina šířky paty (0 = vikýř bez vydutých boků).
 */
function gable(k: TowerKit, at: P2, n: P2, w: number, foot: number, y0: number, y1: number, depth: number): void {
  const steps = [10, 6, 2][k.lod], yaw = Math.atan2(n[0], n[1]), arc = crown(w, y1, steps), under = arc.map(([u, y]): P2 => [u, y - 0.95]);
  const put = (pts: P2[], back: number, front: number, color: string) => k.add(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([u, y]) => new THREE.Vector2(u, y))), { depth: front - back, bevelEnabled: false })
    .translate(0, 0, back).rotateY(yaw).translate(at[0], 0, at[1]), color);
  const b = w - 0.65, sideTop = under[0][1] + 0.05, wing: P2[] = foot ? [[b, sideTop], [b + 0.2, sideTop - 2.4], [b + 0.7, y0 + 3.9], [b + 1.5, y0 + 2.6], [foot - 0.8, y0 + 1.9], [foot, y0 + 1.8], [foot, y0]] : [[b, sideTop], [b, y0]];
  if (k.lod === 2) {
    // z dálky jediné těleso s hrubou korunou
    const half: P2[] = [[w, y1 - 1.75], ...(foot ? [[b, y0 + 3] as P2, [foot, y0] as P2] : [[b, y0] as P2])];
    put([...half.map(([u, y]): P2 => [-u, y]).reverse(), [-w * 0.35, y1], [w * 0.35, y1], ...half], -depth, 0.3, WALL);
    return;
  }
  const right = k.lod === 1 && foot ? [wing[0], wing[2], wing[4], wing[6]] : wing;
  put([...right.map(([u, y]): P2 => [-u, y]).reverse(), ...under.slice(1, -1).map(([u, y]): P2 => [u, y + 0.05]), ...right], -depth, 0, WALL);
  // koruna: římsa a nad ní pás tašek
  put([...under, ...arc.slice().reverse()], -depth - 0.2, 0.75, TRIM);
  put([...arc, ...arc.map(([u, y]): P2 => [u * 1.03, y + 0.17]).reverse()], -depth - 0.35, 0.95, TILE);
}
/** stojící postava bez rozpoznatelných znaků na podstavci */
function figure(k: TowerKit, x: number, z: number, y: number): void {
  if (k.lod === 2) return;
  k.box(x, z, 1, 1, y, y + 1.55, WALL);
  if (k.lod) { k.prism(x, z, 0.5, 4, y + 1.5, y + 3.9, FIGURE, 0.22); return; }
  k.box(x, z, 1.25, 1.25, y + 1.4, y + 1.62, BAND);
  k.lathe([[0.5, 0], [0.4, 0.9], [0.52, 1.6], [0.2, 1.95], [0.24, 2.15], [0, 2.4]].map(([r, h]) => [r, y + 1.6 + h] as P2), 6, FIGURE, 0, x, z);
}

/** díl vystupující ze stěny: líc a boky, `ends` přidá viditelnou horní nebo spodní plochu, `true` obě */
function strip(k: TowerKit, [x, z]: P2, [nx, nz]: P2, o: number, half: number, y0: number, y1: number, color: string, ends: boolean | 'top' | 'bottom' = false): void {
  const v: P3[] = [[-half, y0, 0], [half, y0, 0], [half, y0, o], [-half, y0, o], [-half, y1, 0], [half, y1, 0], [half, y1, o], [-half, y1, o]];
  const f = [[3, 2, 6, 7], [2, 1, 5, 6], [0, 3, 7, 4], ...(ends && ends !== 'bottom' ? [[7, 6, 5, 4]] : []), ...(ends && ends !== 'top' ? [[0, 1, 2, 3]] : [])];
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(f.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => v[i])), 3));
  g.computeVertexNormals();
  k.add(g.rotateY(Math.atan2(nx, nz)).translate(x, 0, z), color);
}
/** pilastr velkého řádu s tmavou patkou a hlavicí */
function pilaster(k: TowerKit, at: P2, n: P2, w = 1.25): void {
  strip(k, at, n, 0.24, w / 2, 5.5, 18.75, WALL);
  if (k.lod) return;
  strip(k, at, n, 0.44, w / 2 + 0.2, 5.5, 5.78, BAND, 'top'); strip(k, at, n, 0.33, w / 2 + 0.09, 5.78, 6, BAND, 'top'); strip(k, at, n, 0.42, w / 2 + 0.16, 17.6, 18.75, TRIM, 'bottom');
}
function column(k: TowerKit, x: number, z: number): void {
  const s = k.lod ? 6 : 12;
  k.add(new THREE.CylinderGeometry(0.72, 0.84, 12.6, s, 1, true).translate(x, 12.3, z), WALL);
  if (k.lod) return;
  k.prism(x, z, 1.12, 8, 5.5, 6.1, BAND, 0.95); k.box(x, z, 1.95, 1.7, 17.7, 18.75, TRIM);
}

function westFront(k: TowerKit): void {
  const n: P2 = [-1, 0], at = (u: number): P2 => [face, axis - u];
  gable(k, [face - 0.25, axis], n, 6, 7.9, H.eaves, H.gable, 2.3);
  for (const e of [-1, 1]) figure(k, face + 0.3, axis + e * 7.3, H.eaves + 1.2);
  if (k.lod === 2) return;
  eye(k, [face - 0.25, axis], n, 1.15, 1.45, 27.9, DARK);
  opening(k, at(0), n, 2.5, 9.7, 16.6);
  for (const u of [-7.2, -5, -2.7, 2.7, 5, 7.2]) if (k.lod === 0 || Math.abs(u) !== 5) pilaster(k, at(u), n, 1.15);
  // portál: pískovcové ostění, vrata a rozeklaný segmentový štít s kartuší
  panel(k, at(0), n, 0.3, quad(-2.2, 2.2, 0, 5.75), STONE);
  panel(k, at(0), n, 0.36, quad(-1.1, 1.1, 0.3, 5), DOOR);
  for (const e of [-1, 1]) panel(k, at(0), n, 0.4, hood(2.55, 0.62, 6, 7.35, 0.42, k.lod ? 2 : 4).map(([u, y]): P2 => [e * u, y]), STONE);
  panel(k, at(0), n, 0.34, [[-0.95, 6], [0.95, 6], [1.05, 6.8], [0.7, 7.5], [0.2, 7.6], [0, 8.3], [-0.2, 7.6], [-0.7, 7.5], [-1.05, 6.8]], CREST);
  if (k.lod) return;
  strip(k, at(0), n, 0.62, 2.55, 5.7, 6, STONE, true);
  for (const e of [-1, 1]) { k.box(face - 0.2, axis + e * 1.72, 0.75, 0.62, 0, 5.2, STONE); k.box(face - 0.25, axis + e * 1.85, 0.95, 1.1, 5.2, 5.7, STONE); }
  for (let i = 0; i < 2; i++) k.box(face - 0.5 - i * 0.2, axis, 1.2, 4.6 - i * 0.4, -k.under, 0.3 - i * 0.14, STONE);
}

function southSide(k: TowerKit): void {
  const n: P2 = [0, 1], g = BREVNOV.gable, wall = 6.1;
  gable(k, [g, wall - 0.1], n, 5.6, 7.9, H.eaves, H.gable - 0.3, 1.7);
  for (const e of [-1, 1]) figure(k, g + e * 7.3, wall - 0.4, H.eaves + 1.2);
  for (const c of BREVNOV.recess) {
    gable(k, [c, 4.6], n, 4, 0, H.eaves, H.dormer, 0.8);
    // střecha vikýře k hřebeni lodi
    const y = H.dormer - 0.4; roof(k, [-1, 1].map((e): P3[] => [[c, y, 4.4], [c + e * 3.6, y - 1.7, 4.4], [c + e * 3.2, y - 1.4, 0.4], [c, H.ridge - 2.8, -2.6]]), TILE);
    if (k.lod < 2) for (const e of [-1, 1]) panel(k, [c + e * 3.3, 2.4], [e, 0], 0, [[-2.1, H.eaves], [2.1, H.eaves], [e > 0 ? -2.1 : 2.1, 26.6], [e > 0 ? 2.1 : -2.1, 26.6]].sort((a, b) => a[1] - b[1] || (a[1] > 22 ? b[0] - a[0] : a[0] - b[0])) as P2[], WALL);
    if (k.lod === 2) continue;
    column(k, c - 2.95, 5.05); column(k, c + 2.95, 5);
    eye(k, [c, 4.6], n, 0.85, 0.95, 25.2, DARK);
    opening(k, [c, 3.15], n, 2.5, 10.1, 16.4);
    panel(k, [c, 3.15], n, 0.16, quad(-1.5, 1.5, 0, 5.4), STONE); panel(k, [c, 3.15], n, 0.2, quad(-1.05, 1.05, 0.3, 4.75), DOOR);
    if (k.lod) continue;
    eye(k, [c, 3.15], n, 0.55, 0.6, 8, DARK);
    // supraporta s prohnutou římsou
    panel(k, [c, 3.15], n, 0.3, [[-1.75, 5.35], [1.75, 5.35], ...hood(1.75, 0, 5.75, 6.55, 0, 5).slice(0, 6), ...hood(1.75, 0, 5.75, 6.55, 0, 5).slice(0, 5).reverse().map(([u, y]): P2 => [-u, y])], STONE);
    strip(k, [c, 3.15], n, 0.5, 1.75, 5.35, 5.6, STONE, true);
    k.box(c, 3.7, 3, 1.2, -k.under, 0.28, STONE);
  }
  if (k.lod === 2) return;
  k.add(new THREE.CircleGeometry(1.45, k.lod ? 8 : 16).translate(g, 27.9, wall + 0.02), DARK);
  k.add(new THREE.RingGeometry(1.15, 1.4, k.lod ? 8 : 16).translate(g, 27.9, wall + 0.06), GILT);
  for (const x of [g - 4.2, g + 4.2]) {
    opening(k, [x, wall], n, 2.7, 10.3, 16.8);
    if (k.lod === 0) panel(k, [x, wall], n, 0.06, oval(1, 1.45, 8, 12), TRIM);
  }
  for (const x of [-16.6, -10.5, -7.6, -1.5]) pilaster(k, [x, wall], n);
}

/** okna a pilastry po obvodu závěru; severní část kryje věž */
function apse(k: TowerKit): void {
  if (k.lod === 2) return;
  const spots: [P2, P2, P2][] = [[[14.6, 3.52], [21.6, 3.36], [18.1, 3.44]], [[24, 3.3], [26.2, 1.6], [25.1, 2.45]], [[26.2, 1.6], [28.1, -1.7], [27.15, -0.05]], [[28.9, -4], [28.9, -7.6], [28.9, -5.8]]];
  for (const [a, b, c] of spots) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n: P2 = [Math.abs((b[1] - a[1]) / l), Math.abs((b[0] - a[0]) / l)];
    if (l < 3) continue;
    eye(k, c, n, 0.95, 1.15, 15.8); opening(k, c, n, 2, 8.2, 12.8);
  }
  for (const x of [12.9, 15.7, 20.6, 23.2]) pilaster(k, [x, 3.6 - (x - 11.8) * 0.0246], [0, 1], 1.1);
  if (k.lod === 0) { pilaster(k, [25.1, 2.45], [0.61, 0.79], 1.1); pilaster(k, [28.5, -2.85], [0.94, 0.33], 1.1); pilaster(k, [28.55, -8.8], [0.96, -0.28], 1.1); }
}

function bellTower(k: TowerKit): void {
  const rect = (d: number) => [tx - tw / 2 - d, tz - td / 2 - d, tx + tw / 2 + d, tz - td / 2 - d, tx + tw / 2 + d, tz + td / 2 + d, tx - tw / 2 - d, tz + td / 2 + d];
  k.poly(rect(0), -k.under, H.shaft - 0.6, WALL); k.wall(rect(0), H.shaft);
  if (k.lod < 2) k.poly(rect(0.2), 24, 24.7, TRIM);
  k.poly(rect(0.65), H.shaft - 0.9, H.shaft, TRIM);
  // nízká osmiboká pata, široká cibule, otevřená lucerna, malá cibulka a jehla
  const s = k.lod ? 8 : 16;
  roof(k, (() => { const q = rect(0.65); return [0, 1, 2, 3].map((i): P3[] => { const j = (i + 1) % 4; return [[q[i * 2], H.shaft, q[i * 2 + 1]], [q[j * 2], H.shaft, q[j * 2 + 1]], [tx, 36.6, tz]]; }); })(), COPPER);
  if (k.lod === 2) {
    k.lathe([[4.2, 34.4], [5.15, 37.4], [4.2, 40.2], [2, 43]], 6, COPPER, 0.3, tx, tz);
    k.lathe([[1.6, 43], [1.6, 47], [2.2, 47.3], [0.9, 49.8], [0.1, H.tip]], 4, COPPER, 0.3, tx, tz);
    k.box(tx, tz, 0.16, 0.16, H.tip - 0.2, H.cross, GILT, 0.9);
    return;
  }
  k.lathe([[3.7, 34.2], [4.5, 35.3], [5.1, 36.8], [5.15, 38.2], [4.5, 39.8], [3.1, 41.2], [2.2, 42.4], [1.95, 43.4], [2.3, 43.5]], s, COPPER, 0.3, tx, tz);
  k.prism(tx, tz, 2.25, 8, 43.4, 43.9, COPPER, 2.1, 0.3);
  const posts = k.lod ? 4 : 8;
  for (let i = 0; i < posts; i++) { const f = 2 * Math.PI * (i + 0.5) / posts; k.box(tx + 1.5 * Math.cos(f), tz + 1.5 * Math.sin(f), 0.42, 0.42, 43.9, 47.2, COPPER, 0.3); }
  k.lathe([[2.4, 47.1], [2.35, 47.6], [1.5, 48.4], [1.05, 49.4], [0.75, 50.6], [0.3, 53.2], [0.1, H.tip]], k.lod ? 6 : 8, COPPER, 0.3, tx, tz);
  k.prism(tx, tz, 0.42, 6, 55.7, 56.5, GILT, 0.42, 0.9);
  k.box(tx, tz, 0.16, 0.16, H.tip - 0.2, H.cross, GILT, 0.9); k.box(tx, tz, 0.16, 1.1, 57.9, 58.08, GILT, 0.9);
  for (const [nx, nz] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as P2[]) {
    const at: P2 = [tx + nx * tw / 2, tz + nz * td / 2];
    opening(k, at, [nx, nz], 1.7, 25.7, 29.3);
    k.add(new THREE.CircleGeometry(1.05, k.lod ? 8 : 14).rotateY(Math.atan2(nx, nz)).translate(at[0] + nx * 0.08, 31, at[1] + nz * 0.08), DARK);
    if (k.lod) continue;
    k.add(new THREE.RingGeometry(0.85, 1.05, 14).rotateY(Math.atan2(nx, nz)).translate(at[0] + nx * 0.12, 31, at[1] + nz * 0.12), GILT);
    eye(k, at, [nx, nz], 0.6, 0.6, 22.6, DARK);
    for (const e of [-1, 1]) panel(k, at, [nx, nz], 0.14, quad(e * ((nx ? td : tw) / 2 - 0.65) - 0.55, e * ((nx ? td : tw) / 2 - 0.65) + 0.55, 24.7, H.shaft - 0.9), TRIM);
  }
}

export function brevnovMargaret(k: TowerKit): void {
  const ring = brevnovRing(k.lod), at = (d: number) => outset(ring, d).flat();
  k.poly(at(0), -k.under, H.eaves - 0.9, WALL); k.wall(BREVNOV_BODY.flat(), H.eaves);
  k.poly(at(0.75), H.eaves - 0.95, H.eaves, TRIM);
  if (k.lod < 2) k.poly(at(0.2), 5, 5.55, BAND);
  if (k.lod === 0) { k.poly(at(0.14), -k.under, 1.55, STONE); k.poly(at(0.3), 18.75, 19.45, TRIM); }
  roof(k, brevnovRoof(k.lod), TILE);
  westFront(k); southSide(k); apse(k); bellTower(k);
  // paprsčité slunce na konci hřebene
  const [, sx] = RIDGE;
  k.box(sx, axis, 0.16, 0.16, H.ridge - 0.2, 35, GILT, 0.9);
  if (k.lod === 2) return;
  const rays = k.lod ? 8 : 16, star = Array.from({ length: rays * 2 }, (_, i): P2 => { const f = Math.PI * i / rays, r = i % 2 ? 0.7 : 1.6; return [r * Math.cos(f), 35 + r * Math.sin(f)]; });
  for (const e of [-1, 1]) panel(k, [sx, axis], [e, 0], 0.1, star, GILT);
}
