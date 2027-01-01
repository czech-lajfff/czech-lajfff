// Podrobné modely mobiliáře ulic pro Ultra: litina, prkna, trubky, plech a sklo. Počátky, rozměry, výšky sedáků a líc
// (+z) drží běžné modely (city/furnitureModels.ts, roads/signModels.ts), kolize i místa k sezení proto platí beze změny.
import { STOP_LETTERS } from '../../roads/signModels';
import * as THREE from 'three';
import type { FurnKind } from '../furnitureModels';
import type { SignKind } from '../../roads/signs';
import { stopPlateIcon, stopPlateShape } from '../../transit/stopProps';
import { TRANSIT_PAPER } from '../../transit/routePalette';
import { at, UltraBuilder, type Surface } from './ultraBuilder';

const IRON: Surface = { color: '#1c2420', metal: 0.35, rough: 0.46 }, STEEL: Surface = { color: '#a4a9ac', metal: 0.85, rough: 0.38 };
const ZINC: Surface = { color: '#9aa0a3', metal: 0.6, rough: 0.52 }, DARKSTEEL: Surface = { color: '#33393c', metal: 0.5, rough: 0.42 };
const BOLT: Surface = { color: '#7d8284', metal: 0.9, rough: 0.35 }, BRASS: Surface = { color: '#b48a3e', metal: 0.95, rough: 0.28 };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** soustružený tvar se žlábky: poloměr se po obvodu vlní */
function fluted(b: UltraBuilder, m: THREE.Matrix4, profile: [number, number][], ribs: number, depth: number, s: Surface): void {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), ribs * 4), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), k = 1 - depth * (0.5 + 0.5 * Math.cos(Math.atan2(x, z) * ribs));
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  g.computeVertexNormals();
  b.add(g, m, s);
}
function bolt(b: UltraBuilder, x: number, y: number, z: number, r = 0.012, facing: 'y' | 'z' = 'z'): void {
  b.add(new THREE.CylinderGeometry(r, r, r, 6), facing === 'z' ? at(x, y, z, Math.PI / 2) : at(x, y, z), BOLT);
}
/** deska z tvaru se sraženou hranou, líc do +z v rovině z */
function plate(b: UltraBuilder, shape: THREE.Shape, m: THREE.Matrix4, depth: number, s: Surface, bevel = 0.003): void {
  // symboly v horních vrstvách jsou ploché, hranu má jen spodní plech
  if (!bevel) { b.add(new THREE.ShapeGeometry(shape, 16), m, s); return; }
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 16 });
  g.translate(0, 0, -depth);
  b.add(g, m, s);
}
function rounded(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}
/** mnohoúhelník se zaoblenými rohy */
function polygon(pts: [number, number][], r: number): THREE.Shape {
  const s = new THREE.Shape(), n = pts.length;
  pts.forEach((p, i) => {
    const a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], la = Math.hypot(a[0] - p[0], a[1] - p[1]), lc = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const q: [number, number] = [p[0] + (a[0] - p[0]) * r / la, p[1] + (a[1] - p[1]) * r / la], t: [number, number] = [p[0] + (c[0] - p[0]) * r / lc, p[1] + (c[1] - p[1]) * r / lc];
    if (i === 0) s.moveTo(...q); else s.lineTo(...q);
    s.quadraticCurveTo(p[0], p[1], t[0], t[1]);
  });
  s.closePath();
  return s;
}

function bench(b: UltraBuilder): void {
  const wood: Surface = { color: '#8d5a30', rough: 0.6 };
  for (const z of [0.175, 0.095, 0.015, -0.065]) b.board(at(0, 0.48, z, Math.PI / 2), 1.8, 0.068, 0.036, wood, 0.2);
  for (const [y, z] of [[0.6, -0.138], [0.69, -0.157], [0.78, -0.177], [0.865, -0.196]]) b.board(at(0, y, z, -0.21), 1.8, 0.074, 0.03, wood, 0.2);
  for (const x of [-0.78, 0.78, ...[0]]) {
    // litinová bočnice: přední noha do oblouku, zadní noha pokračuje do opěradla, područka se zavinutím
    const arm = x !== 0, r = 0.017;
    b.tube([V(x, 0.02, 0.23), V(x, 0.16, 0.17), V(x, 0.32, 0.19), V(x, 0.445, 0.2)], r, IRON, 8, 14);
    b.tube([V(x, 0.02, -0.24), V(x, 0.17, -0.16), V(x, 0.34, -0.1), V(x, 0.47, -0.115), V(x, 0.7, -0.18), V(x, 0.91, -0.226)], r, IRON, 8, 20);
    b.tube([V(x, 0.445, 0.21), V(x, 0.45, 0.05), V(x, 0.45, -0.11)], r, IRON, 8, 8);
    b.tube([V(x, 0.18, 0.165), V(x, 0.27, 0.03), V(x, 0.19, -0.15)], 0.011, IRON, 6, 12);
    b.ball(x, 0.255, 0.03, 0.024, IRON, 10);
    for (const z of [0.23, -0.24]) b.lathe(at(x, 0, z), [[0, 0], [0.042, 0], [0.042, 0.012], [0.02, 0.03], [0, 0.03]], IRON, 12);
    if (arm) b.tube([V(x, 0.44, 0.2), V(x, 0.58, 0.225), V(x, 0.665, 0.2), V(x, 0.67, 0.08), V(x, 0.655, -0.08), V(x, 0.67, -0.17)], 0.015, IRON, 8, 24);
    if (arm) b.add(new THREE.TorusGeometry(0.03, 0.01, 6, 14), at(x, 0.635, 0.2, 0, Math.PI / 2), IRON);
    for (const z of [0.175, 0.095, 0.015, -0.065]) bolt(b, x, 0.501, z, 0.009, 'y');
    for (const [y, z] of [[0.6, -0.12], [0.69, -0.139], [0.78, -0.159], [0.865, -0.178]]) bolt(b, x, y, z, 0.009);
  }
}

function basket(b: UltraBuilder): void {
  const green: Surface = { color: '#2f4a3b', metal: 0.25, rough: 0.42 }, dark: Surface = { color: '#141a17', rough: 0.9 };
  fluted(b, at(0, 0.14, 0), [[0, 0], [0.235, 0], [0.24, 0.02], [0.268, 0.6], [0.272, 0.64]], 26, 0.045, green);
  b.lathe(at(0, 0.76, 0), [[0.262, 0], [0.288, 0], [0.292, 0.014], [0.292, 0.05], [0.28, 0.062], [0.255, 0.062], [0.25, 0.05]], green, 32);
  b.lathe(at(0, 0.24, 0), [[0.253, 0], [0.262, 0.004], [0.262, 0.026], [0.256, 0.03]], green, 32);
  b.lathe(at(0, 0.7, 0), [[0.25, 0.1], [0.2, 0.02], [0, 0]], dark, 20);
  // stříška na třech tyčkách a hasítko
  for (const a of [0.6, 2.6, 4.7]) b.add(new THREE.CylinderGeometry(0.009, 0.009, 0.2, 6), at(Math.sin(a) * 0.25, 0.9, Math.cos(a) * 0.25), IRON);
  b.lathe(at(0, 0.97, 0), [[0, 0.018], [0.27, 0], [0.3, 0.002], [0.302, 0.014], [0.2, 0.07], [0.07, 0.106], [0.03, 0.118], [0, 0.12]], green, 32);
  b.box(at(0, 0.55, -0.31), 0.07, 1.1, 0.07, IRON); b.box(at(0, 1.105, -0.31), 0.082, 0.014, 0.082, IRON);
  b.box(at(0, 0.012, -0.31), 0.16, 0.024, 0.16, IRON);
  for (const x of [-0.055, 0.055]) for (const z of [-0.365, -0.255]) bolt(b, x, 0.03, z, 0.011, 'y');
  for (const y of [0.3, 0.68]) b.box(at(0, y, -0.265), 0.12, 0.035, 0.05, IRON);
  b.box(at(0.0, 0.83, 0.285, -0.3), 0.09, 0.06, 0.006, STEEL);
}

