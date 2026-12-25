// Katedrála Ultra: vysoká loď s arkádou, triforiem a bazilikálními okny, křížové klenby, kaple s polodrahokamy a gotický
// křídlový oltář. Pilíře, sloupy, lavice, stupně a oltář stojí na kolizích běžné podoby (interiors/vitCathedral.ts).
// Vitráže jsou vlastní geometrický vzor, žádné skutečné okno ani výzdoba nejsou kopií.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import { altarCloth, arch, candle, candlestick, chandelier, churchFloor, type ChurchLamp, pew, portal, saint, shaftGeometry, transverse, vaultBay } from './roomChurch';
import type { Parts } from './roomFurniture';
import type { StainedSun } from './roomMaterial';
import { BRASS, V } from './roomShell';

/** osa arkády, pata klenby hlavní a boční lodi, vzepětí, líc obvodových zdí */
const NAVE = 4.8, HIGH = 17, HIGH_RISE = 8, LOW = 8, LOW_RISE = 4, SIDE = 13.5, END = 28.5, THICK = 0.8;
const PIERS = [-19, -10, -1, 8, 17], CUTS = [-END, ...PIERS, END], BAYS = CUTS.slice(1).map((z, i) => [CUTS[i], z] as const);

const STONE: Surface = { color: '#b8a684', wood: -0.65, rough: 0.8 }, PALE: Surface = { color: '#cbbb9a', wood: -0.5, rough: 0.86 }, RIB: Surface = { color: '#b09b78', wood: -0.6, rough: 0.76 };
const DARK: Surface = { color: '#4a4238', wood: -0.6, rough: 0.9 }, MARBLE: Surface = { color: '#ded7c8', wood: -0.5, rough: 0.2 }, RED: Surface = { color: '#7d3f34', wood: -0.8, rough: 0.18 };
const GOLD: Surface = { color: '#d8a43c', metal: 0.92, rough: 0.27 }, OAK: Surface = { color: '#5b3a22', rough: 0.34 }, BLUE: Surface = { color: '#1c3268', wood: -0.4, rough: 0.5 };

/** lanceta (střed oblouku) nebo růžice v rovině zdi: u, výška, měřítko skla */
type Opening = { u: number; y: number; k: number; rose?: boolean };
/** sklo v souřadnicích shaderu: lanceta má poloviční šířku 1,25, oblouk se středem 1,75 a patu −3; růžice poloměr 0,95 kolem y = 10 */
const HALF = 1.25, TOP = 1.75, FOOT = 4.75, ROSE = 0.95;
const twin = (y: number, k: number, gap: number, rose: number): Opening[] => [{ u: -gap, y, k }, { u: gap, y, k }, { u: 0, y: y + k * HALF + rose * 0.72, k: rose / ROSE, rose: true }];
const AISLE = twin(7.5, 0.82, 1.22, 0.7), UPPER = twin(19.2, 0.84, 1.2, 0.78);
const EAST: Opening[] = [...[-2.85, 0, 2.85].map((u) => ({ u, y: 14.2 + (u ? 0 : 1.1), k: 1 })), { u: 0, y: 18.75, k: 1.35 / ROSE, rose: true }, ...[-2.3, 2.3].map((u) => ({ u, y: 17, k: 0.8 / ROSE, rose: true }))];
const WEST: Opening[] = [{ u: 0, y: 16, k: 1.15 / ROSE, rose: true }, ...Array.from({ length: 8 }, (_, i) => { const a = (i + 0.5) * Math.PI / 4; return { u: Math.cos(a) * 2.35, y: 16 + Math.sin(a) * 2.35, k: 0.82 / ROSE, rose: true }; })];

/** rovina zdi: místní x podél ní, y vzhůru, z do místnosti */
const sideFrame = (s: number, x: number, z: number) => new THREE.Matrix4().makeBasis(V(0, 0, s), V(0, 1, 0), V(-s, 0, 0)).setPosition(s * x, 0, z);
const endFrame = (s: number, x: number) => new THREE.Matrix4().makeBasis(V(-s, 0, 0), V(0, 1, 0), V(0, 0, -s)).setPosition(x, 0, s * END);
const put = (m: THREE.Matrix4, q: THREE.Matrix4) => m.clone().multiply(q);

function outline(o: Opening, path: THREE.Path): void {
  if (o.rose) { path.absarc(o.u, o.y, ROSE * o.k, 0, Math.PI * 2, false); return; }
  const r = HALF * o.k, foot = o.y - FOOT * o.k;
  path.moveTo(o.u - r, foot); path.lineTo(o.u + r, foot); path.lineTo(o.u + r, o.y); path.absarc(o.u, o.y, r, 0, Math.PI, false); path.lineTo(o.u - r, foot);
}
const holes = (shape: THREE.Shape, list: readonly Opening[], shift = 0) => { for (const o of list) { const h = new THREE.Path(); outline({ ...o, u: o.u + shift }, h); shape.holes.push(h); } };
/** zeď tloušťky `thick` za rovinou `m` */
const plate = (b: UltraBuilder, shape: THREE.Shape, m: THREE.Matrix4, thick: number, s: Surface) => b.add(new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 16 }), put(m, at(0, 0, -thick)), s);
const rect = (x0: number, x1: number, y0: number, y1: number) => new THREE.Shape([new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)]);

