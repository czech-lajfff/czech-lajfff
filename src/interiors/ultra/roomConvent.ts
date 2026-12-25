// Anežský klášter Ultra: ambit s rajským dvorem, vysoký závěr kostela sv. Františka a galerie deskových maleb.
// Půdorys, zdi a sokly stojí na kolizích běžné podoby (interiors/anezskyConvent.ts), kostel je prázdný až na náhrobek (conventPlan.ts); výzdoba je vlastní.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import { surfaceUniforms } from '../../world/surfaceWeather';
import { type Painting, painting, plinths, SCULPTURES, triptych } from './conventPanels';
import type { ConventPart } from './conventView';
import { BARK, BUSHES, courtGreen, courtGround, crownShade, HEDGE_TOP, TWIG_SHADE, YARD_SUN } from './courtGarden';
import { courtFacades, courtGlazing, courtWall, PAIR, ROSE } from './courtWalls';
import { arch, type ChurchLamp, shaftGeometry, vaultBay } from './roomChurch';
import type { Parts } from './roomFurniture';
import type { RoomZone } from './roomMaterial';
import { BRASS, IRON, V } from './roomShell';
import { RING, TOMB, TOMB_PLATE, TREE } from '../conventPlan';

const STONE: Surface = { color: '#c2b08d', wood: -0.65, rough: 0.8 }, PALE: Surface = { color: '#ddd2bb', wood: -0.4, rough: 0.88 }, RIB: Surface = { color: '#b8a27c', wood: -0.65, rough: 0.76 };
const OAK: Surface = { color: '#553720', rough: 0.36 };

/** líc zdí ambitu a předsálí, líc arkád ke dvoru z obou stran */
const HALL = { x: 10.53, z0: -9.83, z1: 18.68 }, ARC = { x: 6.33, z: 6.18 }, YARD = { x: 5.97, z: 5.82 }, EAVE = 8;
const CHURCH = { x0: -19.66, x1: -10.87, z: 13.53, spring: 8.92, rise: 3.1, bay: 5.412 }, GALLERY = { x0: 10.87, x1: 19.66, z: 13.53, spring: 6.35, rise: 1.52 };
/** kde shader přepíná světlo mezi ambitem, kostelem a galerií: uvnitř zdiva, vnější líce zdí leží na ±10,70 */
const SEAM = 10.72;
/** dílků na žebro klenby: je nejméně 5 m nad hlavou */
const RIBS = 24;
const SPRING = 4.82, RISE = 1.42, HIGH = 2.6;
const X = [-HALL.x, -ARC.x, -2.05, 2.05, ARC.x, HALL.x], Z = [HALL.z0, -ARC.z, -2, 2, ARC.z];

interface Lancet { half: number; foot: number; spring: number; rise: number }
/** okno kostela a průchod mezi částmi; stejná čísla čte i světlo v shaderu */
const HIGHLIGHT: Lancet = { half: 0.72, foot: 3.2, spring: 8, rise: 1.5 }, DOOR: Lancet = { half: 1.7, foot: 0, spring: 2.5, rise: 1.5 };
const COURT_X = [-4.1, 0, 4.1], COURT_Z = [-4, 0, 4], CHURCH_X = [-2.8, 0, 2.8], CHURCH_MID = (CHURCH.x0 + CHURCH.x1) / 2, GALLERY_MID = -CHURCH_MID;

const put = (m: THREE.Matrix4, x: number, y: number, z = 0, rx = 0, ry = 0, rz = 0) => m.clone().multiply(at(x, y, z, rx, ry, rz));
/** rovina zdi: místní x podél ní, z do místnosti */
const face = (x: number, z: number, yaw: number) => at(x, 0, z, 0, yaw);
const EAST = Math.PI / 2, WEST = -Math.PI / 2, SOUTH = 0, NORTH = Math.PI; // kam zeď hledí

const line = (o: Lancet, inset = 0, n = 13): [number, number][] => { const r = o.half - inset; return [[-r, o.foot], [-r, o.spring], ...Array.from({ length: n }, (_, i) => { const t = Math.sin(((i + 1) / (n + 1) - 0.5) * Math.PI); return [t * r, o.spring + (o.rise - inset) * arch(t)] as [number, number]; }), [r, o.spring], [r, o.foot]]; };
/** kulatý profil podél rovinné lomené čáry; `side` je normála její roviny, rovný úsek stojí jediný dílek */
function sweep(b: UltraBuilder, p: readonly THREE.Vector3[], side: THREE.Vector3, r: number, s: Surface, seg: number): void {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], t = new THREE.Vector3(), o = new THREE.Vector3(), n = new THREE.Vector3();
  p.forEach((q, i) => {
    t.subVectors(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)]).normalize(); o.crossVectors(side, t);
    for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI * 2; n.copy(o).multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)); pos.push(q.x + n.x * r, q.y + n.y * r, q.z + n.z * r); nor.push(n.x, n.y, n.z); }
    if (i) for (let k = 0; k < seg; k++) { const a = (i - 1) * (seg + 1) + k, c = a + seg + 1; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  b.add(g, new THREE.Matrix4(), s);
}
/** profil podél lomeného okna: obě poloviny od paty k vrcholu */
function rim(b: UltraBuilder, m: THREE.Matrix4, u: number, o: Lancet, inset: number, d: number, r: number, s: Surface, seg = 7): void {
  const p = line(o, inset), side = new THREE.Vector3().setFromMatrixColumn(m, 2), top = (p.length - 1) / 2;
  for (const half of [p.slice(0, top + 1), p.slice(top).reverse()]) sweep(b, half.map(([x, y]) => new THREE.Vector3().setFromMatrixPosition(put(m, u + x, y, d))), side, r, s, seg);
}

/** zeď od u0 do u1 s lomenými otvory; `top` je horní hrana */
function wall(b: UltraBuilder, m: THREE.Matrix4, u0: number, u1: number, top: number, thick: number, holes: readonly (readonly [number, Lancet])[], s = PALE): void {
  // otvor od podlahy je výřez obrysu, ostatní jsou díry
  const pts: [number, number][] = [[u0, 0]];
  for (const [u, o] of holes) if (o.foot <= 0) pts.push(...line(o, 0, 17).map(([x, y]) => [u + x, y] as [number, number]));
  pts.push([u1, 0], [u1, top], [u0, top]);
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const [u, o] of holes) if (o.foot > 0) shape.holes.push(new THREE.Path(line(o, 0, 17).map(([x, y]) => new THREE.Vector2(u + x, y))));
  b.add(new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }), put(m, 0, 0, -thick), s);
}

/** pás klenby po lomeném oblouku mezi dvěma body půdorysu */
function band(b: UltraBuilder, ax: number, az: number, bx: number, bz: number, spring: number, rise: number, r: number): void {
  const l = Math.hypot(bx - ax, bz - az);
  sweep(b, Array.from({ length: 21 }, (_, i) => { const t = Math.sin((i / 20 - 0.5) * Math.PI), k = (t + 1) / 2; return V(ax + (bx - ax) * k, spring + rise * arch(t) - r * 0.3, az + (bz - az) * k); }), V((bz - az) / l, 0, (ax - bx) / l), r, RIB, 8);
}