function bollard(b: UltraBuilder): void {
  b.lathe(at(0, 0, 0), [[0, 0], [0.115, 0], [0.118, 0.02], [0.115, 0.07], [0.098, 0.09], [0.1, 0.12], [0.086, 0.15]], IRON, 24);
  fluted(b, at(0, 0.15, 0), [[0.084, 0], [0.074, 0.46]], 10, 0.09, IRON);
  b.lathe(at(0, 0.61, 0), [[0.07, 0], [0.09, 0.012], [0.094, 0.03], [0.09, 0.048], [0.066, 0.062], [0.06, 0.09], [0.078, 0.11], [0.094, 0.15], [0.094, 0.19], [0.078, 0.235], [0.045, 0.265], [0.022, 0.275], [0.024, 0.288], [0, 0.296]], IRON, 24);
}

function bikeRack(b: UltraBuilder): void {
  for (const x of [-0.8, 0, 0.8]) {
    b.tube([V(x, 0.0, -0.36), V(x, 0.35, -0.36), V(x, 0.66, -0.35), V(x, 0.775, -0.24), V(x, 0.785, 0), V(x, 0.775, 0.24), V(x, 0.66, 0.35), V(x, 0.35, 0.36), V(x, 0.0, 0.36)], 0.024, STEEL, 12, 48);
    for (const z of [-0.36, 0.36]) {
      b.lathe(at(x, 0, z), [[0, 0], [0.07, 0], [0.07, 0.008], [0.03, 0.012], [0.03, 0.02]], STEEL, 18);
      for (let i = 0; i < 4; i++) bolt(b, x + Math.cos(i * 1.57 + 0.8) * 0.052, 0.012, z + Math.sin(i * 1.57 + 0.8) * 0.052, 0.009, 'y');
    }
    b.add(new THREE.CylinderGeometry(0.016, 0.016, 0.72, 10), at(x, 0.42, 0, Math.PI / 2), STEEL);
  }
}

function fountain(b: UltraBuilder): void {
  const teal: Surface = { color: '#274044', metal: 0.4, rough: 0.4 };
  b.box(at(0, 0.03, 0), 0.4, 0.06, 0.4, { color: '#6d6f6c', rough: 0.9 });
  b.lathe(at(0, 0.06, 0), [[0.17, 0], [0.172, 0.03], [0.15, 0.06], [0.135, 0.1], [0.145, 0.13], [0.12, 0.17]], teal, 28);
  fluted(b, at(0, 0.23, 0), [[0.115, 0], [0.09, 0.5]], 12, 0.09, teal);
  b.lathe(at(0, 0.73, 0), [[0.085, 0], [0.11, 0.015], [0.112, 0.04], [0.09, 0.06], [0.085, 0.11], [0.13, 0.17], [0.19, 0.215], [0.205, 0.245], [0.205, 0.265], [0.185, 0.265], [0.15, 0.235], [0.05, 0.215], [0, 0.212]], teal, 32);
  b.lathe(at(0, 0.944, 0.0), [[0.03, 0], [0.03, 0.004], [0, 0.004]], STEEL, 14);
  b.tube([V(0, 0.94, -0.15), V(0, 1.03, -0.15), V(0, 1.075, -0.11), V(0, 1.06, -0.055)], 0.013, BRASS, 10, 16);
  b.lathe(at(0.1, 0.5, 0.0, 0, 0, -Math.PI / 2), [[0.024, 0], [0.028, 0.02], [0.02, 0.035], [0, 0.036]], BRASS, 14);
}

function adColumn(b: UltraBuilder): void {
  const green: Surface = { color: '#263d31', metal: 0.3, rough: 0.45 };
  b.lathe(at(0, 0, 0), [[0.68, 0], [0.68, 0.1], [0.66, 0.13], [0.66, 0.31], [0.685, 0.34], [0.685, 0.38], [0.62, 0.41]], green, 40);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; b.box(at(Math.sin(a) * 0.662, 0.22, Math.cos(a) * 0.662, 0, a), 0.24, 0.12, 0.012, green); }
  b.lathe(at(0, 0.4, 0), [[0.6, 0], [0.6, 2.1]], { color: '#b9b09a', rough: 0.92 }, 40);
  // vrstvy papíru bez textu: vlastní barevné listy s jednoduchými tvary
  const tones = ['#a83a2a', '#23506e', '#d9b44a', '#3f6b4c', '#e6dfce', '#5b3a5e', '#c87f3a', '#dcd2b8'];
  const sheet = (a: number, y: number, w: number, h: number, r: number, color: string) => b.add(new THREE.CylinderGeometry(r, r, h, Math.max(3, Math.ceil(w / 0.08)), 1, true, a - w / 1.2, w / 0.6), at(0, y, 0), { color, rough: 0.85 });
  for (let i = 0; i < 14; i++) {
    const a = i / 7 * Math.PI * 2 + b.rnd() * 0.1, y = i < 7 ? 0.98 + b.rnd() * 0.06 : 1.94 + b.rnd() * 0.08, w = 0.42 + b.rnd() * 0.07, h = 0.76 + b.rnd() * 0.16, c = tones[i % 8], d = tones[(i * 3 + 2) % 8];
    sheet(a, y, w, h, 0.603 + i * 0.0002, c);
    sheet(a, y + h * 0.18, w * 0.7, h * 0.34, 0.6065, d);
    sheet(a, y - h * 0.24, w * 0.76, 0.035, 0.6065, '#e9e3d3'); sheet(a - 0.06, y - h * 0.34, w * 0.55, 0.022, 0.6065, '#e9e3d3');
  }
  b.lathe(at(0, 2.48, 0), [[0.6, 0], [0.63, 0.02], [0.63, 0.05], [0.68, 0.08], [0.71, 0.11], [0.71, 0.16], [0.66, 0.18], [0.6, 0.2], [0.55, 0.3], [0.4, 0.41], [0.2, 0.47], [0.08, 0.49], [0.05, 0.53], [0.065, 0.57], [0.03, 0.61], [0, 0.63]], green, 40);
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; b.box(at(Math.sin(a) * 0.688, 2.54, Math.cos(a) * 0.688, 0, a), 0.035, 0.06, 0.05, green); }
}

function picnic(b: UltraBuilder): void {
  const wood: Surface = { color: '#8a6440', rough: 0.75 };
  for (let i = 0; i < 6; i++) b.board(at(0, 0.765, -0.335 + i * 0.134, Math.PI / 2), 1.8, 0.128, 0.04, wood, 0.22);
  for (const z of [-0.67, -0.53, 0.53, 0.67]) b.board(at(0, 0.45, z, Math.PI / 2), 1.8, 0.132, 0.04, wood, 0.22);
  for (const x of [-0.62, 0.62]) {
    b.board(at(x, 0.725, 0, 0, Math.PI / 2), 0.76, 0.09, 0.045, wood); b.board(at(x, 0.4, 0, 0, Math.PI / 2), 1.46, 0.09, 0.045, wood);
    for (const s of [-1, 1]) b.board(at(x + 0.046, 0.37, s * 0.42, 0, Math.PI / 2, 0).multiply(at(0, 0, 0, 0, 0, s * 1.14)), 0.84, 0.09, 0.045, wood);
    for (const z of [-0.6, 0.6, -0.27, 0.27]) bolt(b, x, Math.abs(z) > 0.5 ? 0.473 : 0.788, z, 0.01, 'y');
  }
  b.board(at(0, 0.56, 0, 0, 0, 0), 1.2, 0.09, 0.045, wood);
}