/** ostění, kružba a parapet otvorů */
function tracery(b: UltraBuilder, m: THREE.Matrix4, list: readonly Opening[]): void {
  const line = (points: THREE.Vector3[], r: number, steps: number, s = STONE) => b.tube(points.map((p) => p.applyMatrix4(m)), r, s, 7, steps);
  for (const o of list) {
    if (o.rose) {
      const r = ROSE * o.k;
      b.add(new THREE.TorusGeometry(r + 0.03, 0.075, 8, 40), put(m, at(o.u, o.y, 0)), STONE);
      b.add(new THREE.TorusGeometry(r - 0.01, 0.045, 7, 36), put(m, at(o.u, o.y, -0.14)), STONE);
      const n = r > 1 ? 8 : 6, q = r * 0.3;
      for (let i = 0; i < n; i++) { const a = i * Math.PI * 2 / n; b.add(new THREE.TorusGeometry(q, 0.022 + r * 0.012, 6, 18), put(m, at(o.u + Math.cos(a) * (r - q), o.y + Math.sin(a) * (r - q), -0.15)), STONE); }
      continue;
    }
    const r = HALF * o.k, foot = o.y - FOOT * o.k;
    const ring = (q: number, d: number) => [V(o.u - q, foot, d), V(o.u - q, (foot + o.y) / 2, d), V(o.u - q, o.y, d), ...Array.from({ length: 11 }, (_, i) => { const a = Math.PI * (1 - (i + 0.5) / 11); return V(o.u + Math.cos(a) * q, o.y + Math.sin(a) * q, d); }), V(o.u + q, o.y, d), V(o.u + q, (foot + o.y) / 2, d), V(o.u + q, foot, d)];
    line(ring(r + 0.04, 0), 0.07, 56); line(ring(r - 0.01, -0.14), 0.042, 52);
    b.box(put(m, at(o.u, (foot + o.y) / 2, -0.15)), 0.06, o.y - foot, 0.07, STONE);
    for (const e of [-1, 1]) line(Array.from({ length: 11 }, (_, i) => { const t = Math.sin((i / 10 - 0.5) * Math.PI); return V(o.u + e * r / 2 + t * (r / 2 - 0.02), o.y - 0.1 + r * 0.62 * arch(t), -0.15); }), 0.032, 20);
    for (let y = foot + 1; y < o.y - 0.3; y += 1) b.box(put(m, at(o.u, y, -0.2)), r * 2, 0.018, 0.018, { color: '#26221e', metal: 0.6, rough: 0.6 });
    b.box(put(m, at(o.u, foot - 0.05, 0.02, 0.32)), r * 2 + 0.3, 0.08, 0.36, STONE);
  }
}

/** svislá přípora s patkou a hlavicí */
function shaft(b: UltraBuilder, x: number, z: number, r: number, y0: number, y1: number): void {
  b.lathe(at(x, 0, z), [[r * 1.8, y0], [r * 1.8, y0 + 0.14], [r * 1.35, y0 + 0.2], [r * 1.45, y0 + 0.27], [r, y0 + 0.34], [r, y1 - 0.8], [r * 1.3, y1 - 0.75], [r * 1.05, y1 - 0.68], [r * 1.6, y1 - 0.2], [r * 1.9, y1 - 0.12], [r * 1.9, y1 + 0.02]], STONE, 14);
}

/** stěna hlavní lodi: arkáda, triforium s ochozem, bazilikální okna a čelo klenby; střed pole v počátku roviny */
function naveWall(b: UltraBuilder, s: number, z0: number, z1: number): void {
  const m = sideFrame(s, NAVE - THICK / 2, (z0 + z1) / 2), h = (z1 - z0) / 2, r = Math.min(3.8, h - 0.72), n = 22, shape = new THREE.Shape();
  shape.moveTo(-h, LOW); shape.lineTo(-r, LOW);
  for (let i = 1; i < n; i++) { const t = Math.sin((i / n - 0.5) * Math.PI); shape.lineTo(t * r, LOW + 3 * arch(t)); }
  shape.lineTo(r, LOW); shape.lineTo(h, LOW); shape.lineTo(h, HIGH);
  for (let i = 1; i < n; i++) { const t = Math.sin((0.5 - i / n) * Math.PI); shape.lineTo(t * h, HIGH + HIGH_RISE * arch(t) + 0.14); }
  shape.lineTo(-h, HIGH);
  // triforium: lomené otvory po dvojicích, za nimi temný ochoz
  const count = Math.round((h * 2 - 1.6) / 1.22), pitch = (h * 2 - 1.6) / count, small = { half: pitch / 2 - 0.13, y0: 12.45, y1: 13.35 };
  const point = (u: number): [number, number][] => [[u - small.half, small.y0], [u - small.half, small.y1], ...Array.from({ length: 9 }, (_, i) => { const t = Math.sin(((i + 1) / 10 - 0.5) * Math.PI); return [u + t * small.half, small.y1 + 0.72 * arch(t)] as [number, number]; }), [u + small.half, small.y1], [u + small.half, small.y0]];
  const us = Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * pitch);
  for (const u of us) shape.holes.push(new THREE.Path(point(u).map(([x, y]) => new THREE.Vector2(x, y))));
  holes(shape, UPPER);
  plate(b, shape, m, THICK, PALE);
  for (const u of us) {
    b.tube(point(u).map(([x, y]) => V(x, y, 0.02).applyMatrix4(m)), 0.05, RIB, 6, 34);
    for (const e of [-1, 0, 1]) b.lathe(put(m, at(u + e * small.half * 0.5, small.y0, -0.2)), [[0.045, 0], [0.03, 0.05], [0.028, 0.5], [0.045, 0.56]], STONE, 8);
    b.box(put(m, at(u, small.y0 + 0.6, -0.2)), small.half * 2, 0.08, 0.16, STONE);
  }
  for (let i = 0; i <= count; i++) { const u = (i - count / 2) * pitch; b.lathe(put(m, at(u, small.y0, 0.04)), [[0.09, 0], [0.09, 0.06], [0.055, 0.12], [0.055, 0.78], [0.1, 0.9], [0.1, 0.96]], STONE, 10); }
  b.box(put(m, at(0, 14, -THICK - 0.9)), h * 2, 3.8, 0.1, DARK); b.box(put(m, at(0, 12.3, -THICK / 2 - 0.4)), h * 2, 0.1, 1.5, DARK); b.box(put(m, at(0, 14.55, -THICK - 0.4)), h * 2, 0.12, 0.9, DARK);
  // římsy pod ochozem a pod okny
  for (const [y, d, t] of [[12.1, 0.2, 0.12], [12.24, 0.3, 0.1], [14.5, 0.16, 0.1], [14.62, 0.24, 0.07]] as const) b.box(put(m, at(0, y, d / 2)), h * 2, t, d, STONE);
  for (const d of [0.02, -THICK / 2, -THICK - 0.02]) b.tube(Array.from({ length: 21 }, (_, i) => { const t = Math.sin((i / 20 - 0.5) * Math.PI); return V(t * (r - (d === -THICK / 2 ? 0.05 : 0)), LOW + 3 * arch(t), d).applyMatrix4(m); }), d === -THICK / 2 ? 0.2 : 0.1, RIB, 9, 40);
  tracery(b, m, UPPER);
}