/** jehlancová konzola s listem, nese patu klenby */
function corbel(b: UltraBuilder, x: number, z: number, y: number, k = 1): void {
  b.lathe(at(x, y, z, 0, Math.PI / 8), [[0, -0.62 * k], [0.05 * k, -0.6 * k], [0.09 * k, -0.5 * k], [0.13 * k, -0.42 * k], [0.24 * k, -0.14 * k], [0.29 * k, -0.1 * k], [0.29 * k, 0.03], [0.2 * k, 0.06]], STONE, 8);
  b.ball(x, y - 0.64 * k, z, 0.055 * k, RIB, 8);
}
function shaft(b: UltraBuilder, x: number, z: number, r: number, y0: number, y1: number): void {
  b.lathe(at(x, 0, z), [[r * 1.8, y0], [r * 1.8, y0 + 0.12], [r * 1.3, y0 + 0.18], [r * 1.45, y0 + 0.24], [r, y0 + 0.32], [r, y1 - 0.5], [r * 1.35, y1 - 0.46], [r * 1.05, y1 - 0.4], [r * 1.9, y1 - 0.09], [r * 2, y1 - 0.07], [r * 2, y1 + 0.03]], STONE, 14);
}

/** okno kostela: hluboké ostění, prut, dvě lomená pole a čtyřlist */
function churchTracery(b: UltraBuilder, m: THREE.Matrix4, u: number): void {
  const o = HIGHLIGHT, sub: Lancet = { half: o.half / 2 - 0.01, foot: o.foot, spring: 7.75, rise: 0.6 };
  rim(b, m, u, o, -0.06, 0.02, 0.085, STONE); rim(b, m, u, o, 0.01, -0.1, 0.05, STONE);
  b.box(put(m, u, (o.foot + 8.2) / 2, -0.1), 0.06, 8.2 - o.foot, 0.07, STONE);
  for (const e of [-1, 1]) rim(b, m, u + e * o.half / 2, sub, 0, -0.1, 0.03, STONE, 6);
  b.add(new THREE.TorusGeometry(0.24, 0.032, 7, 24), put(m, u, 8.72, -0.1), STONE);
  b.box(put(m, u, o.foot - 0.05, 0.05, 0.4), o.half * 2 + 0.36, 0.09, 0.34, STONE);
}

const churchWindows = (): [THREE.Matrix4, number][] => [
  ...[-2, -1, 0, 1, 2].map((i) => [face(CHURCH.x0, 0, EAST), -i * CHURCH.bay] as [THREE.Matrix4, number]),
  ...CHURCH_X.flatMap((u) => [[face(CHURCH_MID, -CHURCH.z, SOUTH), u], [face(CHURCH_MID, CHURCH.z, NORTH), u]] as [THREE.Matrix4, number][]),
];

/** čirá skla kostela: tabulky v olovu, každá s nepatrně jiným odstínem; svítí jako obloha */
export function conventPanes(): THREE.BufferGeometry[] {
  const b = new UltraBuilder(1231), w = 0.16, h = 0.21, o = HIGHLIGHT, came = new THREE.ShapeGeometry(new THREE.Shape(line(o, 0, 11).map(([x, y]) => new THREE.Vector2(x, y))));
  for (const [m, u] of churchWindows()) b.add(came, put(m, u, 0, -0.14), { color: '#1b1d1e' });
  for (const [m, u] of churchWindows()) for (let y = o.foot; y < o.spring + o.rise; y += h) {
    const t = Math.max(0, (y + h * 0.35 - o.spring) / o.rise);
    let half = o.half; if (t > 0) for (half = o.half; half > 0 && arch(half / o.half) < t;) half -= 0.02;
    for (let i = -5; i < 5; i++) {
      const a = Math.max(-half, i * w), c = Math.min(half, (i + 1) * w); if (c - a < 0.02) continue;
      const tone = 0.8 + b.rnd() * 0.3, cool = b.rnd();
      b.add(new THREE.PlaneGeometry(c - a - 0.012, h - 0.012), put(m, u + (a + c) / 2, y + h / 2, -0.12), { color: cool < 0.7 ? '#dfe6e0' : cool < 0.9 ? '#cfdcc8' : '#e6d9b4' }, () => tone);
    }
  }
  return [b.build()];
}

/** paprsky z jižních oken kostela */
export function conventShafts(): THREE.BufferGeometry {
  // `shaftGeometry` počítá s okny v rovině x, otočení o 90° je postaví do jižní zdi
  const g = shaftGeometry(-CHURCH.z + 0.1, CHURCH_X.map((u) => CHURCH_MID + u), line(HIGHLIGHT, 0, 7), V(-CONVENT_SUN.z, CONVENT_SUN.y, CONVENT_SUN.x)).rotateY(Math.PI / 2);
  // zeď k ambitu paprsek zastaví; `uv.x` se zkrátí stejně, ať slábnutí po délce zůstane
  const p = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i += 4) for (const k of [0, 1]) {
    const a = i + k, c = a + 2, t = (CHURCH.x1 - p.getX(a)) / (p.getX(c) - p.getX(a));
    if (t > 0 && t < 1) { p.setXYZ(c, CHURCH.x1, p.getY(a) + (p.getY(c) - p.getY(a)) * t, p.getZ(a) + (p.getZ(c) - p.getZ(a)) * t); uv.setX(c, t); }
  }
  return g;
}

function slabs(b: UltraBuilder, x0: number, x1: number, z0: number, z1: number, row: number, len: number, s: Surface, alt: Surface, skip?: (x: number, z: number) => boolean): void {
  const n = Math.round((z1 - z0) / row), h = (z1 - z0) / n;
  b.box(at((x0 + x1) / 2, -0.035, (z0 + z1) / 2), x1 - x0, 0.06, z1 - z0, { color: '#6b6252', wood: -0.8, rough: 0.95 });
  for (let j = 0; j < n; j++) for (let x = x0 - b.rnd() * len * 0.7; x < x1;) {
    const l = len * (0.72 + 0.6 * b.rnd()), a = Math.max(x, x0), c = Math.min(x + l, x1), z = z0 + (j + 0.5) * h, t = 0.88 + 0.2 * b.rnd(); x += l;
    if (c - a < 0.03 || skip?.((a + c) / 2, z)) continue;
    b.add(new THREE.PlaneGeometry(c - a - 0.008, h - 0.008).rotateX(-Math.PI / 2), at((a + c) / 2, 0, z), b.rnd() < 0.22 ? alt : s, () => t);
  }
}

/** červená pálená dlažba kostela, podél dlouhých zdí kanálek s mřížkou */
function tiles(b: UltraBuilder): void {
  const s = 0.2, nx = Math.round((CHURCH.x1 - CHURCH.x0) / s), nz = Math.round(CHURCH.z * 2 / s), w = (CHURCH.x1 - CHURCH.x0) / nx, d = CHURCH.z * 2 / nz, g = new THREE.PlaneGeometry(w - 0.006, d - 0.006).rotateX(-Math.PI / 2);
  // podklad sahá pod zdi, jinak by škvírou u jejich paty prosvítalo pozadí
  b.box(at(CHURCH_MID, -0.035, 0), CHURCH.x1 - CHURCH.x0 + 0.2, 0.06, CHURCH.z * 2 + 0.2, { color: '#5c5145', wood: -0.8, rough: 0.95 });
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const x = CHURCH.x0 + (i + 0.5) * w, z = -CHURCH.z + (k + 0.5) * d, t = 0.82 + 0.26 * b.rnd(), dark = b.rnd() < 0.14;
    if (Math.abs(x - TOMB.x) < TOMB.wide - 0.1 && Math.abs(z - TOMB.z) < TOMB.half - 0.1) continue;
    b.add(g, at(x, 0, z), { color: dark ? '#73443a' : '#8c5244', wood: -0.6, rough: 0.42 }, () => t);
  }
  // průchod do ambitu mřížka přerušuje
  for (const [x, runs] of [[CHURCH.x0 + 0.75, [[-CHURCH.z + 1, CHURCH.z - 1]]], [CHURCH.x1 - 0.75, [[-CHURCH.z + 1, -DOOR.half - 0.2], [DOOR.half + 0.2, CHURCH.z - 1]]]] as const) for (const [a, c] of runs) {
    b.box(at(x, 0, (a + c) / 2), 0.18, 0.006, c - a, IRON);
    for (let z = a + 0.04; z < c; z += 0.08) b.box(at(x, 0.004, z), 0.16, 0.006, 0.04, { color: '#6d6252', metal: 0.4, rough: 0.6 });
  }
}

