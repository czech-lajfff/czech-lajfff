// Byt, hotelové pokoje, hostel, penzion, botel a apartmán v Ultra. Postele, skříně, stoly, křesla a linka stojí přesně na
// kolizích běžných pokojů (Interiors.ts, hotelRoom.ts, lodgingRooms.ts); co je navíc, visí na zdi nebo je do 0,4 m od ní.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import { hotelRoomPlan } from '../hotelRoomPlan';
import type { Lamp, Parts } from './roomFurniture';
import { BRASS, drape, IRON, LINEN, type Palette, picture, STEEL, V, wallFrame, windows } from './roomShell';
import { flowers, plant, rug } from './roomShops';

export type HomeKind = 'flat' | 'hostel' | 'guest_house' | 'botel' | 'apartment' | 'hotel2' | 'hotel3' | 'hotel4' | 'hotel5';
export const isHome = (s: string): s is HomeKind => s in LOOKS;

interface Look extends Palette { cloth: string; drape: string; parquet: boolean; door: number }
const LOOKS: Record<HomeKind, Look> = {
  flat: { wall: '#d8d2bf', ceiling: '#ece8dc', wood: '#8a623f', trim: '#e4dfd2', floor: '#8f673f', cloth: '#5f7d8c', drape: '#8d9a92', paint: 0.1, parquet: true, door: 0.95 },
  hostel: { wall: '#cfd2c8', ceiling: '#e8e8e0', wood: '#a5804f', trim: '#8d9691', floor: '#9a7650', cloth: '#3e6376', drape: '#3e6376', parquet: false, door: 0.98 },
  guest_house: { wall: '#e0cfae', ceiling: '#efe6d2', wood: '#7b5230', trim: '#6a4527', floor: '#875f3b', cloth: '#8d4439', drape: '#a5604f', parquet: false, door: 0.98 },
  botel: { wall: '#d6c8a8', ceiling: '#e9e0cb', wood: '#7a4c2a', trim: '#5f3a20', floor: '#7c5636', cloth: '#22536c', drape: '#22536c', parquet: false, door: 0.98 },
  apartment: { wall: '#d9dacb', ceiling: '#eeede4', wood: '#9a7549', trim: '#e6e3d8', floor: '#a17a4d', cloth: '#627c68', drape: '#8d9a80', paint: 0.1, parquet: true, door: 0.98 },
  hotel2: { wall: '#ddd0b8', ceiling: '#ece4d5', wood: '#785a42', trim: '#6a4e38', floor: '#7f5d42', cloth: '#8b6555', drape: '#8b6555', parquet: false, door: 0.96 },
  hotel3: { wall: '#d8d3c4', ceiling: '#ece7da', wood: '#6f4e36', trim: '#5e422e', floor: '#80603f', cloth: '#496e7a', drape: '#496e7a', parquet: false, door: 0.96 },
  hotel4: { wall: '#cfcbb6', ceiling: '#ece7da', wood: '#5f4029', trim: '#4d3422', floor: '#83603d', cloth: '#647a5e', drape: '#647a5e', parquet: true, door: 0.96 },
  hotel5: { wall: '#d3c5a4', ceiling: '#efe7d3', wood: '#54351f', trim: '#432a19', floor: '#7a5434', cloth: '#947442', drape: '#7c5f33', parquet: true, door: 0.96 },
};
const CLEAR: Surface = { color: '#2c3433' }, SHEET: Surface = { color: '#e6e0d4', wood: -0.3, rough: 0.93 }, CERAMIC: Surface = { color: '#eceae4', rough: 0.1 };
const on = (m: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => m.clone().multiply(at(x, y, z, rx, ry, rz));

/** polštář: nafouklý kvádr se zúženými rohy */
function cushion(b: UltraBuilder, m: THREE.Matrix4, w: number, h: number, d: number, s: Surface, round = 0.42): void {
  const g = new THREE.SphereGeometry(1, 28, 16), p = g.getAttribute('position'), k = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), round);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z) || 1, e = Math.max(Math.abs(x), Math.abs(z)) / r || 1;
    p.setXYZ(i, k(x / e) * Math.sqrt(Math.max(0, 1 - y * y * 0.25)) * w / 2, y * h / 2 * (1 - 0.12 * Math.sin(x * 5 + z * 3)), k(z / e) * Math.sqrt(Math.max(0, 1 - y * y * 0.25)) * d / 2);
  }
  g.computeVertexNormals();
  b.add(g, m, s);
}
/** přikrývka: zvlněná plocha se spadlými boky; střed matice leží na matraci */
function duvet(b: UltraBuilder, m: THREE.Matrix4, w: number, l: number, drop: number, s: Surface, f = b.rnd() * 6, shift = 0): void {
  // `f` a `shift` = stejné vlny jako přikrývka pod přehozem, posunutým o `shift`
  const g = new THREE.PlaneGeometry(w + 2 * drop, l + drop, 56, 44), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = -p.getY(i) + drop / 2, side = Math.max(0, Math.abs(u) - w / 2), foot = Math.max(0, v - l / 2), over = Math.max(side, foot);
    const puff = 0.055 * Math.min(1, (w / 2 + drop - Math.abs(u)) / 0.16) * Math.min(1, (v + l / 2) / 0.05), q = v + shift, wave = 0.011 * Math.sin(u * 9 + q * 4 + f) + 0.008 * Math.sin(q * 13 - u * 5 + f) + 0.006 * Math.sin(u * 23 + f * 2);
    p.setXYZ(i, Math.sign(u) * (Math.min(Math.abs(u), w / 2) + (side > 0 ? 0.014 + 0.012 * Math.sin((v + shift) * 15 + f) : 0)), puff + wave - over * 0.96, Math.min(v, l / 2) + (foot > 0 ? 0.014 + 0.01 * Math.sin(u * 14 + f) : 0));
  }
  g.computeVertexNormals();
  // plocha míří nahoru: souřadnice jsou zrcadlené, pořadí vrcholů proto obrátí i normály
  const n = g.getAttribute('normal'), idx = g.getIndex()!; let up = 0;
  for (let i = 0; i < n.count; i++) up += n.getY(i);
  if (up < 0) { for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a); } g.computeVertexNormals(); }
  b.add(g, m, s);
}
/** lůžko hlavou k −z; `w`, `l` = půdorys rámu */
function bed(b: UltraBuilder, x: number, z: number, w: number, l: number, top: number, L: Look, padded: boolean, pillows: number, base = 0): void {
  const wood: Surface = { color: L.wood, rough: 0.4 }, mw = w - 0.09, ml = l - 0.09, y0 = base + top - 0.2;
  for (const k of [-1, 1]) b.board(at(x + k * (w / 2 - 0.015), y0 - 0.03, z, 0, Math.PI / 2), l - 0.03, 0.2, 0.03, wood);
  b.board(at(x, y0 - 0.03, z + l / 2 - 0.015), w, 0.2, 0.03, wood); b.board(at(x, y0 - 0.03, z - l / 2 + 0.015), w, 0.2, 0.03, wood);
  if (!base) for (const k of [-1, 1]) for (const s of [-1, 1]) b.box(at(x + k * (w / 2 - 0.05), (y0 - 0.12) / 2, z + s * (l / 2 - 0.05)), 0.06, y0 - 0.12, 0.06, wood);
  b.box(at(x, y0 - 0.05, z), mw, 0.05, ml, { color: '#4a3a2c', rough: 0.9 });
  cushion(b, at(x, y0 + 0.08, z), mw, 0.23, ml, SHEET, 0.12);
  if (padded) {
    // čalouněné čelo se svislým prošíváním
    const n = Math.max(3, Math.round(w / 0.22)), hw = (w + 0.02) / n;
    b.board(at(x, base + 0.72, z - l / 2 - 0.02), w + 0.02, 1.36, 0.03, wood);
    for (let i = 0; i < n; i++) cushion(b, at(x - w / 2 + (i + 0.5) * hw - 0.01, base + 0.98, z - l / 2 + 0.03), hw, 0.8, 0.09, { color: L.cloth, wood: -0.6, rough: 0.9 }, 0.24);
  } else if (!base) { b.board(at(x, 0.86, z - l / 2 + 0.02), w, 0.3, 0.035, wood); b.board(at(x, 0.62, z - l / 2 + 0.02), w - 0.1, 0.14, 0.03, wood); for (const k of [-1, 1]) b.board(at(x + k * (w / 2 - 0.03), 0.52, z - l / 2 + 0.02, 0, 0, Math.PI / 2), 1.04, 0.06, 0.05, wood); }
  const pw = mw / pillows;
  for (let i = 0; i < pillows; i++) {
    const px = x - mw / 2 + (i + 0.5) * pw;
    cushion(b, at(px, y0 + 0.27, z - ml / 2 + 0.29, 0.22, 0.05 * (b.rnd() - 0.5)), Math.min(0.68, pw - 0.04), 0.16, 0.42, SHEET);
    if (padded) cushion(b, at(px, y0 + 0.33, z - ml / 2 + 0.47, -0.95, 0.1 * (b.rnd() - 0.5)), 0.4, 0.12, 0.36, { color: L.cloth, wood: -0.6, rough: 0.9 });
  }
  const len = ml * 0.66, waves = b.rnd() * 6;
  duvet(b, at(x, y0 + 0.2, z + ml / 2 - len / 2), mw + 0.01, len, base ? 0.1 : 0.17, { color: padded ? '#ddd6c8' : L.cloth, wood: -0.45, rough: 0.95 }, waves);
  // přeložený lem a přehoz v nohách
  cushion(b, at(x, y0 + 0.25, z + ml / 2 - len + 0.06), mw + 0.05, 0.05, 0.26, SHEET, 0.16);
  if (padded) { duvet(b, at(x, y0 + 0.212, z + ml / 2 - 0.29), mw + 0.03, 0.6, 0.2, { color: L.cloth, wood: -0.8, rough: 0.96 }, waves, len / 2 - 0.29); }
}
/** skříň; čelo míří na +z matice */
function wardrobe(b: UltraBuilder, m: THREE.Matrix4, w: number, h: number, d: number, color: string): void {
  const wood: Surface = { color, rough: 0.42 }, n = Math.max(1, Math.round(w / 0.5)), dw = (w - 0.04) / n, z = d / 2 - 0.03;
  for (const k of [-1, 1]) b.board(on(m, k * (w / 2 - 0.012), h / 2, -0.015, 0, Math.PI / 2, Math.PI / 2), h, d - 0.03, 0.024, wood, 0.08);
  b.board(on(m, 0, h - 0.02, 0, Math.PI / 2), w, d, 0.04, wood); b.board(on(m, 0, 0.04, z - 0.02), w - 0.05, 0.08, 0.02, wood);
  b.box(on(m, 0, h / 2, -d / 2 + 0.02), w - 0.04, h - 0.04, 0.01, { color: '#3a2c20', rough: 0.9 });
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.02 + (i + 0.5) * dw, H = h - 0.13, y = 0.09 + H / 2;
    b.board(on(m, x, y, z, 0, 0, Math.PI / 2), H, dw - 0.006, 0.02, wood, 0.06);
    for (const [py, ph] of [[y + H * 0.2, H * 0.52], [y - H * 0.29, H * 0.34]]) { b.board(on(m, x, py, z + 0.013, 0, 0, Math.PI / 2), ph, dw - 0.13, 0.012, wood, 0.1); b.board(on(m, x, py, z + 0.018, 0, 0, Math.PI / 2), ph - 0.07, dw - 0.2, 0.01, wood, 0.1); }
    const hx = x + (n === 1 || i % 2 ? -1 : 1) * (dw / 2 - 0.035);
    b.tube([V(hx, y - 0.08, z + 0.01), V(hx, y - 0.075, z + 0.028), V(hx, y + 0.075, z + 0.028), V(hx, y + 0.08, z + 0.01)].map((q) => q.applyMatrix4(m)), 0.005, BRASS, 8, 14);
  }
}
/** noční stolek nebo komoda se zásuvkami, čelo na +z */
function drawers(b: UltraBuilder, m: THREE.Matrix4, w: number, h: number, d: number, rows: number, color: string, cols = 1): void {
  const wood: Surface = { color, rough: 0.4 }, dh = (h - 0.11) / rows, dw = (w - 0.03) / cols;
  b.board(on(m, 0, h - 0.0125, 0, Math.PI / 2), w, d, 0.025, wood);
  b.box(on(m, 0, h / 2 + 0.02, -0.012), w - 0.03, h - 0.09, d - 0.05, wood);
  for (const k of [-1, 1]) for (const s of [-1, 1]) b.box(on(m, k * (w / 2 - 0.035), 0.04, s * (d / 2 - 0.045)), 0.035, 0.08, 0.035, wood);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = -w / 2 + 0.015 + (c + 0.5) * dw, y = 0.08 + (r + 0.5) * dh;
    b.board(on(m, x, y, d / 2 - 0.022), dw - 0.008, dh - 0.008, 0.02, wood, 0.1); b.lathe(on(m, x, y, d / 2 - 0.012, Math.PI / 2), [[0.004, 0], [0.004, 0.006], [0.011, 0.008], [0.011, 0.0115], [0, 0.0118]], BRASS, 14);
  }
}
/** stolní lampička s látkovým stínidlem; vrací světlo */
function tableLamp(b: UltraBuilder, x: number, y: number, z: number, power = 1.6): Lamp {
  b.lathe(at(x, y, z), [[0, 0], [0.06, 0], [0.062, 0.01], [0.02, 0.022], [0.034, 0.07], [0.04, 0.11], [0.02, 0.17], [0.008, 0.19], [0.008, 0.26]], { color: '#6d7f7c', rough: 0.14 }, 24);
  b.lathe(at(x, y + 0.2, z), [[0.115, 0], [0.075, 0.17]], { color: '#e8d2a4', wood: -0.6, rough: 0.9, glow: 0.8 }, 28);
  b.lathe(at(x, y + 0.2, z), [[0.074, 0.17], [0.113, 0]], { color: '#fff0d0', rough: 0.8, glow: 0.8 }, 28);
  b.ball(x, y + 0.27, z, 0.026, { color: '#ffe2b0', glow: 2.4 }, 12, 1.3);
  return { x, y: y + 0.42, z, power, color: '#ffc78c' };
}
function chair(b: UltraBuilder, m: THREE.Matrix4, L: Look): void {
  const wood: Surface = { color: L.wood, rough: 0.38 };
  for (const k of [-1, 1]) { b.box(on(m, k * 0.17, 0.215, 0.17), 0.032, 0.43, 0.032, wood); b.board(on(m, k * 0.17, 0.45, -0.185, 0.06, 0, Math.PI / 2), 0.9, 0.034, 0.03, wood); b.board(on(m, k * 0.17, 0.39, 0, 0, Math.PI / 2), 0.33, 0.05, 0.02, wood); }
  b.board(on(m, 0, 0.39, 0.17), 0.33, 0.05, 0.02, wood); b.board(on(m, 0, 0.43, 0, Math.PI / 2), 0.4, 0.4, 0.018, wood);
  cushion(b, on(m, 0, 0.462, 0), 0.38, 0.055, 0.38, { color: L.cloth, wood: -0.6, rough: 0.92 }, 0.25);
  for (const y of [0.62, 0.74, 0.86]) b.board(on(m, 0, y, -0.185 - (y - 0.45) * 0.06, 0.06), 0.31, 0.055, 0.014, wood);
}
/** psací stůl, čelo na +z */
function desk(p: Parts, m: THREE.Matrix4, w: number, h: number, d: number, color: string): void {
  const b = p.solid, wood: Surface = { color, rough: 0.34 };
  b.board(on(m, 0, h - 0.015, 0, Math.PI / 2), w, d, 0.03, wood);
  for (const k of [-1, 1]) { for (const s of [-1, 1]) b.box(on(m, k * (w / 2 - 0.04), (h - 0.03) / 2, s * (d / 2 - 0.04)), 0.04, h - 0.03, 0.04, wood); b.board(on(m, k * (w / 2 - 0.04), h - 0.09, 0, 0, Math.PI / 2), d - 0.1, 0.1, 0.018, wood); }
  b.board(on(m, 0, h - 0.09, -d / 2 + 0.04), w - 0.1, 0.1, 0.018, wood); b.board(on(m, 0, h - 0.085, d / 2 - 0.035), w - 0.1, 0.1, 0.018, wood);
  for (const k of [-1, 1]) b.ball(...V(k * w * 0.22, h - 0.085, d / 2 - 0.018).applyMatrix4(m).toArray(), 0.011, BRASS, 10);
}
/** pohovka se dvěma nebo třemi sedáky, čelo na +z; půdorys w × d */
function sofa(b: UltraBuilder, m: THREE.Matrix4, w: number, d: number, color: string): void {
  const s: Surface = { color, wood: -0.7, rough: 0.94 }, n = Math.max(1, Math.round((w - 0.3) / 0.65)), sw = (w - 0.32) / n;
  for (const k of [-1, 1]) for (const q of [-1, 1]) b.lathe(on(m, k * (w / 2 - 0.08), 0, q * (d / 2 - 0.08)), [[0.012, 0], [0.022, 0.1], [0, 0.1]], { color: '#4a3020', rough: 0.4 }, 10);
  cushion(b, on(m, 0, 0.2, 0), w - 0.04, 0.24, d - 0.04, s, 0.12);
  for (const k of [-1, 1]) cushion(b, on(m, k * (w / 2 - 0.085), 0.36, 0), 0.17, 0.46, d - 0.03, s, 0.2);
  cushion(b, on(m, 0, 0.52, -d / 2 + 0.1), w - 0.3, 0.72, 0.18, s, 0.16);
  for (let i = 0; i < n; i++) { const x = -w / 2 + 0.16 + (i + 0.5) * sw; cushion(b, on(m, x, 0.38, 0.07), sw, 0.17, d - 0.2, s, 0.2); cushion(b, on(m, x, 0.64, -d / 2 + 0.22, -0.16), sw, 0.42, 0.17, s, 0.24); }
  cushion(b, on(m, -w / 2 + 0.36, 0.6, -d / 2 + 0.36, -0.25, 0.3, 0.12), 0.36, 0.34, 0.12, { color: '#c0a468', wood: -0.7, rough: 0.94 });
}
function screen(b: UltraBuilder, m: THREE.Matrix4, w: number): void {
  b.box(on(m, 0, 0, 0), w, w * 0.575, 0.03, { color: '#151617', rough: 0.35 }); b.box(on(m, 0, 0.004, 0.0155), w - 0.02, w * 0.575 - 0.03, 0.002, { color: '#0a0c0e', rough: 0.05 });
}
function books(b: UltraBuilder, m: THREE.Matrix4, x0: number, x1: number, depth: number, room: number): void {
  const tones = ['#7c2f2a', '#2f4a5c', '#c7b283', '#4e5f41', '#8a5a2f', '#d8d0bd', '#3a3440', '#a34f33', '#5f7f84'];
  for (let x = x0; x < x1 - 0.02;) {
    if (b.rnd() < 0.1) { x += 0.05 + b.rnd() * 0.08; continue; }
    const w = 0.016 + b.rnd() * 0.026, h = Math.min(room - 0.02, 0.17 + b.rnd() * 0.1), d = depth * (0.72 + 0.22 * b.rnd()), color = tones[Math.floor(b.rnd() * tones.length)];
    if (x + w > x1) break;
    const lean = b.rnd() < 0.06 ? 0.12 : 0;
    b.box(on(m, x + w / 2, h / 2, -depth / 2 + d / 2 + 0.005, 0, 0, -lean), w - 0.001, h, d, { color, wood: -0.4, rough: 0.7 });
    b.box(on(m, x + w / 2, h * 0.8, -depth / 2 + d + 0.0055, 0, 0, -lean), w * 0.8, h * 0.05, 0.001, { color: '#d9c489', metal: 0.4, rough: 0.5 });
    x += w + lean * 0.12;
  }
}
/** knihovna u zdi, čelo na +z */
function bookcase(b: UltraBuilder, m: THREE.Matrix4, w: number, h: number, d: number, color: string): void {
  const wood: Surface = { color, rough: 0.45 }, n = Math.round(h / 0.34), step = (h - 0.05) / n;
  for (const k of [-1, 1]) b.board(on(m, k * (w / 2 - 0.011), h / 2, 0, 0, Math.PI / 2, Math.PI / 2), h, d, 0.022, wood, 0.08);
  b.box(on(m, 0, h / 2, -d / 2 + 0.005), w - 0.02, h, 0.008, wood);
  for (let i = 0; i <= n; i++) {
    b.board(on(m, 0, 0.03 + i * step, 0, Math.PI / 2), w - 0.044, d, 0.022, wood, 0.08);
    if (i < n) { const cut = b.rnd() < 0.4 ? 0.3 : 0; books(b, on(m, 0, 0.042 + i * step, 0), -w / 2 + 0.03, w / 2 - 0.03 - cut, d, step - 0.03); if (cut) b.lathe(on(m, w / 2 - 0.16, 0.042 + i * step, 0.02), [[0, 0], [0.04, 0], [0.065, 0.06], [0.05, 0.13], [0.025, 0.16], [0.032, 0.18]], { color: ['#8a9f9a', '#b98a5a', '#5e6f86'][i % 3], rough: 0.2 }, 20); }
  }
}
/** látkové háčky na zdi s kabátem a taškou */
function hooks(b: UltraBuilder, wall: THREE.Matrix4, x: number, L: Look): void {
  b.board(on(wall, x, 1.7, 0.012), 0.62, 0.11, 0.022, { color: L.wood, rough: 0.4 });
  for (let i = 0; i < 4; i++) { const hx = x - 0.23 + i * 0.153; b.tube([V(hx, 1.69, 0.025), V(hx, 1.67, 0.07), V(hx, 1.71, 0.085)].map((q) => q.applyMatrix4(wall)), 0.006, BRASS, 8, 8); }
  // kabát na ramínku: ramena, dolů se rozšiřující záhyby a rukávy
  const cloth: Surface = { color: '#3a4650', wood: -0.7, rough: 0.96 }, m = on(wall, x - 0.08, 1.22, 0.1), g = new THREE.CylinderGeometry(1, 1, 0.92, 40, 16, true), q = g.getAttribute('position');
  for (let k = 0; k < q.count; k++) {
    const a = Math.atan2(q.getX(k), q.getZ(k)), t = 0.5 - q.getY(k) / 0.92, r = 0.045 + 0.145 * Math.sqrt(Math.max(0, Math.min(1, t / 0.12))) + 0.03 * t, fold = 1 + 0.09 * t * Math.sin(a * 9 + 1) + 0.05 * t * Math.sin(a * 5);
    q.setX(k, Math.sin(a) * r * fold); q.setZ(k, Math.cos(a) * r * 0.4 * fold);
  }
  g.computeVertexNormals(); b.add(g, m, cloth);
  for (const k of [-1, 1]) b.tube([V(k * 0.15, 0.36, 0), V(k * 0.215, 0.22, 0.01), V(k * 0.225, 0, 0.02), V(k * 0.215, -0.2, 0.025)].map((p) => p.applyMatrix4(m)), 0.045, cloth, 14, 16);
  b.tube([V(-0.045, 0.45, 0.02), V(0, 0.435, 0.045), V(0.045, 0.45, 0.02)].map((p) => p.applyMatrix4(m)), 0.018, cloth, 10, 10);
  for (let k = 0; k < 4; k++) b.ball(...V(0.015, 0.26 - k * 0.13, 0.081 + k * 0.004).applyMatrix4(m).toArray(), 0.011, IRON, 8);
}
/** ústřední topení pod oknem */
function radiator(b: UltraBuilder, wall: THREE.Matrix4, x: number, w: number): void {
  const s: Surface = { color: '#e4e1d6', rough: 0.3 }, n = Math.round(w / 0.06);
  for (let i = 0; i < n; i++) { const g = new THREE.CapsuleGeometry(0.022, 0.48, 4, 10); g.scale(1, 1, 2); b.add(g, on(wall, x - w / 2 + (i + 0.5) * w / n, 0.42, 0.075), s); }
  for (const y of [0.2, 0.64]) b.tube([V(x - w / 2, y, 0.075), V(x + w / 2, y, 0.075)].map((q) => q.applyMatrix4(wall)), 0.017, s, 10, 2);
  b.tube([V(x + w / 2, 0.2, 0.075), V(x + w / 2 + 0.06, 0.2, 0.075), V(x + w / 2 + 0.07, 0.1, 0.075), V(x + w / 2 + 0.07, 0, 0.075)].map((q) => q.applyMatrix4(wall)), 0.009, s, 8, 12);
}
/** záchod, umyvadlo se skříňkou, zrcadlo a sprchový kout u severovýchodního rohu hotelového pokoje */
function bathroom(p: Parts, W: number, D: number, double: boolean, L: Look): Lamp {
  const b = p.solid, tile: Surface = { color: '#cfd3cc', rough: 0.12 }, z0 = -D;
  // dlažba a obklad po dlaždicích
  for (let i = 0; i < 5; i++) for (let k = 0; k < 7; k++) b.box(at(W - 1.4 + i * 0.3 - 0.02, 0.012, z0 + 0.17 + k * 0.3), 0.296, 0.024, 0.296, { color: (i + k) % 2 ? '#a9aea6' : '#d6d6cd', rough: 0.14 });
  const wallTile = (m: THREE.Matrix4, w: number, h: number) => { const n = Math.round(w / 0.2), r = Math.round(h / 0.1); for (let y = 0; y < r; y++) for (let i = 0; i < n; i++) b.box(on(m, -w / 2 + (i + 0.5) * w / n, (y + 0.5) * h / r, 0), w / n - 0.003, h / r - 0.003, 0.012, { color: ['#dcdfd8', '#d3d8d1', '#e2e4de'][Math.floor(b.rnd() * 3)], rough: 0.1 }); };
  wallTile(at(W - 0.77, 0.03, z0 + 0.012), 1.54, 2.1); wallTile(at(W - 0.012, 0.03, z0 + 1.16, 0, -Math.PI / 2), 2.24, 2.1);
  // nízká příčka se sklem nahoře
  b.box(at(W - 1.55, 0.6, z0 + 1.49), 0.07, 1.2, 1.45, tile); b.box(at(W - 1.55, 1.215, z0 + 1.49), 0.1, 0.03, 1.48, { color: '#bfbdb4', wood: -0.5, rough: 0.12 });
  p.glass.box(at(W - 1.55, 1.68, z0 + 1.49), 0.01, 0.9, 1.45, CLEAR); b.box(at(W - 1.55, 2.14, z0 + 1.49), 0.02, 0.02, 1.47, STEEL);
  // sprchový kout: vanička, sklo, baterie a hlavice
  b.box(at(W - 0.52, 0.055, z0 + 0.48), 0.86, 0.08, 0.9, CERAMIC); b.box(at(W - 0.52, 0.097, z0 + 0.48), 0.76, 0.004, 0.8, { color: '#dcdad2', rough: 0.2 }); b.lathe(at(W - 0.52, 0.099, z0 + 0.48), [[0, 0.003], [0.045, 0.003], [0.05, 0]], STEEL, 20);
  p.glass.box(at(W - 0.95, 1.08, z0 + 0.48), 0.008, 1.96, 0.9, CLEAR); p.glass.box(at(W - 0.52, 1.08, z0 + 0.93), 0.86, 1.96, 0.008, CLEAR);
  for (const [x, z] of [[W - 0.95, z0 + 0.93], [W - 0.95, z0 + 0.04], [W - 0.1, z0 + 0.93]]) b.box(at(x, 1.08, z), 0.018, 1.97, 0.018, STEEL);
  b.tube([V(W - 0.05, 1.0, z0 + 0.45), V(W - 0.05, 2.02, z0 + 0.45), V(W - 0.1, 2.1, z0 + 0.45), V(W - 0.34, 2.1, z0 + 0.45)], 0.011, STEEL, 10, 24); b.lathe(at(W - 0.34, 2.06, z0 + 0.45), [[0, 0], [0.1, 0], [0.1, 0.012], [0.02, 0.03], [0, 0.04]], STEEL, 28);
  b.tube([V(W - 0.07, 1.05, z0 + 0.35), V(W - 0.07, 1.05, z0 + 0.55)], 0.024, STEEL, 14, 3);
  // umyvadlo na skříňce, zrcadlo s mosazným rámem a světlem
  drawers(b, at(W - 0.27, 0.16, z0 + 1.58, 0, -Math.PI / 2), double ? 0.72 : 0.6, 0.62, 0.46, 2, L.wood);
  b.box(at(W - 0.27, 0.795, z0 + 1.58), 0.5, 0.03, double ? 0.76 : 0.62, { color: '#cfc9bd', wood: -0.6, rough: 0.12 });
  b.lathe(at(W - 0.28, 0.81, z0 + 1.58), [[0, 0.012], [0.09, 0.014], [0.17, 0.05], [0.195, 0.11], [0.203, 0.11], [0.185, 0.045], [0.12, 0], [0, 0]], CERAMIC, 34);
  b.tube([V(W - 0.06, 0.81, z0 + 1.58), V(W - 0.06, 1.0, z0 + 1.58), V(W - 0.1, 1.05, z0 + 1.58), V(W - 0.18, 1.04, z0 + 1.58), V(W - 0.2, 0.99, z0 + 1.58)], 0.011, STEEL, 10, 24);
  b.lathe(at(W - 0.12, 0.81, z0 + 1.32), [[0, 0], [0.028, 0], [0.028, 0.1], [0.01, 0.115], [0.01, 0.14]], { color: '#7d9a8c', rough: 0.2 }, 16); b.lathe(at(W - 0.12, 0.81, z0 + 1.84), [[0.03, 0], [0.034, 0.09]], CERAMIC, 16);
  const mir = at(W - 0.03, 1.55, z0 + 1.58, 0, -Math.PI / 2); b.box(mir, 0.62, 0.78, 0.012, { color: '#b4bcbc', metal: 1, rough: 0.03 });
  for (const k of [-1, 1]) { b.box(on(mir, k * 0.32, 0, 0.004), 0.02, 0.82, 0.024, BRASS); b.box(on(mir, 0, k * 0.4, 0.004), 0.66, 0.02, 0.024, BRASS); }
  b.box(on(mir, 0, 0.48, 0.05), 0.5, 0.05, 0.06, { color: '#fff1d8', rough: 0.4, glow: 1.6 });
  // závěsný záchod a ručníky
  const wc = at(W - 0.3, 0, z0 + 2.04, 0, -Math.PI / 2);
  const bowl = new THREE.LatheGeometry([[0, 0.12], [0.09, 0.12], [0.15, 0.2], [0.18, 0.34], [0.185, 0.39], [0.15, 0.39], [0.11, 0.25], [0, 0.22]].map(([r, y]) => new THREE.Vector2(r, y)), 32); bowl.scale(1, 1, 1.32);
  b.add(bowl, on(wc, 0, 0, 0.02), CERAMIC); b.box(on(wc, 0, 0.27, -0.18), 0.32, 0.24, 0.2, CERAMIC);
  const lid = new THREE.CylinderGeometry(0.188, 0.188, 0.022, 34); lid.scale(1, 1, 1.32); b.add(lid, on(wc, 0, 0.403, 0.02), CERAMIC); b.box(on(wc, 0, 0.92, -0.27), 0.22, 0.15, 0.015, STEEL);
  b.tube([V(W - 1.49, 0.98, z0 + 1.1), V(W - 1.46, 0.98, z0 + 1.1), V(W - 1.46, 0.98, z0 + 1.65), V(W - 1.49, 0.98, z0 + 1.65)], 0.008, STEEL, 8, 12);
  cushion(b, at(W - 1.46, 0.75, z0 + 1.38), 0.05, 0.5, 0.42, { color: '#ebe5d8', wood: -1, rough: 1 }, 0.14);
  return { x: W - 0.55, y: 2.05, z: z0 + 1.6, power: 2.2, color: '#ffe0b8' };
}
/** kuchyňská linka u východní zdi: skříňky, deska, dřez, varná deska, obklad a horní police */
function kitchen(p: Parts, W: number, z0: number, z1: number, L: Look): Lamp {
  const b = p.solid, front: Surface = { color: L.cloth, wood: 0, rough: 0.38 }, n = 4, len = z1 - z0, dz = len / n, x = W - 0.36;
  b.box(at(W - 0.33, 0.05, (z0 + z1) / 2), 0.54, 0.1, len - 0.02, { color: '#2b2a28', rough: 0.6 }); b.box(at(W - 0.35, 0.49, (z0 + z1) / 2), 0.62, 0.78, len - 0.01, front);
  for (let i = 0; i < n; i++) {
    const z = z0 + (i + 0.5) * dz, m = at(x - 0.33, 0, z, 0, -Math.PI / 2);
    if (i === 2) { // trouba
      b.box(on(m, 0, 0.44, 0), dz - 0.012, 0.6, 0.022, { color: '#1a1b1c', rough: 0.1 }); b.box(on(m, 0, 0.81, 0), dz - 0.012, 0.11, 0.022, STEEL); b.tube([V(-0.24, 0.69, 0.035), V(0.24, 0.69, 0.035)].map((q) => q.applyMatrix4(m)), 0.009, STEEL, 8, 2);
      for (const k of [-0.2, -0.1, 0.1, 0.2]) b.lathe(on(m, k, 0.81, 0.011, Math.PI / 2), [[0.018, 0], [0.015, 0.02], [0, 0.021]], { color: '#26282a', rough: 0.3 }, 16); continue;
    }
    for (const [y, h] of i % 2 ? [[0.49, 0.75]] : [[0.38, 0.53], [0.76, 0.21]]) { b.box(on(m, 0, y, 0), dz - 0.012, h, 0.02, front); b.box(on(m, 0, y, 0.0105), dz - 0.12, h - 0.1, 0.002, { color: '#56705c', rough: 0.4 }); b.tube([V(-0.06, y + h / 2 - 0.05, 0.012), V(-0.055, y + h / 2 - 0.05, 0.03), V(0.055, y + h / 2 - 0.05, 0.03), V(0.06, y + h / 2 - 0.05, 0.012)].map((q) => q.applyMatrix4(m)), 0.005, BRASS, 8, 12); }
  }
  for (let i = 0; i < 4; i++) b.board(at(W - 0.09 - i * 0.165, 0.905, (z0 + z1) / 2, 0, Math.PI / 2).multiply(at(0, 0, 0, Math.PI / 2)), len + 0.02, 0.164, 0.035, { color: '#94683c', rough: 0.3 }, 0.14);
  // obklad, dřez s baterií, varná deska a konvice
  for (let r = 0; r < 5; r++) for (let i = 0; i < Math.round(len / 0.15); i++) b.box(at(W - 0.008, 0.975 + r * 0.1, z0 + (i + 0.5) * 0.15 + (r % 2 ? 0.02 : 0)), 0.012, 0.097, 0.147, { color: ['#e4e3da', '#d9dacf', '#eceae2'][Math.floor(b.rnd() * 3)], rough: 0.1 });
  const sz = z1 - dz / 2, hz = z0 + 2.5 * dz - dz * 0;
  b.box(at(x, 0.926, sz), 0.44, 0.008, 0.5, STEEL); b.box(at(x, 0.9315, sz), 0.36, 0.002, 0.4, { color: '#5e6365', metal: 0.9, rough: 0.3 });
  b.tube([V(W - 0.1, 0.92, sz), V(W - 0.1, 1.18, sz), V(W - 0.14, 1.26, sz), V(W - 0.26, 1.25, sz), V(W - 0.28, 1.17, sz)], 0.012, STEEL, 10, 28);
  b.box(at(x, 0.927, hz), 0.48, 0.008, 0.54, { color: '#101112', rough: 0.06 }); for (const [dx, dq] of [[-0.12, -0.14], [-0.12, 0.14], [0.12, -0.14], [0.12, 0.14]]) b.add(new THREE.TorusGeometry(0.075, 0.0015, 4, 30), at(x + dx, 0.932, hz + dq, Math.PI / 2), { color: '#6a6d6e', rough: 0.4 });
  b.lathe(at(x + 0.12, 0.932, hz - 0.14), [[0, 0], [0.085, 0], [0.09, 0.02], [0.075, 0.1], [0.045, 0.13], [0.01, 0.14], [0.014, 0.155], [0, 0.16]], { color: '#8d3a2c', rough: 0.14 }, 28); b.tube([V(x + 0.12, 1.02, hz - 0.21), V(x + 0.12, 1.13, hz - 0.2), V(x + 0.12, 1.13, hz - 0.08), V(x + 0.12, 1.02, hz - 0.07)], 0.007, IRON, 8, 20);
  // horní police s nádobím a kořenkami
  for (const y of [1.55, 1.9]) b.board(at(W - 0.13, y, (z0 + z1) / 2, Math.PI / 2, 0, Math.PI / 2), len, 0.24, 0.025, { color: '#94683c', rough: 0.4 });
  for (let i = 0; i < 16; i++) { const z = z0 + 0.12 + i * (len - 0.24) / 15; if (i % 4 === 3) b.lathe(at(W - 0.13, 1.563, z), [[0, 0], [0.05, 0], [0.05, 0.13], [0.052, 0.13], [0.052, 0.155], [0, 0.157]], { color: ['#c9a25a', '#7a4a2c', '#b9b7a4'][i % 3], rough: 0.25 }, 18); else for (let t = 0; t < 3; t++) b.lathe(at(W - 0.13, 1.563 + t * 0.022, z), [[0, 0.004], [0.04, 0.004], [0.072, 0.04], [0.069, 0.04], [0, 0.012]], { color: i % 2 ? '#dfe3dd' : '#8fa39a', rough: 0.14 }, 22); }
  for (let i = 0; i < 9; i++) { const z = z0 + 0.2 + i * (len - 0.4) / 8; if (i % 3 === 0) flowers(b, W - 0.13, 1.913, z, 0.5); else b.lathe(at(W - 0.13, 1.913, z), [[0, 0], [0.035, 0], [0.04, 0.1], [0.037, 0.1], [0, 0.01]], { color: ['#cfd8d2', '#b8693f', '#e4ddc8'][i % 3], rough: 0.2 }, 18); }
  return { x: W - 0.6, y: 2.1, z: (z0 + z1) / 2, power: 2.6, color: '#ffdcae' };
}
function herringbone(b: UltraBuilder, W: number, D: number, color: string): void {
  const n = 6, w = 0.075, l = n * w, R = Math.ceil((W + D) / w), wood: Surface = { color, rough: 0.34 }, turn = at(0, 0, 0, 0, Math.PI / 4), v = new THREE.Vector3();
  const lay = (u: number, k: number, yaw: number) => {
    v.set(u * w, -0.011, k * w).applyMatrix4(turn);
    if (Math.abs(v.x) > W / 2 + 0.24 || Math.abs(v.z) > D / 2 + 0.24) return;
    b.board(at(v.x, v.y, v.z, 0, Math.PI / 4 + yaw).multiply(at(0, 0, 0, Math.PI / 2)), l - 0.002, w - 0.002, 0.022, wood, 0.2);
  };
  for (let a = -R; a < R; a++) for (let c = -R; c < R; c++) { const k = (((a - c) % (2 * n)) + 2 * n) % (2 * n); if (k === 0) lay(a + n / 2, c + 0.5, 0); else if (k === 2 * n - 1) lay(a + 0.5, c + n / 2, Math.PI / 2); }
  b.box(at(0, -0.03, 0), W, 0.01, D, { color: '#1b100a', rough: 1 });
}
function planks(b: UltraBuilder, W: number, D: number, color: string): void {
  const w = 0.14;
  for (let x = -W / 2 + w / 2; x < W / 2; x += w) for (let z = -D / 2 - b.rnd() * 1.4; z < D / 2;) { const l = 1.3 + b.rnd() * 0.9, a = Math.max(z, -D / 2), c = Math.min(z + l, D / 2); if (c - a > 0.05) b.board(at(x, -0.0125, (a + c) / 2, Math.PI / 2, 0, Math.PI / 2), c - a - 0.003, w - 0.003, 0.025, { color, rough: 0.42 }, 0.18); z += l; }
  b.box(at(0, -0.03, 0), W, 0.01, D, { color: '#120b07', rough: 1 });
}