/** svazkový pilíř s osmibokým jádrem, příporami a listovou hlavicí; na straně lodi stoupají tři přípory až ke klenbě */
function pier(b: UltraBuilder, x: number, z: number): void {
  const s = Math.sign(x), stem = LOW - 0.9;
  b.lathe(at(x, 0, z, 0, Math.PI / 8), [[0.88, 0], [0.88, 0.36], [0.83, 0.42], [0.78, 0.44], [0.8, 0.52], [0.7, 0.6], [0.62, 0.7]], STONE, 8);
  for (let i = 0; i < 11; i++) { const y0 = 0.68 + i * 0.585, k = 0.9 + 0.13 * b.rnd(); b.lathe(at(x, y0, z, 0, Math.PI / 8), [[0.6, 0], [0.606, 0.008], [0.606, 0.577], [0.6, 0.585]], STONE, 8, () => k); }
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, r = k % 2 ? 0.08 : 0.125; b.lathe(at(x + Math.cos(a) * 0.6, 0.44, z + Math.sin(a) * 0.6), [[r * 1.6, 0], [r * 1.6, 0.12], [r * 1.25, 0.2], [r, 0.26], [r, stem - 0.4], [r * 1.3, stem - 0.36], [r, stem - 0.3]], STONE, 12); }
  b.lathe(at(x, stem, z, 0, Math.PI / 8), [[0.62, 0], [0.67, 0.05], [0.63, 0.1], [0.72, 0.4], [0.86, 0.64], [0.88, 0.7], [0.88, 0.84], [0.82, 0.9]], STONE, 8);
  const leaf = new THREE.SphereGeometry(1, 8, 6);
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, low = k % 2 === 0; b.add(leaf, at(x + Math.cos(a) * (low ? 0.72 : 0.82), stem + (low ? 0.28 : 0.52), z + Math.sin(a) * (low ? 0.72 : 0.82), 0, -a, -0.5).multiply(new THREE.Matrix4().makeScale(0.05, 0.13, 0.09)), { ...GOLD, rough: 0.45 }); }
  const face = x - s * THICK / 2;
  shaft(b, face - s * 0.06, z, 0.15, LOW, HIGH); for (const e of [-1, 1]) shaft(b, face - s * 0.02, z + e * 0.27, 0.09, LOW, HIGH);
}