/** náhrobek Václava I. v rovině dlažby: kamenný rám, deska, tmavý pás a šest bodových svítidel; nápis kreslí conventLabels.ts */
function tomb(b: UltraBuilder, lit: UltraBuilder): void {
  const { x, z, half, wide } = TOMB, rim = 0.25, slab: Surface = { color: '#c3b492', wood: -0.75, rough: 0.82 }, brass: Surface = { color: '#8a6a3c', metal: 0.7, rough: 0.4 };
  b.box(at(x, -0.02, z), wide * 2, 0.05, half * 2, { ...slab, color: '#80745d' });
  for (const e of [-1, 1]) {
    for (let k = -1; k <= 1; k++) b.box(at(x + e * (wide - rim / 2), -0.018, z + k * half * 2 / 3), rim - 0.006, 0.052, half * 2 / 3 - 0.006, slab);
    b.box(at(x, -0.018, z + e * (half - rim / 2)), (wide - rim) * 2 - 0.006, 0.052, rim - 0.006, slab);
  }
  b.box(at(x, -0.018, z), (wide - rim) * 2 - 0.008, 0.053, (half - rim) * 2 - 0.008, { ...slab, color: '#d0c3a5' });
  b.box(at(x, 0.006, z), TOMB_PLATE.wide * 2, 0.008, TOMB_PLATE.half * 2, { color: '#4a2e25', rough: 0.5 });
  for (const k of [-1, 0, 1]) for (const e of [-1, 1]) {
    const m = at(x + e * (wide - rim - 0.15), 0.008, z + k * (half - rim - 0.12));
    b.lathe(m, [[0.045, 0], [0.045, 0.005], [0.03, 0.007], [0.028, 0.003], [0, 0.003]], brass, 16); lit.lathe(m, [[0.026, 0.004], [0, 0.0045]], { color: '#fff0d2', rough: 0.4, glow: 0.8 }, 12);
  }
}

function ambit(b: UltraBuilder, leaves: UltraBuilder, day: number): void {
  slabs(b, -HALL.x, HALL.x, HALL.z0, HALL.z1, 0.52, 0.78, { color: '#b5a486', wood: -0.75, rough: 0.5 }, { color: '#97826a', wood: -0.75, rough: 0.46 }, (x, z) => Math.abs(x) < YARD.x - 0.1 && Math.abs(z) < YARD.z - 0.1);
  courtGround(b, YARD.x, YARD.z); courtGreen(b, leaves, day); courtFacades(b, YARD.x, YARD.z, EAVE, COURT_X, COURT_Z);
  for (const s of [-1, 1]) b.box(at(s * 10.7, -0.03, 0), 0.38, 0.07, DOOR.half * 2 + 0.3, STONE); // prahy průchodů
  // obvodové zdi; v místech průchodů portál se stejnou světlostí jako v běžné podobě
  const top = SPRING + HIGH + 0.2;
  const outer: [THREE.Matrix4, number, number, [number, Lancet][]][] = [
    [face(-HALL.x, 0, EAST), -HALL.z1, -HALL.z0, [[0, DOOR]]], [face(HALL.x, 0, WEST), HALL.z0, HALL.z1, [[0, DOOR]]],
    [face(0, HALL.z0, SOUTH), -HALL.x, HALL.x, []], [face(0, HALL.z1, NORTH), -HALL.x, HALL.x, []],
  ];
  for (const [m, u0, u1, holes] of outer) {
    wall(b, m, u0, u1, top, 0.17, holes);
    for (const [a, c] of holes.length ? [[u0, -DOOR.half - 0.2], [DOOR.half + 0.2, u1]] : [[u0, u1]]) { b.box(put(m, (a + c) / 2, 0.24, 0.035), c - a, 0.48, 0.07, STONE); b.box(put(m, (a + c) / 2, 0.51, 0.05), c - a, 0.06, 0.1, STONE); }
    // prut v ostění kryje hranici SEAM, na které se mění světlo částí
    for (const [u, o] of holes) { rim(b, m, u, o, -0.1, 0.02, 0.1, STONE); rim(b, m, u, o, -0.24, 0.02, 0.05, RIB); rim(b, m, u, o, 0, HALL.x - SEAM, 0.035, STONE); }
  }
  // arkády kolem dvora
  for (const [m, half, us] of [[face(0, ARC.z, SOUTH), ARC.x, COURT_X], [face(0, -ARC.z, NORTH), ARC.x, COURT_X], [face(ARC.x, 0, EAST), ARC.z, COURT_Z], [face(-ARC.x, 0, WEST), ARC.z, COURT_Z]] as const) {
    courtWall(b, m, half, EAVE, 0.36, us);
    b.box(put(m, 0, 0.2, 0.02), half * 2, 0.4, 0.06, STONE);
  }
  // klenby: tři ramena ambitu, před vchodem jedna vysoká loď přes celou šířku předsálí
  const bay = (x0: number, x1: number, z0: number, z1: number) => vaultBay(b, x0, x1, z0, z1, RISE, 0.075, SPRING, RIBS);
  for (let i = 0; i < 5; i++) {
    bay(X[i], X[i + 1], Z[0], Z[1]);
    vaultBay(b, X[i], X[i + 1], ARC.z, HALL.z1, HIGH, 0.1, SPRING, RIBS);
    if (i) { band(b, X[i], Z[0], X[i], Z[1], SPRING, RISE, 0.11); band(b, X[i], ARC.z, X[i], HALL.z1, SPRING, HIGH, 0.15); corbel(b, X[i], Z[0] + 0.1, SPRING); corbel(b, X[i], HALL.z1 - 0.12, SPRING, 1.25); }
  }
  for (const s of [-1, 1]) for (let i = 1; i < 4; i++) bay(s < 0 ? X[0] : X[4], s < 0 ? X[1] : X[5], Z[i], Z[i + 1]);
  for (const s of [-1, 1]) {
    for (const z of Z.slice(1, 4)) { band(b, s * ARC.x, z, s * HALL.x, z, SPRING, RISE, 0.11); corbel(b, s * (HALL.x - 0.1), z, SPRING); }
    corbel(b, s * (HALL.x - 0.12), ARC.z, SPRING, 1.1);
    // čelo mezi nízkou klenbou ambitu a vysokým předsálím
    const c = s * (ARC.x + HALL.x) / 2, h = (HALL.x - ARC.x) / 2, n = 18, shape = new THREE.Shape(), T = (i: number) => Math.sin((i / n - 0.5) * Math.PI);
    shape.moveTo(-h, SPRING); for (let i = 1; i <= n; i++) shape.lineTo(T(i) * h, SPRING + RISE * arch(T(i))); shape.lineTo(h, SPRING + HIGH + 0.1); shape.lineTo(-h, SPRING + HIGH + 0.1);
    b.add(new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false }), at(c, 0, ARC.z - 0.3), PALE);
    band(b, c - h, ARC.z, c + h, ARC.z, SPRING, RISE, 0.13);
  }
  // přípory na pilířích arkád nesou žebra
  for (const x of X.slice(1, 5)) for (const z of [-ARC.z - 0.03, ARC.z + 0.03]) shaft(b, x, z, 0.13, 0, SPRING);
  for (const x of [-ARC.x - 0.03, ARC.x + 0.03]) for (const z of [-2, 2]) shaft(b, x, z, 0.13, 0, SPRING);
  // hlavní portál: ustupující ostění a zavřená dubová vrata
  const m = face(0, HALL.z1, NORTH), gate: Lancet = { half: 1.45, foot: 0, spring: 2.9, rise: 1.25 };
  for (const [i, r] of [[0, 0.1], [0.17, 0.07], [0.3, 0.1]] as const) { rim(b, m, 0, gate, -i - 0.05, 0.24 - i * 0.5, r, i ? RIB : STONE); }
  const leaf = new THREE.Shape(line(gate, 0, 17).map(([x, y]) => new THREE.Vector2(x, y)));
  b.add(new THREE.ShapeGeometry(leaf), put(m, 0, 0, 0.1), { color: '#2a1c12', rough: 0.7 });
  for (let i = 0; i < 12; i++) { const u = -gate.half + (i + 0.5) * gate.half / 6, h = gate.spring + gate.rise * arch(u / gate.half) - 0.05; b.board(put(m, u, h / 2, 0.13, 0, 0, Math.PI / 2), h, gate.half / 6 - 0.012, 0.05, OAK); }
  for (const y of [0.5, 1.7, 2.8]) for (const e of [-1, 1]) { b.box(put(m, e * 0.78, y, 0.165), 1.2, 0.07, 0.014, IRON); for (let k = 0; k < 6; k++) b.ball(...new THREE.Vector3().setFromMatrixPosition(put(m, e * (0.24 + k * 0.2), y, 0.172)).toArray(), 0.02, IRON, 8); }
  for (const e of [-1, 1]) b.add(new THREE.TorusGeometry(0.07, 0.012, 7, 22), put(m, e * 0.14, 1.25, 0.175), IRON);
}

