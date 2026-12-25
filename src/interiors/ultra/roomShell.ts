// Skořepina místnosti Ultra: podlaha, omítka, obložení, trámy, okna, dveře a výzdoba stěn. Půdorys, okna a dveře drží
// běžná místnost (interiors/Interiors.ts), výzdoba nezasahuje do průchodů.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';

export type RoomStyle = 'pub' | 'restaurant' | 'cafe' | 'shop' | 'pharmacy' | 'fast_food' | 'hotel' | 'bank';
/** provozovny s kazetovým stropem, dlažbou a hladkou stěnou bez obložení */
const plainRoom = (s: RoomStyle) => s === 'shop' || s === 'pharmacy' || s === 'fast_food';
export interface Palette { wall: string; ceiling: string; wood: string; trim: string; floor: string; /** natřené lišty a okna: podíl kresby dřeva */ paint?: number }
export const PALETTES: Record<RoomStyle, Palette> = {
  pub: { wall: '#d9c08c', ceiling: '#e4d8b8', wood: '#54371f', trim: '#432b19', floor: '#745437' },
  restaurant: { wall: '#d8c8a6', ceiling: '#e8dfca', wood: '#70492c', trim: '#5a3a24', floor: '#856142' },
  cafe: { wall: '#7d9484', ceiling: '#ece4d2', wood: '#5a3520', trim: '#472917', floor: '#d6cbb5' },
  shop: { wall: '#dcd3bf', ceiling: '#e6e3da', wood: '#9a744c', trim: '#6d5238', floor: '#b3aa9a' },
  pharmacy: { wall: '#d3ddd6', ceiling: '#e9eae5', wood: '#cfc8b4', trim: '#7f8f88', floor: '#c4c5bd', paint: 0.1 },
  fast_food: { wall: '#d9c39a', ceiling: '#e4ddcc', wood: '#8a5f3c', trim: '#4a3a30', floor: '#8c8378' },
  hotel: { wall: '#c9bb98', ceiling: '#ebe3d0', wood: '#5f3b22', trim: '#48301f', floor: '#7d5a3b' },
  bank: { wall: '#cfc7b4', ceiling: '#ebe6da', wood: '#54371f', trim: '#3f2c1d', floor: '#bdb3a0' },
};
export const BRASS: Surface = { color: '#c39a4a', metal: 0.95, rough: 0.24 }, IRON: Surface = { color: '#1d1c1b', metal: 0.5, rough: 0.45 };
export const STEEL: Surface = { color: '#b9bdbe', metal: 0.95, rough: 0.25 }, LINEN: Surface = { color: '#e9e2d2', wood: -0.35, rough: 0.92 };
export const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** středy oken na obou bočních stěnách, stejně jako `finishRoom` */
export function windowRows(D: number): number[] {
  const out: number[] = [];
  for (let z = -D / 2 + 3; z < D / 2 - 1; z += 4) out.push(z);
  return out;
}