export function cathedralShell(b: UltraBuilder): void {
  churchFloor(b, SIDE * 2, END * 2, '#b9ae98', '#7f7364');
  for (const s of [-1, 1]) {
    // obvodová zeď boční lodi
    const m = sideFrame(s, SIDE, 0), wall = rect(-END, END, 0, LOW + LOW_RISE + 0.15), centre = BAYS.map(([a, c]) => (a + c) / 2);
    for (const z of centre) holes(wall, AISLE, s * z);
    plate(b, wall, m, 0.42, PALE);
    for (const z of centre) tracery(b, sideFrame(s, SIDE, z), AISLE);
    for (const [y, d, t, c] of [[0.3, 0.12, 0.6, STONE], [0.63, 0.17, 0.08, STONE], [3.05, 0.1, 0.09, STONE], [3.13, 0.16, 0.05, RIB]] as const) b.box(put(m, at(0, y, d / 2)), END * 2, t, d, c);
    // slepá arkatura pod okny
    for (let z = -END + 0.8; z < END - 0.4; z += 1.05) {
      if (PIERS.some((p) => Math.abs(p - z) < 0.6) || (s > 0 && z > -10.4 && z < -4.6)) continue;
      b.tube(Array.from({ length: 11 }, (_, i) => { const t = Math.sin((i / 10 - 0.5) * Math.PI); return V(s * (SIDE - 0.04), 2.15 + 0.62 * arch(t), z + t * 0.48); }), 0.045, STONE, 6, 22);
      for (const e of [-0.5, 0.5]) b.lathe(at(s * (SIDE - 0.05), 0.66, z + e), [[0.075, 0], [0.045, 0.1], [0.042, 1.36], [0.08, 1.5]], STONE, 8);
    }
    for (const z of PIERS) shaft(b, s * SIDE, z, 0.17, 0, LOW);
    for (const [z0, z1] of BAYS) {
      naveWall(b, s, z0, z1);
      vaultBay(b, s > 0 ? NAVE : -SIDE, s > 0 ? SIDE : -NAVE, z0, z1, LOW_RISE, 0.085, LOW);
    }
    for (const z of PIERS) transverse(b, s > 0 ? NAVE : -SIDE, s > 0 ? SIDE : -NAVE, z, LOW_RISE, 0.14, LOW);
  }
  for (const [z0, z1] of BAYS) vaultBay(b, -NAVE, NAVE, z0, z1, HIGH_RISE, 0.13, HIGH);
  for (const z of PIERS) transverse(b, -NAVE, NAVE, z, HIGH_RISE, 0.21, HIGH);
  // čelní zdi: závěr s trojicí oken, na západě velká růžice; v bočních lodích stejná okna jako jinde
  const aisle = (SIDE + NAVE) / 2;
  for (const s of [-1, 1]) {
    const m = endFrame(s, 0), wall = rect(-SIDE, SIDE, 0, HIGH + HIGH_RISE + 0.1), main = s < 0 ? EAST : WEST;
    holes(wall, main); for (const u of [-aisle, aisle]) holes(wall, AISLE, u);
    plate(b, wall, m, 0.42, PALE); tracery(b, m, main);
    for (const u of [-aisle, aisle]) tracery(b, endFrame(s, u), AISLE);
    b.box(put(m, at(0, 0.3, 0.06)), SIDE * 2, 0.6, 0.12, STONE); b.box(put(m, at(0, 0.63, 0.08)), SIDE * 2, 0.08, 0.17, STONE);
    if (s > 0) for (const [r, t] of [[3.35, 0.13], [3.62, 0.07]] as const) b.add(new THREE.TorusGeometry(r, t, 10, 90), put(m, at(0, 16, 0.02)), STONE);
    for (const e of [-1, 1]) shaft(b, e * (NAVE - THICK / 2), s * (END - 0.06), 0.15, 0, HIGH);
  }
  // stupně chóru leží přesně v rozměrech, podle kterých hráč stoupá
  for (const [w, d, z, y] of [[17, 5, -20.5, 0.24], [14, 4, -22.6, 0.48], [10, 3, -24.4, 0.72]] as const) {
    b.box(at(0, y - 0.135, z), w - 0.05, 0.21, d - 0.05, { ...RED, color: '#6a4a3c' }); b.box(at(0, y - 0.02, z), w, 0.04, d, MARBLE);
    for (const e of [-1, 1]) b.box(at(e * (w / 2 - 0.3), y + 0.001, z), 0.1, 0.003, d - 0.6, RED);
    b.box(at(0, y + 0.001, z + d / 2 - 0.3), w - 0.5, 0.003, 0.1, RED);
  }
  b.box(at(0, 0.725, -23.6), 2.2, 0.01, 1.3, { color: '#6b1a1f', wood: -1, rough: 1 }); b.box(at(0, 0.485, -21.75), 2.2, 0.01, 2.1, { color: '#6b1a1f', wood: -1, rough: 1 }); b.box(at(0, 0.245, -19.3), 2.2, 0.01, 2.5, { color: '#6b1a1f', wood: -1, rough: 1 });
}

/** gotická fiála s kraby a křížovou kyticí */
function pinnacle(b: UltraBuilder, x: number, y: number, z: number, h: number, r: number, s: Surface): void {
  b.lathe(at(x, y, z, 0, Math.PI / 4), [[r, 0], [r, h * 0.36], [r * 1.35, h * 0.38], [r * 1.35, h * 0.42], [r * 0.85, h * 0.44], [r * 0.1, h * 0.94], [0, h]], s, 4);
  for (let k = 1; k < 5; k++) for (let i = 0; i < 4; i++) { const t = k / 5.4, a = i * Math.PI / 2 + Math.PI / 4, q = r * 0.95 * (1 - t); b.ball(x + Math.sin(a) * q, y + h * (0.44 + 0.5 * t), z + Math.cos(a) * q, r * 0.2, GOLD, 7); }
  b.ball(x, y + h, z, r * 0.3, GOLD, 8); b.box(at(x, y + h * 0.965, z), r * 1.1, r * 0.22, r * 0.22, GOLD);
}

