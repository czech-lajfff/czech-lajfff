// Fantova hala Ultra: dvorana s obloukovými okny, štukovým vlysem a sochami, žebrová kopule, velká vitráž průčelí,
// kované zábradlí kolem otvoru a kavárna. Obrys, otvor, stolky a pult drží plán běžné podoby (interiors/fantaPlan.ts).
// Štíty, sochy i kresba vitráže jsou vlastní, bez skutečných znaků a nápisů.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import { FANTA_COUNTER, FANTA_FRONT, FANTA_RIM, FANTA_TABLES, FANTA_VOID } from '../fantaPlan';
import { saint } from './roomChurch';
import { cafeChair, cafeTable, cake, coffeeCup, counter, type Lamp, type Parts } from './roomFurniture';
import { BRASS, IRON, PALETTES, V } from './roomShell';

const PLASTER: Surface = { color: '#d8b173', wood: -0.5, rough: 0.85 }, STUCCO: Surface = { color: '#f0deb4', wood: -0.35, rough: 0.7 }, OCHRE: Surface = { color: '#b98a50', wood: -0.5, rough: 0.8 };
const GILT: Surface = { color: '#d0a04a', metal: 0.88, rough: 0.3 }, TEAL: Surface = { color: '#4d837b', wood: -0.5, rough: 0.6 }, MARBLE: Surface = { color: '#97503c', wood: -0.8, rough: 0.14 };
const OAK: Surface = { color: '#5a3823', rough: 0.34 }, TILE: Surface = { color: '#2f4d47', wood: -0.6, rough: 0.16 }, STONE: Surface = { color: '#ece0c6', wood: -0.35, rough: 0.55 }, LAMP: Surface = { color: '#ffdca4', rough: 1, glow: 1.7 };
const BAYS = FANTA_RIM.length - 1, SPRING = 10.7, RISE = 10.2, WELL = -4.8, I = new THREE.Matrix4();
/** pole s průchodem místo okna, stejná jako v běžné podobě */
const PASSAGES = [3, 9];

/** díly postavené kolem počátku přesune maticí na místo */
function placed(m: THREE.Matrix4, builders: readonly UltraBuilder[], build: () => void): void {
  const from = builders.map((b) => b.pos.length), v = new THREE.Vector3(), n = new THREE.Matrix3().getNormalMatrix(m);
  build();
  builders.forEach((b, k) => {
    for (let i = from[k]; i < b.pos.length; i += 3) {
      v.set(b.pos[i], b.pos[i + 1], b.pos[i + 2]).applyMatrix4(m).toArray(b.pos, i);
      v.set(b.nor[i], b.nor[i + 1], b.nor[i + 2]).applyMatrix3(n).normalize().toArray(b.nor, i);
    }
  });
}

/** pole mezi dvěma body obrysu: místní x zleva doprava při pohledu ze sálu, +z do sálu */
function bay(i: number): { w: number; angle: number; m: THREE.Matrix4 } {
  const a = FANTA_RIM[i], b = FANTA_RIM[i - 1], angle = Math.atan2(a.z - b.z, b.x - a.x);
  return { w: Math.hypot(b.x - a.x, b.z - a.z), angle, m: at((a.x + b.x) / 2, 0, (a.z + b.z) / 2, 0, angle) };
}
const joint = (i: number, d = 0) => { const p = FANTA_RIM[i], a = (bay(i).angle + bay(i + 1).angle) / 2; return at(p.x + Math.sin(a) * d, 0, p.z + Math.cos(a) * d, 0, a); };
const FRONT = at(0, 0, FANTA_FRONT, 0, Math.PI);

function archShape(w: number, y0: number, spring: number, rise = w / 2): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, y0); s.lineTo(w / 2, y0); s.lineTo(w / 2, spring); s.absellipse(0, spring, w / 2, rise, 0, Math.PI, false); s.lineTo(-w / 2, y0);
  return s;
}
const arc = (r: number, spring: number, z: number, rise = r, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * Math.PI; return V(Math.cos(a) * r, spring + Math.sin(a) * rise, z); });
function archTrim(b: UltraBuilder, r: number, y0: number, spring: number, z: number, t: number, s: Surface, n = 24): void {
  b.tube(arc(r, spring, z, r, n), t, s, 8, n * 2);
  for (const e of [-1, 1]) b.lathe(at(e * r, y0, z), [[t, 0], [t, spring - y0]], s, 10);
}
/** ostění oblouku do hloubky zdi */
function reveal(b: UltraBuilder, w: number, y0: number, spring: number, depth: number, s: Surface, n = 24): void {
  const pts = [V(w / 2, y0, 0), ...arc(w / 2, spring, 0, w / 2, n), V(-w / 2, y0, 0)], pos: number[] = [], idx: number[] = [];
  for (const p of pts) pos.push(p.x, p.y, 0, p.x, p.y, -depth);
  for (let i = 0; i < pts.length - 1; i++) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  if (g.getAttribute('normal').getX(0) > 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); g.computeVertexNormals(); }
  b.add(g, I, s);
}

const windowOf = (w: number) => ({ ww: w * 0.78, r: w * 0.39, top: 3.77 });
const UPPER = { y: 8.05, h: 1.5, u: 0.2, w: 0.25 };