/** List ve vitríně 1,08 × 1,75 m: ploché díly na sobě, `m` = střed listu a jeho líc (+z). Slabě svítí ve dne i v noci. */
const SHEET = { w: 0.54, h: 0.875, glow: 0.16, step: 0.0015 };
type Sheet = (layer: number, color: string, pts: [number, number][]) => void;
function sheet(b: UltraBuilder, m: THREE.Matrix4, paper: string): Sheet {
  const add: Sheet = (layer, color, pts) => b.add(new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))),
    m.clone().multiply(at(0, 0, 0.002 + layer * SHEET.step)), { color, rough: 0.2, glow: SHEET.glow });
  const { w, h } = SHEET;
  add(0, paper, [[-w, -h], [w, -h], [w, h], [-w, h]]);
  return add;
}
/** lomená čára šířky 2r s kolmými konci */
function line(add: Sheet, layer: number, color: string, r: number, pts: [number, number][]): void {
  const side = pts.map(([x, y], i): [number, number] => {
    const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[Math.min(pts.length - 1, i + 1)];
    const p = i ? Math.atan2(y - ay, x - ax) : Math.atan2(by - y, bx - x), q = i < pts.length - 1 ? Math.atan2(by - y, bx - x) : p;
    const a = p + Math.atan2(Math.sin(q - p), Math.cos(q - p)) / 2, k = r / Math.cos(a - p);
    return [-Math.sin(a) * k, Math.cos(a) * k];
  });
  add(layer, color, [...pts.map(([x, y], i): [number, number] => [x - side[i][0], y - side[i][1]]), ...pts.map(([x, y], i): [number, number] => [x + side[i][0], y + side[i][1]]).reverse()]);
}
const dot = (x: number, y: number, r: number, n = 12): [number, number][] => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * Math.PI * 2) * r, y + Math.sin(i / n * Math.PI * 2) * r]);

/** vymyšlená síť linek: řeka, čtyři linky, zastávky a přestupy, dole vysvětlivky jako proužky */
function networkMap(b: UltraBuilder, m: THREE.Matrix4): void {
  const add = sheet(b, m, '#d9dbd3');
  add(1, '#2f4a5c', [[-0.54, 0.76], [0.54, 0.76], [0.54, 0.875], [-0.54, 0.875]]);
  line(add, 1, '#9fbccb', 0.035, [[-0.2, 0.75], [-0.26, 0.5], [-0.08, 0.28], [-0.14, 0.05], [-0.02, -0.2], [-0.06, -0.5]]);
  const lines: [string, [number, number][]][] = [
    ['#a8483c', [[-0.46, 0.6], [-0.18, 0.32], [0.18, 0.32], [0.44, 0.06], [0.44, -0.3]]],
    ['#4d7f57', [[-0.46, 0.02], [-0.12, 0.02], [0.18, 0.32], [0.18, 0.66]]],
    ['#c49a3c', [[0.46, 0.56], [0.2, 0.3], [0.2, -0.06], [-0.1, -0.36], [-0.42, -0.36]]],
    ['#44688f', [[-0.4, -0.16], [0.02, -0.16], [0.2, -0.06], [0.46, -0.06]]],
  ];
  lines.forEach(([color, pts], i) => {
    line(add, 2 + i, color, 0.014, pts);
    pts.slice(1).forEach(([x, y], k) => { const [ax, ay] = pts[k], n = Math.max(1, Math.round(Math.hypot(x - ax, y - ay) / 0.13)); for (let q = k ? 1 : 0; q <= n; q++) add(6, '#e8e8e0', dot(ax + (x - ax) * q / n, ay + (y - ay) * q / n, 0.011, 8)); });
    const y = -0.56 - i * 0.07;
    add(1, color, [[-0.44, y], [-0.3, y], [-0.3, y + 0.026], [-0.44, y + 0.026]]);
    add(1, '#8b9190', [[-0.25, y + 0.006], [0.1 + i % 2 * 0.12, y + 0.006], [0.1 + i % 2 * 0.12, y + 0.018], [-0.25, y + 0.018]]);
  });
  for (const [x, y] of [[0.18, 0.31], [0.2, -0.06]]) { add(7, '#2b3034', dot(x, y, 0.03, 16)); add(8, '#e8e8e0', dot(x, y, 0.019, 16)); }
}

/** plakát s podzimními kopci, sluncem a stromy */
function hillPoster(b: UltraBuilder, m: THREE.Matrix4): void {
  const add = sheet(b, m, '#d8b98c');
  add(1, '#cc9a68', [[-0.54, -0.875], [0.54, -0.875], [0.54, 0.2], [-0.54, 0.2]]);
  add(2, '#c25f3c', dot(0.16, 0.3, 0.2, 28));
  const hill = (layer: number, color: string, y: number, a: number, f: number, p: number): void =>
    add(layer, color, [[-0.54, -0.875], [0.54, -0.875], ...Array.from({ length: 19 }, (_, i): [number, number] => { const x = 0.54 - i * 0.06; return [x, y + Math.sin(x * f + p) * a + Math.sin(x * f * 2.3 + p) * a * 0.3]; })]);
  hill(3, '#9c6f5c', 0.12, 0.09, 5, 0.6); hill(4, '#5f6b5c', -0.1, 0.08, 4, 2.4); hill(5, '#34494a', -0.38, 0.07, 6, 4.2);
  for (const [x, y, k] of [[-0.4, -0.34, 1], [-0.29, -0.4, 0.75], [0.3, -0.36, 1.15], [0.43, -0.42, 0.8]])
    for (let i = 0; i < 3; i++) add(6, '#233435', [[x - 0.07 * k * (1 - i * 0.25), y + i * 0.07 * k], [x + 0.07 * k * (1 - i * 0.25), y + i * 0.07 * k], [x, y + (i * 0.07 + 0.13) * k]]);
  add(6, '#d9c7a4', [[-0.4, -0.74], [0.4, -0.74], [0.4, -0.72], [-0.4, -0.72]]);
}