/** křídlový oltář: tři niky se sochami pod baldachýny, malovaná křídla a věž z fiál */
function altar(b: UltraBuilder, lit: UltraBuilder): void {
  const z = -25.6, y = 0.72, top = 1.94;
  b.box(at(0, y + 0.07, z), 4.7, 0.14, 2.3, RED); b.box(at(0, y + 0.6, z), 4.3, 0.98, 1.98, MARBLE); b.box(at(0, top - 0.06, z), 4.76, 0.12, 2.36, MARBLE);
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 0.6;
    b.box(at(x, y + 0.56, z + 1), 0.46, 0.78, 0.015, i % 2 ? BLUE : RED);
    b.tube(Array.from({ length: 11 }, (_, k) => { const t = Math.sin((k / 10 - 0.5) * Math.PI); return V(x + t * 0.24, y + 0.72 + 0.26 * arch(t), z + 1.02); }), 0.02, GOLD, 6, 22);
    for (const e of [-0.27, 0.27]) b.lathe(at(x + e, y + 0.15, z + 1.02), [[0.04, 0], [0.022, 0.05], [0.022, 0.52], [0.042, 0.6]], GOLD, 10);
    b.add(new THREE.TorusGeometry(0.075, 0.012, 6, 20), at(x, y + 0.42, z + 1.012), GOLD);
  }
  b.box(at(0, top + 0.006, z + 0.45), 4.78, 0.012, 1.1, { color: '#eee7d8', wood: -0.6, rough: 0.9 });
  altarCloth(b, at(0, top + 0.01, z + 1.19), 4.78, 0.3);
  for (const x of [-2.0, -1.6, -1.2, 1.2, 1.6, 2.0]) candlestick(b, lit, x, top + 0.012, z + 0.3, 0.5);
  b.lathe(at(0, top, z + 0.35), [[0.14, 0], [0.13, 0.04], [0.05, 0.09], [0.03, 0.2]], GOLD, 20); b.box(at(0, top + 0.55, z + 0.35), 0.04, 0.75, 0.03, GOLD); b.box(at(0, top + 0.7, z + 0.35), 0.4, 0.04, 0.03, GOLD);
  // predela a skříň
  const back = z - 0.62, base = top + 0.55;
  b.box(at(0, top + 0.27, back), 4.4, 0.54, 0.6, { ...OAK, wood: 0 }); for (let i = 0; i < 5; i++) { b.box(at((i - 2) * 0.84, top + 0.27, back + 0.305), 0.72, 0.36, 0.02, i % 2 ? RED : BLUE); b.add(new THREE.TorusGeometry(0.13, 0.014, 6, 24), at((i - 2) * 0.84, top + 0.27, back + 0.318), GOLD); b.ball((i - 2) * 0.84, top + 0.27, back + 0.318, 0.05, GOLD, 10, 1); }
  b.box(at(0, base + 1.75, back - 0.2), 4.4, 3.5, 0.12, { ...OAK, wood: 0 });
  const skin: Surface = { color: '#dfb795', rough: 0.5 }, robes: [Surface, Surface][] = [[{ color: '#2d5a3c', wood: -0.3, rough: 0.5 }, GOLD], [{ color: '#a8302c', wood: -0.3, rough: 0.5 }, { color: '#24458c', wood: -0.3, rough: 0.45 }], [{ color: '#e6dcc4', wood: -0.3, rough: 0.5 }, { color: '#8a2a2a', wood: -0.3, rough: 0.5 }]];
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 1.45, tall = i === 1 ? 0.45 : 0;
    b.box(at(x, base + 1.6 + tall / 2, back - 0.13), 1.28, 3.2 + tall, 0.03, { ...GOLD, rough: 0.42 });
    for (let k = 0; k < 26; k++) b.add(new THREE.OctahedronGeometry(0.035), at(x + ((k % 4) - 1.5) * 0.3 + (Math.floor(k / 4) % 2) * 0.12, base + 0.3 + Math.floor(k / 4) * 0.44, back - 0.11).multiply(new THREE.Matrix4().makeScale(1, 1, 0.3)), BLUE);
    b.lathe(at(x, base, back + 0.08, 0, Math.PI / 6), [[0.36, 0], [0.36, 0.1], [0.3, 0.14], [0.3, 0.24], [0, 0.24]], GOLD, 6);
    saint(b, at(x, base + 0.24, back + 0.08), i === 1 ? 1.4 : 1.22, robes[i][0], robes[i][1], skin, i);
    // baldachýn: lomený oblouk s vimperkem
    const w = 0.62, h = base + 2.55 + tall;
    for (const [d, r] of [[0.16, 0.045], [0.1, 0.03]] as const) b.tube(Array.from({ length: 13 }, (_, k) => { const t = Math.sin((k / 12 - 0.5) * Math.PI); return V(x + t * (w - (d === 0.1 ? 0.07 : 0)), h + 0.62 * arch(t), back + d); }), r, GOLD, 7, 28);
    for (const e of [-1, 1]) {
      b.tube([V(x + e * 0.72, h + 0.3, back + 0.17), V(x + e * 0.3, h + 1.0, back + 0.17), V(x, h + 1.62, back + 0.17)], 0.035, GOLD, 6, 12);
      for (let k = 1; k < 5; k++) { const t = k / 5; b.ball(x + e * 0.72 * (1 - t), h + 0.36 + t * 1.24, back + 0.18, 0.05, GOLD, 7); }
      b.lathe(at(x + e * 0.7, base, back + 0.14), [[0.055, 0], [0.04, 0.1], [0.036, h - base + 0.2], [0.06, h - base + 0.3]], GOLD, 10);
    }
    b.add(new THREE.TorusGeometry(0.17, 0.02, 6, 24), at(x, h + 0.92, back + 0.16), GOLD);
    pinnacle(b, x, h + 1.45, back + 0.08, i === 1 ? 2.3 : 1.5, 0.12, { ...GOLD, rough: 0.4 });
  }
  for (const x of [-2.17, -0.72, 0.72, 2.17]) pinnacle(b, x, base + 3.1, back + 0.08, Math.abs(x) < 1 ? 2.1 : 1.5, 0.1, { ...GOLD, rough: 0.4 });
  // křídla mírně přivřená: čtyři malovaná pole s krajinou a zlatým nebem
  for (const e of [-1, 1]) {
    const hinge = put(at(e * 2.2, base, back, 0, -e * 0.42), at(e * 0.62, 0, 0));
    b.box(put(hinge, at(0, 1.6, 0)), 1.24, 3.2, 0.07, { ...OAK, wood: 0 });
    for (let k = 0; k < 2; k++) {
      const cy = 0.85 + k * 1.5, hills = ['#3f5a38', '#55704a', '#2f4a5e'];
      b.box(put(hinge, at(0, cy, 0.04)), 1.04, 1.32, 0.012, { ...GOLD, rough: 0.45 });
      for (let q = 0; q < 3; q++) { const s = new THREE.Shape(); s.moveTo(-0.52, -0.66); for (let i = 0; i <= 12; i++) s.lineTo(-0.52 + i * 1.04 / 12, 0.12 - q * 0.22 + 0.1 * Math.sin(i * 0.8 + q * 2 + k + e)); s.lineTo(0.52, -0.66); b.add(new THREE.ShapeGeometry(s), put(hinge, at(0, cy, 0.049 + q * 0.002)), { color: hills[2 - q], wood: -0.4, rough: 0.55 }); }
      saint(b, put(hinge, at(-0.18 + k * 0.3, cy - 0.6, 0.06).multiply(new THREE.Matrix4().makeScale(1, 1, 0.2))), 0.58, robes[(k + (e > 0 ? 1 : 0)) % 3][0], robes[(k + 1) % 3][1], skin, k + 1);
      for (const [w, h, x, yy] of [[1.12, 0.05, 0, 0.68], [1.12, 0.05, 0, -0.68], [0.05, 1.36, 0.54, 0], [0.05, 1.36, -0.54, 0]] as const) b.box(put(hinge, at(x, cy + yy, 0.055)), w, h, 0.05, GOLD);
    }
    pinnacle(b, e * 2.75, base + 3.2, back + 0.24, 1.1, 0.08, { ...GOLD, rough: 0.4 });
  }
}