/** okna sálu, horní pásmo a vitráž; barvy vrcholů násobí denní světlo */
export function fantaPanes(): THREE.BufferGeometry[] {
  const pos: number[] = [], col: number[] = [], c = new THREE.Color(), v = new THREE.Vector3();
  const add = (g: THREE.BufferGeometry, m: THREE.Matrix4, color: (p: THREE.Vector3) => string) => {
    const f = g.index ? g.toNonIndexed() : g, p = f.getAttribute('position');
    for (let i = 0; i < p.count; i += 3) {
      v.set(0, 0, 0); for (let k = 0; k < 3; k++) { v.x += p.getX(i + k) / 3; v.y += p.getY(i + k) / 3; }
      c.set(color(v));
      for (let k = 0; k < 3; k++) { const q = new THREE.Vector3().fromBufferAttribute(p, i + k).applyMatrix4(m); pos.push(q.x, q.y, q.z); col.push(c.r, c.g, c.b); }
    }
  };
  for (let i = 1; i <= BAYS; i++) {
    const { w, m } = bay(i), { ww, r, top } = windowOf(w), low = PASSAGES.includes(i) ? 0.1 : 0.9;
    add(new THREE.ShapeGeometry(archShape(ww, low, 2.67, 0.001), 2), m.clone().multiply(at(0, 0, -0.3)), () => PASSAGES.includes(i) ? '#8c7a5e' : '#a9b4b4');
    // nad poutcem barevné paprsky
    const n = 14; for (let k = 0; k < n; k++) for (const [r0, r1, set] of [[0, 0.36, ['#e9c274']], [0.36, 0.74, ['#cfd9cf', '#a8c6bd']], [0.74, 1, ['#d3a267', '#7fa79c']]] as const) add(new THREE.RingGeometry(r * r0, r * r1, 2, 1, k * Math.PI / n, Math.PI / n), m.clone().multiply(at(0, top, -0.3)), () => set[k % set.length]);
    add(new THREE.PlaneGeometry(ww, top - 2.67), m.clone().multiply(at(0, (top + 2.67) / 2, -0.3)), () => '#c3cec4');
    for (const e of [-1, 1]) add(new THREE.ShapeGeometry(archShape(w * UPPER.w, UPPER.y, UPPER.y + UPPER.h), 12), m.clone().multiply(at(e * UPPER.u * w, 0, -0.2)), () => '#c6cfca');
  }
  // vitráž: slunce s paprsky v půlkruhu, dole pás rostlinných tabulí
  const put = FRONT.clone().multiply(at(0, 0, -0.16)), glass = [['#ffe2a0'], ['#f3c66c', '#e9a94e'], ['#f6e6bd', '#e2b765'], ['#d7e2d3', '#eee2bf'], ['#a9cbc4', '#cfddd2', '#bcd2d6'], ['#7fa9b8', '#9cc0b0', '#7f98b8'], ['#4f8a80', '#b4614a', '#cf9a52', '#5b7a9a']];
  const rings = [0, 0.9, 1.9, 3.1, 4.5, 6, 7.3, 8.36];
  for (let j = 0; j < 7; j++) { const n = [24, 24, 24, 48, 48, 48, 72][j]; for (let k = 0; k < n; k++) add(new THREE.RingGeometry(rings[j], rings[j + 1], 1, 1, k * Math.PI / n, Math.PI / n), put.clone().multiply(at(0, 8.8, 0)), () => glass[j][(k * (j === 5 ? 5 : 1) + (j > 3 ? Math.floor(k / 2) : 0)) % glass[j].length]); }
  // osm tabulí: tabulky pozadí s lemem, na nich květ na stonku s listy; pod každým dílem tmavý obrys jako olovo
  const LEAD = '#3a3028', piece = (g: THREE.BufferGeometry, x: number, y: number, turn: number, sx: number, sy: number, lift: number, color: string) => {
    const m = put.clone().multiply(at(x, y, lift + 0.03, 0, 0, turn)); add(g, m.clone().multiply(new THREE.Matrix4().makeScale(sx, sy, 1)), () => color);
    add(g, m.clone().multiply(at(0, 0, -0.004)).multiply(new THREE.Matrix4().makeScale(sx + 0.02, sy + 0.02, 1)), () => LEAD);
  };
  const disc = new THREE.CircleGeometry(1, 20), bar = new THREE.PlaneGeometry(2, 2), leaf = new THREE.ShapeGeometry(new THREE.Shape().moveTo(0, -1).quadraticCurveTo(1.1, -0.1, 0, 1).quadraticCurveTo(-1.1, -0.1, 0, -1) as THREE.Shape, 8);
  for (let t = 0; t < 8; t++) {
    const cx = (t + 0.5) * 2.09 - 8.36;
    for (let k = 0; k < 6; k++) for (let y = 0; y < 8; y++) add(new THREE.PlaneGeometry(2.09 / 6, 0.385), put.clone().multiply(at(cx + (k - 2.5) * 2.09 / 6, 5.72 + (y + 0.5) * 0.385, 0)), () => k === 0 || k === 5 || y === 0 || y === 7 ? ((k + y) % 2 ? '#cf9f58' : '#d9b271') : (k + y) % 2 ? '#dfe7dc' : '#cbd9d3');
    piece(bar, cx, 6.62, 0, 0.025, 0.56, 0.012, '#4f7f5e');
    for (const e of [-1, 1]) for (const [y, l] of [[6.35, 0.36], [6.78, 0.27]]) piece(leaf, cx + e * l * 0.75, y + l * 0.5, -e * 0.95, l * 0.62, l, 0.02, e > 0 ? '#7aa77e' : '#5f9470');
    for (let k = 0; k < 8; k++) { const q = k / 8 * Math.PI * 2; piece(leaf, cx + Math.cos(q) * 0.29, 7.62 + Math.sin(q) * 0.29, q - Math.PI / 2, 0.21, 0.27, 0.028 + (k % 2) * 0.008, (t + k) % 2 ? '#c4684f' : '#d98f69'); }
    piece(disc, cx, 7.62, 0, 0.13, 0.13, 0.05, '#f0c057');
  }
  // tabule dveří
  for (const u of [-3.35, 0, 3.35]) for (const e of [-0.65, 0.65]) add(new THREE.PlaneGeometry(0.98, 1.36), FRONT.clone().multiply(at(u + e, 1.95, 0.2)), () => '#8f9c9a');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return [g];
}