function shelter(b: UltraBuilder): void {
  for (const x of [-1.95, 0, 1.95]) for (const z of x ? [-0.68, 0.62] : [-0.68]) {
    b.add(new THREE.CylinderGeometry(0.036, 0.036, 2.4, 14), at(x, 1.2, z), DARKSTEEL);
    b.lathe(at(x, 0, z), [[0, 0], [0.085, 0], [0.085, 0.012], [0.045, 0.018], [0.045, 0.05], [0.037, 0.055]], DARKSTEEL, 16);
    b.tube([V(x, 2.18, z), V(x, 2.33, z + (z < 0 ? 0.05 : -0.05)), V(x, 2.38, z + (z < 0 ? 0.2 : -0.2))], 0.018, DARKSTEEL, 8, 8);
  }
  // střecha: klenutá plechová s okapem, podhled a světelný pásek
  const roof = new THREE.Shape();
  roof.moveTo(-0.87, 0); roof.quadraticCurveTo(0, 0.16, 0.87, 0); roof.lineTo(0.87, -0.05); roof.quadraticCurveTo(0, 0.09, -0.87, -0.05); roof.closePath();
  const rg = new THREE.ExtrudeGeometry(roof, { depth: 4.2, bevelEnabled: false, curveSegments: 12 }); rg.translate(0, 0, -2.1);
  b.add(rg, at(0, 2.42, 0, 0, Math.PI / 2), { color: '#4a5257', metal: 0.5, rough: 0.4 });
  for (const z of [-0.87, 0.87]) b.add(new THREE.CylinderGeometry(0.03, 0.03, 4.24, 10), at(0, 2.4, z, 0, 0, Math.PI / 2), DARKSTEEL);
  for (const x of [-1.95, 0, 1.95]) b.box(at(x, 2.4, 0), 0.05, 0.05, 1.7, DARKSTEEL);
  b.box(at(0, 2.42, 0.1), 3.6, 0.02, 0.07, { color: '#fff0d6', rough: 0.4, glow: 1.6 });
  for (const y of [0.15, 2.13]) { b.box(at(0, y, -0.68), 3.9, 0.04, 0.03, DARKSTEEL); b.box(at(-1.95, y, -0.03), 0.03, 0.04, 1.26, DARKSTEEL); }
  for (const x of [-1.3, -0.65, 0.65, 1.3]) for (const y of [0.2, 2.08]) b.box(at(x, y, -0.68), 0.05, 0.06, 0.045, STEEL);
  // lavička z latí na dvou nohách
  for (const z of [-0.6, -0.5, -0.4, -0.3]) b.board(at(-0.5, 0.468, z, Math.PI / 2), 2.2, 0.085, 0.032, { color: '#94683f', rough: 0.55 });
  for (const x of [-1.4, 0.4]) { b.box(at(x, 0.43, -0.46), 0.05, 0.03, 0.36, DARKSTEEL); b.box(at(x, 0.21, -0.48), 0.05, 0.42, 0.05, DARKSTEEL); b.box(at(x, 0.008, -0.48), 0.14, 0.016, 0.14, DARKSTEEL); }
  // prosvětlená vitrína: k lavičce mapa linek, ven plakát, obojí obecné a bez textu
  b.box(at(1.95, 1.15, -0.03), 0.13, 1.94, 1.22, DARKSTEEL);
  networkMap(b, at(1.95 - 0.066, 1.15, -0.03, 0, -Math.PI / 2));
  hillPoster(b, at(1.95 + 0.066, 1.15, -0.03, 0, Math.PI / 2));
  // jízdní řád na zadní stěně: zářivka je nad ním, bílý papír by v noci přepálila
  b.box(at(1.15, 1.45, -0.655), 0.62, 0.86, 0.02, STEEL); b.box(at(1.15, 1.45, -0.642), 0.56, 0.8, 0.004, { color: '#aeb0a8', rough: 0.25 });
  for (let i = 0; i < 15; i++) for (const k of [-1, 1]) b.box(at(1.15 + k * 0.135, 1.75 - i * 0.045, -0.6385), 0.2 - b.rnd() * 0.05, 0.012, 0.001, { color: '#3f4549', rough: 0.6 });
}

/** kavárenský stolek se dvěma židlemi; sedák ve výšce 0,47 m */
function cafeTable(b: UltraBuilder): void {
  b.lathe(at(0, 0, 0), [[0, 0.05], [0.05, 0.05], [0.1, 0.035], [0.22, 0.012], [0.24, 0], [0.23, 0], [0.05, 0.02], [0, 0.02]], IRON, 28);
  b.lathe(at(0, 0.04, 0), [[0.035, 0], [0.026, 0.08], [0.03, 0.12], [0.022, 0.3], [0.022, 0.5], [0.034, 0.56], [0.024, 0.6], [0.06, 0.675], [0.16, 0.68], [0, 0.682]], IRON, 16);
  b.lathe(at(0, 0.722, 0), [[0, 0], [0.345, 0], [0.352, 0.006], [0.352, 0.022], [0.345, 0.028], [0, 0.028]], { color: '#d6d0c4', rough: 0.16 }, 40);
  b.lathe(at(0, 0.722, 0), [[0.352, 0.002], [0.361, 0.004], [0.361, 0.024], [0.352, 0.027]], BRASS, 40);
  // šálky na podšálcích, svíčka ve skle
  for (const [x, z] of [[-0.17, 0.06], [0.18, -0.05]]) {
    b.lathe(at(x, 0.75, z), [[0, 0], [0.04, 0], [0.072, 0.012], [0.07, 0.015], [0.03, 0.006], [0, 0.006]], { color: '#ece8df', rough: 0.14 }, 22);
    b.lathe(at(x, 0.756, z), [[0, 0], [0.022, 0], [0.036, 0.03], [0.04, 0.055], [0.036, 0.055], [0.032, 0.044], [0, 0.043]], { color: '#ece8df', rough: 0.14 }, 18);
    b.lathe(at(x, 0.8, z), [[0.033, 0], [0, 0.0006]], { color: '#4a2a16', rough: 0.2 }, 16);
    b.add(new THREE.TorusGeometry(0.016, 0.004, 6, 10), at(x + 0.046, 0.784, z), { color: '#ece8df', rough: 0.14 });
  }
  b.lathe(at(0.01, 0.75, -0.14), [[0, 0], [0.034, 0], [0.037, 0.07], [0.034, 0.07], [0.031, 0.03], [0, 0.03]], { color: '#b9c6c2', rough: 0.06, metal: 0.2 }, 16);
  const wood: Surface = { color: '#7b5434', rough: 0.5 };
  for (const s of [-1, 1]) {
    // ohýbaná židle: kulatý sedák, přední a zadní nohy, obloukové opěradlo se sloupky
    b.lathe(at(s * 0.62, 0.435, 0), [[0, 0.006], [0.19, 0.006], [0.2, 0], [0.212, 0.012], [0.212, 0.03], [0.2, 0.038], [0.17, 0.034], [0, 0.03]], wood, 28);
    for (const z of [-0.14, 0.14]) {
      b.tube([V(s * 0.46, 0, z * 1.25), V(s * 0.475, 0.22, z * 1.08), V(s * 0.49, 0.44, z)], 0.0135, wood, 8, 10);
      b.tube([V(s * 0.83, 0, z * 1.2), V(s * 0.785, 0.24, z * 1.05), V(s * 0.775, 0.46, z)], 0.0135, wood, 8, 10);
    }
    b.tube([V(s * 0.775, 0.44, -0.16), V(s * 0.81, 0.66, -0.175), V(s * 0.84, 0.85, -0.13), V(s * 0.85, 0.9, 0), V(s * 0.84, 0.85, 0.13), V(s * 0.81, 0.66, 0.175), V(s * 0.775, 0.44, 0.16)], 0.0135, wood, 8, 36);
    b.tube([V(s * 0.79, 0.45, -0.07), V(s * 0.812, 0.66, -0.085), V(s * 0.836, 0.79, 0), V(s * 0.812, 0.66, 0.085), V(s * 0.79, 0.45, 0.07)], 0.009, wood, 6, 26);
    b.add(new THREE.TorusGeometry(0.155, 0.009, 6, 28), at(s * 0.63, 0.24, 0, Math.PI / 2), wood);
  }
}