/** kaple u příčné lodi: arkáda na dvou sloupech, stěna z leštěných kamenů ve zlatých spárách, tumba s relikviářem */
function chapel(b: UltraBuilder, lit: UltraBuilder): void {
  const x = 9.8, z0 = -10.2, z1 = -4.8, cap = 3.3;
  for (const z of [z0, z1]) b.lathe(at(x, 0, z), [[0.4, 0], [0.4, 0.3], [0.32, 0.36], [0.34, 0.44], [0.24, 0.54], [0.22, cap - 0.5], [0.27, cap - 0.46], [0.24, cap - 0.4], [0.36, cap - 0.06], [0.38, cap]], RED, 24);
  const span = (a: THREE.Vector3, c: THREE.Vector3, rise: number) => {
    const at3 = (t: number, y: number) => a.clone().lerp(c, (t + 1) / 2).setY(y), len = a.distanceTo(c) / 2;
    for (const [r, y] of [[0.13, 0], [0.05, -0.16]] as const) b.tube(Array.from({ length: 21 }, (_, i) => { const t = Math.sin((i / 20 - 0.5) * Math.PI); return at3(t * (len - 0.12) / len, cap + 0.08 + y + rise * arch(t)); }), r, y ? GOLD : STONE, 9, 44);
  };
  const A = V(x, 0, z0), B = V(x, 0, z1), mid = V(x, 0, (z0 + z1) / 2);
  span(A, mid, 1.0); span(mid, B, 1.0); span(A, V(SIDE, 0, z0), 1.0); span(B, V(SIDE, 0, z1), 1.0);
  // visutý svorník mezi dvěma oblouky průčelí
  b.lathe(at(x, cap - 0.42, mid.z), [[0, 0], [0.08, 0.05], [0.05, 0.12], [0.16, 0.36], [0.2, 0.5]], GOLD, 18);
  for (const [w, d, cx, cz] of [[0.34, z1 - z0 + 0.34, x, mid.z], [SIDE - x, 0.34, (x + SIDE) / 2, z0], [SIDE - x, 0.34, (x + SIDE) / 2, z1]] as const) { b.box(at(cx, cap + 1.27, cz), w, 0.16, d, STONE); b.box(at(cx, cap + 1.39, cz), w + 0.12, 0.08, d + 0.12, GOLD); }
  for (let i = 0; i <= 6; i++) pinnacle(b, x, cap + 1.43, z0 + i * (z1 - z0) / 6, i % 6 ? 0.55 : 0.95, i % 6 ? 0.06 : 0.1, { ...GOLD, rough: 0.4 });
  // obklad: nepravidelné leštěné kameny ve zlaceném loži
  const wall = sideFrame(1, SIDE, mid.z), gems = ['#6d2230', '#7a3b2c', '#4f5d3c', '#8a5a34', '#5a3550', '#38505a', '#94703e'];
  b.box(put(wall, at(0, 1.72, 0.03)), z1 - z0 - 0.2, 2.6, 0.06, { ...GOLD, rough: 0.4 });
  for (let r = 0; r < 7; r++) {
    let u = -(z1 - z0) / 2 + 0.16;
    while (u < (z1 - z0) / 2 - 0.3) {
      const w = Math.min(0.22 + b.rnd() * 0.32, (z1 - z0) / 2 - 0.14 - u), n = 7, h = 0.17, cu = u + w / 2, shape = new THREE.Shape(), turn = b.rnd();
      for (let i = 0; i < n; i++) { const a = (i + turn * 0.6) / n * Math.PI * 2, px = Math.sign(Math.cos(a)) * Math.min(1, Math.abs(Math.cos(a)) * 1.25) * (w / 2 - 0.015), py = Math.sign(Math.sin(a)) * Math.min(1, Math.abs(Math.sin(a)) * 1.25) * h * (0.86 + 0.12 * b.rnd()); if (i) shape.lineTo(px, py); else shape.moveTo(px, py); }
      b.add(new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 }), put(wall, at(cu, 0.66 + r * 0.355, 0.055)), { color: gems[Math.floor(b.rnd() * gems.length)], wood: -1, rough: 0.12 });
      u += w;
    }
  }
  // tumba s domečkovým relikviářem
  const cx = 11.2, cz = -7.5;
  b.box(at(cx, 0.1, cz), 2.8, 0.2, 2.3, MARBLE); b.box(at(cx, 0.55, cz), 1.5, 0.7, 2.0, RED); b.box(at(cx, 0.94, cz), 1.7, 0.1, 2.2, MARBLE);
  for (let i = 0; i < 4; i++) { const z = cz + (i - 1.5) * 0.48; for (const e of [-1, 1]) { b.tube(Array.from({ length: 9 }, (_, k) => { const t = Math.sin((k / 8 - 0.5) * Math.PI); return V(cx + e * 0.76, 0.62 + 0.2 * arch(t), z + t * 0.18); }), 0.018, GOLD, 6, 16); b.box(at(cx + e * 0.752, 0.5, z), 0.01, 0.34, 0.32, BLUE); } }
  const house = new THREE.Shape([new THREE.Vector2(-0.34, 0), new THREE.Vector2(0.34, 0), new THREE.Vector2(0.34, 0.42), new THREE.Vector2(0, 0.8), new THREE.Vector2(-0.34, 0.42)]);
  b.add(new THREE.ExtrudeGeometry(house, { depth: 1.3, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }), at(cx, 1.01, cz - 0.65), GOLD);
  for (let i = 0; i < 5; i++) for (const e of [-1, 1]) { const z = cz + (i - 2) * 0.25; b.box(at(cx + e * 0.365, 1.22, z), 0.012, 0.28, 0.16, i % 2 ? BLUE : RED); b.ball(cx + e * 0.368, 1.45, z, 0.022, { color: ['#7a1420', '#143c7a', '#1c5a34'][i % 3], rough: 0.08 }, 8); b.ball(cx + e * 0.21, 1.6, z, 0.028, { color: ['#143c7a', '#1c5a34', '#7a1420'][i % 3], rough: 0.08 }, 8); }
  for (let i = 0; i < 9; i++) b.ball(cx, 1.86, cz - 0.6 + i * 0.15, 0.03, GOLD, 8);
  for (const ex of [-0.7, 0.7]) for (const ez of [-0.95, 0.95]) candlestick(b, lit, cx + ex * 0.98, 0.99, cz + ez, 0.36);
}