function church(b: UltraBuilder): void {
  tiles(b);
  const top = CHURCH.spring + CHURCH.rise + 0.15, windows = CHURCH_X.map((u) => [u, HIGHLIGHT] as const), half = (CHURCH.x1 - CHURCH.x0) / 2, bays = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((k) => k * CHURCH.bay);
  const walls = [face(CHURCH.x0, 0, EAST), face(CHURCH.x1, 0, WEST), face(CHURCH_MID, -CHURCH.z, SOUTH), face(CHURCH_MID, CHURCH.z, NORTH)];
  wall(b, walls[0], -CHURCH.z, CHURCH.z, top, 0.19, [-2, -1, 0, 1, 2].map((i) => [i * CHURCH.bay, HIGHLIGHT] as const));
  wall(b, walls[1], -CHURCH.z, CHURCH.z, top, 0.17, [[0, DOOR]]);
  for (const m of walls.slice(2)) wall(b, m, -half, half, top, 0.19, windows);
  rim(b, walls[1], 0, DOOR, -0.1, 0.02, 0.1, STONE); rim(b, walls[1], 0, DOOR, -0.24, 0.02, 0.05, RIB);
  for (const [m, u] of churchWindows()) churchTracery(b, m, u);
  for (let i = 0; i < 5; i++) vaultBay(b, CHURCH.x0, CHURCH.x1, bays[i], bays[i + 1], CHURCH.rise, 0.12, CHURCH.spring, RIBS);
  bays.forEach((z, i) => {
    if (i && i < 5) band(b, CHURCH.x0, z, CHURCH.x1, z, CHURCH.spring, CHURCH.rise, 0.17);
    for (const s of [-1, 1]) { const x = s < 0 ? CHURCH.x0 + 0.05 : CHURCH.x1 - 0.05, q = Math.sign(z) * Math.min(Math.abs(z), CHURCH.z - 0.06); shaft(b, x, q, 0.13, 0, CHURCH.spring); if (i && i < 5) for (const e of [-0.21, 0.21]) shaft(b, x, q + e, 0.075, 0, CHURCH.spring); }
  });
  // trojdílná sedilia v pravé zdi presbytáře a malé výklenky v jeho závěru
  const niche = (m: THREE.Matrix4, u: number, o: Lancet, tone: string) => { rim(b, m, u, o, 0, 0.03, 0.045, STONE); b.add(new THREE.ShapeGeometry(new THREE.Shape(line(o).map(([x, y]) => new THREE.Vector2(x, y)))), put(m, u, 0, 0.012), { ...PALE, color: tone }); b.box(put(m, u, o.foot - 0.03, 0.05), o.half * 2 + 0.12, 0.07, 0.1, STONE); };
  for (const k of [-1, 0, 1]) niche(walls[1], -10.8 + k * 0.92, { half: 0.43, foot: 0.62, spring: 1.95, rise: 0.5 }, '#cfc3aa');
  for (const u of [-2.7, 0, 2.3, 2.85]) niche(walls[2], u, { half: 0.2, foot: 1.2, spring: 1.6, rise: 0.2 }, '#8f8268');
}

function gallery(b: UltraBuilder): void {
  const { x0, x1, z, spring, rise } = GALLERY, half = (x1 - x0) / 2, cuts = [-CHURCH.z, -9.13, -4.56, 0, 4.56, 9.13, CHURCH.z];
  slabs(b, x0, x1, -z, z, 0.74, 1.15, { color: '#c9beaa', wood: -0.6, rough: 0.24 }, { color: '#bdb19b', wood: -0.6, rough: 0.22 });
  for (const [m, h, holes] of [[face(x1, 0, WEST), z, []], [face(x0, 0, EAST), z, [[0, DOOR]]], [face(GALLERY_MID, -z, SOUTH), half, []], [face(GALLERY_MID, z, NORTH), half, []]] as [THREE.Matrix4, number, [number, Lancet][]][]) {
    wall(b, m, -h, h, spring + rise + 0.15, 0.17, holes);
    for (const [a, c] of holes.length ? [[-h, -DOOR.half - 0.2], [DOOR.half + 0.2, h]] : [[-h, h]]) b.box(put(m, (a + c) / 2, 0.09, 0.02), c - a, 0.18, 0.04, { color: '#3a3733', rough: 0.5 });
    if (holes.length) { rim(b, m, 0, DOOR, -0.1, 0.02, 0.1, STONE); rim(b, m, 0, DOOR, -0.24, 0.02, 0.05, RIB); }
  }
  for (let i = 0; i < 6; i++) vaultBay(b, x0, x1, cuts[i], cuts[i + 1], rise, 0.085, spring, RIBS);
  cuts.forEach((q, i) => {
    if (i && i < 6) band(b, x0, q, x1, q, spring, rise, 0.14);
    for (const x of [x0 + 0.05, x1 - 0.05]) if (i === 3 && x < 12) corbel(b, x, q, spring); else shaft(b, x, Math.sign(q) * Math.min(Math.abs(q), z - 0.06), 0.12, 0, spring);
  });
}

/** `leaves` = karty listí s vlastním materiálem; bez něj přijdou do `b` (testy) */
export function conventShell(b: UltraBuilder, part: ConventPart, day: number, leaves = b): void { if (part === 'hall') ambit(b, leaves, day); else if (part === 'church') church(b); else gallery(b); }