function parasol(b: UltraBuilder): void {
  const cloth: Surface = { color: '#e8dfc8', rough: 0.95 }, under: Surface = { color: '#bdb296', rough: 0.95 };
  for (const [x, z] of [[-0.115, -0.115], [0.115, -0.115], [-0.115, 0.115], [0.115, 0.115]]) b.box(at(x, 0.045, z), 0.222, 0.08, 0.222, { color: '#77756f', rough: 0.9 });
  b.lathe(at(0, 0.08, 0), [[0.05, 0], [0.05, 0.02], [0.034, 0.03], [0.034, 0.26], [0, 0.26]], STEEL, 16);
  b.add(new THREE.CylinderGeometry(0.024, 0.024, 2.3, 14), at(0, 1.25, 0), { color: '#9a7148', wood: 0, rough: 0.45 });
  // osm prověšených polí s lemem a volánem, žebra a vzpěry
  const R = 1.35, top = 2.54, edge = 2.12, n = 8, sub = 6, rings = 6, p: number[] = [], idx: number[] = [], back: number[] = [];
  const at2 = (a: number, k: number): [number, number, number] => {
    const seg = Math.PI * 2 / n, f = ((a % seg) + seg) % seg / seg, chord = Math.cos(seg / 2) / Math.cos((f - 0.5) * seg), dip = Math.sin(f * Math.PI) * 0.045 * k;
    return [Math.sin(a) * R * k * chord, top - (top - edge) * (k * 0.86 + 0.14 * k * k) - dip, Math.cos(a) * R * k * chord];
  };
  for (let i = 0; i <= n * sub; i++) for (let k = 0; k <= rings; k++) { const a = i / (n * sub) * Math.PI * 2, q = at2(a, Math.max(0.02, k / rings)); p.push(...q); }
  for (let i = 0; i < n * sub; i++) for (let k = 0; k < rings; k++) { const u = i * (rings + 1) + k, v = u + rings + 1; idx.push(u, u + 1, v, v, u + 1, v + 1); back.push(u, v, u + 1, v, v + 1, u + 1); }
  for (const [ix, s, dy] of [[idx, cloth, 0], [back, under, -0.006]] as const) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex([...ix]); g.computeVertexNormals(); b.add(g, at(0, dy, 0), s); }
  const vp: number[] = [], vi: number[] = [];
  for (let i = 0; i <= n * sub; i++) { const a = i / (n * sub) * Math.PI * 2, q = at2(a, 1); vp.push(q[0], q[1], q[2], q[0] * 1.004, q[1] - 0.13 - 0.025 * Math.abs(Math.sin(i / sub * Math.PI * 1.5)), q[2] * 1.004); }
  for (let i = 0; i < n * sub; i++) { const u = i * 2; vi.push(u, u + 1, u + 2, u + 2, u + 1, u + 3, u, u + 2, u + 1, u + 2, u + 3, u + 1); }
  for (const [from, s] of [[0, cloth], [1, under]] as const) { const g = new THREE.BufferGeometry(), f: number[] = []; for (let i = 0; i < vi.length; i += 12) f.push(...vi.slice(i + from * 6, i + from * 6 + 6)); g.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3)); g.setIndex(f); g.computeVertexNormals(); b.add(g, at(0, 0, 0), s); }
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, e = at2(a, 1), m = at2(a, 0.55), rod: Surface = { color: '#8a6440', rough: 0.55 };
    b.tube([V(0, top - 0.03, 0), V(m[0], m[1] - 0.02, m[2]), V(e[0], e[1] - 0.015, e[2])], 0.009, rod, 5, 6);
    b.tube([V(Math.sin(a) * 0.03, 1.9, Math.cos(a) * 0.03), V(m[0], m[1] - 0.025, m[2])], 0.007, rod, 5, 2);
  }
  b.lathe(at(0, 1.87, 0), [[0.026, 0], [0.045, 0.005], [0.045, 0.05], [0.026, 0.06]], DARKSTEEL, 14);
  b.lathe(at(0, top - 0.01, 0), [[0.05, 0], [0.03, 0.03], [0.02, 0.06], [0.028, 0.08], [0, 0.1]], { color: '#9a7148', rough: 0.45 }, 14);
}

function planter(b: UltraBuilder): void {
  for (const y of [0.09, 0.225, 0.36]) {
    for (const s of [-1, 1]) { b.board(at(0, y, s * 0.212), 1.0, 0.128, 0.024, { color: '#6e4f35' }); b.board(at(s * 0.488, y, 0, 0, Math.PI / 2), 0.4, 0.128, 0.024, { color: '#6e4f35' }); }
  }
  for (const x of [-0.475, 0.475]) for (const z of [-0.2, 0.2]) b.box(at(x, 0.22, z), 0.05, 0.44, 0.05, DARKSTEEL);
  b.box(at(0, 0.4, 0), 0.94, 0.02, 0.4, { color: '#2c2119', rough: 1 });
  // keříky z jednotlivých listů, mezi nimi drobné květy
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.35, 0.5, 0.08, 0, 1, 0, -0.35, 0.5, 0.08], 3)); leaf.setIndex([0, 1, 2, 0, 2, 3]); leaf.computeVertexNormals();
  const backLeaf = leaf.clone(); backLeaf.setIndex([0, 2, 1, 0, 3, 2]); backLeaf.computeVertexNormals();
  for (let i = 0; i < 900; i++) {
    const c = [-0.34, -0.11, 0.12, 0.34][i % 4], a = b.rnd() * Math.PI * 2, u = b.rnd() * 2.1 - 0.8, rr = 0.75 + b.rnd() * 0.3, size = 0.045 + b.rnd() * 0.03;
    const x = c + Math.cos(a) * Math.cos(u) * 0.17 * rr, y = 0.51 + Math.sin(u) * 0.2 * rr + (i % 4) * 0.012, z = Math.sin(a) * Math.cos(u) * 0.2 * rr;
    const m = at(x, y, z, (b.rnd() - 0.5) * 2.2, a, (b.rnd() - 0.5) * 2.2).multiply(new THREE.Matrix4().makeScale(size, size, size)), s: Surface = { color: ['#3c6328', '#4d7a35', '#2f5122', '#5f8a3d'][Math.floor(b.rnd() * 4)], rough: 0.55 };
    b.add(leaf, m, s); b.add(backLeaf, m, s);
  }
  for (let i = 0; i < 26; i++) b.ball([-0.34, -0.11, 0.12, 0.34][i % 4] + (b.rnd() - 0.5) * 0.24, 0.6 + b.rnd() * 0.15, (b.rnd() - 0.5) * 0.3, 0.014 + b.rnd() * 0.007, { color: i % 3 ? '#c9476a' : '#f0e6e2', rough: 0.7 }, 7);
}