/** bod kopule: `u` 0–1 napříč polem zleva, `a` výškový úhel; vrací i normálu do sálu */
function dome(i: number, u: number, a: number): { p: THREE.Vector3; n: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3 } {
  const q = FANTA_RIM[i], r = FANTA_RIM[i - 1], x = q.x + (r.x - q.x) * u, z = q.z + (r.z - q.z) * u - FANTA_FRONT, c = Math.cos(a), s = Math.sin(a);
  const side = V(r.x - q.x, 0, r.z - q.z).normalize(), up = V(-x * s, RISE * c, -z * s).normalize();
  return { p: V(x * c, SPRING + RISE * s, FANTA_FRONT + z * c), n: side.clone().cross(up).normalize(), side, up };
}
function gore(b: UltraBuilder, i: number, u0: number, u1: number, a0: number, a1: number, s: Surface, lift = 0, taper = 1): void {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], U = 6, A = Math.max(2, Math.round((a1 - a0) * 16));
  for (let j = 0; j <= A; j++) for (let k = 0; k <= U; k++) {
    const t = j / A, narrow = 1 + (taper - 1) * t, d = dome(i, 0.5 + (u0 + (u1 - u0) * k / U - 0.5) * narrow, a0 + (a1 - a0) * t);
    pos.push(d.p.x + d.n.x * lift, d.p.y + d.n.y * lift, d.p.z + d.n.z * lift); nor.push(d.n.x, d.n.y, d.n.z);
  }
  for (let j = 0; j < A; j++) for (let k = 0; k < U; k++) { const q = j * (U + 1) + k, t = q + U + 1; idx.push(q, q + 1, t, q + 1, t + 1, t); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  b.add(g, I, s);
}
const onDome = (i: number, u: number, a: number, lift = 0) => { const d = dome(i, u, a); return new THREE.Matrix4().makeBasis(d.side, d.up, d.n).setPosition(d.p.addScaledVector(d.n, lift)); };

function shield(b: UltraBuilder, m: THREE.Matrix4, k: number): void {
  const s = new THREE.Shape(); s.moveTo(-0.5, 0.55); s.quadraticCurveTo(0, 0.68, 0.5, 0.55); s.quadraticCurveTo(0.56, -0.15, 0, -0.68); s.quadraticCurveTo(-0.56, -0.15, -0.5, 0.55);
  const tones = ['#8f3b33', '#3f6a78', '#c49a4c', '#4f7a58'];
  b.add(new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3, curveSegments: 14 }), m, GILT);
  b.add(new THREE.ShapeGeometry(s, 14), m.clone().multiply(at(0, 0, 0.125)), { color: tones[k % 4], wood: -0.4, rough: 0.4 });
  b.box(m.clone().multiply(at(0, 0.05, 0.13, 0, 0, k % 2 ? 0.7 : -0.7)), 0.14, 0.95, 0.02, k % 4 === 2 ? TEAL : GILT);
  // věnec a stuhy
  for (const e of [-1, 1]) {
    b.tube([V(e * 0.5, 0.62, 0.05), V(e * 0.85, 0.75, 0.08), V(e * 1.02, 0.35, 0.08), V(e * 0.74, 0.2, 0.08), V(e * 0.72, 0.45, 0.1)].map((v) => v.applyMatrix4(m)), 0.045, STUCCO, 7, 22);
    for (let j = 0; j < 9; j++) { const a = -Math.PI / 2 + e * (0.25 + j * 0.2); b.add(new THREE.SphereGeometry(1, 8, 6), m.clone().multiply(at(Math.cos(a) * 0.75, Math.sin(a) * 0.86, 0.05, 0, 0, a + e * 1.1)).multiply(new THREE.Matrix4().makeScale(0.16, 0.055, 0.04)), j % 3 ? STUCCO : GILT); }
  }
  b.add(new THREE.SphereGeometry(0.13, 14, 10), m.clone().multiply(at(0, 0.78, 0.08)), GILT);
}

function domeShell(b: UltraBuilder): void {
  const HALF = Math.PI / 2 - 0.001, blue: Surface = { color: '#5c8c8c', wood: -0.6, rough: 0.85 }, gold: Surface = { color: '#cfa055', wood: -0.6, rough: 0.8 };
  for (let i = 1; i <= BAYS; i++) {
    gore(b, i, 0, 1, 0, HALF, { ...PLASTER, color: i % 2 ? '#d6ac68' : '#deb878' });
    // pole se štítem, nad ním zužující se malované pásy
    gore(b, i, 0.1, 0.9, 0.06, 0.5, STUCCO, 0.02); gore(b, i, 0.15, 0.85, 0.09, 0.47, blue, 0.035);
    gore(b, i, 0.13, 0.87, 0.55, 0.86, STUCCO, 0.02, 0.9); gore(b, i, 0.18, 0.82, 0.575, 0.835, gold, 0.035, 0.9);
    gore(b, i, 0.17, 0.83, 0.91, 1.18, STUCCO, 0.02, 0.8); gore(b, i, 0.23, 0.77, 0.935, 1.155, { ...blue, color: '#7fa398' }, 0.035, 0.8);
    gore(b, i, 0.24, 0.76, 1.23, 1.42, GILT, 0.02, 0.5);
    shield(b, onDome(i, 0.5, 0.29, 0.06), i);
    for (const [a, k, n] of [[0.7, 0.42, 10], [1.04, 0.24, 8]] as const) {
      const m = onDome(i, 0.5, a, 0.05); b.add(new THREE.SphereGeometry(k * 0.3, 14, 8), m, GILT);
      for (let j = 0; j < n; j++) { const q = j / n * Math.PI * 2; b.add(new THREE.SphereGeometry(1, 10, 6), m.clone().multiply(at(Math.cos(q) * k * 0.75, Math.sin(q) * k * 0.75, 0, 0, 0, q)).multiply(new THREE.Matrix4().makeScale(k * 0.42, k * 0.17, 0.045)), j % 2 ? STUCCO : GILT); }
      if (a < 0.8) for (const e of [-1, 1]) b.tube([V(e * 0.45, 0, 0), V(e * 0.8, 0.35, 0.01), V(e * 1.05, 0, 0.01), V(e * 0.8, -0.28, 0.01), V(e * 0.66, -0.02, 0.01)].map((v) => v.applyMatrix4(m)), 0.035, GILT, 6, 20);
    }
    for (const a of [0.03, 0.525, 0.885, 1.205]) b.tube([0, 0.25, 0.5, 0.75, 1].map((u) => { const d = dome(i, u, a); return d.p.addScaledVector(d.n, 0.03); }), 0.05, a < 0.1 ? GILT : STUCCO, 7, 8);
  }
  for (let i = 1; i < BAYS; i++) {
    const rib = (lift: number) => Array.from({ length: 15 }, (_, j) => { const a = j / 14 * 1.5, d = dome(i, 0, a), e = dome(i + 1, 1, a); return d.p.addScaledVector(d.n.add(e.n).normalize(), lift); });
    b.tube(rib(0.03), 0.15, STUCCO, 10, 44); b.tube(rib(0.17), 0.045, GILT, 7, 44);
    for (const a of [0.12, 0.525, 0.885]) { const d = dome(i, 0, a), e = dome(i + 1, 1, a), n = d.n.clone().add(e.n).normalize(), p = d.p.addScaledVector(n, 0.16); b.ball(p.x, p.y, p.z, 0.13, GILT, 14); }
  }
  // vrchol kopule: polovina paprsčité rozety opřená o průčelí
  const profile = ([[1.05, -0.1], [1.0, 0.02], [0.75, 0.06], [0.7, 0.14], [0.3, 0.18], [0, 0.32]] as const).map(([r, y]) => new THREE.Vector2(r, y));
  b.add(new THREE.LatheGeometry(profile, 24, -Math.PI / 2, Math.PI), at(0, SPRING + RISE - 0.12, FANTA_FRONT - 0.02, Math.PI), GILT);
}