/** okno v severní zdi: střed x, šířka, výška otvoru; výška středu a hloubka tabulky */
export interface NorthWindow { x: number; y: number; w: number; h: number; pane: number }
export function northWindow(kind: HomeKind, W: number, D: number): NorthWindow | null {
  if (kind === 'flat') return null;
  if (kind.startsWith('hotel')) return { x: 0, y: 1.95, w: 1.7, h: 1.22, pane: -D / 2 + 0.03 };
  // u ostatních pokojů je v okně živý výhled do města (cityView.ts)
  return { x: W / 2 - 1.34, y: 1.96, w: 1.52, h: 1.18, pane: 0 };
}

export function homeShell(b: UltraBuilder, kind: HomeKind, W: number, D: number, H: number): void {
  const L = LOOKS[kind], trim: Surface = { color: L.trim, rough: 0.4, wood: L.paint ?? 1 };
  for (let side = 0; side < 4; side++) {
    const len = side % 2 ? D : W, m = wallFrame(side, W, D);
    b.add(new THREE.PlaneGeometry(len, H, 12, 8), on(m, 0, H / 2, 0), { color: L.wall, wood: -1, rough: 0.93 }, (q) => (0.8 + 0.2 * Math.min(1, (len / 2 - Math.abs(q.x)) / 0.7)) * (0.76 + 0.24 * Math.min(1, (H / 2 - q.y) / 1)));
    for (const [a, c] of side === 2 ? [[-W / 2, -L.door / 2 - 0.1], [L.door / 2 + 0.1, W / 2]] : [[-len / 2, len / 2]]) { b.board(on(m, (a + c) / 2, 0.06, 0.01), c - a, 0.12, 0.02, trim); b.board(on(m, (a + c) / 2, 0.128, 0.007), c - a, 0.016, 0.014, trim); }
    for (const [y, t] of [[H - 0.035, 0.07], [H - 0.09, 0.035]]) b.box(on(m, 0, y, t / 2), len, t === 0.07 ? 0.07 : 0.04, t, { color: L.ceiling, rough: 0.85 });
  }
  b.add(new THREE.PlaneGeometry(W, D, 8, 8), at(0, H, 0, Math.PI / 2), { color: L.ceiling, wood: -0.8, rough: 0.95 });
  b.lathe(at(0, H, 0.2, Math.PI), [[0, 0.04], [0.09, 0.036], [0.12, 0.016], [0.2, 0.028], [0.26, 0.01], [0.29, 0]], { color: L.ceiling, rough: 0.85 }, 40);
  if (L.parquet) herringbone(b, W, D, L.floor); else planks(b, W, D, L.floor);
  // vstupní dveře s obložkou, klikou, řetízkem a kukátkem
  const wall = wallFrame(2, W, D), dw = L.door, leaf: Surface = { color: kind === 'flat' ? '#dcd7c9' : L.wood, wood: kind === 'flat' ? 0.1 : 1, rough: 0.4 };
  for (const k of [-1, 1]) b.board(on(wall, k * (dw / 2 + 0.05), 1.06, 0.05, 0, 0, Math.PI / 2), 2.13, 0.1, 0.1, trim);
  b.board(on(wall, 0, 2.17, 0.05), dw + 0.22, 0.1, 0.11, trim);
  b.board(on(wall, 0, 1.06, 0.035, 0, 0, Math.PI / 2), 2.11, dw - 0.006, 0.04, leaf, 0.05);
  for (const [y, h] of [[1.56, 0.86], [0.56, 0.74]]) for (const k of [-1, 1]) { b.board(on(wall, k * dw * 0.225, y, 0.058, 0, 0, Math.PI / 2), h, dw * 0.35, 0.012, leaf, 0.08); b.board(on(wall, k * dw * 0.225, y, 0.063, 0, 0, Math.PI / 2), h - 0.08, dw * 0.35 - 0.08, 0.012, leaf, 0.08); }
  const hx = -dw / 2 + 0.08; b.box(on(wall, hx, 1.03, 0.058), 0.042, 0.22, 0.008, BRASS); b.tube([V(hx, 1.07, 0.055), V(hx, 1.07, 0.105), V(hx + 0.04, 1.073, 0.115), V(hx + 0.13, 1.065, 0.115)].map((q) => q.applyMatrix4(wall)), 0.01, BRASS, 8, 14);
  b.lathe(on(wall, 0, 1.52, 0.07, Math.PI / 2), [[0.012, 0], [0.012, 0.005], [0.007, 0.006], [0, 0.004]], BRASS, 16);
  b.box(at(0, 0.006, D / 2 - 0.5), 0.8, 0.012, 0.5, { color: '#3b332c', wood: -1, rough: 1 });
  // okna
  if (kind === 'flat') { windows(b, W, D, { ...L, wood: L.trim }, L.drape); for (const side of [1, 3]) radiator(b, wallFrame(side, W, D), 0, 1.2); return; }
  const n = northWindow(kind, W, D)!, north = wallFrame(0, W, D), depth = n.pane ? 0.12 : 0.24, top = Math.min(n.y + n.h / 2 + 0.05, H - 0.12), low = n.y - n.h / 2;
  for (const k of [-1, 1]) b.board(on(north, n.x + k * (n.w / 2 + 0.035), (top + low) / 2, depth / 2, 0, 0, Math.PI / 2), top - low + 0.08, 0.08, depth, trim);
  b.board(on(north, n.x, top + 0.015, depth / 2), n.w + 0.15, 0.09, depth, trim); b.board(on(north, n.x, low - 0.03, depth / 2 + 0.05, Math.PI / 2), n.w + 0.3, depth + 0.12, 0.04, trim);
  for (const k of [-1, 0, 1]) b.board(on(north, n.x + k * (n.w / 2 - 0.02), n.y, depth - 0.02, 0, 0, Math.PI / 2), top - low, k ? 0.05 : 0.09, 0.04, trim);
  b.board(on(north, n.x, n.y + n.h * 0.2, depth - 0.02), n.w, 0.035, 0.035, trim); b.board(on(north, n.x, low + 0.025, depth - 0.02), n.w, 0.05, 0.04, trim);
  const rod = Math.min(H - 0.1, top + 0.14), dx = n.w / 2 + 0.12;
  for (const k of [-1, 1]) if (n.x + k * dx < W / 2 - 0.16) drape(b, on(north, n.x + k * dx, 0, depth + 0.05), 0.34, Math.max(0.95, low - 0.25), rod - 0.02, L.drape);
  b.tube([V(n.x - dx - 0.2, rod, -D / 2 + depth + 0.05), V(n.x, rod, -D / 2 + depth + 0.05), V(Math.min(W / 2 - 0.03, n.x + dx + 0.2), rod, -D / 2 + depth + 0.05)], 0.012, BRASS, 10, 4);
}