/** dvojice černých válcových reflektorů na krátké konzole ze zdi */
function reflectors(p: Parts, lit: UltraBuilder, m: THREE.Matrix4, u: number, y: number): void {
  const b = p.solid, black: Surface = { color: '#1c1c1d', metal: 0.3, rough: 0.5 };
  b.box(put(m, u, y, 0.012), 0.1, 0.12, 0.024, black); b.box(put(m, u, y, 0.09), 0.035, 0.035, 0.16, black); b.box(put(m, u, y, 0.17), 0.24, 0.03, 0.03, black);
  for (const e of [-1, 1]) { const c = put(m, u + e * 0.095, y - 0.13, 0.2); b.lathe(c, [[0.058, 0.012], [0.07, 0], [0.07, 0.26], [0.058, 0.248]], black, 16); lit.lathe(c, [[0.058, 0.248], [0, 0.249]], { color: '#ffe3bc', rough: 1, glow: 2.6 }, 14); lit.lathe(put(m, u + e * 0.095, y - 0.118, 0.2, Math.PI), [[0.058, 0], [0, 0.001]], { color: '#ffe3bc', rough: 1, glow: 2.6 }, 14); }
}
/** miskovité svítidlo na zdi, svítí vzhůru do klenby */
function uplight(lit: UltraBuilder, m: THREE.Matrix4, u: number, y: number): void {
  // bez vrženého stínu: souhrnné světlo shora by pod miskou kreslilo svislý pruh
  const b = lit, c = put(m, u, y, 0.17);
  b.box(put(m, u, y + 0.05, 0.03), 0.1, 0.09, 0.06, { color: '#cfc9bb', rough: 0.6 });
  b.lathe(c, [[0, 0], [0.08, 0.012], [0.14, 0.05], [0.165, 0.1], [0.15, 0.1]], { color: '#ddd8ca', rough: 0.6 }, 20); lit.lathe(c, [[0.15, 0.094], [0, 0.095]], { color: '#ffe6c4', rough: 1, glow: 2 }, 16);
}

const WARM = '#ffc684';

function hallFurniture(p: Parts, lit: UltraBuilder): ChurchLamp[] {
  const b = p.solid;
  // zasklení oken do dvora
  for (const [m, us] of [[face(0, ARC.z, SOUTH), COURT_X], [face(0, -ARC.z, NORTH), COURT_X], [face(ARC.x, 0, EAST), COURT_Z], [face(-ARC.x, 0, WEST), COURT_Z]] as const) for (const u of us) {
    courtGlazing(b, p.glass, m, u);
  }
  // předsálí a ambit: reflektory na zdech
  for (const [m, us] of [[face(0, HALL.z0, SOUTH), [-6.33, -2.05, 2.05, 6.33]], [face(-HALL.x, 0, EAST), [2.55, -2.55, -9, -15.4]], [face(HALL.x, 0, WEST), [-2.55, 2.55, 9, 15.4]]] as const) for (const u of us) reflectors(p, lit, m, u, 3.55);
  return [
    { x: -7.4, y: 4, z: 12.4, power: 26, range: 14, color: WARM }, { x: 7.4, y: 4, z: 12.4, power: 26, range: 14, color: WARM },
    { x: -9.4, y: 2.9, z: -1.2, power: 9, range: 9, color: WARM }, { x: 9.4, y: 2.9, z: -1.2, power: 9, range: 9, color: WARM }, { x: 0, y: 2.9, z: -8.8, power: 11, range: 11, color: WARM },
  ];
}

function churchFurniture(p: Parts, lit: UltraBuilder): ChurchLamp[] {
  tomb(p.solid, lit);
  // dvě svítidla v závěru jsou doložená, ostatní na dlouhých zdech pokračují ve stejném tvaru
  for (const [m, us] of [[face(CHURCH_MID, -CHURCH.z, SOUTH), [-2.7, 2.7]], [face(CHURCH_MID, CHURCH.z, NORTH), [-2.7, 2.7]], [face(CHURCH.x0, 0, EAST), [-5.4, 5.4]], [face(CHURCH.x1, 0, WEST), [-5.4, 5.4]]] as const) for (const u of us) uplight(lit, m, u, 2.45);
  return [{ x: CHURCH_MID, y: 4.6, z: -8.6, power: 32, range: 18, color: WARM }, { x: CHURCH_MID, y: 4.6, z: 8.6, power: 32, range: 18, color: WARM }];
}

/** obrazy na východní a západní zdi galerie a jejich polohy podél ní */
const HANG: readonly (readonly Painting[])[] = [['death', 'coronation', 'passion-left', 'passion-right'], ['annunciation', 'calvary', 'baptist', 'crucifixion']], HANG_Z = [-11.4, -6.85, 6.85, 11.4];
/** kartičky vedle obrazů: líc místní z = 0; text na ně kreslí conventLabels.ts */
export const NOTE = { w: 0.3, h: 0.2 };
export function noteSpots(): { id: Painting; m: THREE.Matrix4 }[] {
  const east = face(GALLERY.x1, 0, WEST), west = face(GALLERY.x0, 0, EAST);
  return [...[east, west].flatMap((m, w) => HANG_Z.map((z, i) => ({ id: HANG[w][i], m: put(m, z + 0.88, 1.42, 0.017) }))), { id: 'lamentation' as const, m: put(east, 4.12, 1.42, 0.017) }];
}
function galleryFurniture(p: Parts, lit: UltraBuilder, pictures: UltraBuilder): ChurchLamp[] {
  const b = p.solid;
  // reprodukce desek na zdech, oltářík a pět soch na soklech běžné podoby
  const east = face(GALLERY.x1, 0, WEST), west = face(GALLERY.x0, 0, EAST), note: Surface = { color: '#efe9db', rough: 0.8 };
  [east, west].forEach((m, w) => HANG_Z.forEach((z, i) => {
    const id = HANG[w][i];
    painting(b, pictures, put(m, z, 1.95), id, id === 'crucifixion' ? 1.15 : 1.25, id.startsWith('passion'));
  }));
  triptych(b, pictures, put(east, 2.28, 2.1), 1.6);
  for (const { m } of noteSpots()) b.box(put(m, 0, 0, -0.007), NOTE.w, NOTE.h, 0.012, note);
  plinths(b);
  SCULPTURES.slice(0, 3).forEach(({ x, z }, i) => {
    const h = 0.5, lo = 0.84, hi = i === 1 ? 3.05 : 2.1;
    for (let k = 0; k < 4; k++) { const m = at(x, 0, z, 0, k * Math.PI / 2); p.glass.add(new THREE.PlaneGeometry(h * 2, hi - lo), put(m, 0, (lo + hi) / 2, h), { color: '#e9f1ee' }); b.box(put(m, h - 0.006, (lo + hi) / 2, h - 0.006), 0.012, hi - lo, 0.012, { ...BRASS, rough: 0.35 }); b.box(put(m, 0, hi, h - 0.01), h * 2, 0.03, 0.02, { ...BRASS, rough: 0.35 }); }
    p.glass.add(new THREE.PlaneGeometry(h * 2, h * 2), at(x, hi, z, -Math.PI / 2), { color: '#e9f1ee' });
  });
  // lišta s reflektory pod klenbou
  const rail = 15.55, ry = 6.2;
  b.box(at(rail, ry, 0), 0.05, 0.04, 23.4, { color: '#1f1e1d', rough: 0.4 });
  for (const z of [-9.13, -4.56, 4.56, 9.13]) b.tube([V(rail, ry, z), V(rail, 7.8, z)], 0.006, IRON, 4, 1);
  for (const [z, tx] of [[-11.4, 1], [-11.4, -1], [-7.1, 0], [-6.85, 1], [-6.85, -1], [0, 0], [1.2, 1], [3.3, 1], [6.85, 1], [6.85, -1], [7.1, 0], [11.4, 1], [11.4, -1]]) {
    const m = at(rail + tx * 0.05, ry - 0.13, z + (tx < 0 ? 0.35 : 0), 0, 0, tx * 0.85);
    b.lathe(m.clone().multiply(at(0, -0.12, 0)), [[0.05, 0], [0.055, 0.02], [0.045, 0.2], [0, 0.22]], { color: '#1f1e1d', rough: 0.4 }, 16); lit.add(new THREE.CircleGeometry(0.044, 16).rotateX(Math.PI / 2), m.clone().multiply(at(0, -0.118, 0)), { color: '#fff0d6', rough: 1, glow: 4 });
  }
  return [{ x: 15.6, y: 5.6, z: -8.6, power: 34, range: 13, color: '#ffe2ba' }, { x: 15.6, y: 5.6, z: 1.6, power: 34, range: 13, color: '#ffe2ba' }, { x: 15.6, y: 5.6, z: 9, power: 34, range: 13, color: '#ffe2ba' }];
}