function facade(b: UltraBuilder, lit: UltraBuilder): void {
  // čelní zeď s velkým obloukem
  const s = new THREE.Shape(); s.moveTo(-12.5, 0); s.lineTo(12.5, 0); s.lineTo(12.5, SPRING); s.absellipse(0, SPRING, 12.5, RISE, 0, Math.PI, false); s.lineTo(-12.5, 0); s.holes.push(archShape(17, 5.62, 8.8));
  b.add(new THREE.ShapeGeometry(s, 48), I, PLASTER);
  reveal(b, 17, 5.62, 8.8, 0.3, STUCCO, 48); b.box(at(0, 5.6, -0.02), 17.3, 0.14, 0.42, STUCCO);
  for (const [r, t, z, c] of [[8.62, 0.14, 0.04, STUCCO], [8.92, 0.05, 0.05, GILT], [9.35, 0.09, 0.04, STUCCO]] as const) archTrim(b, r, 5.62, 8.8, z, t, c, 48);
  // štukové listy v mezikruží oblouku
  for (let i = 0; i < 40; i++) { const a = (i + 0.5) / 40 * Math.PI; b.add(new THREE.SphereGeometry(1, 10, 6), at(Math.cos(a) * 9.13, 8.8 + Math.sin(a) * 9.13, 0.03, 0, 0, a + 0.9).multiply(new THREE.Matrix4().makeScale(0.24, 0.09, 0.05)), i % 4 ? STUCCO : GILT); }
  b.tube(Array.from({ length: 41 }, (_, i) => { const a = i / 40 * Math.PI; return V(Math.cos(a) * 12.38, SPRING + Math.sin(a) * (RISE - 0.1), 0.1); }), 0.16, STUCCO, 10, 90);
  // kamenné členění vitráže: hlavní pruty, prstence a olovo
  const z = -0.13, stone: Surface = { ...OAK, wood: 0 }, lead: Surface = { color: '#22241f', metal: 0.5, rough: 0.5 };
  for (let i = -4; i <= 4; i++) b.box(at(i * 2.09, 7.25, z), i ? 0.13 : 0.18, 3.2, 0.12, stone);
  b.box(at(0, 8.8, z), 16.9, 0.2, 0.18, stone); b.box(at(0, 5.72, z), 16.9, 0.16, 0.16, stone);
  for (const r of [1.9, 4.5, 7.3]) b.tube(arc(r, 8.8, z, r, 40), 0.06, stone, 7, 80);
  for (const r of [0.9, 3.1, 6]) b.tube(arc(r, 8.8, z, r, 40), 0.022, lead, 6, 70);
  for (let i = 1; i < 12; i++) { const a = i * Math.PI / 12, c = Math.cos(a), q = Math.sin(a); b.tube([V(c * 1.9, 8.8 + q * 1.9, z), V(c * 8.4, 8.8 + q * 8.4, z)], 0.055, stone, 7, 2); }
  for (let i = 0; i < 48; i++) { const a = i * Math.PI / 48, c = Math.cos(a), q = Math.sin(a); b.tube([V(c * (i % 2 ? 3.1 : 0.9), 8.8 + q * (i % 2 ? 3.1 : 0.9), z), V(c * 7.3, 8.8 + q * 7.3, z)], 0.014, lead, 4, 1); }
  for (let i = 0; i < 49; i++) if (i % 6) b.box(at(-8.36 + i * 16.72 / 48, 7.26, z), 0.012, 3.08, 0.02, lead); for (let i = 1; i < 8; i++) b.box(at(0, 5.72 + i * 0.385, z), 16.72, 0.012, 0.02, lead);
  // dvoukřídlé dveře v mramorovém obložení
  b.box(at(0, 0.48, 0.02), 25, 0.96, 0.05, TILE); b.box(at(0, 1.0, 0.04), 25, 0.09, 0.1, GILT);
  for (const u of [-3.35, 0, 3.35]) {
    b.box(at(u, 1.56, 0.07), 2.98, 3.12, 0.14, MARBLE);
    b.box(at(u, 1.45, 0.15), 2.66, 2.9, 0.05, { ...OAK, color: '#35200f' });
    for (const e of [-0.65, 0.65]) {
      for (const k of [-1, 1]) b.board(at(u + e + k * 0.56, 1.42, 0.2, 0, 0, Math.PI / 2), 2.76, 0.13, 0.06, OAK);
      for (const [y, h] of [[0.12, 0.18], [1.18, 0.17], [2.72, 0.16]]) b.board(at(u + e, y, 0.2), 1.0, h, 0.06, OAK);
      b.board(at(u + e, 0.65, 0.19), 1.0, 0.9, 0.03, { ...OAK, color: '#6d4529' }); b.board(at(u + e, 0.65, 0.21), 0.72, 0.6, 0.02, OAK);
      for (const k of [-0.25, 0.25]) b.box(at(u + e + k, 1.95, 0.205), 0.02, 1.36, 0.02, BRASS); b.tube(arc(0.48, 1.98, 0.21, 0.55, 14), 0.014, BRASS, 6, 24);
      b.tube([V(u + e * 0.24, 0.98, 0.23), V(u + e * 0.24, 1.0, 0.275), V(u + e * 0.24, 1.42, 0.275), V(u + e * 0.24, 1.44, 0.23)], 0.014, BRASS, 8, 14);
    }
    b.box(at(u, 3.17, 0.12), 3.12, 0.13, 0.26, STUCCO); b.lathe(at(u, 3.42, 0.03, Math.PI / 2), [[0.2, 0], [0.2, 0.06], [0.13, 0.1], [0, 0.13]], GILT, 28);
    for (const e of [-1, 1]) b.tube([V(u + e * 0.2, 3.36, 0.06), V(u + e * 0.55, 3.52, 0.06), V(u + e * 0.95, 3.34, 0.06), V(u + e * 1.3, 3.3, 0.06)], 0.04, STUCCO, 7, 18);
  }
  // římsa nad dveřmi, pás s festony a pilastry po stranách
  for (const [y, h, d, c] of [[3.7, 0.18, 0.4, STUCCO], [3.83, 0.06, 0.46, GILT], [5.3, 0.12, 0.2, STUCCO], [5.42, 0.05, 0.24, GILT]] as const) b.box(at(0, y, d / 2), y < 4 ? 13 : 25, h, d, c);
  b.box(at(0, 4.55, 0.015), 17, 1.1, 0.03, TEAL);
  for (let i = 0; i < 9; i++) { const u = -7.2 + i * 1.8; b.tube([V(u - 0.78, 4.95, 0.05), V(u - 0.4, 4.45, 0.08), V(u, 4.3, 0.09), V(u + 0.4, 4.45, 0.08), V(u + 0.78, 4.95, 0.05)], 0.07, STUCCO, 8, 22); b.lathe(at(u - 0.9, 4.95, 0.02, Math.PI / 2), [[0.13, 0], [0.12, 0.05], [0.06, 0.08], [0, 0.1]], GILT, 18); b.ball(u, 4.32, 0.12, 0.1, GILT, 12); }
  for (const e of [-1, 1]) {
    for (const u of [6.6, 10.7]) { b.box(at(e * u, 2.6, 0.09), 0.46, 5.2, 0.18, MARBLE); b.box(at(e * u, 0.35, 0.12), 0.62, 0.7, 0.24, STUCCO); b.box(at(e * u, 5.0, 0.13), 0.66, 0.34, 0.26, STUCCO); b.box(at(e * u, 4.8, 0.13), 0.7, 0.06, 0.28, GILT); }
    // malované pole s vázou květů
    b.box(at(e * 8.65, 2.95, 0.02), 3.1, 3.3, 0.04, STUCCO); b.box(at(e * 8.65, 2.95, 0.035), 2.85, 3.05, 0.03, { color: '#7fa398', wood: -0.6, rough: 0.85 });
    b.lathe(at(e * 8.65, 1.6, 0.05).multiply(new THREE.Matrix4().makeScale(1, 1, 0.3)), [[0.3, 0], [0.12, 0.12], [0.1, 0.25], [0.42, 0.6], [0.46, 0.85], [0.34, 1], [0.4, 1.06]], GILT, 28);
    for (let j = 0; j < 13; j++) { const a = Math.PI * (0.08 + 0.84 * j / 12), l = 0.75 + 0.45 * Math.sin(j * 2.2) ** 2, x = e * 8.65 + Math.cos(a) * l * 0.95, y = 2.7 + Math.sin(a) * l; b.tube([V(e * 8.65, 2.62, 0.07), V(e * 8.65 + Math.cos(a) * l * 0.4, 2.7 + Math.sin(a) * l * 0.65, 0.09), V(x, y, 0.07)], 0.015, { color: '#3f6248', rough: 0.7 }, 5, 10); for (let k = 0; k < 6; k++) b.add(new THREE.SphereGeometry(1, 8, 5), at(x + Math.cos(k * 1.047) * 0.075, y + Math.sin(k * 1.047) * 0.075, 0.08, 0, 0, k * 1.047).multiply(new THREE.Matrix4().makeScale(0.08, 0.045, 0.02)), { color: ['#e6c67c', '#c2604c', '#f0e2cc'][j % 3], rough: 0.7 }); b.ball(x, y, 0.095, 0.032, GILT, 8); }
    saint(b, at(e * 10.7, 5.5, 0.32), 1.55, STONE, { ...STONE, color: '#ddcfae' }, STONE, -1); b.box(at(e * 10.7, 5.42, 0.3), 0.9, 0.16, 0.6, STUCCO);
    lantern(b, lit, e * 6.6, 3.15);
  }
}