/** matice stěny: místní x podél stěny, y nahoru, z do místnosti; `side` 0 sever, 1 východ, 2 jih, 3 západ */
export function wallFrame(side: number, W: number, D: number): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeRotationY([0, -Math.PI / 2, Math.PI, Math.PI / 2][side]);
  return m.setPosition(side === 1 ? W / 2 : side === 3 ? -W / 2 : 0, 0, side === 0 ? -D / 2 : side === 2 ? D / 2 : 0);
}
const on = (wall: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => wall.clone().multiply(at(x, y, z, rx, ry, rz));

function wainscot(b: UltraBuilder, wall: THREE.Matrix4, from: number, to: number, top: number, p: Palette): void {
  const len = to - from, n = Math.max(1, Math.round(len / 0.72)), w = len / n, mid = (from + to) / 2;
  const wood: Surface = { color: p.wood, rough: 0.42, wood: p.paint ?? 1 }, trim: Surface = { color: p.trim, rough: 0.4, wood: p.paint ?? 1 };
  b.board(on(wall, mid, 0.07, 0.03), len, 0.14, 0.045, trim);
  b.board(on(wall, mid, top - 0.05, 0.024), len, 0.1, 0.034, wood);
  b.board(on(wall, mid, top + 0.012, 0.045, Math.PI / 2), len, 0.085, 0.026, trim);
  b.board(on(wall, mid, 0.185, 0.024), len, 0.09, 0.034, wood);
  const h = top - 0.33, y = 0.23 + h / 2;
  for (let i = 0; i <= n; i++) b.board(on(wall, from + i * w, y, 0.024, 0, 0, Math.PI / 2), h, 0.1, 0.034, wood);
  for (let i = 0; i < n; i++) {
    const x = from + (i + 0.5) * w;
    b.board(on(wall, x, y, 0.008, 0, 0, Math.PI / 2), h, w - 0.1, 0.012, wood, 0.24);
    b.board(on(wall, x, y, 0.018, 0, 0, Math.PI / 2), h - 0.14, w - 0.24, 0.018, wood, 0.24);
  }
}

function floorBoards(b: UltraBuilder, W: number, D: number, color: string): void {
  const w = 0.17, wood: Surface = { color, rough: 0.46 };
  for (let x = -W / 2 + w / 2; x < W / 2 + w / 2; x += w) {
    let z = -D / 2 - b.rnd() * 1.6;
    while (z < D / 2) {
      const l = 1.5 + b.rnd() * 1.1, a = Math.max(z, -D / 2), c = Math.min(z + l, D / 2);
      if (c - a > 0.05) b.board(at(x, -0.0125, (a + c) / 2, Math.PI / 2, 0, Math.PI / 2), c - a - 0.003, w - 0.003, 0.025, wood, 0.24);
      z += l;
    }
  }
  b.box(at(0, -0.03, 0), W, 0.01, D, { color: '#120b07', rough: 1 });
}

/** dlažba kavárny: světlé osmihranné kameny s tmavými kosočtverci v rozích */
function floorTiles(b: UltraBuilder, W: number, D: number, color: string): void {
  const s = 0.3, cut = 0.075, c = new THREE.Color();
  b.box(at(0, -0.008, 0), W, 0.012, D, { color: '#8d8474', wood: -1, rough: 0.9 });
  const oct = new THREE.Shape(), h = s / 2 - 0.002;
  oct.moveTo(-h + cut, -h); oct.lineTo(h - cut, -h); oct.lineTo(h, -h + cut); oct.lineTo(h, h - cut); oct.lineTo(h - cut, h); oct.lineTo(-h + cut, h); oct.lineTo(-h, h - cut); oct.lineTo(-h, -h + cut); oct.closePath();
  const g = new THREE.ShapeGeometry(oct), dot = new THREE.PlaneGeometry(cut * 1.38, cut * 1.38);
  for (let x = -W / 2 + s / 2; x < W / 2; x += s) for (let z = -D / 2 + s / 2; z < D / 2; z += s) {
    c.set(color).multiplyScalar(0.9 + 0.16 * b.rnd());
    b.add(g, at(x, 0, z, -Math.PI / 2), { color: `#${c.getHexString()}`, wood: -0.4, rough: 0.24 });
    if (x + s < W / 2 && z + s < D / 2) b.add(dot, at(x + s / 2, 0, z + s / 2, -Math.PI / 2, 0, Math.PI / 4), { color: '#2a3531', rough: 0.22 });
  }
}

/** velké dlaždice s úzkou spárou; `chess` střídá dva odstíny kamene */
function floorSlabs(b: UltraBuilder, W: number, D: number, color: string, chess: boolean): void {
  const n = Math.round(W / 0.6), m = Math.round(D / 0.6), w = W / n, d = D / m, c = new THREE.Color(), g = new THREE.PlaneGeometry(w - 0.004, d - 0.004);
  b.box(at(0, -0.008, 0), W, 0.012, D, { color: '#77716a', wood: -1, rough: 0.9 });
  for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) {
    c.set(chess && (i + k) % 2 ? '#5d5850' : color).multiplyScalar(0.92 + 0.13 * b.rnd());
    b.add(g, at(-W / 2 + (i + 0.5) * w, 0, -D / 2 + (k + 0.5) * d, -Math.PI / 2), { color: `#${c.getHexString()}`, wood: -0.5, rough: chess ? 0.13 : 0.3 });
  }
}

/** kazetový strop: rošt lišt pod světlými deskami */
function ceilingGrid(b: UltraBuilder, W: number, D: number, H: number): void {
  const bar: Surface = { color: '#cfcfca', rough: 0.45, metal: 0.2 }, n = Math.round(W / 0.6), m = Math.round(D / 0.6);
  for (let i = 1; i < n; i++) b.box(at(-W / 2 + i * W / n, H - 0.004, 0), 0.024, 0.008, D, bar);
  for (let k = 1; k < m; k++) b.box(at(0, H - 0.004, -D / 2 + k * D / m), W, 0.008, 0.024, bar);
}