function recycling(b: UltraBuilder): void {
  ['#c79c12', '#2a5796', '#2b6f39', '#d9dad3'].forEach((color, i) => {
    const x = -1.53 + i * 1.02, s: Surface = { color, rough: 0.5 }, dark: Surface = { color: '#1b1e1f', rough: 0.7 }, lid: Surface = { color: i === 3 ? '#b9bab2' : color, rough: 0.42 };
    // nádoba se rozšiřuje nahoru, má prolisy, madla, kolečka a víko s otvorem
    const body = new THREE.BoxGeometry(0.94, 1.02, 0.86, 1, 1, 1), p = body.getAttribute('position');
    for (let k = 0; k < p.count; k++) if (p.getY(k) < 0) { p.setX(k, p.getX(k) * 0.86); p.setZ(k, p.getZ(k) * 0.82); }
    body.computeVertexNormals();
    b.add(body, at(x, 0.65, 0), s);
    for (const f of [-1, 1]) for (let k = 0; k < 5; k++) b.box(at(x - 0.32 + k * 0.16, 0.62, f * 0.402, f * -0.076), 0.05, 0.82, 0.02, s);
    b.box(at(x, 1.15, 0), 0.99, 0.05, 0.91, s);
    const cover = new THREE.Shape(); cover.moveTo(-0.46, 0); cover.quadraticCurveTo(-0.44, 0.1, -0.2, 0.13); cover.lineTo(0.2, 0.13); cover.quadraticCurveTo(0.44, 0.1, 0.46, 0); cover.closePath();
    const cg = new THREE.ExtrudeGeometry(cover, { depth: 0.96, bevelEnabled: false, curveSegments: 6 }); cg.translate(0, 0, -0.48);
    b.add(cg, at(x, 1.18, 0, 0, Math.PI / 2), lid);
    if (i === 1) b.box(at(x, 1.06, 0.434), 0.62, 0.09, 0.02, dark); else for (const q of i === 0 ? [0] : [-0.2, 0.2]) b.add(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 22), at(x + q, 1.05, 0.436, Math.PI / 2), dark);
    b.box(at(x, 0.76, 0.434, -0.076), 0.34, 0.24, 0.004, { color: '#ecebe2', rough: 0.4 }); b.box(at(x, 0.81, 0.4385, -0.076), 0.24, 0.06, 0.002, { color, rough: 0.4 });
    for (const q of [-1, 1]) { b.tube([V(x + q * 0.49, 1.0, -0.2), V(x + q * 0.54, 1.0, -0.16), V(x + q * 0.54, 1.0, 0.16), V(x + q * 0.49, 1.0, 0.2)], 0.014, dark, 6, 10); for (const z of [-0.28, 0.28]) { b.add(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 16), at(x + q * 0.34, 0.076, z, 0, 0, Math.PI / 2), dark); b.box(at(x + q * 0.34, 0.12, z), 0.075, 0.05, 0.07, ZINC); } }
  });
}

function tableTennis(b: UltraBuilder): void {
  const concrete: Surface = { color: '#9b9b8e', rough: 0.95 };
  b.box(at(0, 0.735, 0), 1.525, 0.05, 2.74, { color: '#54716a', rough: 0.6 }); b.box(at(0, 0.69, 0), 1.49, 0.045, 2.7, concrete);
  for (const z of [-0.77, 0.77]) { b.box(at(0, 0.34, z), 1.1, 0.66, 0.16, concrete); b.box(at(0, 0.03, z), 1.24, 0.06, 0.3, concrete); }
  for (let i = 0; i < 46; i++) b.box(at(-0.9 + i * 0.04, 0.836, 0), 0.005, 0.15, 0.006, STEEL);
  for (const y of [0.768, 0.8, 0.836, 0.872, 0.905]) b.box(at(0, y, 0), 1.83, 0.007, 0.01, STEEL);
  for (const x of [-0.9025, 0.9025]) b.box(at(x, 0.836, 0), 0.025, 0.155, 0.04, DARKSTEEL);
  const line: Surface = { color: '#efeee6', rough: 0.7 };
  for (const x of [-0.7525, 0.7525]) b.box(at(x, 0.7605, 0), 0.02, 0.002, 2.74, line);
  for (const z of [-1.36, 1.36]) b.box(at(0, 0.7605, z), 1.525, 0.002, 0.02, line);
  b.box(at(0, 0.7605, 0), 0.003, 0.002, 2.74, line);
}

const FURNITURE: Record<FurnKind, (b: UltraBuilder) => void> = {
  bench, waste_basket: basket, bollard, bicycle_parking: bikeRack, drinking_water: fountain, advertising_column: adColumn, picnic_table: picnic,
  recycling, shelter, cafe_table: cafeTable, parasol, planter, table_tennis: tableTennis,
};

const RED: Surface = { color: '#b81924', rough: 0.32 }, WHITE: Surface = { color: '#ecece7', rough: 0.32 }, BLUE: Surface = { color: '#1b4690', rough: 0.32 };
const YELLOW: Surface = { color: '#eab308', rough: 0.32 }, BLACK: Surface = { color: '#17181a', rough: 0.45 }, FLUO: Surface = { color: '#c4de22', rough: 0.35, glow: 0.05 };
const PLATE_Y = 2.45;
const triangle = (a: number, r: number, down = false): THREE.Shape => {
  const h = a * Math.sqrt(3) / 2, s = down ? -1 : 1, p: [number, number][] = [[-a / 2, -h / 3 * s], [a / 2, -h / 3 * s], [0, 2 * h / 3 * s]];
  return polygon(down ? [p[1], p[0], p[2]] : p, r);
};
const regular = (n: number, r: number, rot = 0): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos(rot + i / n * Math.PI * 2) * r, Math.sin(rot + i / n * Math.PI * 2) * r]);
const disc = (r: number): THREE.Shape => { const s = new THREE.Shape(); s.absarc(0, 0, r, 0, Math.PI * 2, false); return s; };

/** svislá dopravní značka: pozinkovaný sloupek s objímkami, plechová tabule s lemem a vrstvené symboly */
function sign(b: UltraBuilder, kind: SignKind): void {
  if (kind === 'pedSignal') { pedSignal(b); return; }
  const top = PLATE_Y + (kind === 'giveWay' ? 0.2 : kind === 'oneWay' ? 0.3 : 0.29);
  b.add(new THREE.CylinderGeometry(0.03, 0.03, top, 16), at(0, top / 2, 0), ZINC);
  b.lathe(at(0, top, 0), [[0.033, -0.015], [0.033, 0.01], [0, 0.022]], { color: '#4d5356', rough: 0.5 }, 16);
  b.lathe(at(0, 0, 0), [[0.075, 0], [0.075, 0.01], [0.042, 0.014], [0.04, 0.09], [0.031, 0.095]], ZINC, 18);
  for (const y of [PLATE_Y - 0.13, PLATE_Y + 0.13]) { b.add(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 16), at(0, y, 0), ZINC); for (const x of [-0.05, 0.05]) { b.box(at(x, y, 0.012), 0.035, 0.028, 0.012, ZINC); bolt(b, x, y, 0.0, 0.007); } }
  // zkosení spodní desky vystupuje před její rovinu, o tolik je deska vzadu; jinak by první barevná vrstva zůstala uvnitř
  const bevel = 0.0025;
  const layer = (shape: THREE.Shape, s: Surface, k: number, y = 0, x = 0, back = false) => plate(b, shape, at(back ? -x : x, PLATE_Y + y, (back ? -1 : 1) * (k ? 0.037 + k * 0.0022 : 0.037 - bevel), 0, back ? Math.PI : 0), k ? 0.0015 : 0.01, s, k ? 0 : bevel);
  const sides = kind === 'crossing' ? [false, true] : [false];
  for (const back of sides) {
    const L = (shape: THREE.Shape, s: Surface, k: number, y = 0, x = 0) => layer(shape, s, k, y, x, back);
    if (kind === 'crossing') {
      L(rounded(0.74, 0.74, 0.04), FLUO, 0); L(rounded(0.6, 0.6, 0.03), WHITE, 1); L(rounded(0.58, 0.58, 0.025), BLUE, 2); L(triangle(0.5, 0.03), WHITE, 3, -0.02);
      // kráčející postava a pruhy přechodu
      L(disc(0.024), BLACK, 4, 0.125, 0.006);
      L(polygon([[-0.02, 0.09], [0.026, 0.092], [0.03, 0.0], [-0.018, 0.0]], 0.008), BLACK, 4);
      L(polygon([[-0.018, 0.01], [0.012, 0.01], [-0.05, -0.1], [-0.08, -0.098]], 0.006), BLACK, 4); L(polygon([[0.0, 0.01], [0.03, 0.01], [0.062, -0.1], [0.03, -0.1]], 0.006), BLACK, 4);
      L(polygon([[0.018, 0.088], [0.03, 0.08], [0.076, 0.03], [0.062, 0.022]], 0.004), BLACK, 4); L(polygon([[-0.016, 0.088], [-0.06, 0.03], [-0.046, 0.022], [-0.006, 0.07]], 0.004), BLACK, 4);
      for (const x of [-0.14, -0.07, 0, 0.07, 0.14]) L(polygon([[x - 0.022, -0.112], [x + 0.016, -0.112], [x + 0.02, -0.135], [x - 0.026, -0.135]], 0.002), BLACK, 4);
    } else if (kind === 'giveWay') { L(triangle(0.7, 0.05, true), WHITE, 0); L(triangle(0.68, 0.045, true), RED, 1); L(triangle(0.45, 0.03, true), WHITE, 2, 0.004); }
    else if (kind === 'stop') { L(polygon(regular(8, 0.32, Math.PI / 8), 0.015), WHITE, 0); L(polygon(regular(8, 0.306, Math.PI / 8), 0.012), RED, 1);
      // nápis STOP stejnými písmeny jako na běžné značce (signModels.ts)
      for (const [i, letter] of STOP_LETTERS.entries()) for (const outline of letter) {
        L(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2((x - 1.5 + (i - 1.5) * 3.8) * 0.03, (y - 2.5) * 0.03))), WHITE, 2);
      }
    }
    else if (kind === 'mainRoad') { L(polygon(regular(4, 0.34), 0.04), WHITE, 0); L(polygon(regular(4, 0.325), 0.036), BLACK, 1); L(polygon(regular(4, 0.316), 0.034), WHITE, 2); L(polygon(regular(4, 0.22), 0.024), YELLOW, 3); }
    else if (kind === 'oneWay') { L(rounded(0.5, 0.62, 0.035), WHITE, 0); L(rounded(0.48, 0.6, 0.03), BLUE, 1); L(polygon([[-0.05, -0.25], [0.05, -0.25], [0.05, 0.06], [0.15, 0.06], [0, 0.25], [-0.15, 0.06], [-0.05, 0.06]], 0.006), WHITE, 2); }
    else { L(disc(0.3), WHITE, 0); L(disc(0.288), RED, 1); L(rounded(0.42, 0.1, 0.008), WHITE, 2); }
  }
  // rub: šedý plech s ohnutým lemem kryje líc desky, k ní patří výztuhy
  if (kind !== 'crossing') for (const y of [-0.13, 0.13]) b.box(at(0, PLATE_Y + y, 0.024), 0.26, 0.025, 0.012, ZINC);
}