/** kovaná konzola s mléčnou koulí na pilastru */
function lantern(b: UltraBuilder, lit: UltraBuilder, x: number, y: number): void {
  b.lathe(at(x, y, 0.18, Math.PI / 2), [[0.1, 0], [0.1, 0.02], [0.05, 0.04], [0, 0.05]], BRASS, 18);
  b.tube([V(x, y - 0.12, 0.2), V(x, y - 0.22, 0.32), V(x, y - 0.1, 0.42), V(x, y + 0.02, 0.4)], 0.016, BRASS, 7, 18);
  b.lathe(at(x, y + 0.02, 0.4), [[0, 0], [0.07, 0.01], [0.06, 0.035], [0.075, 0.05]], BRASS, 18);
  lit.ball(x, y + 0.18, 0.4, 0.145, LAMP, 22); b.lathe(at(x, y + 0.31, 0.4), [[0.05, 0], [0.03, 0.03], [0.012, 0.09], [0, 0.1]], BRASS, 14);
}

function wallBay(b: UltraBuilder, i: number, w: number): void {
  const { ww, r, top } = windowOf(w), pass = PASSAGES.includes(i), low = pass ? 0.02 : 0.84, stone: Surface = { ...OAK, wood: 0 };
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, SPRING); s.lineTo(-w / 2, SPRING); s.lineTo(-w / 2, 0);
  s.holes.push(archShape(ww, low, top)); for (const e of [-1, 1]) { const h = archShape(w * UPPER.w, UPPER.y, UPPER.y + UPPER.h); s.holes.push(new THREE.Path(h.getPoints(12).map((p) => new THREE.Vector2(p.x + e * UPPER.u * w, p.y)))); }
  b.add(new THREE.ShapeGeometry(s, 16), I, PLASTER);
  reveal(b, ww, low, top, 0.34, STUCCO);
  archTrim(b, r + 0.06, low, top, 0.02, 0.07, STUCCO); archTrim(b, r + 0.15, low, top, 0.02, 0.028, GILT);
  // klenák s listem
  b.box(at(0, top + r + 0.12, 0.08), 0.32, 0.46, 0.2, STUCCO); b.add(new THREE.SphereGeometry(1, 14, 10), at(0, top + r + 0.12, 0.17).multiply(new THREE.Matrix4().makeScale(0.1, 0.17, 0.05)), GILT);
  // okno: hlavní pruty, poutec a vějíř
  const z = -0.27; for (const u of [-0.25, 0, 0.25]) b.box(at(u * ww, (top + low) / 2, z), u ? 0.05 : 0.09, top - low, 0.07, stone);
  for (const y of [2.67, top]) b.box(at(0, y, z), ww, y < 3 ? 0.13 : 0.08, 0.09, stone);
  if (!pass) b.box(at(0, 1.55, z), ww, 0.05, 0.06, stone);
  for (const k of [0.36, 0.74]) b.tube(arc(r * k, top, z), 0.024, stone, 6, 36); for (let k = 1; k < 7; k++) { const a = k * Math.PI / 7; b.tube([V(Math.cos(a) * r * 0.36, top + Math.sin(a) * r * 0.36, z), V(Math.cos(a) * r, top + Math.sin(a) * r, z)], 0.02, stone, 5, 1); }
  if (pass) { // prosklené dveře průchodu
    for (const e of [-1, 1]) { b.box(at(e * ww * 0.25, 0.42, z + 0.01), ww * 0.42, 0.62, 0.06, OAK); b.box(at(e * ww * 0.25, 0.1, z), ww * 0.5, 0.2, 0.08, stone); b.tube([V(e * 0.12, 0.95, z + 0.05), V(e * 0.12, 1.45, z + 0.05)], 0.015, BRASS, 8, 2); }
    for (const e of [-1, 1]) b.box(at(e * (w + ww) / 4, 0.42, 0.03), (w - ww) / 2, 0.84, 0.06, TILE);
  } else {
    // parapet s obkladem v rámu a mosaznou mřížkou topení
    b.box(at(0, 0.42, 0.03), w, 0.84, 0.06, TILE); b.box(at(0, 0.85, -0.05), ww + 0.24, 0.07, 0.42, MARBLE);
    b.box(at(0, 0.44, 0.065), ww - 0.3, 0.5, 0.02, BRASS); b.box(at(0, 0.44, 0.075), ww - 0.4, 0.4, 0.012, { color: '#1b1c1a', rough: 0.8 });
    const n = Math.floor((ww - 0.4) / 0.09); for (let k = 0; k <= n; k++) b.box(at(-(ww - 0.4) / 2 + k * (ww - 0.4) / n, 0.44, 0.085), 0.02, 0.4, 0.012, BRASS);
    b.box(at(0, 0.44, 0.09), ww - 0.4, 0.02, 0.012, BRASS);
  }
  b.box(at(0, 0.09, 0.05), w, 0.18, 0.1, MARBLE);
  // římsy a modrozelený vlys se štukem
  for (const [y, h, d, c] of [[6.3, 0.1, 0.12, GILT], [6.45, 0.18, 0.28, STUCCO], [6.57, 0.07, 0.34, STUCCO], [7.5, 0.1, 0.2, GILT], [7.64, 0.18, 0.42, STUCCO], [7.77, 0.07, 0.5, STUCCO], [10.42, 0.08, 0.14, GILT], [10.58, 0.22, 0.34, STUCCO], [10.73, 0.08, 0.42, STUCCO]] as const) b.box(at(0, y, d / 2), w + d * 0.25, h, d, c);
  b.box(at(0, 7.03, 0.03), w, 0.86, 0.06, TEAL);
  const n = Math.max(3, Math.round(w / 0.95)); for (let k = 0; k < n; k++) {
    const u = (k - (n - 1) / 2) * w / n, m = at(u, 7.03, 0.07);
    b.lathe(m.clone().multiply(at(0, 0, 0, Math.PI / 2)), [[0.17, 0], [0.16, 0.03], [0.07, 0.03], [0, 0.07]], GILT, 22);
    for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4; b.add(new THREE.SphereGeometry(1, 8, 6), m.clone().multiply(at(Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0, 0, 0, a)).multiply(new THREE.Matrix4().makeScale(0.1, 0.045, 0.03)), STUCCO); }
    for (const e of [-1, 1]) b.tube([V(u + e * w / n / 2, 6.76, 0.06), V(u + e * w / n * 0.36, 7.02, 0.08), V(u + e * w / n / 2, 7.3, 0.06)], 0.025, STUCCO, 6, 12);
  }
  for (let k = 0; k < Math.round(w / 0.24); k++) b.box(at(-w / 2 + (k + 0.5) * w / Math.round(w / 0.24), 7.53, 0.25), 0.11, 0.1, 0.16, STUCCO);
  // horní dvojice oken
  for (const e of [-1, 1]) placed(at(e * UPPER.u * w, 0, 0), [b], () => {
    const q = w * UPPER.w; reveal(b, q, UPPER.y, UPPER.y + UPPER.h, 0.24, STUCCO, 14); archTrim(b, q / 2 + 0.05, UPPER.y, UPPER.y + UPPER.h, 0.02, 0.05, STUCCO, 16); b.box(at(0, UPPER.y - 0.05, 0.05), q + 0.24, 0.1, 0.2, STUCCO);
    b.box(at(0, UPPER.y + 0.95, -0.17), 0.045, 1.9 + q * 0.2, 0.05, stone); for (const y of [0.55, 1.1]) b.box(at(0, UPPER.y + y, -0.17), q, 0.035, 0.05, stone); b.box(at(0, UPPER.y + UPPER.h, -0.17), q, 0.06, 0.06, stone);
  });
}