export function windows(b: UltraBuilder, W: number, D: number, p: Palette, drapes: string | null): void {
  const wood: Surface = { color: p.trim, rough: 0.4, wood: p.paint ?? 1 }, h = 1.55, w = 1.8, y = 1.97;
  for (const side of [1, 3]) {
    const wall = wallFrame(side, W, D);
    for (const z of windowRows(D)) {
      const x = side === 1 ? z : -z;
      for (const k of [-1, 1]) {
        b.board(on(wall, x + k * (w / 2 + 0.05), y, 0.09, 0, 0, Math.PI / 2), h + 0.26, 0.11, 0.18, wood);
        b.board(on(wall, x + k * (w / 2 + 0.13), y, 0.03, 0, 0, Math.PI / 2), h + 0.36, 0.07, 0.06, wood);
      }
      b.board(on(wall, x, y + h / 2 + 0.06, 0.09), w + 0.24, 0.12, 0.18, wood);
      b.board(on(wall, x, y + h / 2 + 0.15, 0.05), w + 0.4, 0.06, 0.1, wood);
      b.board(on(wall, x, y - h / 2 - 0.05, 0.14, Math.PI / 2), w + 0.42, 0.28, 0.045, wood);
      // křídla: vlysy, příčle a kličky
      for (const k of [-1, 0, 1]) b.board(on(wall, x + k * (w / 2 - 0.02), y, 0.17, 0, 0, Math.PI / 2), h, k ? 0.06 : 0.085, 0.05, wood);
      for (const [dy, t] of [[-h / 2 + 0.03, 0.07], [0, 0.045], [h / 2 - 0.03, 0.07]]) b.board(on(wall, x, y + dy, 0.17), w, t, 0.05, wood);
      b.add(new THREE.CapsuleGeometry(0.009, 0.09, 3, 8), on(wall, x, y - 0.14, 0.215), BRASS);
      if (drapes) for (const k of [-1, 1]) drape(b, on(wall, x + k * (w / 2 + 0.08), 0, 0.25), 0.36, 1.06, y + h / 2 + 0.12, drapes);
      if (drapes) { const a = V(x - w / 2 - 0.35, y + h / 2 + 0.14, 0.25).applyMatrix4(wall), c = V(x + w / 2 + 0.35, y + h / 2 + 0.14, 0.25).applyMatrix4(wall); b.tube([a, a.clone().lerp(c, 0.5), c], 0.014, BRASS, 8, 4); }
    }
  }
}

/** závěs se záhyby: vlnitý pás látky */
export function drape(b: UltraBuilder, m: THREE.Matrix4, w: number, y0: number, y1: number, color: string): void {
  const g = new THREE.PlaneGeometry(w, y1 - y0, 40, 8), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / (y1 - y0) + 0.5, x = p.getX(i);
    p.setX(i, x * (1 - 0.22 * Math.sin(t * Math.PI)));
    p.setZ(i, 0.03 * Math.sin(x / w * Math.PI * 11) + 0.012 * Math.sin(x / w * 17 + t * 4));
  }
  g.computeVertexNormals();
  b.add(g, m.clone().multiply(at(0, (y0 + y1) / 2, 0)), { color, wood: -0.4, rough: 0.95 }, (q) => 0.72 + 0.28 * (q.z / 0.03 * 0.5 + 0.5));
}