/** volně stojící sloup v příčné lodi se sochou pod nebesy */
function statueColumn(b: UltraBuilder, x: number, z: number, kind: number): void {
  b.lathe(at(x, 0, z, 0, Math.PI / 8), [[0.76, 0], [0.76, 0.34], [0.7, 0.4], [0.7, 0.5], [0.58, 0.6], [0.56, 1.5], [0.62, 1.56], [0.66, 1.66], [0.6, 1.74], [0, 1.74]], STONE, 8);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; b.box(at(x + Math.sin(a) * 0.525, 1.05, z + Math.cos(a) * 0.525, 0, a), 0.34, 0.62, 0.03, RED); b.add(new THREE.TorusGeometry(0.1, 0.014, 6, 20), at(x + Math.sin(a) * 0.545, 1.05, z + Math.cos(a) * 0.545, 0, a), GOLD); }
  const robe: Surface = { color: '#e9e1cf', wood: -0.3, rough: 0.45 };
  saint(b, at(x, 1.74, z, 0, -Math.sign(x) * Math.PI / 2), 1.45, robe, { ...GOLD, rough: 0.36 }, robe, kind);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; b.lathe(at(x + Math.cos(a) * 0.56, 1.74, z + Math.sin(a) * 0.56), [[0.07, 0], [0.04, 0.1], [0.036, 2.8], [0.08, 2.96]], RED, 10); pinnacle(b, x + Math.cos(a) * 0.56, 4.7, z + Math.sin(a) * 0.56, 0.8, 0.07, GOLD); }
  b.lathe(at(x, 4.66, z, 0, Math.PI / 4), [[0.72, 0], [0.76, 0.06], [0.76, 0.16], [0.6, 0.2], [0.1, 1.7], [0.05, 1.76], [0.1, 1.86], [0, 2.0]], STONE, 4);
}

/** kovaná police s votivními svícemi u obvodové zdi, do lodi vystupuje jen 40 cm */
function vigil(b: UltraBuilder, lit: UltraBuilder, s: number, z: number): void {
  const iron: Surface = { color: '#2a2724', metal: 0.8, rough: 0.5 };
  for (let r = 0; r < 3; r++) {
    const x = s * (SIDE - 0.1 - r * 0.11), y = 1.25 - r * 0.16;
    b.box(at(x, y, z), 0.1, 0.02, 1.5, { ...BRASS, rough: 0.3 });
    for (let i = 0; i < 11; i++) if (b.rnd() < 0.8) candle(b, lit, x, y + 0.01, z + (i - 5) * 0.13, 0.05 + b.rnd() * 0.09, 0.02);
  }
  for (const e of [-0.72, 0.72]) { b.box(at(s * (SIDE - 0.35), 0.45, z + e), 0.03, 0.9, 0.03, iron); b.box(at(s * (SIDE - 0.2), 1.08, z + e, 0, 0, s * 0.95), 0.03, 0.42, 0.03, iron); }
  b.box(at(s * (SIDE - 0.35), 0.2, z), 0.02, 0.03, 1.44, iron);
}