function pedSignal(b: UltraBuilder): void {
  const housing: Surface = { color: '#1d1f20', rough: 0.55 }, lens: Surface = { color: '#101112', rough: 0.18 };
  b.add(new THREE.CylinderGeometry(0.034, 0.038, 2.75, 18), at(0, 1.375, 0), ZINC);
  b.lathe(at(0, 0, 0), [[0.1, 0], [0.1, 0.014], [0.055, 0.02], [0.052, 0.3], [0.04, 0.32]], ZINC, 20);
  b.ball(0, 2.75, 0, 0.036, ZINC, 12, 0.6);
  plate(b, rounded(0.26, 0.56, 0.035), at(0, 2.4, 0.097), 0.17, housing, 0.004);
  for (const y of [2.53, 2.27]) {
    b.add(new THREE.CylinderGeometry(0.085, 0.085, 0.004, 28), at(0, y, 0.1, Math.PI / 2), lens);
    b.add(new THREE.TorusGeometry(0.092, 0.008, 8, 28), at(0, y, 0.102), housing);
    // stínítko: půlkruhový tubus
    for (const flip of [0, 1]) { const v = new THREE.CylinderGeometry(0.1, 0.098, 0.13, 18, 1, true, -Math.PI * 0.62, Math.PI * 1.24); if (flip) { const ix = v.index!; for (let i = 0; i < ix.count; i += 3) { const t = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, t); } const n = v.getAttribute('normal'); for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); } b.add(v, at(0, y, 0.165, -Math.PI / 2).multiply(at(0, 0, 0, 0, Math.PI, 0)), housing); }
  }
  for (const y of [2.17, 2.63]) b.box(at(0, y, -0.055), 0.05, 0.03, 0.09, ZINC);
  plate(b, rounded(0.13, 0.25, 0.02), at(0, 1.15, -0.12, 0, Math.PI), 0.085, { color: '#e2b40f', rough: 0.4 }, 0.004);
  b.lathe(at(0, 1.12, -0.122, -Math.PI / 2), [[0.036, 0], [0.036, 0.006], [0.028, 0.012], [0, 0.013]], STEEL, 20);
  b.ball(0, 1.215, -0.124, 0.009, { color: '#c21d1d', rough: 0.3, glow: 1.2 }, 8);
}

/** označník zastávky: sloupek, tabule v barvě druhu dopravy, vitrína s jízdním řádem (bez čitelného textu) */
function stopPole(b: UltraBuilder, color: string, schedule: boolean): void {
  b.add(new THREE.CylinderGeometry(0.036, 0.036, 2.25, 18), at(0, 1.125, 0), DARKSTEEL);
  b.lathe(at(0, 0, 0), [[0.11, 0], [0.11, 0.014], [0.06, 0.02], [0.056, 0.16], [0.037, 0.18]], DARKSTEEL, 20);
  const board = new THREE.ExtrudeGeometry(stopPlateShape(0.62, 0.62), { depth: 0.06, bevelEnabled: false });
  board.translate(0, 0, -0.06);
  b.add(board, at(0, 2.5, -0.03, 0, Math.PI), { color: TRANSIT_PAPER, rough: 0.45 });
  for (const z of [-0.031, 0.031]) {
    const sign = Math.sign(z);
    b.box(at(-sign * 0.27, 2.5, z), 0.08, 0.62, 0.003, { color, rough: 0.35 });
    const facing = z < 0 ? Math.PI : 0, face = z + sign * .003;
    const [body, glass] = stopPlateIcon();
    b.add(body, at(sign * 0.025, 2.5, face, 0, facing), { color, rough: 0.3 });
    b.add(glass, at(sign * 0.025, 2.5, face + sign * .002, 0, facing), { color: TRANSIT_PAPER, rough: 0.4 });
  }
  if (!schedule) return;
  // vitrína na místě běžné (vpravo od směru jízdy, 0,55 × 0,9 m)
  b.box(at(-0.07, 1.45, 0), 0.05, 0.94, 0.59, DARKSTEEL);
  for (const s of [-1, 1]) {
    const x = -0.07 + s * 0.0262;
    b.box(at(x, 1.45, 0), 0.002, 0.86, 0.51, { color: '#aeb0a8', rough: 0.14 });
    b.box(at(x + s * 0.001, 1.835, 0), 0.002, 0.06, 0.47, { color, rough: 0.25 });
    for (let i = 0; i < 20; i++) for (const k of [-1, 1]) b.box(at(x + s * 0.001, 1.76 - i * 0.036, k * 0.12), 0.002, 0.011, 0.2 - b.rnd() * 0.06, { color: '#5c6367', rough: 0.4 });
  }
}