export function door(b: UltraBuilder, D: number, p: Palette): void {
  const wall = wallFrame(2, 0, D), wood: Surface = { color: p.wood, rough: 0.38, wood: p.paint ?? 1 }, trim: Surface = { color: p.trim, rough: 0.38, wood: p.paint ?? 1 };
  for (const k of [-1, 1]) b.board(on(wall, k * 0.88, 1.24, 0.07, 0, 0, Math.PI / 2), 2.48, 0.14, 0.13, trim);
  b.board(on(wall, 0, 2.5, 0.07), 1.92, 0.15, 0.14, trim); b.board(on(wall, 0, 2.6, 0.09), 2.06, 0.05, 0.18, trim);
  for (const k of [-1, 1]) {
    const x = k * 0.405;
    for (const s of [-1, 1]) b.board(on(wall, x + s * 0.34, 1.2, 0.055, 0, 0, Math.PI / 2), 2.38, 0.12, 0.05, wood);
    for (const [y, h] of [[0.12, 0.22], [0.98, 0.16], [2.32, 0.13]]) b.board(on(wall, x, y, 0.055), 0.57, h, 0.05, wood);
    b.board(on(wall, x, 0.56, 0.045, 0, 0, Math.PI / 2), 0.68, 0.57, 0.02, wood, 0.24);
    b.board(on(wall, x, 0.56, 0.06, 0, 0, Math.PI / 2), 0.5, 0.4, 0.024, wood, 0.24);
    // zasklený horní díl s křížem
    b.box(on(wall, x, 1.66, 0.045), 0.57, 1.2, 0.012, { color: '#1c2222', rough: 0.06 });
    b.board(on(wall, x, 1.66, 0.056), 0.57, 0.035, 0.03, wood); b.board(on(wall, x, 1.66, 0.056, 0, 0, Math.PI / 2), 1.2, 0.035, 0.03, wood);
  }
  const lever = (x: number, s: number) => b.tube([V(x, 1.05, 0.08), V(x, 1.05, 0.13), V(x + s * 0.05, 1.055, 0.14), V(x + s * 0.13, 1.045, 0.14)].map((q) => q.applyMatrix4(wall)), 0.011, BRASS, 8, 14);
  b.box(on(wall, 0.09, 1.02, 0.084), 0.045, 0.22, 0.008, BRASS); lever(0.09, 1);
  b.box(on(wall, 0, 0.004, 0.45), 1.5, 0.008, 0.7, { color: '#3b2f28', wood: -1, rough: 1 });
}

type Paint = (g: THREE.BufferGeometry, x: number, y: number, z: number, color: string, shade?: (p: THREE.Vector3) => number) => void;
interface Canvas { b: UltraBuilder; w: number; h: number; put: Paint; land(y0: number, amp: number, z: number, color: string, f: number): void; sky(low: string, high: string): void; shape(points: [number, number][], z: number, color: string): void; disc(x: number, y: number, r: number, z: number, color: string): void }