function floorShell(b: UltraBuilder): void {
  const v = FANTA_VOID, N = 96, s = new THREE.Shape(FANTA_RIM.map((p) => new THREE.Vector2(p.x, -p.z)));
  s.holes.push(new THREE.Path(Array.from({ length: N }, (_, i) => { const a = i / N * Math.PI * 2; return new THREE.Vector2(v.x + v.rx * Math.cos(a), -v.z - v.rz * Math.sin(a)); })));
  const terrazzo = (color: string): Surface => ({ color, wood: -0.8, rough: 0.13 });
  b.add(new THREE.ShapeGeometry(s), at(0, 0, 0, -Math.PI / 2), terrazzo('#cdb99d'));
  const oval = (d: number, a: number, y: number) => V(v.x + (v.rx + d) * Math.cos(a), y, v.z + (v.rz + d) * Math.sin(a));
  const strip = (pts: [THREE.Vector3, THREE.Vector3][], c: Surface, ny: number) => {
    const pos: number[] = [], idx: number[] = []; for (const [p, q] of pts) pos.push(p.x, p.y, p.z, q.x, q.y, q.z);
    for (let i = 0; i < pts.length - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const n = g.getAttribute('normal'), wrong = ny ? n.getY(4) < 0 : n.getX(0) * (v.x - pos[0]) + n.getZ(0) * (v.z - pos[2]) < 0;
    if (wrong) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); g.computeVertexNormals(); }
    b.add(g, I, c);
  };
  const ring = (d0: number, d1: number, c: string, a0 = 0, a1 = Math.PI * 2, y = 0.004) => { const n = Math.max(2, Math.ceil((a1 - a0) / 0.065)); strip(Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [oval(d0, a, y), oval(d1, a, y)]; }), terrazzo(c), 1); };
  ring(-0.02, 0.3, '#e4d8c2'); ring(0.3, 0.37, '#8e4a38'); ring(0.37, 0.44, '#c9a765'); ring(1.28, 1.34, '#c9a765'); ring(1.34, 1.5, '#8e4a38');
  for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24; ring(0.44, 1.28, i % 2 ? '#dccbae' : '#6f8d82', a + 0.004, a + Math.PI / 24 - 0.004); const p = oval(0.86, a + Math.PI / 48, 0.007); b.add(new THREE.CircleGeometry(0.13, 4), at(p.x, 0.007, p.z, -Math.PI / 2, 0, -a), terrazzo(i % 2 ? '#8e4a38' : '#e8dcc4')); }
  // pás podél stěn a kosočtverce v osách polí
  const inner = (i: number, k: number) => V(FANTA_RIM[i].x * k, 0.004, FANTA_FRONT + (FANTA_RIM[i].z - FANTA_FRONT) * k);
  for (const [k0, k1, c] of [[0.955, 0.93, '#8e4a38'], [0.93, 0.922, '#c9a765'], [0.922, 0.87, '#8fa197'], [0.87, 0.862, '#c9a765'], [0.862, 0.85, '#8e4a38']] as const) strip(FANTA_RIM.map((_, i) => [inner(i, k0), inner(i, k1)]), terrazzo(c), 1);
  for (let i = 1; i <= BAYS; i++) for (const u of [0.2, 0.5, 0.8]) { const p = inner(i, 0.896).lerp(inner(i - 1, 0.896), u); b.add(new THREE.CircleGeometry(u === 0.5 ? 0.24 : 0.14, 4), at(p.x, 0.007, p.z, -Math.PI / 2, 0, bay(i).angle), terrazzo(u === 0.5 ? '#e8dcc4' : '#8e4a38')); }
  // otvor: obložený límec, pod ním prstenec stropu odbavovací haly a její podlaha
  const wall = (y0: number, y1: number, d: number, c: Surface) => strip(Array.from({ length: N + 1 }, (_, i) => { const a = i / N * Math.PI * 2; return [oval(d, a, y0), oval(d, a, y1)]; }), c, 0);
  wall(-0.35, 0.004, 0, STUCCO); wall(-0.42, -0.35, 0.02, GILT); wall(-1.35, -0.42, 0, TEAL); wall(-1.45, -1.35, 0.02, GILT); wall(WELL, -1.45, 0, { color: '#d8cdb8', wood: -0.4, rough: 0.5 });
  for (let i = 0; i < 32; i++) { const a = (i + 0.5) * Math.PI / 16, p = oval(-0.03, a, -0.88), q = V(-Math.cos(a) / v.rx, 0, -Math.sin(a) / v.rz).normalize(), m = at(p.x, p.y, p.z, 0, Math.atan2(q.x, q.z)); b.lathe(m.clone().multiply(at(0, 0, 0, Math.PI / 2)), [[0.2, 0], [0.18, 0.04], [0.08, 0.04], [0, 0.08]], i % 2 ? GILT : STUCCO, 20); }
  b.add(new THREE.CircleGeometry(1, N).scale(v.rx, v.rz, 1), at(v.x, WELL, v.z, -Math.PI / 2), { color: '#8c8579', wood: -0.8, rough: 0.2 });
  for (let i = 0; i < 9; i++) { const x = -3.6 + i * 0.9, l = v.rz * Math.sqrt(1 - (x / v.rx) ** 2); b.box(at(v.x + x, WELL + 0.002, v.z), 0.012, 0.004, l * 2, { color: '#5e584f', rough: 0.6 }); const k = v.rx * Math.sqrt(Math.max(0, 1 - ((i - 4) * 0.95 / v.rz) ** 2)); b.box(at(v.x, WELL + 0.002, v.z + (i - 4) * 0.95), k * 2, 0.004, 0.012, { color: '#5e584f', rough: 0.6 }); }
}