export function cathedralFurniture(p: Parts, lit: UltraBuilder): ChurchLamp[] {
  const b = p.solid, robe: Surface = { color: '#e9e1cf', wood: -0.3, rough: 0.45 };
  PIERS.forEach((z, i) => {
    for (const s of [-1, 1]) {
      pier(b, s * NAVE, z);
      const x = s * (NAVE - 0.94), y = 3.4;
      b.lathe(at(x, y, z), [[0, 0], [0.08, 0.04], [0.14, 0.2], [0.28, 0.38], [0.31, 0.4], [0.31, 0.5], [0, 0.5]], STONE, 18);
      saint(b, at(x, y + 0.5, z, 0, -s * Math.PI / 2), 1.0, robe, { ...GOLD, rough: 0.36 }, robe, i * 2 + (s > 0 ? 1 : 0));
      b.lathe(at(x, y + 2.6, z, 0, Math.PI / 8), [[0.28, 0], [0.33, 0.04], [0.33, 0.14], [0.25, 0.2], [0.08, 0.9], [0.04, 0.95], [0.08, 1.03], [0, 1.15]], STONE, 8);
      for (const e of [y + 0.42, y + 2.7]) b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8), at(s * (NAVE - 0.7), e, z, 0, 0, Math.PI / 2), STONE);
    }
  });
  for (const z of [13, 8, 3, -2, -7, -12]) for (const x of [-2.9, 2.9]) pew(b, x, z - 0.03, 1.05);
  [-11.5, 11.5].forEach((x, i) => [-12, -4].forEach((z, k) => statueColumn(b, x, z, i * 2 + k)));
  altar(b, lit); chapel(b, lit); portal(b, END * 2);
  for (const s of [-1, 1]) vigil(b, lit, s, 3.5);
  const lamps = [chandelier(p, lit, 12.5, HIGH + HIGH_RISE), chandelier(p, lit, -5.5, HIGH + HIGH_RISE)];
  lamps.push({ x: 0, y: 4.4, z: -23.6, power: 34, range: 13, color: '#ffc07a' }, { x: 10.6, y: 2.9, z: -7.5, power: 9, range: 7, color: '#ffb768' }, { x: -9.2, y: 6, z: -1, power: 26, range: 15, color: '#ffc684' },
    { x: 9.2, y: 6, z: 8, power: 26, range: 15, color: '#ffc684' }, { x: 0, y: 13.5, z: 3.5, power: 60, range: 22, color: '#ffcf96' }, { x: 0, y: 13.5, z: -18, power: 60, range: 22, color: '#ffcf96' });
  return lamps;
}

/** boční okna jako plošná světla */
export const CATHEDRAL_LIGHT = { x: SIDE - 0.3, y: 6.4, rows: BAYS.map(([a, c]) => (a + c) / 2) };
const SUN = V(-0.42, 0.85, 0.3).normalize(), UP = UPPER[1];
/** slunce dopadá bazilikálními okny na podlahu a lavice hlavní lodi */
export const CATHEDRAL_SUN: StainedSun = { dir: SUN, x: -NAVE, step: 9.3, y: UP.y - TOP * UP.k, scale: UP.k, pair: UP.u, gain: 7, ashlar: true };
export function cathedralShafts(): THREE.BufferGeometry {
  const r = HALF * UP.k, foot = UP.y - FOOT * UP.k;
  return shaftGeometry(-NAVE + THICK / 2 + 0.02, CATHEDRAL_LIGHT.rows.flatMap((z) => [z - UP.u, z + UP.u]), [[-r, foot], ...Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (1 - i / 8); return [Math.cos(a) * r, UP.y + Math.sin(a) * r] as [number, number]; }), [r, foot]], SUN);
}

export function cathedralGlass(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], coord: number[] = [], idx: number[] = [], v = V(0, 0, 0), n = V(0, 0, 0);
  const panes = (m: THREE.Matrix4, list: readonly Opening[], depth: number) => {
    for (const o of list) {
      const shape = new THREE.Shape(); outline(o, shape);
      const g = new THREE.ShapeGeometry(shape, 20), p = g.getAttribute('position'), index = g.getIndex()!, base = pos.length / 3;
      n.set(0, 0, 1).transformDirection(m);
      for (let i = 0; i < p.count; i++) { v.set(p.getX(i), p.getY(i), -depth).applyMatrix4(m); pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); coord.push((p.getX(i) - o.u) / o.k, (p.getY(i) - o.y) / o.k + (o.rose ? 10 : TOP)); }
      for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    }
  };
  for (const s of [-1, 1]) {
    for (const z of CATHEDRAL_LIGHT.rows) { panes(sideFrame(s, SIDE, z), AISLE, 0.2); panes(sideFrame(s, NAVE - THICK / 2, z), UPPER, 0.22); }
    panes(endFrame(s, 0), s < 0 ? EAST : WEST, 0.2);
    for (const u of [-1, 1]) panes(endFrame(s, u * (SIDE + NAVE) / 2), AISLE, 0.2);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(new Array<number>(pos.length).fill(1), 3)); out.setAttribute('glassCoord', new THREE.Float32BufferAttribute(coord, 2));
  out.setIndex(idx);
  return out;
}