/** město nad řekou s kopci */
function townView({ b, w, h, put, land, shape }: Canvas): void {
  put(new THREE.PlaneGeometry(w, h, 1, 6), 0, 0, 0.006, '#c9bd98', (p) => 0.75 + 0.5 * (p.y / h + 0.5) * (0.9 + 0.2 * b.rnd()));
  const f = 4 + b.rnd() * 4;
  land(h * 0.02, h * 0.1, 0.0065, '#8d9479', f);
  for (let i = 0; i < 9; i++) {
    const x = (b.rnd() - 0.5) * w * 0.8, tw = w * (0.02 + b.rnd() * 0.03), th = h * (0.08 + b.rnd() * 0.16), top = -h * 0.06 + th;
    put(new THREE.PlaneGeometry(tw, th), x, top - th / 2, 0.0068, '#6d5a43');
    shape([[x - tw * 0.6, top], [x + tw * 0.6, top], [x, top + tw * (1 + b.rnd() * 1.6)]], 0.0069, '#7a4230');
  }
  land(-h * 0.08, h * 0.03, 0.0071, '#5f6847', f * 1.7);
  put(new THREE.PlaneGeometry(w, h * 0.16), 0, -h * 0.28, 0.0073, '#8f9d98');
  land(-h * 0.36, h * 0.05, 0.0075, '#3f452c', f * 0.8);
}
/** kamenný most s oblouky v podvečer */
function bridgeView({ b, w, h, land, sky, shape, put, disc }: Canvas): void {
  sky('#e3a268', '#5d7391'); disc(w * (b.rnd() - 0.5) * 0.5, h * 0.12, h * 0.07, 0.0062, '#f6dba0');
  land(h * 0.02, h * 0.07, 0.0065, '#6b6a78', 5 + b.rnd() * 3);
  put(new THREE.PlaneGeometry(w, h * 0.4), 0, -h * 0.3, 0.0067, '#7c7f88');
  for (let i = 0; i < 14; i++) put(new THREE.PlaneGeometry(w * (0.06 + b.rnd() * 0.14), h * 0.008), (b.rnd() - 0.5) * w * 0.8, -h * (0.18 + b.rnd() * 0.28), 0.0069, i % 2 ? '#d99e6a' : '#5b6578');
  const n = 5, s = w / n, top = h * 0.03, foot = -h * 0.2;
  for (let i = 0; i < n; i++) {
    const c = -w / 2 + (i + 0.5) * s, pts: [number, number][] = [[c - s / 2, foot], [c - s * 0.36, foot]];
    for (let k = 1; k < 12; k++) { const a = Math.PI * (1 - k / 12); pts.push([c + Math.cos(a) * s * 0.36, foot + Math.sin(a) * h * 0.16]); }
    shape([...pts, [c + s * 0.36, foot], [c + s / 2, foot], [c + s / 2, top], [c - s / 2, top]], 0.0072, '#5a4a3f');
    put(new THREE.PlaneGeometry(s * 0.05, h * 0.07), c - s / 2 + s * 0.5, top + h * 0.035, 0.0073, '#3f352e'); disc(c, top + h * 0.075, h * 0.013, 0.0073, '#3f352e');
  }
}
/** kytice ve váze */
function flowerPiece({ b, w, h, put, sky, shape, disc }: Canvas): void {
  sky('#4a3a2c', '#6d5b45'); put(new THREE.PlaneGeometry(w, h * 0.24), 0, -h * 0.38, 0.0062, '#8a5f3a');
  const s = Math.min(w, h), y = -h * 0.36;
  shape([[-s * 0.06, y], [s * 0.06, y], [s * 0.12, y + s * 0.14], [s * 0.05, y + s * 0.27], [s * 0.07, y + s * 0.31], [-s * 0.07, y + s * 0.31], [-s * 0.05, y + s * 0.27], [-s * 0.12, y + s * 0.14]], 0.0068, '#5f86a0');
  for (let i = 0; i < 15; i++) {
    const a = (i / 14 - 0.5) * 2.7 + (b.rnd() - 0.5) * 0.3, r = s * (0.13 + b.rnd() * 0.24), x = Math.sin(a) * r, q = y + s * 0.42 + Math.cos(a) * r, z = 0.007 + i * 0.00012;
    shape([[-s * 0.004, y + s * 0.3], [s * 0.004, y + s * 0.3], [x, q]], 0.0067, '#4c6238');
    disc(x + s * 0.05, q - s * 0.05, s * 0.03, 0.0069, '#5b7444');
    const c = ['#c8453b', '#e9d9c4', '#d98aa0', '#e0a53a', '#7d5fa0'][i % 5];
    for (let k = 0; k < 6; k++) disc(x + Math.sin(k * 1.047) * s * 0.03, q + Math.cos(k * 1.047) * s * 0.03, s * 0.025, z, c);
    disc(x, q, s * 0.016, z + 0.00006, '#f0cf6a');
  }
}
/** horské jezero */
function mountainView({ b, w, h, put, sky, shape, land }: Canvas): void {
  sky('#e6ddd0', '#7fa0bb');
  for (let i = 0; i < 5; i++) {
    const x = (i / 4 - 0.5) * w * 0.8, r = w * (0.17 + b.rnd() * 0.05), top = h * (0.16 + b.rnd() * 0.2), y = -h * 0.12, z = 0.0064 + i * 0.0001, k = 0.3;
    shape([[Math.max(-w / 2, x - r), y], [Math.min(w / 2, x + r), y], [x + r * 0.1, top]], z, i % 2 ? '#6c7f92' : '#7d8ea0');
    shape([[x + r * 0.1 - r * 1.1 * k, top - (top - y) * k], [x - r * 0.05, top - (top - y) * k * 1.25], [x + r * 0.12, top - (top - y) * k * 0.85], [x + r * 0.1 + r * 0.9 * k, top - (top - y) * k], [x + r * 0.1, top]], z + 0.00005, '#eef0ee');
  }
  put(new THREE.PlaneGeometry(w, h * 0.38), 0, -h * 0.31, 0.0071, '#5f8497');
  land(-h * 0.13, h * 0.02, 0.0072, '#3f5a49', 9);
  for (let i = 0; i < 9; i++) put(new THREE.PlaneGeometry(w * (0.1 + b.rnd() * 0.12), h * 0.007), (b.rnd() - 0.5) * w * 0.75, -h * (0.2 + b.rnd() * 0.26), 0.0074, '#a9c0c8');
  for (const x of [-0.4, -0.33, 0.37]) for (let k = 0; k < 3; k++) shape([[w * x - h * 0.06 * (1 - k * 0.22), -h * 0.36 + k * h * 0.09], [w * x + h * 0.06 * (1 - k * 0.22), -h * 0.36 + k * h * 0.09], [w * x, -h * 0.2 + k * h * 0.09]], 0.0076, '#24382c');
}
/** březový háj na podzim */
function birchWood({ b, w, h, put, sky, disc, land }: Canvas): void {
  sky('#d9b66a', '#a9b7a5');
  for (let i = 0; i < 60; i++) disc((b.rnd() - 0.5) * w * 0.88, h * (0.02 + b.rnd() * 0.4), h * (0.03 + b.rnd() * 0.035), 0.0063 + i * 0.000006, ['#c98a2c', '#dfae3e', '#a8652a', '#8d9148'][i % 4]);
  land(-h * 0.24, h * 0.04, 0.0068, '#7d6a34', 6);
  const n = Math.max(4, Math.round(w / h * 6));
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * w * 0.9 + (b.rnd() - 0.5) * w * 0.04, t = h * (0.018 + b.rnd() * 0.014), z = 0.007 + i * 0.00004;
    put(new THREE.PlaneGeometry(t, h * 0.82), x, h * 0.09, z, '#e4ded0');
    for (let k = 0; k < 8; k++) put(new THREE.PlaneGeometry(t * (0.4 + b.rnd() * 0.5), h * 0.01), x + (b.rnd() - 0.5) * t * 0.4, -h * 0.28 + k * h * 0.095 + b.rnd() * h * 0.04, z + 0.00002, '#3d3833');
  }
}
/** zátiší s mísou ovoce */
function fruitPiece({ b, w, h, put, sky, shape, disc }: Canvas): void {
  sky('#3c4a45', '#25302d'); put(new THREE.PlaneGeometry(w, h * 0.34), 0, -h * 0.33, 0.0062, '#b9ab8c');
  const s = Math.min(w, h), y = -h * 0.26;
  for (const [x, q, r, c] of [[-0.13, 0.13, 0.085, '#b23a2c'], [0.02, 0.15, 0.09, '#d08a2a'], [0.16, 0.12, 0.08, '#8f9a3a'], [-0.05, 0.25, 0.08, '#c4502e'], [0.09, 0.25, 0.075, '#d9b13c']] as const) { disc(s * x, y + s * q, s * r, 0.0066 + q * 0.0004, c); disc(s * (x - r * 0.3), y + s * (q + r * 0.3), s * r * 0.22, 0.0068, '#f0dcae'); }
  shape([[-s * 0.3, y + s * 0.13], [-s * 0.16, y - s * 0.02], [s * 0.16, y - s * 0.02], [s * 0.3, y + s * 0.13]], 0.007, '#486a86');
  shape([[-s * 0.31, y + s * 0.125], [s * 0.31, y + s * 0.125], [s * 0.31, y + s * 0.15], [-s * 0.31, y + s * 0.15]], 0.0071, '#d8d2c0');
  for (let i = 0; i < 11; i++) disc(s * (0.4 + (i % 4) * 0.045 - Math.floor(i / 4) * 0.012) * Math.min(1, w / s * 0.8), y - s * 0.02 + Math.floor(i / 4) * s * 0.045, s * 0.027, 0.0072 + b.rnd() * 0.0001, i % 2 ? '#5b3560' : '#6f4676');
}
/** vlastní motivy bez předlohy */
const PICTURES = [townView, flowerPiece, bridgeView, mountainView, fruitPiece, birchWood];
export const PICTURE_KINDS = PICTURES.length;
const hung = new WeakMap<UltraBuilder, number>();