function ceilingLamp(b: UltraBuilder, x: number, z: number, H: number, drop: number): Lamp {
  const y = H - drop;
  b.lathe(at(x, H, z, Math.PI), [[0, 0.03], [0.05, 0.026], [0.06, 0]], BRASS, 20); b.tube([V(x, H, z), V(x, y + 0.06, z)], 0.007, BRASS, 8, 2);
  b.lathe(at(x, y - 0.09, z), [[0, 0], [0.09, 0.012], [0.16, 0.05], [0.19, 0.1], [0.18, 0.105], [0.1, 0.12], [0.03, 0.14]], { color: '#fff0d6', rough: 0.35, glow: 1.0 }, 36); b.lathe(at(x, y + 0.01, z), [[0.192, 0], [0.196, 0.006], [0.192, 0.014]], BRASS, 36);
  return { x, y: y - 0.12, z, power: 7 };
}

/** zařízení; `lampB` = svítidla, která nevrhají stín */
export function homeFurniture(p: Parts, lampB: UltraBuilder, kind: HomeKind, W: number, D: number, H: number): Lamp[] {
  const b = p.solid, L = LOOKS[kind], w = W / 2, d = D / 2, lamps: Lamp[] = [ceilingLamp(lampB, 0, 0.2, H, H > 3.3 ? 0.9 : 0.4)], west = wallFrame(3, W, D), east = wallFrame(1, W, D), south = wallFrame(2, W, D);
  const frame: Surface = { color: '#a98242', metal: 0.7, rough: 0.4 };
  if (kind === 'flat') {
    bed(b, 1.55, -1.7, 1.45, 2.08, 0.5, L, false, 2);
    wardrobe(b, at(-1.4, 0, -2.57), 1.55, 2.05, 0.62, L.wood);
    drawers(b, at(0.56, 0, -2.81), 0.36, 0.5, 0.34, 2, L.wood); lamps.push(tableLamp(lampB, 0.56, 0.5, -2.82));
    rug(b, -0.55, 0.45, 1.7, 2.3);
    // západní zeď: knihovna, za oknem psací deska s počítačem a lampou
    bookcase(b, on(west, 1.68, 0, 0.15), 0.8, 1.95, 0.28, L.wood);
    const table = on(west, -2.05, 0, 0.19); desk(p, table, 1.25, 0.74, 0.36, L.wood);
    b.box(on(table, 0.05, 0.75, 0), 0.32, 0.014, 0.22, { color: '#8d9294', metal: 0.7, rough: 0.35 }); b.box(on(table, 0.05, 0.86, -0.13, -0.18), 0.32, 0.21, 0.008, { color: '#17191b', rough: 0.2 }); b.box(on(table, 0.05, 0.86, -0.125, -0.18), 0.3, 0.19, 0.002, { color: '#6f8fa3', rough: 0.2, glow: 0.35 });
    books(b, on(table, 0, 0.74, 0), -0.58, -0.3, 0.22, 0.26); lamps.push(tableLamp(lampB, ...(V(0.46, 0.74, -0.02).applyMatrix4(table).toArray() as [number, number, number]), 1.2));
    // východní zeď: nízká komoda s televizí a květinou, u dveří věšák
    const low = on(east, 2.0, 0, 0.19); drawers(b, low, 1.35, 0.52, 0.36, 2, L.wood, 2); screen(b, on(low, -0.02, 0.86, -0.06), 0.95); b.box(on(low, -0.02, 0.535, -0.06), 0.3, 0.03, 0.16, { color: '#1a1b1c', rough: 0.3 }); flowers(b, ...(V(-0.58, 0.52, 0.02).applyMatrix4(low).toArray() as [number, number, number]), 0.5);
    hooks(b, south, -1.6, L); picture(b, on(south, 1.5, 1.7, 0.004), 0.7, 0.5, frame); picture(b, on(wallFrame(0, W, D), 1.55, 1.75, 0.004), 0.9, 0.55, frame);
    return lamps;
  }
  if (kind.startsWith('hotel')) {
    const stars = +kind[5] as 2 | 3 | 4 | 5, plan = hotelRoomPlan(stars), bx = -w + plan.bedWidth / 2 + 0.48, bz = -d + 1.55, wood = L.wood;
    bed(b, bx, bz, plan.bedWidth + 0.18, 2.14, 0.53, L, true, 2);
    for (let s = 0; s < plan.nightstands; s++) { const x = s ? bx + plan.bedWidth / 2 + 0.33 : -w + 0.18; drawers(b, at(x, 0, bz - 0.77), s ? 0.41 : 0.3, 0.52, 0.42, 2, wood); lamps.push(tableLamp(lampB, x, 0.52, bz - 0.77, 1.5)); }
    wardrobe(b, at(-w + 0.43, 0, d - 0.88, 0, Math.PI), 0.72, 1.88, 0.65, wood);
    if (stars >= 4) { cushion(b, at(bx, 0.45, bz + 1.55), 1.12, 0.18, 0.46, { color: L.cloth, wood: -0.7, rough: 0.92 }, 0.14); b.box(at(bx, 0.32, bz + 1.55), 1.06, 0.08, 0.4, { color: wood, rough: 0.4 }); for (const k of [-1, 1]) for (const s of [-1, 1]) b.lathe(at(bx + k * 0.48, 0, bz + 1.55 + s * 0.17), [[0.012, 0], [0.024, 0.28], [0, 0.28]], { color: wood, rough: 0.4 }, 12); }
    if (plan.desk) {
      const m = at(-0.1, 0, -d + 0.42); desk(p, m, 1.14, 0.76, 0.51, wood); chair(b, at(-0.1, 0, -d + 1.05, 0, Math.PI), L);
      b.box(on(m, 0, 0.766, 0.04), 0.42, 0.01, 0.3, { color: '#5b3a2a', wood: -0.5, rough: 0.6 }); b.box(on(m, 0, 0.7725, 0.05), 0.21, 0.003, 0.29, LINEN); lamps.push(tableLamp(lampB, -0.52, 0.76, -d + 0.36, 1.2)); flowers(b, 0.34, 0.76, -d + 0.36, 0.5);
    }
    lamps.push(bathroom(p, w, d, plan.doubleVanity, L));
    if (plan.minibar) {
      const m = at(w - 0.43, 0, d - 0.85, 0, Math.PI); drawers(b, m, 0.67, 0.84, 0.54, 1, wood);
      b.box(on(m, 0, 0.846, 0), 0.4, 0.012, 0.3, { color: '#2d2b29', rough: 0.2 }); for (const k of [-0.1, 0.02]) b.lathe(on(m, k, 0.852, 0.02), [[0, 0.004], [0.026, 0.004], [0.032, 0.09], [0.029, 0.09], [0, 0.012]], CERAMIC, 18);
      b.lathe(on(m, 0.13, 0.852, -0.03), [[0, 0], [0.06, 0], [0.066, 0.03], [0.05, 0.17], [0.03, 0.19], [0, 0.2]], STEEL, 24);
    }
    if (plan.lounge === 'armchair') { sofa(b, at(w - 1.3, 0, 0.35), 0.82, 0.78, '#71817a'); sideTable(p, w - 1.3, -0.3, 0.62, 0.45, 0.4, wood); }
    else if (plan.lounge === 'sofa') { sofa(b, at(w - 2, 0, 0.45), 1.8, 0.76, '#75847a'); sideTable(p, w - 2, -0.2, 0.95, 0.58, 0.43, wood); }
    rug(b, bx + plan.bedWidth / 2 + 0.55, bz + 0.75, 0.8, 1.6);
    // televize proti posteli a obrazy nad čelem
    screen(b, on(south, w - 1.0 > 0.9 && plan.minibar ? -(w - 0.45) : -(w - 0.75), 1.5, 0.03), 0.8);
    picture(b, on(west, d - 1.55, 1.85, 0.004), 0.8, 0.5, frame);
    if (stars >= 3) picture(b, on(west, -d + 2.1, 1.7, 0.004), 0.62, 0.72, frame);
    if (stars >= 4) plant(b, w - 0.36, d - 0.36, 0.7);
    return lamps;
  }
  const bx = -w + 1.02, bz = -d + 1.3;
  if (kind === 'hostel') {
    for (const x of [bx, w - 1]) {
      for (const y of [0, 1.02]) bed(b, x, bz, 0.93, 2.08, 0.42, { ...L, wood: '#4a555b' }, false, 1, y || 0.001);
      const pipe: Surface = { color: '#4b565c', metal: 0.3, rough: 0.4 };
      for (const k of [-1, 1]) for (const s of [-1, 1]) { b.tube([V(x + k * 0.46, 0, bz + s * 1.02), V(x + k * 0.46, 1.83, bz + s * 1.02)], 0.022, pipe, 12, 2); b.ball(x + k * 0.46, 1.84, bz + s * 1.02, 0.026, pipe, 12); }
      for (const y of [1.6, 1.76]) { b.tube([V(x + 0.46, y, bz - 1.0), V(x + 0.46, y, bz + 0.5)], 0.014, pipe, 10, 2); b.tube([V(x - 0.46, y, bz - 1.0), V(x - 0.46, y, bz + 1.0)], 0.014, pipe, 10, 2); }
      for (const y of [0.27, 0.61, 0.95, 1.29]) b.tube([V(x + 0.08, y, bz + 1.045), V(x + 0.42, y, bz + 1.045)], 0.014, pipe, 10, 2); b.tube([V(x + 0.08, 0.1, bz + 1.045), V(x + 0.08, 1.8, bz + 1.045)], 0.016, pipe, 10, 2);
      lamps.push(tableLampWall(lampB, x, 1.02, bz - 1.0));
    }
    for (let i = 0; i < 4; i++) {
      const m = at((i - 1.5) * 0.46, 0, -d + 0.29), s: Surface = { color: ['#8fa09c', '#6d8791', '#8fa09c', '#6d8791'][i], metal: 0.2, rough: 0.35 };
      b.box(on(m, 0, 0.825, -0.01), 0.438, 1.65, 0.46, s); b.box(on(m, 0, 0.83, 0.229), 0.42, 1.59, 0.018, s);
      for (let k = 0; k < 6; k++) for (const y of [1.45, 0.28]) b.box(on(m, 0, y - k * 0.028, 0.2385), 0.22, 0.007, 0.002, { color: '#2c3335', rough: 0.6 });
      b.box(on(m, 0.15, 0.95, 0.243), 0.03, 0.1, 0.012, STEEL); b.box(on(m, 0.15, 0.86, 0.246), 0.032, 0.036, 0.014, BRASS); b.box(on(m, -0.08, 1.2, 0.2395), 0.1, 0.06, 0.002, { color: '#e8e4d6', rough: 0.6 });
    }
    hooks(b, south, -1.6, L); hooks(b, south, 1.6, L); picture(b, on(east, 1.4, 1.75, 0.004), 0.7, 0.5, frame);
    return lamps;
  }
  const bw = kind === 'apartment' ? 1.77 : kind === 'guest_house' ? 1.62 : 0.93;
  bed(b, bx, bz, bw + 0.02, 2.08, 0.48, L, kind === 'apartment', kind === 'botel' ? 1 : 2);
  wardrobe(b, at(-w + 0.5, 0, d - 0.46, 0, Math.PI), 0.83, 1.93, 0.55, L.wood);
  lamps.push(tableLampWall(lampB, bx, 1.35, -d + 0.02));
  if (kind === 'botel') {
    drawers(b, at(w - 0.56, 0, -d + 1.36, 0, -Math.PI / 2), 1.11, 0.53, 0.87, 2, L.wood, 2); lamps.push(tableLamp(lampB, w - 0.3, 0.53, -d + 1.0)); flowers(b, w - 0.35, 0.53, -d + 1.68, 0.5);
    // lodní detaily: záchranný kruh a mosazné lišty
    const ring = on(west, -1.3, 1.6, 0.06); b.add(new THREE.TorusGeometry(0.27, 0.055, 14, 48), ring, { color: '#e4ddcc', wood: -0.3, rough: 0.6 }); for (let i = 0; i < 4; i++) b.add(new THREE.TorusGeometry(0.27, 0.057, 14, 8, 0.5), on(ring, 0, 0, 0, 0, 0, i * Math.PI / 2 + 0.54), { color: '#a33a2a', wood: -0.3, rough: 0.6 });
    for (const m of [west, east]) b.box(on(m, 0, 0.95, 0.012), D - 0.1, 0.03, 0.02, BRASS);
  }
  if (kind === 'guest_house') {
    const m = at(w - 0.85, 0, -d + 0.91); desk(p, m, 1.24, 0.75, 0.61, L.wood);
    b.box(on(m, 0, 0.754, 0.01), 0.62, 0.006, 0.34, { color: '#e9e0cc', wood: -0.6, rough: 0.95 }); b.lathe(on(m, -0.13, 0.757, 0.01), [[0, 0.004], [0.08, 0.004], [0.11, 0.018], [0.108, 0.021], [0, 0.009]], CERAMIC, 28);
    for (let i = 0; i < 3; i++) b.add(new THREE.CapsuleGeometry(0.022, 0.06, 5, 12), on(m, -0.16 + i * 0.035, 0.785, 0.01 + 0.02 * (i % 2), Math.PI / 2, 0, i * 0.8), { color: '#b87a3a', wood: -0.7, rough: 0.7 });
    b.lathe(on(m, 0.12, 0.757, 0.0), [[0, 0], [0.024, 0], [0.04, 0.06], [0.037, 0.06], [0, 0.02]], CERAMIC, 20); b.lathe(on(m, 0.25, 0.757, -0.05), [[0, 0], [0.05, 0], [0.062, 0.05], [0.04, 0.13], [0.03, 0.15], [0, 0.152]], CERAMIC, 24); flowers(b, w - 0.35, 0.75, -d + 0.75, 0.5);
    picture(b, on(east, 0.8, 1.7, 0.004), 0.7, 0.5, frame); picture(b, on(east, 1.8, 1.7, 0.004), 0.5, 0.62, frame);
  }
  if (kind === 'apartment') { lamps.push(kitchen(p, w, -1.58, 1.25, L)); picture(b, on(west, -0.9, 1.75, 0.004), 0.9, 0.62, frame); plant(b, w - 0.32, d - 0.32, 0.9); }
  rug(b, bx + bw / 2 + 0.62, bz + 0.9, 1.0, 1.7);
  hooks(b, south, 1.35, L);
  return lamps;
}
/** nástěnná lampička nad hlavou postele */
function tableLampWall(b: UltraBuilder, x: number, y: number, z: number): Lamp {
  b.lathe(at(x, y, z, Math.PI / 2), [[0.035, 0], [0.035, 0.012], [0, 0.014]], BRASS, 18); b.tube([V(x, y, z), V(x, y + 0.01, z + 0.08), V(x, y + 0.05, z + 0.1)], 0.006, BRASS, 8, 10);
  b.lathe(at(x, y + 0.03, z + 0.1), [[0.075, 0], [0.045, 0.11]], { color: '#e8d2a4', wood: -0.6, rough: 0.9, glow: 0.8 }, 24); b.ball(x, y + 0.07, z + 0.1, 0.02, { color: '#ffe2b0', glow: 2.4 }, 10);
  return { x, y: y + 0.02, z: z + 0.22, power: 1.2, color: '#ffc78c' };
}
/** nízký stolek se skleněnou deskou a časopisy */
function sideTable(p: Parts, x: number, z: number, w: number, d: number, h: number, color: string): void {
  const b = p.solid, wood: Surface = { color, rough: 0.36 };
  for (const k of [-1, 1]) for (const s of [-1, 1]) b.box(at(x + k * (w / 2 - 0.03), h / 2 - 0.01, z + s * (d / 2 - 0.03)), 0.035, h - 0.02, 0.035, wood);
  b.board(at(x, h - 0.014, z, Math.PI / 2), w, d, 0.028, wood); b.board(at(x, 0.13, z, Math.PI / 2), w - 0.06, d - 0.06, 0.016, wood);
  for (let i = 0; i < 3; i++) b.box(at(x - w * 0.18, h + 0.003 + i * 0.006, z, 0, 0.2 * i - 0.1), 0.21, 0.005, 0.28, { color: ['#7c8f94', '#b98f5a', '#d8d2c2'][i], rough: 0.3 });
  flowers(b, x + w * 0.24, h, z, 0.5);
}