/** kované zábradlí s rozvilinami, mosazným madlem a svítícími sloupky */
function balustrade(b: UltraBuilder, lit: UltraBuilder): void {
  const v = FANTA_VOID, N = 32, iron: Surface = { ...IRON, color: '#26423d' }, p = (i: number, y: number, d = 0.09) => { const a = i / N * Math.PI * 2; return V(v.x + (v.rx + d) * Math.cos(a), y, v.z + (v.rz + d) * Math.sin(a)); };
  const loop = (y: number, r: number, s: Surface) => b.tube(Array.from({ length: 64 }, (_, i) => p(i / 2, y)), r, s, 10, 192, true);
  loop(1.04, 0.036, BRASS); loop(0.98, 0.014, iron); loop(0.82, 0.012, iron); loop(0.14, 0.018, iron);
  for (let i = 0; i < N; i++) {
    const q = p(i, 0), big = i % 4 === 0;
    b.lathe(at(q.x, 0, q.z), big ? [[0.075, 0], [0.075, 0.08], [0.045, 0.12], [0.04, 0.95], [0.06, 1.0], [0.06, 1.1], [0.03, 1.14]] : [[0.04, 0], [0.035, 0.04], [0.017, 0.07], [0.017, 0.5], [0.028, 0.53], [0.017, 0.56], [0.017, 1.01]], big ? BRASS : iron, 14);
    if (big) { lit.ball(q.x, 1.25, q.z, 0.095, { ...LAMP, glow: 1.2 }, 18); b.lathe(at(q.x, 1.33, q.z), [[0.04, 0], [0.02, 0.02], [0, 0.07]], BRASS, 12); }
    // pole mezi sloupky: dvojitá voluta, květ a kroužky pod madlem
    const c = (u: number, y: number) => p(i + u, y);
    for (const e of [-1, 1]) {
      const spiral = Array.from({ length: 15 }, (_, k) => { const t = k / 14, a = -Math.PI / 2 + t * Math.PI * 2.6, r = 0.24 * (1 - t * 0.78); return c(0.5 + e * (0.22 + Math.cos(a) * r * 0.75) , 0.42 + Math.sin(a) * r); });
      b.tube(spiral, 0.0095, iron, 6, 34); b.tube([c(0.5, 0.15), c(0.5 + e * 0.12, 0.3), c(0.5 + e * 0.04, 0.55), c(0.5 + e * 0.2, 0.8)], 0.009, iron, 5, 14);
    }
    const f = c(0.5, 0.5); b.ball(f.x, f.y, f.z, 0.034, BRASS, 10);
    for (const u of [0.17, 0.39, 0.61, 0.83]) b.tube(Array.from({ length: 10 }, (_, k) => { const a = k / 10 * Math.PI * 2; return c(u + Math.cos(a) * 0.075, 0.9 + Math.sin(a) * 0.062); }), 0.0065, BRASS, 5, 18, true);
  }
}