/** vlastní obrázek v rámu; v jedné místnosti se motivy střídají, první vybere semínko (`motif` určí přímo). Vrací číslo motivu. */
export function picture(b: UltraBuilder, m: THREE.Matrix4, w: number, h: number, frame: Surface, motif?: number): number {
  const kind = motif ?? hung.get(b) ?? Math.floor(b.rnd() * PICTURES.length);
  if (motif === undefined) hung.set(b, (kind + 1) % PICTURES.length);
  const put: Paint = (g, x, y, z, color, shade) => b.add(g, m.clone().multiply(at(x, y, 0.004 + (z - 0.006) * 6)), { color, wood: -0.2, rough: 0.6 }, shade); // vrstvy po 0,6 mm, ať z dálky neproblikávají
  for (const k of [-1, 1]) {
    b.board(m.clone().multiply(at(k * (w / 2 + 0.02), 0, 0.018, 0, 0, Math.PI / 2)), h + 0.1, 0.05, 0.035, frame);
    b.board(m.clone().multiply(at(0, k * (h / 2 + 0.02), 0.018)), w + 0.1, 0.05, 0.035, frame);
  }
  const shape: Canvas['shape'] = (points, z, color) => put(new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))), 0, 0, z, color);
  PICTURES[kind]({
    b, w, h, put, shape,
    disc: (x, y, r, z, color) => put(new THREE.CircleGeometry(r, 14), x, y, z, color),
    land: (y0, amp, z, color, f) => shape([[-w / 2, -h / 2], ...Array.from({ length: 21 }, (_, i) => { const x = -w / 2 + i / 20 * w; return [x, y0 + amp * (Math.sin(x / w * f + f) * 0.6 + Math.sin(x / w * f * 2.3) * 0.4)] as [number, number]; }), [w / 2, -h / 2]], z, color),
    sky: (low, high) => { const a = new THREE.Color(low), c = new THREE.Color(high), n = 6; for (let i = 0; i < n; i++) put(new THREE.PlaneGeometry(w, h / n + 0.0005), 0, -h / 2 + (i + 0.5) * h / n, 0.006, `#${a.clone().lerp(c, i / (n - 1)).getHexString()}`); },
  });
  return kind;
}