/** historický kandelábr: litinový sokl, žlábkovaný dřík, příčka pro žebřík a čtyřboká lucerna; svit skel řídí materiál */
function historicLamp(b: UltraBuilder): void {
  b.box(at(0, 0.05, 0), 0.4, 0.1, 0.4, IRON); b.box(at(0, 0.13, 0), 0.34, 0.07, 0.34, IRON);
  b.lathe(at(0, 0.16, 0), [[0.16, 0], [0.165, 0.03], [0.14, 0.06], [0.15, 0.09], [0.15, 0.13], [0.125, 0.16]], IRON, 28);
  fluted(b, at(0, 0.32, 0), [[0.135, 0], [0.128, 0.2], [0.1, 0.46], [0.092, 0.6]], 10, 0.12, IRON);
  // listy kolem soklu a prstence
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; b.add(new THREE.SphereGeometry(1, 8, 6), at(Math.sin(a) * 0.122, 0.5, Math.cos(a) * 0.122, 0.1, a).multiply(new THREE.Matrix4().makeScale(0.03, 0.13, 0.016)), IRON); }
  b.lathe(at(0, 0.92, 0), [[0.09, 0], [0.115, 0.015], [0.12, 0.04], [0.1, 0.06], [0.082, 0.08], [0.098, 0.1], [0.098, 0.12], [0.074, 0.15]], IRON, 24);
  fluted(b, at(0, 1.07, 0), [[0.07, 0], [0.046, 2.25]], 8, 0.13, IRON);
  b.lathe(at(0, 3.3, 0), [[0.046, 0], [0.07, 0.015], [0.074, 0.035], [0.055, 0.055], [0.05, 0.16], [0.068, 0.18], [0.068, 0.2], [0.042, 0.23], [0.036, 0.42], [0.06, 0.45], [0.06, 0.47], [0.04, 0.5]], IRON, 22);
  b.add(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 12), at(0, 3.42, 0, 0, 0, Math.PI / 2), IRON);
  for (const x of [-0.31, 0.31]) b.ball(x, 3.42, 0, 0.034, IRON, 12);
  // košík pod lucernou ze čtyř zavinutých ramen
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4, q = (r: number, y: number) => V(Math.sin(a) * r, y, Math.cos(a) * r); b.tube([q(0.035, 3.74), q(0.1, 3.78), q(0.17, 3.9), q(0.13, 4.0), q(0.165, 4.08)], 0.012, IRON, 7, 18); }
  // lucerna: vrcholy ve směrech ±45°, spodek 0,17, vršek 0,28 (jako běžný model)
  const lo = 0.17, hi = 0.28, y0 = 4.08, y1 = 4.66, corner = (i: number, r: number, y: number) => { const a = i / 4 * Math.PI * 2 + Math.PI / 4; return V(Math.sin(a) * r, y, Math.cos(a) * r); };
  const pane = new THREE.CylinderGeometry(hi * 0.96, lo * 0.96, y1 - y0, 4, 1, true); pane.rotateY(Math.PI / 4);
  const ng = pane.toNonIndexed(); ng.computeVertexNormals();
  b.add(ng, at(0, (y0 + y1) / 2, 0), { color: '#d9cfae', rough: 0.08, glow: 1 });
  for (let i = 0; i < 4; i++) {
    b.tube([corner(i, lo, y0), corner(i, hi, y1)], 0.012, IRON, 6, 1);
    for (const [r, y] of [[lo, y0], [hi, y1]] as const) b.tube([corner(i, r, y), corner(i + 1, r, y)], 0.012, IRON, 6, 1);
    b.tube([corner(i, hi * 0.93, y1 - 0.1), corner(i + 1, hi * 0.93, y1 - 0.1)], 0.005, IRON, 5, 1);
  }
  b.add(new THREE.CylinderGeometry(lo, lo * 0.7, 0.05, 4), at(0, y0 - 0.025, 0, 0, Math.PI / 4), IRON);
  // střecha s okapničkou, komínek a špička
  const hood = new THREE.CylinderGeometry(0.13, 0.35, 0.2, 4, 1).toNonIndexed(); hood.computeVertexNormals();
  b.add(hood, at(0, 4.765, 0, 0, Math.PI / 4), IRON);
  const rim = new THREE.CylinderGeometry(0.35, 0.33, 0.03, 4, 1).toNonIndexed(); rim.computeVertexNormals(); b.add(rim, at(0, 4.665, 0, 0, Math.PI / 4), IRON);
  for (let i = 0; i < 4; i++) { const c = corner(i, 0.34, 4.7); b.ball(c.x, c.y, c.z, 0.018, IRON, 8, 1.6); }
  b.lathe(at(0, 4.86, 0), [[0.1, 0], [0.1, 0.05], [0.125, 0.06], [0.11, 0.09], [0.05, 0.13], [0.02, 0.15], [0.032, 0.18], [0.02, 0.21], [0.006, 0.3], [0, 0.3]], IRON, 18);
}

function modernLamp(b: UltraBuilder): void {
  const pole: Surface = { color: '#7b8084', metal: 0.7, rough: 0.45 };
  b.lathe(at(0, 0, 0), [[0.15, 0], [0.15, 0.02], [0.105, 0.028], [0.1, 0.9], [0.082, 1.0], [0.05, 7.9], [0, 7.92]], pole, 22);
  for (let i = 0; i < 4; i++) bolt(b, Math.cos(i * 1.57 + 0.78) * 0.126, 0.03, Math.sin(i * 1.57 + 0.78) * 0.126, 0.014, 'y');
  b.box(at(0, 0.55, 0.098), 0.09, 0.34, 0.012, pole); bolt(b, 0, 0.68, 0.106, 0.008);
  b.tube([V(0, 7.7, 0), V(0, 7.92, 0.1), V(0, 8.0, 0.4), V(0, 8.07, 1.2)], 0.034, pole, 12, 22);
  const head = rounded(0.3, 0.68, 0.09), g = new THREE.ExtrudeGeometry(head, { depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.015, bevelSegments: 3, curveSegments: 8 });
  b.add(g, at(0, 8.025, 1.48, -Math.PI / 2), { color: '#54595d', metal: 0.5, rough: 0.45 });
  for (let i = 0; i < 9; i++) b.box(at(-0.1 + i * 0.025, 8.1, 1.45), 0.006, 0.035, 0.4, { color: '#4a4f53', metal: 0.5, rough: 0.5 });
  b.box(at(0, 8.007, 1.48), 0.2, 0.008, 0.5, { color: '#e8e4da', rough: 0.15, glow: 1 });
}

const build = (seed: number, f: (b: UltraBuilder) => void): THREE.BufferGeometry => { const b = new UltraBuilder(seed); f(b); return b.build(); };
export const ultraFurniture = (kind: FurnKind): THREE.BufferGeometry => build(21, FURNITURE[kind]);
export const ultraSign = (kind: SignKind): THREE.BufferGeometry => build(22, (b) => sign(b, kind));
export const ultraStopPole = (color: string, schedule: boolean): THREE.BufferGeometry => build(23, (b) => stopPole(b, color, schedule));
export const ultraLamp = (historic: boolean): THREE.BufferGeometry => build(24, historic ? historicLamp : modernLamp);
/** skla přístřešku (zadní a levá stěna) */
export function shelterPanes(): THREE.BufferGeometry {
  return build(25, (b) => { const s: Surface = { color: '#cfe2e8', rough: 0.05 }; for (const x of [-1.62, -0.97, -0.33, 0.33, 0.97, 1.62]) b.box(at(x, 1.14, -0.68), 0.63, 1.92, 0.012, s); for (const z of [-0.36, 0.28]) b.box(at(-1.95, 1.14, z), 0.012, 1.92, 0.62, s); });
}