/** zařízení jedné části; obrazy jdou zvlášť do `pictures`, mají texturu */
export function conventFurniture(p: Parts, lit: UltraBuilder, pictures: UltraBuilder, part: ConventPart): ChurchLamp[] { return part === 'hall' ? hallFurniture(p, lit) : part === 'church' ? churchFurniture(p, lit) : galleryFurniture(p, lit, pictures); }

/** směr ke Slunci: od jihozápadu, přes rajský dvůr dopadá do severního a východního ramene */
export const CONVENT_SUN = new THREE.Vector3(-0.42, 0.62, 0.66).normalize();

/**
 * Denní světlo areálu pro `roomObjectMaterial`: okna do dvora svítí do ambitu, vysoká okna do kostela, dvůr je pod širým nebem
 * a galerie okna nemá. Sluneční skvrny mají přesný tvar otvorů. Zdi mezi částmi se řeší příslušností bodu, ne stínem.
 */
export const CONVENT_DAY = ((): RoomZone => {
  const f = (v: number) => v.toFixed(4), s = CONVENT_SUN, lancet = (o: Lancet) => `${f(o.half)}, ${f(o.foot)}, ${f(o.spring)}, ${f(o.rise)}`;
  return { key: 'convent', relief: { kind: BARK, fn: 'barkHeight', bare: '1.0 - smoothstep(0.0, 0.35, uSnowTop) * smoothstep(0.45, 0.75, facing.y)' }, uniforms: { uSnowTop: surfaceUniforms.uSnowTop, uTurf: surfaceUniforms.uTurf, uCrown: crownShade }, glsl: `
uniform float uSnowTop; uniform vec3 uTurf; uniform float uCrown;
float lancetIn(vec2 g, float w, float foot, float spring, float rise) {
  float k = clamp((g.y - spring) / rise, 0.0, 1.0);
  float edge = g.y > spring + rise ? -1.0 : w * (sqrt(max(0.1225, 1.8225 - 1.7 * k * k)) - 0.35);
  return min(edge - abs(g.x), g.y - foot);
}
float paneLight(vec3 p, vec3 n, vec3 at, vec3 axis) {
  vec3 l = at - p; float d2 = dot(l, l), d = sqrt(d2);
  return max(0.0, dot(n, l) / d * 0.9 + 0.1) * abs(dot(l, axis)) / d / (d2 + 1.4);
}
// slunce nad protější střechou dvora
float overRoof(vec3 q, float soft, vec3 d) {
  float t = min((${f(-YARD.x)} - q.x) / d.x, (${f(YARD.z)} - q.z) / d.z);
  return smoothstep(-soft, soft, q.y + d.y * t - ${f(EAVE + 0.2)});
}
// dva lomené otvory a čtyřlist nad nimi (courtWalls.ts)
float courtSun(vec2 g, float soft) {
  float pair = lancetIn(vec2(abs(g.x) - ${f(PAIR.side)}, g.y), ${lancet(PAIR)});
  vec2 q = abs(g - vec2(0.0, ${f(ROSE.y)}));
  float rose = ${f(ROSE.lobe)} - length(vec2(max(q.x, q.y) - ${f(ROSE.off)}, min(q.x, q.y)));
  return smoothstep(-soft, soft, max(pair, rose));
}
// omítka ambitu: opravená, jen na pár místech je nechaný odkryv lomového zdiva; ostění průchodů je celé
vec3 zoneWall(vec3 color, vec3 p, vec3 n) {
  if (abs(p.x) > ${f(HALL.x + 0.02)} || p.y > 4.9 || abs(n.y) > 0.3 || (abs(p.x) < 6.0 && abs(p.z) < 5.9)) return color;
  float bare = grit(p * 0.62 + 7.0) * 0.72 + grit(p * 2.6) * 0.2 + grit(p * 13.0) * 0.08 - 0.02 * p.y;
  float along = abs(n.x) > 0.5 ? p.z : p.x, row = floor(p.y / 0.27 + 0.35 * grit(vec3(along * 1.3, 0.0, 4.0))), v = fract(p.y / 0.27 + 0.35 * grit(vec3(along * 1.3, 0.0, 4.0)));
  float u = along / 0.46 + 0.37 * row + 0.5 * grit(vec3(row * 3.1, along * 2.0, 1.0)), id = grit(vec3(floor(u) * 5.3, row * 7.7, 2.0));
  float gap = min(min(fract(u), 1.0 - fract(u)) * 0.46, min(v, 1.0 - v) * 0.27);
  vec3 rock = mix(vec3(0.42, 0.34, 0.24), vec3(0.62, 0.53, 0.39), id) * (0.86 + 0.28 * grit(p * 17.0));
  rock = mix(vec3(0.58, 0.51, 0.4), rock, smoothstep(0.006, 0.02, gap));
  float hole = smoothstep(0.73, 0.736, bare), rimShade = smoothstep(0.716, 0.73, bare) * (1.0 - hole);
  return mix(color * (1.0 - 0.1 * rimShade), rock, hole);
}
// nejbližší z drobných lístků nebo kamínků: čtverec vzdálenosti a náhodné číslo kusu
vec2 chip(vec2 q, float slim) {
  vec2 c = floor(q), best = vec2(9.0, 0.0);
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) {
    vec2 g = c + vec2(float(i) - 1.0, float(j) - 1.0);
    float h = fract(sin(dot(g, vec2(127.1, 311.7))) * 43758.5453), k = fract(h * 57.31), a = h * 6.283;
    vec2 d = q - g - vec2(h, k), e = vec2(cos(a) * d.x + sin(a) * d.y, (cos(a) * d.y - sin(a) * d.x) * slim);
    float m = dot(e, e);
    if (m < best.x) best = vec2(m, k);
  }
  return best;
}
// koruna stromu a prstenec stíní zem; stín listí je děravý, stín holých větví jsou proužky ve výšce TWIG_SHADE
float greenShade(vec3 p, vec3 d) {
  vec2 q = p.xz + d.xz * (2.4 - p.y) / d.y, c = p.xz + d.xz * max(0.0, ${f(RING.h)} - p.y) / d.y - vec2(${f(RING.x)}, ${f(RING.z)});
  float gap = 0.62 * grit(vec3(q * 2.6, 3.0)) + 0.38 * grit(vec3(q * 8.0, 7.0));
  float crown = uCrown * (1.0 - smoothstep(0.75, 1.02, length(q - vec2(${f(TREE.x)}, ${f(TREE.z)})) / ${f(TREE.r)})) * smoothstep(0.3, 0.5, gap);
  float rim = (1.0 - smoothstep(${f(RING.r - 0.04)}, ${f(RING.r + 0.04)}, length(c))) * step(p.y, ${f(RING.h - 0.02)});
  float twig = step(abs(p.y - ${f(TWIG_SHADE)}), 0.001);
  return (1.0 - max(0.88 * crown, 0.95 * twig)) * (1.0 - rim);
}
// kůra starého ovocného stromu: podélné trhliny mezi šupinami, příčné prasklinky a zrno; q = úhel kolem větve a délka v poloměrech
float barkHeight(vec2 q) {
  vec2 c = vec2(cos(q.x), sin(q.x));
  float bend = grit(vec3(c * 1.7, q.y * 0.9)) - 0.5;
  float split = abs(grit(vec3(c * 4.6 + bend * 1.6, q.y * 0.75)) * 2.0 - 1.0), across = abs(grit(vec3(c * 3.1 + 9.0, q.y * 3.4 + bend * 2.0)) * 2.0 - 1.0);
  return smoothstep(0.0, 0.42, split) * (0.7 + 0.3 * smoothstep(0.0, 0.3, across)) * (0.82 + 0.18 * grit(vec3(c * 13.0, q.y * 9.0)));
}
// rajský dvůr je venku: tráva má barvu podle ročního období, sníh leží shora na všem, co je pod širým nebem
vec3 zoneCover(vec3 color, vec3 p, vec3 n, float stone) {
  bool yard = abs(p.x) < ${f(YARD.x + 0.01)} && abs(p.z) < ${f(YARD.z + 0.01)}, roof = p.y > ${f(EAVE - 0.02)} && abs(p.x) < ${f(HALL.x)};
  if (!yard && !roof) return color;
  float away = smoothstep(4.0, 12.0, length(p - cameraPosition)), along = abs(n.x) > 0.6 ? p.z : p.x;
  // tráva: skvrny suché a svěží trávy, drobná stébla, pod stromem prosvítá hlína
  float bare = 0.0;
  if (stone > 0.985 && stone < 0.995) {
    float patchy = grit(p * 0.8 + 3.0) * 0.6 + grit(p * 2.7) * 0.4;
    vec2 blade = chip(p.xz / 0.03, 2.6);
    float fine = mix((0.62 + 0.62 * blade.y) * (1.22 - 0.9 * min(blade.x, 0.5)), 1.0, away) * (0.8 + 0.4 * grit(vec3(p.x * 9.0, 0.0, p.z * 9.0)));
    vec3 grass = color * uTurf * mix(vec3(0.72, 0.8, 0.7), vec3(1.14, 1.04, 0.84), smoothstep(0.25, 0.75, patchy)) * (p.y < 0.02 ? fine : 1.0);
    float root = length(p.xz - vec2(${f(TREE.x)}, ${f(TREE.z)}));
    bare = (1.0 - smoothstep(0.35, 2.2, root + 1.7 * (grit(p * 1.6) - 0.5) + 0.7 * (grit(p * 7.0) - 0.5))) * step(p.y, 0.02);
    color = mix(grass, vec3(0.165, 0.118, 0.076) * (0.6 + 0.8 * grit(p * 23.0)) * (0.8 + 0.4 * grit(p * 3.0)), 0.92 * smoothstep(0.1, 0.45, bare));
  }
  if (stone > 0.965 && stone < 0.975) {
    vec2 leaf = chip((abs(n.y) > 0.6 ? p.xz : abs(n.x) > 0.6 ? p.zy : p.xy) / 0.03, 1.7);
    color *= mix((0.45 + 1.2 * leaf.y) * (1.35 - 1.5 * min(leaf.x, 0.7)), 1.0, away);
  }
  // drobná dlažba se spárami zarostlými mechem
  if (stone > 0.995 && p.y < 0.02) {
    vec2 sett = chip(p.xz / 0.1 + 0.25 * vec2(sin(p.z * 2.1), sin(p.x * 1.7)), 1.0);
    float joint = smoothstep(0.16, 0.3, sett.x);
    color *= mix(0.72 + 0.5 * sett.y, 0.92, away) * (0.86 + 0.24 * grit(p * 1.4));
    color = mix(color, vec3(0.13, 0.13, 0.075) * (0.6 + 0.8 * grit(p * 6.0)), mix(joint * 0.8, 0.25, away));
  }
  // cihly opěráků
  if (stone > 0.95 && stone < 0.96) {
    float row = floor(p.y / 0.085), u = along / 0.29 + 0.5 * mod(row, 2.0) + 0.06 * grit(vec3(row, 1.0, 2.0)), id = grit(vec3(floor(u) * 7.3, row * 3.7, 5.0));
    float gap = min(min(fract(u), 1.0 - fract(u)) * 0.29, min(fract(p.y / 0.085), 1.0 - fract(p.y / 0.085)) * 0.085);
    vec3 fired = color * mix(vec3(0.62, 0.58, 0.6), vec3(1.5, 1.35, 1.2), id) * (0.84 + 0.3 * grit(p * 19.0)) * (0.85 + 0.25 * grit(p * 0.9));
    color = mix(vec3(0.5, 0.43, 0.34) * (0.8 + 0.3 * grit(p * 9.0)), fired, mix(smoothstep(0.004, 0.012, gap), 0.86, away * 0.6));
  }
  // kvádry opěráků, soklu a prstence
  if (stone > 0.645 && stone < 0.655 && abs(n.y) < 0.8) {
    float row = floor(p.y / 0.31), u = along / 0.56 + 0.43 * row, gap = min(min(fract(u), 1.0 - fract(u)) * 0.56, min(fract(p.y / 0.31), 1.0 - fract(p.y / 0.31)) * 0.31), id = grit(vec3(floor(u) * 3.1, row * 9.1, 4.0));
    color *= mix(0.62, 1.0, smoothstep(0.003, 0.012, gap)) * mix(vec3(0.68, 0.64, 0.58), vec3(0.98, 0.95, 0.88), id * 0.6 + 0.4 * grit(p * 2.4)) * (0.86 + 0.22 * grit(p * 15.0)) * (1.0 - 0.22 * (1.0 - smoothstep(0.1, 0.8, p.y)));
  }
  // prejzy: oblé pruhy po spádu, každý v řadě trochu jiný
  if (stone > 0.935 && stone < 0.945) {
    float u = along / 0.2, wave = 0.5 + 0.5 * sin(u * 6.2832), id = grit(vec3(floor(u + 0.25) * 5.1, floor(p.y / 0.225) * 3.3, 2.0));
    color *= (0.42 + 0.72 * smoothstep(0.05, 0.75, wave)) * mix(vec3(0.72, 0.7, 0.72), vec3(1.3, 1.12, 1.0), id) * (0.85 + 0.25 * grit(p * 1.1));
  }
  // omítka do dvora: vybledlé skvrny, u země vlhko, pod okénky stékance
  if (stone > 0.395 && stone < 0.405) {
    float worn = grit(p * 0.9 + 11.0) * 0.55 + grit(p * 3.1) * 0.3 + grit(p * 11.0) * 0.15, run = smoothstep(0.55, 0.8, grit(vec3(along * 3.4, p.y * 0.3, 9.0)));
    color *= mix(vec3(0.72, 0.66, 0.55), vec3(1.05, 1.02, 0.97), smoothstep(0.28, 0.6, worn)) * (1.0 - 0.14 * run) * (1.0 - 0.3 * (1.0 - smoothstep(0.3, 1.1, p.y + 0.5 * worn)));
  }
  if (uSnowTop <= 0.0) return color;
  // na keřích, plůtcích a břečťanu drží sníh jen shora a po chomáčích, zespodu a mezi nimi prosvítá listí
  float green = step(0.92, stone) * step(stone, 0.93) + step(0.965, stone) * step(stone, 0.975), ground = (1.0 - smoothstep(0.02, 0.09, p.y)) * (1.0 - green);
  // kmen drží sníh jen na skutečně vodorovných větvích, ne na rozšířené patě
  float bark = step(0.978, stone) * step(stone, 0.982);
  float clump = grit(p * 13.0) * 0.6 + grit(p * 31.0) * 0.4;
  float lie = max(mix(smoothstep(0.25 + 0.3 * bark, 0.6 + 0.2 * bark, n.y), smoothstep(0.45, 0.85, n.y) * smoothstep(0.36, 0.56, clump) * 0.9, green), ground);
  // vršky keřů a plůtků jsou bílé souvisle bez ohledu na sklon lístků, na břečťanu sedí sníh v chomáčích i na svislém listí
  float crest = 0.0, uneven = 0.16 * (grit(p * 7.0) - 0.5) + 0.1 * (grit(p * 19.0) - 0.5);
${BUSHES.map(([x, z, r, h]) => `  if (length(p.xz - vec2(${f(x)}, ${f(z)})) < ${f(r * 1.4)}) crest = max(crest, smoothstep(0.62, 0.76, p.y / ${f(h)} + uneven));`).join('\n')}
  if (p.y < ${f(HEDGE_TOP + 0.12)} && min(${f(YARD.x)} - abs(p.x), ${f(YARD.z)} - abs(p.z)) < 0.6) crest = max(crest, smoothstep(0.78, 0.92, p.y / ${f(HEDGE_TOP)} + uneven));
  if (p.y > 1.6) crest = max(crest, 0.85 * smoothstep(0.5, 0.62, clump + 0.25 * n.y));
  lie = max(lie, 0.95 * crest * green);
  // na taškách leží souvisle i přes stupně řad, odtává u okapu a hřebene
  float tiled = step(0.935, stone) * step(stone, 0.945);
  lie = max(lie, tiled * 0.88) * (1.0 - 0.85 * tiled * max(1.0 - smoothstep(0.1, 0.55, p.y - ${f(EAVE)} + 0.4 * (grit(p * 2.3) - 0.5)), smoothstep(3.3, 3.7, p.y - ${f(EAVE)} + 0.5 * (grit(p * 1.9) - 0.5))));
  float edge = min(${f(YARD.x)} - abs(p.x), ${f(YARD.z)} - abs(p.z));
  // u zdí odtává, na dlažbě je prošlapaná stopa, trsy trávy a hrudky místy vykukují
  float melt = 0.75 * (1.0 - smoothstep(0.1, 0.5, edge + 0.25 * grit(p * 5.0))) * ground, trod = 0.55 * ground * smoothstep(0.995, 1.0, stone) * smoothstep(0.35, 0.65, grit(p * 5.5)) * (1.0 - smoothstep(0.25, 0.5, abs(edge - 0.85)));
  float poke = ground * (1.0 - smoothstep(0.995, 1.0, stone)) * smoothstep(0.6, 0.78, grit(p * 15.0) * 0.6 + grit(p * 4.0) * 0.4) * 0.55;
  float cover = smoothstep(0.0, 0.35, uSnowTop - 0.65 * grit(p * 9.0) * (1.0 - uSnowTop));
  float relief = 0.8 + 0.17 * grit(p * 2.2) + 0.12 * grit(p * 6.5) + 0.05 * grit(p * 26.0);
  return mix(color, vec3(0.78, 0.82, 0.89) * mix(1.0, relief, max(ground, 0.4)), lie * cover * (1.0 - trod) * (1.0 - poke) * (1.0 - melt));
}
vec3 zoneDay(vec3 p, vec3 n) {
  float sky = 0.0, sun = 0.0;
  vec3 dir = vec3(${s.toArray().map(f).join(', ')});
  if (p.x < ${f(-SEAM)}) {
    for (int i = 0; i < 5; i++) sky += 6.0 * paneLight(p, n, vec3(${f(CHURCH.x0)}, 6.4, (float(i) - 2.0) * ${f(CHURCH.bay)}), vec3(1.0, 0.0, 0.0));
    for (int i = 0; i < 3; i++) for (int j = 0; j < 2; j++) sky += 6.0 * paneLight(p, n, vec3(${f(CHURCH_MID)} + (float(i) - 1.0) * 2.8, 6.4, j == 0 ? ${f(CHURCH.z)} : ${f(-CHURCH.z)}), vec3(0.0, 0.0, 1.0));
    float tx = (${f(CHURCH.x0)} - p.x) / dir.x, tz = (${f(CHURCH.z)} - p.z) / dir.z, t = min(tx, tz), soft = 0.03 + t * 0.012;
    vec3 q = p + dir * t;
    float u = tx < tz ? q.z - ${f(CHURCH.bay)} * clamp(floor(q.z / ${f(CHURCH.bay)} + 0.5), -2.0, 2.0) : q.x - ${f(CHURCH_MID)} - 2.8 * clamp(floor((q.x - ${f(CHURCH_MID)}) / 2.8 + 0.5), -1.0, 1.0);
    sun = smoothstep(-soft, soft, lancetIn(vec2(u, q.y), ${lancet(HIGHLIGHT)})) * smoothstep(-soft, soft, abs(u) - 0.03) * step(0.2, t);
  } else if (p.x < ${f(SEAM)}) {
    if ((abs(p.x) < ${f(YARD.x + 0.03)} && abs(p.z) < ${f(YARD.z + 0.03)}) || p.y > ${f(EAVE - 0.05)}) {
      sky = 0.5 * (0.55 + 0.45 * n.y);
      vec3 high = vec3(${YARD_SUN.toArray().map(f).join(', ')});
      sun = p.y > ${f(EAVE - 0.05)} ? 1.0 : overRoof(p, 0.12, high);
      if (p.y < 0.5) sun *= greenShade(p, high);
      return uDay * (vec3(0.94, 0.98, 1.05) * sky + vec3(1.0, 0.88, 0.7) * 1.35 * sun * max(dot(n, high), 0.0));
    } else {
      for (int i = 0; i < 3; i++) {
        float k = float(i) - 1.0;
        for (int j = 0; j < 2; j++) {
          float e = j == 0 ? 1.0 : -1.0;
          sky += 5.0 * step(${f(ARC.x - 0.4)}, p.x * e) * paneLight(p, n, vec3(e * ${f(ARC.x - 0.2)}, 3.4, k * 4.0), vec3(1.0, 0.0, 0.0));
          sky += 5.0 * step(${f(ARC.z - 0.4)}, p.z * e) * paneLight(p, n, vec3(k * 4.1, 3.4, e * ${f(ARC.z - 0.2)}), vec3(0.0, 0.0, 1.0));
        }
      }
      // skvrny pod okny: východní rameno přes rovinu x, severní přes rovinu z
      if (p.x > ${f(ARC.x - 0.2)}) {
        float t = (${f(ARC.x - 0.18)} - p.x) / dir.x, soft = 0.02 + t * 0.012; vec3 q = p + dir * t;
        if (abs(q.z) < ${f(ARC.z - 0.4)}) sun = courtSun(vec2(q.z - 4.0 * clamp(floor(q.z / 4.0 + 0.5), -1.0, 1.0), q.y), soft) * overRoof(q, 0.1, dir);
      }
      if (p.z < ${f(-ARC.z + 0.2)}) {
        float t = (${f(-ARC.z + 0.18)} - p.z) / dir.z, soft = 0.02 + t * 0.012; vec3 q = p + dir * t;
        if (abs(q.x) < ${f(ARC.x - 0.4)}) sun = max(sun, courtSun(vec2(q.x - 4.1 * clamp(floor(q.x / 4.1 + 0.5), -1.0, 1.0), q.y), soft) * overRoof(q, 0.1, dir));
      }
    }
  }
  return uDay * (vec3(0.94, 0.98, 1.05) * sky + vec3(1.0, 0.86, 0.66) * 1.1 * sun * max(dot(n, dir), 0.0));
}` };
})();