/** police nad okny s korbely a talíři */
function steinShelf(b: UltraBuilder, wall: THREE.Matrix4, len: number, p: Palette): void {
  const y = 2.99;
  b.board(on(wall, 0, y, 0.1, Math.PI / 2), len, 0.2, 0.03, { color: p.trim, rough: 0.45 });
  b.board(on(wall, 0, y + 0.05, 0.195), len, 0.025, 0.012, { color: p.trim, rough: 0.45 });
  const clay = ['#8c8f92', '#6f5a45', '#a5a49a', '#59646e', '#c5b394'];
  for (let x = -len / 2 + 0.3; x < len / 2 - 0.2; x += 0.26 + b.rnd() * 0.22) {
    const s: Surface = { color: clay[Math.floor(b.rnd() * clay.length)], rough: 0.3 }, r = 0.05 + b.rnd() * 0.015, h = 0.13 + b.rnd() * 0.07, m = on(wall, x, y + 0.015, 0.1, 0, b.rnd() * 6);
    if (b.rnd() < 0.24) { b.lathe(on(wall, x, y + 0.13, 0.045, Math.PI / 2 - 0.2), [[0, 0], [0.07, 0.004], [0.115, 0.02], [0.11, 0.024], [0.068, 0.01], [0, 0.007]], { color: '#e5e2d8', rough: 0.2 }, 22); continue; }
    b.lathe(m, [[0, 0], [r * 1.1, 0], [r * 1.12, 0.012], [r, 0.03], [r * 0.95, h * 0.8], [r, h], [r * 0.88, h], [r * 0.85, h * 0.2], [0, h * 0.18]], s, 18);
    b.add(new THREE.TorusGeometry(h * 0.27, 0.009, 6, 12, Math.PI), m.clone().multiply(at(r * 0.93, h * 0.5, 0, 0, 0, -Math.PI / 2)), s);
  }
}

function coatRack(b: UltraBuilder, wall: THREE.Matrix4, x: number, p: Palette): void {
  b.board(on(wall, x, 1.72, 0.03), 1.5, 0.13, 0.03, { color: p.trim, rough: 0.4 });
  const cloth = ['#30383f', '#5a4632', '#3f4a35', '#23232a', '#6d3a30'];
  for (let i = 0; i < 6; i++) {
    const hx = x - 0.62 + i * 0.25;
    b.tube([V(hx, 1.7, 0.045), V(hx, 1.68, 0.1), V(hx, 1.72, 0.125), V(hx, 1.76, 0.12)].map((q) => q.applyMatrix4(wall)), 0.007, BRASS, 6, 10);
    b.ball(...V(hx, 1.765, 0.12).applyMatrix4(wall).toArray(), 0.013, BRASS, 8);
    if (b.rnd() > 0.62) continue;
    const g = new THREE.CylinderGeometry(0.05, 0.17, 0.92, 26, 8, true), q = g.getAttribute('position'), f = b.rnd() * 6;
    for (let k = 0; k < q.count; k++) {
      const a = Math.atan2(q.getX(k), q.getZ(k)), t = 0.5 - q.getY(k) / 0.92, r = 1 + (0.05 + 0.2 * t) * Math.sin(a * 6 + f + t);
      q.setX(k, q.getX(k) * r); q.setZ(k, q.getZ(k) * r * 0.42);
    }
    g.computeVertexNormals();
    b.add(g, on(wall, hx, 1.25, 0.125), { color: cloth[Math.floor(b.rnd() * cloth.length)], wood: -0.7, rough: 0.96 });
  }
}