export function fantaShell(b: UltraBuilder): void {
  floorShell(b);
  for (let i = 1; i <= BAYS; i++) { const { w, m } = bay(i); placed(m, [b], () => wallBay(b, i, w)); }
  domeShell(b);
}

export function fantaFurniture(parts: Parts, lit: UltraBuilder): Lamp[] {
  const b = parts.solid;
  placed(FRONT, [b, lit], () => facade(b, lit));
  // pilastry v rozích polí: mramorový dřík, hlavice, lampa a nad římsou postava
  for (let i = 1; i < BAYS; i++) placed(joint(i), [b, lit], () => {
    b.box(at(0, 0.45, 0.13), 0.5, 0.9, 0.26, STUCCO); b.box(at(0, 0.93, 0.13), 0.54, 0.07, 0.29, GILT);
    b.box(at(0, 3.2, 0.12), 0.36, 4.5, 0.2, MARBLE); for (const e of [-0.1, 0.1]) b.box(at(e, 3.3, 0.225), 0.03, 3.4, 0.014, GILT);
    b.box(at(0, 5.6, 0.14), 0.5, 0.42, 0.28, STUCCO); b.box(at(0, 5.38, 0.14), 0.44, 0.05, 0.3, GILT); b.box(at(0, 5.86, 0.15), 0.6, 0.12, 0.36, STUCCO);
    for (const e of [-1, 1]) b.tube([V(e * 0.05, 5.5, 0.29), V(e * 0.2, 5.62, 0.31), V(e * 0.26, 5.75, 0.31), V(e * 0.18, 5.78, 0.32), V(e * 0.17, 5.7, 0.32)], 0.024, GILT, 6, 16);
    b.box(at(0, 6.15, 0.12), 0.4, 0.5, 0.24, STUCCO); b.box(at(0, 7.03, 0.12), 0.4, 0.86, 0.22, STUCCO); b.lathe(at(0, 7.03, 0.23, Math.PI / 2), [[0.15, 0], [0.13, 0.05], [0, 0.08]], GILT, 20);
    b.box(at(0, 7.9, 0.32), 0.62, 0.2, 0.56, STUCCO); saint(b, at(0, 8.0, 0.36, 0, (i % 3 - 1) * 0.25), 1.12, STONE, { ...STONE, color: '#ddcfae' }, STONE, i % 2 ? -1 : -2);
    b.box(at(0, 9.1, 0.04), 0.3, 2.3, 0.08, OCHRE); b.box(at(0, 10.35, 0.12), 0.44, 0.24, 0.24, GILT);
    lantern(b, lit, 0, 3.2);
  });
  balustrade(b, lit);
  FANTA_TABLES.forEach(({ x, z }, i) => {
    cafeTable(parts, x, z); cafeChair(b, x, z + 0.74, Math.PI); cafeChair(b, x, z - 0.74, 0);
    if (i % 2 === 0) { coffeeCup(parts, x + 0.12, 0.772, z + 0.17, 0.8 + i); cake(b, x - 0.13, 0.772, z + 0.05, i); }
    b.lathe(at(x, 0.772, z - 0.12), [[0.03, 0], [0.034, 0.02], [0.02, 0.07], [0.024, 0.11], [0.02, 0.11]], { color: '#f0e9da', rough: 0.2 }, 16);
    for (let k = 0; k < 3; k++) { b.tube([V(x, 0.87, z - 0.12), V(x + Math.sin(k * 2.1) * 0.03, 0.97, z - 0.12 + Math.cos(k * 2.1) * 0.03)], 0.003, { color: '#4d6b45', rough: 0.7 }, 5, 2); b.ball(x + Math.sin(k * 2.1) * 0.032, 0.985, z - 0.12 + Math.cos(k * 2.1) * 0.032, 0.02, { color: ['#c2604c', '#e6c67c', '#f0e2cc'][k], rough: 0.8 }, 9, 0.75); }
  });
  const c = FANTA_COUNTER;
  placed(at((c.x0 + c.x1) / 2, 0, (c.z0 + c.z1) / 2, 0, Math.PI / 2), [b, parts.glass], () => counter(parts, 'cafe', (c.z1 - c.z0) * 2, 0, { ...PALETTES.cafe, wood: '#5a3823' }));
  const lamps: Lamp[] = [[-8.4, 1], [8.4, 1], [-6.4, -6.4], [6.4, -6.4]].map(([x, z]) => ({ x, y: 3.6, z, power: 34, color: '#ffd9a4' }));
  // odraz lamp od kopule a světlo z haly pod otvorem
  return [...lamps, { x: 0, y: 11.5, z: 2, power: 150, color: '#ffe0b0', range: 24 } as Lamp, { x: 0, y: -2.6, z: 0.4, power: 22, color: '#fff0d8' }];
}