export function roomShell(b: UltraBuilder, style: RoomStyle, W: number, D: number, H: number): void {
  const p = PALETTES[style], wall: Surface = { color: p.wall, wood: -1, rough: 0.93 };
  // omítka: členěná síť, aby šla ztmavit u stropu a v rozích
  for (let side = 0; side < 4; side++) {
    const len = side % 2 ? D : W;
    b.add(new THREE.PlaneGeometry(len, H, 12, 8), wallFrame(side, W, D).multiply(at(0, H / 2, 0)), wall, (q) => {
      const corner = Math.min(1, (len / 2 - Math.abs(q.x)) / 0.9), up = Math.min(1, (H / 2 - q.y) / 1.2);
      return (0.78 + 0.22 * corner) * (0.72 + 0.28 * up);
    });
    const m = wallFrame(side, W, D);
    if (plainRoom(style)) {
      const guard: Surface = { color: p.trim, rough: 0.5, wood: p.paint ?? 1 };
      for (const [a, c] of side === 2 ? [[-W / 2, -0.96], [0.96, W / 2]] : [[-len / 2, len / 2]]) { b.board(on(m, (a + c) / 2, 0.06, 0.012), c - a, 0.12, 0.02, guard); b.board(on(m, (a + c) / 2, 0.95, 0.014), c - a, 0.14, 0.024, { color: p.wood, rough: 0.45 }); }
    } else if (side === 2) { wainscot(b, m, -W / 2, -0.96, 1.0, p); wainscot(b, m, 0.96, W / 2, 1.0, p); } else wainscot(b, m, -len / 2, len / 2, 1.0, p);
    b.board(on(m, 0, H - 0.07, 0.04), len, 0.14, 0.08, style === 'pub' ? { color: p.trim, rough: 0.5 } : { color: p.ceiling, wood: 0, rough: 0.8 }, 0);
  }
  b.add(new THREE.PlaneGeometry(W, D, 8, 8), at(0, H, 0, Math.PI / 2), { color: p.ceiling, wood: -0.8, rough: 0.95 });
  if (style === 'pub') {
    for (let z = -D / 2 + 0.6; z < D / 2; z += 1.2) b.board(at(0, H - 0.1, z), W, 0.2, 0.17, { color: p.trim, rough: 0.7 }, 0.2);
    for (const x of [-W * 0.25, W * 0.25]) b.board(at(x, H - 0.27, 0, 0, Math.PI / 2), D, 0.16, 0.2, { color: p.trim, rough: 0.7 }, 0.2);
  } else if (plainRoom(style)) ceilingGrid(b, W, D, H);
  else {
    // štuková pole a rozety
    for (const x of [-W * 0.25, W * 0.25]) for (let z = -D / 2 + 2.2; z < D / 2 - 1; z += 3.6) {
      for (const k of [-1, 1]) { b.box(at(x + k * W * 0.2, H - 0.02, z), 0.07, 0.045, 3, { color: p.ceiling, rough: 0.85 }); b.box(at(x, H - 0.02, z + k * 1.5), W * 0.4 + 0.07, 0.045, 0.07, { color: p.ceiling, rough: 0.85 }); }
      b.lathe(at(x, H, z, Math.PI), [[0, 0.05], [0.09, 0.045], [0.12, 0.02], [0.2, 0.035], [0.27, 0.012], [0.3, 0]], { color: p.ceiling, rough: 0.85 }, 28);
    }
  }
  if (style === 'cafe') floorTiles(b, W, D, p.floor); else if (style === 'bank' || plainRoom(style)) floorSlabs(b, W, D, p.floor, style === 'bank'); else floorBoards(b, W, D, p.floor);
  windows(b, W, D, p, { cafe: '#8a6a34', restaurant: '#6d1f25', hotel: '#3f5144' }[style as string] ?? null);
  door(b, D, p);
  const frame: Surface = style === 'pub' ? { color: p.trim, rough: 0.4 } : { color: '#a98242', wood: 0, metal: 0.7, rough: 0.4 };
  if (plainRoom(style)) return;
  for (const side of [1, 3]) {
    const m = wallFrame(side, W, D);
    for (const z of windowRows(D)) if (z + 2 < D / 2 - 0.8) picture(b, on(m, side === 1 ? z + 2 : -z - 2, 1.95, 0.004), 0.62 + b.rnd() * 0.24, 0.5 + b.rnd() * 0.16, frame);
    if (style === 'pub') steinShelf(b, m, D - 0.6, p);
  }
  const south = wallFrame(2, W, D);
  if (style === 'hotel' || style === 'bank') return;
  coatRack(b, south, W * 0.29, p);
  picture(b, on(south, -W * 0.29, 1.85, 0.004), 1.2, 0.72, frame);
}
