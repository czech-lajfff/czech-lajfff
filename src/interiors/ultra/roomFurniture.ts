// Vybavení hospody, restaurace a kavárny v Ultra: pult, výčep, zadní bar, stoly, lavice, židle a nádobí. Půdorysy,
// výšky desek a sedáků jsou stejné jako v běžné místnosti, platí proto její kolize i místa hostů.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import { BRASS, IRON, LINEN, type Palette, PALETTES, type RoomStyle, STEEL, V } from './roomShell';
import { SHOP_STYLES, shopFurniture, type ShopStyle } from './roomShops';

/** pevné díly a sklo se kreslí zvlášť */
export interface Parts { solid: UltraBuilder; glass: UltraBuilder; /** nápoje na stolech hostů, pro kontrolu */ drinks?: Drink[] }
export interface Drink { x: number; z: number; alcohol: boolean }
/** kdo v místnosti sedí nebo stojí; dětem se nenalévá */
export interface Guest { x: number; z: number; child: boolean }
const PORCELAIN: Surface = { color: '#efece4', rough: 0.16 }, CLEAR: Surface = { color: '#2c3433' };

function wineGlass({ glass }: Parts, x: number, y: number, z: number, wine?: string, solid?: UltraBuilder): void {
  glass.lathe(at(x, y, z), [[0, 0.002], [0.034, 0.002], [0.03, 0.006], [0.005, 0.012], [0.004, 0.085], [0.016, 0.095], [0.036, 0.12], [0.04, 0.15], [0.032, 0.195]], CLEAR, 18);
  if (wine && solid) solid.lathe(at(x, y, z), [[0, 0.097], [0.014, 0.097], [0.034, 0.121], [0.0375, 0.14], [0, 0.14]], { color: wine, rough: 0.06 }, 16);
}
/** půllitr: tělo z piva s pěnou, kolem sklo s fazetami a uchem; `full` 0–1 */
function beer({ solid, glass }: Parts, x: number, y: number, z: number, full: number, yaw: number): void {
  const h = 0.155, top = 0.014 + (h - 0.03) * full;
  if (full > 0) {
    solid.lathe(at(x, y, z), [[0, 0.014], [0.034, 0.014], [0.036, top], [0, top]], { color: '#e0951c', rough: 0.05, glow: 0.3 }, 16);
    solid.lathe(at(x, y + top, z), [[0.0362, 0], [0.0368, 0.012], [0.034, 0.02], [0.018, 0.024], [0, 0.024]], { color: '#f4ecd6', wood: -0.5, rough: 0.8 }, 16);
  }
  glass.lathe(at(x, y, z, 0, yaw), [[0, 0.001], [0.041, 0.001], [0.043, 0.012], [0.041, 0.05], [0.042, h], [0.038, h], [0.037, 0.016], [0, 0.013]], CLEAR, 12);
  glass.add(new THREE.TorusGeometry(0.036, 0.0075, 7, 14, Math.PI), at(x + Math.cos(yaw) * 0.04, y + 0.083, z - Math.sin(yaw) * 0.04, 0, yaw, 0).multiply(at(0, 0, 0, 0, 0, -Math.PI / 2)), CLEAR);
}
/** malinová nebo okurková limonáda s ledem a brčkem */
function lemonade({ solid, glass }: Parts, x: number, y: number, z: number, k: number): void {
  solid.lathe(at(x, y, z), [[0, 0.008], [0.026, 0.008], [0.032, 0.105], [0, 0.105]], { color: k % 2 ? '#c8344c' : '#9fc068', rough: 0.05, glow: 0.12 }, 16);
  for (let i = 0; i < 3; i++) solid.box(at(x + Math.sin(i * 2.1) * 0.014, y + 0.104, z + Math.cos(i * 2.1) * 0.014, 0.4 * i, i, 0.3), 0.018, 0.018, 0.018, { color: '#e6eeee', rough: 0.05 });
  solid.tube([V(x - 0.012, y + 0.01, z), V(x + 0.028, y + 0.185, z + 0.008)], 0.0032, { color: '#e9e4da', rough: 0.4 }, 7, 2);
  glass.lathe(at(x, y, z), [[0, 0.001], [0.029, 0.001], [0.037, 0.14], [0.034, 0.14], [0.027, 0.007], [0, 0.007]], CLEAR, 18);
}
function bottle(b: UltraBuilder, x: number, y: number, z: number, color: string, k: number): void {
  const r = 0.036 + 0.006 * (k % 2), h = 0.27 + 0.02 * (k % 3), s: Surface = { color, rough: 0.07 };
  b.lathe(at(x, y, z), k % 3 === 0
    ? [[0, 0], [r, 0], [r, h * 0.62], [r * 0.8, h * 0.72], [0.015, h * 0.8], [0.013, h * 0.96], [0.016, h * 0.965], [0.016, h], [0, h]]
    : [[0, 0], [r, 0], [r * 1.03, h * 0.5], [r * 0.9, h * 0.66], [0.016, h * 0.86], [0.013, h * 0.97], [0, h]], s, 16);
  b.lathe(at(x, y + h * 0.16, z), [[r * 1.04, 0], [r * 1.05, h * 0.28]], { color: ['#e4d9bd', '#d9c8a0', '#c9d0c4', '#8c2f2a'][k % 4], rough: 0.7 }, 16);
  b.lathe(at(x, y + h * 0.9, z), [[0.0165, 0], [0.0165, h * 0.115], [0, h * 0.118]], { color: ['#b08a3c', '#2b2b2b', '#7c2424'][k % 3], metal: 0.6, rough: 0.35 }, 10);
}
const plate = (b: UltraBuilder, x: number, y: number, z: number, r: number) => b.lathe(at(x, y, z), [[0, 0.004], [r * 0.6, 0.004], [r * 0.68, 0.008], [r, 0.019], [r * 0.995, 0.022], [r * 0.66, 0.012], [0, 0.009]], PORCELAIN, 28);
function cutlery(b: UltraBuilder, x: number, y: number, z: number, s: number): void {
  // nůž vpravo, vidlička vlevo od hosta, který sedí na straně `s`
  for (const k of [-1, 1]) {
    b.box(at(x + k * 0.16, y + 0.003, z + s * 0.03), 0.009, 0.003, 0.1, STEEL);
    if (k * s > 0) b.box(at(x + k * 0.16, y + 0.003, z - s * 0.06), 0.015, 0.002, 0.09, STEEL);
    else { b.box(at(x + k * 0.16, y + 0.003, z - s * 0.035), 0.02, 0.003, 0.03, STEEL); for (const t of [-0.007, 0, 0.007]) b.box(at(x + k * 0.16 + t, y + 0.003, z - s * 0.07), 0.003, 0.003, 0.05, STEEL); }
  }
}
function condiments({ solid: b, glass }: Parts, x: number, y: number, z: number): void {
  for (const [dx, c] of [[-0.03, '#f3f0ea'], [0.03, '#4a4038']] as const) {
    b.lathe(at(x + dx, y, z), [[0, 0], [0.017, 0], [0.018, 0.035], [0, 0.035]], { color: c, rough: 0.6 }, 12);
    glass.lathe(at(x + dx, y, z), [[0.019, 0], [0.02, 0.05]], CLEAR, 12);
    b.lathe(at(x + dx, y + 0.05, z), [[0.021, 0], [0.021, 0.014], [0.012, 0.022], [0, 0.023]], STEEL, 12);
  }
  b.lathe(at(x, y, z - 0.075), [[0, 0], [0.034, 0], [0.036, 0.075], [0.033, 0.075], [0.031, 0.01], [0, 0.01]], { color: '#6d5236', rough: 0.45 }, 18);
  for (let i = 0; i < 5; i++) b.box(at(x + (i - 2) * 0.01, y + 0.075, z - 0.075, 0.1 * (i - 2), 0.3), 0.05, 0.1, 0.003, LINEN);
}

function pubTable(p: Parts, x: number, z: number, pal: Palette): void {
  const b = p.solid, wood: Surface = { color: '#7f5a39', rough: 0.36 }, leg: Surface = { color: pal.wood, rough: 0.42 };
  for (let i = 0; i < 5; i++) b.board(at(x, 0.7525, z - 0.4 + i * 0.2, Math.PI / 2), 2.2, 0.197, 0.045, wood, 0.18);
  for (const k of [-1, 1]) b.board(at(x + k * 1.07, 0.728, z, 0, Math.PI / 2), 0.92, 0.05, 0.05, wood);
  for (const k of [-1, 1]) {
    b.board(at(x, 0.675, z + k * 0.36), 1.78, 0.11, 0.03, leg);
    for (const s of [-1, 1]) {
      b.box(at(x + k * 0.86, 0.66, z + s * 0.35), 0.085, 0.14, 0.085, leg);
      b.lathe(at(x + k * 0.86, 0, z + s * 0.35), [[0, 0], [0.032, 0], [0.036, 0.03], [0.026, 0.07], [0.042, 0.12], [0.046, 0.2], [0.03, 0.3], [0.036, 0.34], [0.028, 0.38], [0.04, 0.5], [0.032, 0.56], [0.044, 0.59], [0, 0.6]], leg, 16);
    }
    b.board(at(x + k * 0.86, 0.16, z, 0, Math.PI / 2), 0.66, 0.06, 0.04, leg);
  }
  b.board(at(x, 0.16, z), 1.7, 0.07, 0.035, leg);
}
function pubBench(b: UltraBuilder, x: number, z: number, back: number, pal: Palette, leather: string | null): void {
  const wood: Surface = { color: '#6c4a30', rough: 0.4 }, side: Surface = { color: pal.wood, rough: 0.42 };
  for (const k of [-1, 1]) b.board(at(x, 0.442, z + k * 0.1, Math.PI / 2), 2, 0.198, 0.036, wood);
  b.board(at(x, 0.39, z - back * 0.17), 1.86, 0.08, 0.025, side);
  for (const k of [-1, 1]) {
    // bočnice s vykrojenou patkou a zadní stojkou
    const s = new THREE.Shape();
    s.moveTo(-0.2, 0); s.lineTo(-0.1, 0); s.quadraticCurveTo(0, 0.12, 0.1, 0); s.lineTo(0.2, 0); s.quadraticCurveTo(0.14, 0.2, 0.19, 0.425); s.lineTo(-0.19, 0.425); s.quadraticCurveTo(-0.14, 0.2, -0.2, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1, curveSegments: 8 });
    b.add(g, at(x + k * 0.85 - 0.02, 0, z, 0, Math.PI / 2), side);
    b.board(at(x + k * 0.93, 0.7, z + back * 0.215, 0, 0, Math.PI / 2), 0.62, 0.075, 0.05, side);
  }
  const bz = z + back * 0.215;
  b.board(at(x, 0.985, bz), 1.98, 0.09, 0.05, wood); b.board(at(x, 1.036, bz, Math.PI / 2), 2.0, 0.07, 0.018, wood);
  b.board(at(x, 0.55, bz), 1.8, 0.07, 0.035, wood);
  if (!leather) for (let i = 0; i < 9; i++) b.board(at(x - 0.76 + i * 0.19, 0.765, bz, 0, 0, Math.PI / 2), 0.37, 0.12, 0.018, wood, 0.22);
  else {
    // polstrování s knoflíky; sedák je zapuštěný, sedí se ve stejné výšce
    const pad = (w: number, h: number, m: THREE.Matrix4, nx: number, ny: number) => {
      const g = new THREE.PlaneGeometry(w, h, nx * 8, ny * 8), q = g.getAttribute('position');
      for (let i = 0; i < q.count; i++) {
        const u = (q.getX(i) / w + 0.5) * nx, v = (q.getY(i) / h + 0.5) * ny, e = Math.min(1, Math.min(q.getX(i) + w / 2, w / 2 - q.getX(i), q.getY(i) + h / 2, h / 2 - q.getY(i)) / 0.04);
        q.setZ(i, 0.03 * Math.sqrt(Math.max(0, e)) * (0.55 + 0.45 * Math.pow(Math.abs(Math.sin(u * Math.PI) * Math.sin(v * Math.PI)), 0.5)));
      }
      g.computeVertexNormals();
      b.add(g, m, { color: leather, wood: -0.25, rough: 0.42 });
    };
    pad(1.94, 0.38, at(x, 0.448, z, -Math.PI / 2), 6, 1);
    pad(1.76, 0.38, at(x, 0.765, bz - back * 0.02, 0, back > 0 ? Math.PI : 0), 6, 2);
    b.board(at(x, 0.765, bz + back * 0.01), 1.8, 0.4, 0.02, side);
  }
}
/** ubrus: deska a zvlněný spádový okraj */
function tablecloth(b: UltraBuilder, x: number, y: number, z: number, w: number, d: number, drop: number, color: string): void {
  const n = 150, pos: number[] = [], idx: number[] = [], P = 2 * (w + d);
  const edge = (s: number): [number, number, number, number] => {
    s = ((s % P) + P) % P;
    if (s < w) return [-w / 2 + s, d / 2, 0, 1]; s -= w;
    if (s < d) return [w / 2, d / 2 - s, 1, 0]; s -= d;
    if (s < w) return [w / 2 - s, -d / 2, 0, -1]; s -= w;
    return [-w / 2, -d / 2 + s, -1, 0];
  };
  for (let i = 0; i <= n; i++) {
    const [ex, ez, nx, nz] = edge(i / n * P);
    for (let k = 0; k <= 5; k++) { const t = k / 5, o = 0.004 + t * (0.016 + 0.014 * Math.sin(i * 0.9) + 0.008 * Math.sin(i * 2.3)); pos.push(ex + nx * o, -drop * t, ez + nz * o); }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) { const a = i * 6 + k; idx.push(a, a + 1, a + 6, a + 1, a + 7, a + 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const s: Surface = { color, wood: -0.35, rough: 0.94 };
  b.add(g, at(x, y, z), s); b.box(at(x, y - 0.001, z), w + 0.008, 0.004, d + 0.008, s);
}

export function cafeTable(p: Parts, x: number, z: number): void {
  const b = p.solid;
  // mramorová deska v mosazné obruči na litinové noze
  b.lathe(at(x, 0.735, z), [[0, 0], [0.385, 0], [0.396, 0.008], [0.396, 0.03], [0.39, 0.037], [0, 0.037]], { color: '#dcd8d0', wood: -0.6, rough: 0.14 }, 48);
  b.lathe(at(x, 0.738, z), [[0.398, 0], [0.403, 0.004], [0.403, 0.026], [0.398, 0.03]], BRASS, 48);
  b.lathe(at(x, 0, z), [[0.03, 0.05], [0.045, 0.1], [0.03, 0.16], [0.024, 0.3], [0.036, 0.36], [0.024, 0.42], [0.022, 0.62], [0.04, 0.68], [0.12, 0.72], [0.14, 0.735], [0, 0.735]], IRON, 20);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    b.tube([V(x + c * 0.02, 0.15, z + s * 0.02), V(x + c * 0.1, 0.13, z + s * 0.1), V(x + c * 0.2, 0.04, z + s * 0.2), V(x + c * 0.27, 0.015, z + s * 0.27)], 0.014, IRON, 8, 14);
    b.ball(x + c * 0.275, 0.014, z + s * 0.275, 0.02, IRON, 10, 0.7);
  }
}
/** ohýbaná kavárenská židle; sedící hledí ve směru `h` */
export function cafeChair(b: UltraBuilder, x: number, z: number, h: number): void {
  const m = at(x, 0, z, 0, h), wood: Surface = { color: '#4a2412', rough: 0.24 }, P = (a: number, y: number, c: number) => V(a, y, c).applyMatrix4(m);
  b.lathe(m.clone().multiply(at(0, 0.425, 0)), [[0, 0.006], [0.17, 0.006], [0.18, 0], [0.205, 0], [0.213, 0.012], [0.21, 0.03], [0.195, 0.035], [0.17, 0.026], [0, 0.024]], wood, 32);
  b.lathe(m.clone().multiply(at(0, 0.45, 0)), [[0, 0], [0.172, 0], [0.174, 0.003]], { color: '#c79f62', wood: -1, rough: 0.6 }, 28);
  for (const k of [-1, 1]) {
    b.tube([P(k * 0.15, 0.43, 0.13), P(k * 0.165, 0.2, 0.155), P(k * 0.185, 0, 0.18)], 0.0135, wood, 8, 10);
    b.tube([P(k * 0.17, 0, -0.23), P(k * 0.165, 0.25, -0.19), P(k * 0.17, 0.46, -0.165), P(k * 0.175, 0.68, -0.195), P(k * 0.13, 0.86, -0.235), P(0, 0.93, -0.25)], 0.0135, wood, 8, 30);
    b.tube([P(k * 0.1, 0.45, -0.17), P(k * 0.1, 0.64, -0.195), P(k * 0.07, 0.78, -0.22), P(0, 0.83, -0.23)], 0.01, wood, 8, 22);
  }
  const ring: THREE.Vector3[] = []; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; ring.push(P(Math.sin(a) * 0.165, 0.2, Math.cos(a) * 0.165)); }
  b.tube(ring, 0.009, wood, 6, 36, true);
}
export function coffeeCup(p: Parts, x: number, y: number, z: number, yaw: number): void {
  const b = p.solid; plate(b, x, y, z, 0.072);
  b.lathe(at(x, y + 0.01, z), [[0, 0], [0.02, 0], [0.024, 0.008], [0.038, 0.035], [0.041, 0.055], [0.037, 0.055], [0.034, 0.045], [0, 0.044]], PORCELAIN, 22);
  b.lathe(at(x, y + 0.054, z), [[0, 0.002], [0.034, 0.002], [0.036, 0]], { color: '#8a5a33', rough: 0.35 }, 20);
  b.add(new THREE.TorusGeometry(0.015, 0.0035, 6, 12, Math.PI * 1.2), at(x + Math.cos(yaw) * 0.037, y + 0.042, z - Math.sin(yaw) * 0.037, 0, yaw, -Math.PI / 2 - 0.3), PORCELAIN);
}
export function cake(b: UltraBuilder, x: number, y: number, z: number, k: number): void {
  const tone = ['#6a3a1c', '#e8d6a8', '#8c2f33', '#d9b27a'][k % 4], cream = '#f3e8d0';
  plate(b, x, y, z, 0.085);
  if (k % 3 === 2) { b.add(new THREE.TorusGeometry(0.036, 0.021, 10, 22), at(x, y + 0.032, z, Math.PI / 2), { color: '#c98f48', wood: -0.6, rough: 0.6 }); b.lathe(at(x, y + 0.038, z), [[0.018, 0], [0.036, 0.022], [0.054, 0]], { color: cream, rough: 0.5 }, 22); return; }
  const s = new THREE.Shape(); s.moveTo(0, 0); s.absarc(0, 0, 0.11, -0.28, 0.28, false); s.closePath();
  for (let i = 0; i < 5; i++) b.add(new THREE.ExtrudeGeometry(s, { depth: i % 2 ? 0.006 : 0.011, bevelEnabled: false, curveSegments: 6 }), at(x - 0.055, y + 0.012 + i * 0.0095, z, -Math.PI / 2), { color: i % 2 ? cream : tone, wood: -0.7, rough: 0.8 });
}

export function counter(p: Parts, style: RoomStyle, W: number, z: number, pal: Palette): void {
  const b = p.solid, w = W / 2, wood: Surface = { color: pal.wood, rough: 0.36 }, trim: Surface = { color: pal.trim, rough: 0.34 };
  b.box(at(0, 0.52, z), w - 0.02, 1.0, 0.72, { color: pal.trim, rough: 0.6 });
  // deska: masiv, v kavárně kámen
  if (style === 'cafe') { b.box(at(0, 1.095, z), w + 0.12, 0.05, 0.92, { color: '#3c4642', wood: -0.6, rough: 0.12 }); b.box(at(0, 1.06, z), w + 0.08, 0.02, 0.88, BRASS); }
  else for (let i = 0; i < 5; i++) b.board(at(0, 1.09, z - 0.368 + i * 0.184, Math.PI / 2), w + 0.12, 0.182, 0.06, { color: '#74502f', rough: 0.26 }, 0.14);
  const front = z + 0.37, n = Math.round(w / 0.62), pw = w / n;
  b.board(at(0, 0.08, front + 0.02), w, 0.16, 0.05, trim); b.board(at(0, 0.99, front + 0.015), w, 0.13, 0.05, wood);
  for (let i = 0; i <= n; i++) b.board(at(-w / 2 + i * pw, 0.54, front + 0.02, 0, 0, Math.PI / 2), 0.8, 0.1, 0.06, wood);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * pw;
    b.board(at(x, 0.54, front, 0, 0, Math.PI / 2), 0.78, pw - 0.1, 0.014, wood, 0.22);
    b.board(at(x, 0.54, front + 0.014, 0, 0, Math.PI / 2), 0.6, pw - 0.26, 0.026, wood, 0.22);
  }
  for (const k of [-1, 1]) for (const [y, h] of [[0.53, 0.98]]) b.board(at(k * (w / 2 - 0.005), y, z, 0, Math.PI / 2), 0.76, h, 0.03, wood, 0.1);
  b.tube([V(-w / 2 + 0.05, 0.17, front + 0.14), V(0, 0.17, front + 0.14), V(w / 2 - 0.05, 0.17, front + 0.14)], 0.019, BRASS, 12, 6);
  for (let x = -w / 2 + 0.25; x < w / 2; x += 1.1) b.tube([V(x, 0.17, front + 0.02), V(x, 0.17, front + 0.14)], 0.012, BRASS, 8, 2);
  const y = 1.12;
  if (style === 'cafe') {
    // kávovar
    const mx = -0.62;
    for (const kx of [-0.36, 0.36]) for (const kz of [-0.15, 0.15]) b.lathe(at(mx + kx, y, z + kz), [[0.02, 0], [0.024, 0.01], [0.015, 0.05]], IRON, 10);
    b.box(at(mx, y + 0.1, z), 0.9, 0.1, 0.42, STEEL); b.box(at(mx, y + 0.27, z - 0.1), 0.86, 0.26, 0.2, { color: '#7c1f1f', metal: 0.2, rough: 0.16 }); b.box(at(mx, y + 0.43, z - 0.02), 0.92, 0.09, 0.4, STEEL);
    for (const k of [-0.22, 0.22]) {
      b.lathe(at(mx + k, y + 0.27, z + 0.09), [[0, 0], [0.034, 0], [0.036, 0.04], [0.044, 0.05], [0.044, 0.12]], STEEL, 18);
      b.tube([V(mx + k, y + 0.285, z + 0.12), V(mx + k, y + 0.28, z + 0.27)], 0.014, IRON, 8, 3);
      b.lathe(at(mx + k, y + 0.151, z + 0.09), [[0, 0], [0.02, 0], [0.036, 0.045], [0.033, 0.045], [0, 0.03]], PORCELAIN, 16);
    }
    for (const k of [-0.41, 0.41]) b.tube([V(mx + k, y + 0.4, z + 0.17), V(mx + k, y + 0.34, z + 0.24), V(mx + k, y + 0.18, z + 0.22)], 0.006, STEEL, 6, 10);
    for (let i = 0; i < 12; i++) b.lathe(at(mx - 0.38 + (i % 6) * 0.15, y + 0.475, z - 0.1 + Math.floor(i / 6) * 0.12), [[0, 0.05], [0.02, 0.05], [0.026, 0.04], [0.04, 0], [0.037, 0]], PORCELAIN, 14);
    // mlýnek a vitrína se zákusky
    b.box(at(mx - 0.68, y + 0.14, z - 0.05), 0.16, 0.28, 0.24, IRON); p.glass.lathe(at(mx - 0.68, y + 0.28, z - 0.05), [[0.05, 0], [0.09, 0.12], [0.09, 0.2]], CLEAR, 18); b.lathe(at(mx - 0.68, y + 0.29, z - 0.05), [[0.046, 0], [0.08, 0.1], [0, 0.115]], { color: '#3a2113', wood: -1, rough: 0.5 }, 16);
    const cx = w / 2 - 0.62, cw = 1.0;
    if (cx - cw / 2 > 0.6) {
      for (const sy of [0.02, 0.2]) { b.box(at(cx, y + sy - 0.01, z), cw, 0.012, 0.46, sy > 0.1 ? CLEAR : STEEL); for (let i = 0; i < 10; i++) cake(b, cx - 0.38 + (i % 5) * 0.19, y + sy, z - 0.1 + Math.floor(i / 5) * 0.2, i + Math.round(sy * 10)); }
      for (const [gx, gz, gw, gd] of [[0, 0.24, cw, 0.006], [-cw / 2, 0, 0.006, 0.48], [cw / 2, 0, 0.006, 0.48]]) p.glass.box(at(cx + gx, y + 0.19, z + gz), gw, 0.38, gd, CLEAR);
      p.glass.box(at(cx, y + 0.38, z), cw, 0.006, 0.48, CLEAR);
      for (const k of [-1, 1]) for (const s of [-1, 1]) b.box(at(cx + k * cw / 2, y + 0.19, z + s * 0.24), 0.014, 0.39, 0.014, BRASS);
      for (const s of [-1, 1]) b.box(at(cx, y + 0.385, z + s * 0.24), cw, 0.014, 0.014, BRASS);
    }
    return;
  }
  // výčepní stojan: mosazné sloupky, příčná roura, kohouty s pákami a odkapávač
  b.box(at(0, y + 0.012, z + 0.03), 1.3, 0.024, 0.34, STEEL);
  for (let i = 0; i < 26; i++) b.box(at(-0.6 + i * 0.048, y + 0.026, z + 0.05), 0.012, 0.004, 0.26, { color: '#54585a', metal: 0.8, rough: 0.4 });
  for (const x of [-0.42, 0.42]) b.lathe(at(x, y + 0.02, z - 0.1), [[0, 0], [0.07, 0], [0.075, 0.015], [0.052, 0.035], [0.038, 0.07], [0.036, 0.3], [0.05, 0.33], [0.05, 0.36], [0.03, 0.38]], BRASS, 24);
  b.tube([V(-0.62, y + 0.43, z - 0.1), V(0, y + 0.43, z - 0.1), V(0.62, y + 0.43, z - 0.1)], 0.046, BRASS, 20, 6);
  for (const x of [-0.62, 0.62]) b.ball(x, y + 0.43, z - 0.1, 0.058, BRASS, 18);
  for (const x of [-0.44, -0.15, 0.15, 0.44]) {
    b.tube([V(x, y + 0.43, z - 0.08), V(x, y + 0.43, z + 0.02), V(x, y + 0.4, z + 0.045), V(x, y + 0.31, z + 0.05)], 0.013, STEEL, 10, 16);
    b.lathe(at(x, y + 0.43, z - 0.005), [[0.02, -0.02], [0.024, 0], [0.02, 0.03], [0.008, 0.04]], BRASS, 14);
    b.lathe(at(x, y + 0.465, z - 0.005, 0.3), [[0.007, 0], [0.007, 0.035], [0.016, 0.05], [0.019, 0.1], [0.013, 0.15], [0, 0.155]], { color: '#1c1a18', rough: 0.2 }, 14);
  }
  beer(p, -0.15, y + 0.028, z + 0.06, 0.8, 1); beer(p, 0.15, y + 0.028, z + 0.06, 0.95, 2);
  // umyté půllitry na utěrce, sklenice s utopenci, pokladna
  b.box(at(-w / 2 + 0.52, y + 0.004, z), 0.62, 0.008, 0.46, { color: '#c9d0cf', wood: -0.6, rough: 0.95 });
  for (let i = 0; i < 15; i++) beer(p, -w / 2 + 0.28 + (i % 5) * 0.118, y + 0.008, z - 0.13 + Math.floor(i / 5) * 0.13, 0, i * 1.3);
  const jx = w / 2 - 0.36;
  for (const k of [0, 1]) {
    const x = jx - k * 0.25;
    b.lathe(at(x, y, z + 0.16), [[0, 0.004], [0.066, 0.004], [0.069, 0.17], [0, 0.172]], { color: k ? '#a5793a' : '#8f9a52', rough: 0.12 }, 20);
    for (let i = 0; i < 9; i++) b.add(new THREE.CapsuleGeometry(0.018, 0.06, 4, 10), at(x + Math.sin(i * 2.4) * 0.047, y + 0.04 + i * 0.014, z + 0.16 + Math.cos(i * 2.4) * 0.047, 0.4 * Math.sin(i), 0, 0.5 * Math.cos(i * 3)), { color: k ? '#a4543c' : '#5f7434', rough: 0.3 });
    p.glass.lathe(at(x, y, z + 0.16), [[0, 0], [0.076, 0], [0.079, 0.18], [0.06, 0.215], [0.06, 0.23]], CLEAR, 22);
    b.lathe(at(x, y + 0.23, z + 0.16), [[0, 0.02], [0.05, 0.02], [0.065, 0.012], [0.065, 0]], STEEL, 22);
  }
  b.box(at(jx - 0.75, y + 0.05, z - 0.12), 0.36, 0.1, 0.36, { color: '#33373a', rough: 0.45 }); b.box(at(jx - 0.75, y + 0.23, z - 0.06, 0.32 + Math.PI), 0.3, 0.22, 0.02, IRON); b.box(at(jx - 0.75, y + 0.232, z - 0.074, 0.32 + Math.PI), 0.27, 0.19, 0.004, { color: '#6d95a4', rough: 0.2, glow: 0.35 });
}

function backBar(p: Parts, style: RoomStyle, W: number, D: number, pal: Palette): void {
  const b = p.solid, z0 = -D / 2, wood: Surface = { color: pal.wood, rough: 0.36 }, trim: Surface = { color: pal.trim, rough: 0.34 }, w = Math.min(W * 0.27 * 2 + 2.15, W - 0.7);
  // spodní skříňky s mramorovou odkládací plochou
  b.box(at(0, 0.44, z0 + 0.14), w, 0.86, 0.26, trim);
  b.box(at(0, 0.89, z0 + 0.16), w + 0.06, 0.035, 0.32, { color: '#cfc9bd', wood: -0.6, rough: 0.18 });
  const n = Math.round(w / 0.55), dw = w / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * dw;
    b.board(at(x, 0.46, z0 + 0.28, 0, 0, Math.PI / 2), 0.78, dw - 0.02, 0.022, wood, 0.18); b.board(at(x, 0.46, z0 + 0.296, 0, 0, Math.PI / 2), 0.58, dw - 0.18, 0.018, wood, 0.18);
    b.ball(x + (i % 2 ? -1 : 1) * (dw / 2 - 0.05), 0.55, z0 + 0.32, 0.013, BRASS, 10);
  }
  // střed: zrcadlo v rámu, po stranách police s lahvemi a sklem
  const mw = 1.5;
  b.box(at(0, 1.92, z0 + 0.05), mw, 1.62, 0.02, { color: '#aeb6b6', metal: 1, rough: 0.05 });
  for (const k of [-1, 1]) {
    b.lathe(at(k * (mw / 2 + 0.07), 0.91, z0 + 0.13), [[0.07, 0], [0.07, 0.06], [0.05, 0.09], [0.043, 0.2], [0.05, 0.9], [0.043, 1.6], [0.052, 1.66], [0.075, 1.72], [0.075, 1.8]], wood, 20);
    b.board(at(k * (w / 2 - 0.02), 1.8, z0 + 0.13, 0, Math.PI / 2, Math.PI / 2), 1.82, 0.24, 0.035, wood);
  }
  b.board(at(0, 2.76, z0 + 0.14), w + 0.1, 0.14, 0.27, trim); b.board(at(0, 2.85, z0 + 0.16), w + 0.2, 0.05, 0.34, trim);
  const side = (w - mw) / 2 - 0.14, glassware = ['#4a5a2c', '#6d4220', '#23331f', '#8a6a2a', '#7a2320', '#c9c4a8', '#30434a'];
  for (const k of [-1, 1]) {
    const cx = k * (mw / 2 + 0.14 + side / 2);
    b.board(at(cx, 1.8, z0 + 0.02), side, 1.8, 0.02, { color: pal.trim, rough: 0.6 }, 0);
    for (let row = 0; row < 4; row++) {
      const y = row ? 0.98 + row * 0.44 : 0.908;
      if (row) b.board(at(cx, y - 0.012, z0 + 0.13, Math.PI / 2), side, 0.22, 0.024, wood);
      for (let x = cx - side / 2 + 0.09, i = 0; x < cx + side / 2 - 0.06; x += 0.098, i++) {
        if (style === 'cafe' ? row < 2 : row === 1) { // sklenice nebo šálky
          if (style === 'cafe') { if (i % 2 === 0) for (let t = 0; t < 3; t++) b.lathe(at(x, y + t * 0.034, z0 + 0.13), [[0, 0], [0.024, 0], [0.041, 0.05], [0.037, 0.05], [0, 0.03]], PORCELAIN, 16); } else wineGlass(p, x, y, z0 + 0.13);
        } else if (b.rnd() < 0.93) bottle(b, x + (b.rnd() - 0.5) * 0.015, y, z0 + 0.12 + (b.rnd() - 0.5) * 0.04, glassware[Math.floor(b.rnd() * glassware.length)], i + row);
      }
    }
  }
}

export interface Lamp { x: number; y: number; z: number; power: number; color?: string }
function pendant(b: UltraBuilder, x: number, y: number, z: number, H: number, style: RoomStyle, dim = 1): void {
  b.tube([V(x, y + 0.2, z), V(x, H, z)], 0.006, style === 'pub' ? IRON : BRASS, 6, 2);
  b.lathe(at(x, H, z, Math.PI), [[0, 0.035], [0.03, 0.03], [0.055, 0]], BRASS, 18);
  if (style === 'cafe') { b.lathe(at(x, y + 0.1, z), [[0.05, 0], [0.055, 0.02], [0.03, 0.07], [0.01, 0.1]], BRASS, 20); b.ball(x, y, z, 0.13, { color: '#fff0d6', rough: 0.3, glow: dim }, 26); return; }
  const shade: Surface = style === 'pub' ? { color: '#23402f', metal: 0.1, rough: 0.18 } : { color: '#e6d3a6', rough: 0.7, glow: 0.35 * dim };
  // plechové stínidlo má bílý smalt zevnitř
  b.lathe(at(x, y, z), [[0.21, 0], [0.205, 0.018], [0.15, 0.085], [0.07, 0.125], [0.045, 0.17], [0.03, 0.2], [0, 0.205]], shade, 32);
  b.lathe(at(x, y, z), [[0, 0.13], [0.07, 0.118], [0.146, 0.08], [0.2, 0.016], [0.209, 0]], { color: '#fff1d8', rough: 0.4, glow: 0.3 * dim }, 32);
  b.lathe(at(x, y, z), [[0.21, -0.004], [0.214, 0], [0.21, 0.006]], BRASS, 32);
  b.ball(x, y + 0.045, z, 0.034, { color: '#ffe2b0', rough: 0.3, glow: 3.2 * dim }, 14, 1.25);
}

/** zařídí místnost; `lamps` je stavba svítidel zvlášť, aby nevrhala stín ze stropního světla */
export function roomFurniture(p: Parts, lampB: UltraBuilder, style: RoomStyle, W: number, D: number, H: number, tables: readonly { x: number; z: number }[], guests: readonly Guest[] = []): Lamp[] {
  if ((SHOP_STYLES as readonly string[]).includes(style)) return shopFurniture(p, lampB, style as ShopStyle, W, D, H);
  const b = p.solid, pal = PALETTES[style], cz = -D / 2 + 1.5, lamps: Lamp[] = [], y = 0.776;
  const guestAt = (x: number, z: number) => guests.find((g) => Math.hypot(g.x - x, g.z - z) < 0.25);
  /** nápoj patřící k sedadlu: dítě dostane limonádu, u stolu s dítětem alkohol nestojí ani na prázdném místě */
  const serve = (seatX: number, seatZ: number, x: number, z: number, family: boolean, alcohol: () => boolean): void => {
    const g = guestAt(seatX, seatZ);
    if (g?.child) { lemonade(p, x, y, z, Math.round((x + z) * 10)); p.drinks?.push({ x, z, alcohol: false }); return; }
    if (family && !g) return;
    p.drinks?.push({ x, z, alcohol: alcohol() });
  };
  counter(p, style, W, cz, pal); backBar(p, style, W, D, pal);
  if (style === 'cafe') {
    for (let i = 0; i < 6; i++) {
      const x = (i % 3 - 1) * 2.6, z = -D / 2 + 5 + Math.floor(i / 3) * 3;
      cafeTable(p, x, z); cafeChair(b, x - 0.72, z, Math.PI / 2); cafeChair(b, x + 0.72, z, -Math.PI / 2);
      const cups = [b.rnd() * 6, b.rnd() * 6];
      serve(x - 0.78, z, x - 0.2, z + 0.08, false, () => { coffeeCup(p, x - 0.2, 0.773, z + 0.08, cups[0]); return false; });
      if (i % 2) serve(x + 0.78, z, x + 0.21, z - 0.06, false, () => { coffeeCup(p, x + 0.21, 0.773, z - 0.06, cups[1]); return false; });
      if (i % 3 !== 1) cake(b, x + 0.17, 0.773, z + 0.15, i);
      // vázička s větévkou
      b.lathe(at(x, 0.773, z - 0.17), [[0, 0], [0.024, 0], [0.032, 0.03], [0.014, 0.08], [0.018, 0.1]], { color: '#5f7f86', rough: 0.15 }, 18);
      for (let k = 0; k < 5; k++) { const a = k * 1.3 + i; b.tube([V(x, 0.86, z - 0.17), V(x + Math.sin(a) * 0.02, 0.93, z - 0.17 + Math.cos(a) * 0.02), V(x + Math.sin(a) * 0.055, 0.98 + 0.01 * k, z - 0.17 + Math.cos(a) * 0.055)], 0.0016, { color: '#4f6b3a', rough: 0.7 }, 4, 6); b.ball(x + Math.sin(a) * 0.055, 0.985 + 0.01 * k, z - 0.17 + Math.cos(a) * 0.055, 0.014, { color: k % 2 ? '#d9b2b4' : '#f0e6d8', wood: -0.5, rough: 0.8 }, 8); }
      lamps.push({ x, y: 2.3, z, power: 5 });
    }
  } else for (const { x, z } of tables) {
    pubTable(p, x, z, pal);
    const family = guests.some((g) => g.child && Math.abs(g.x - x) < 1.1 && Math.abs(g.z - z) < 1.1);
    for (const s of [-1, 1]) pubBench(b, x, z + s * 0.78, s, pal, style === 'restaurant' ? '#5e1d20' : null);
    if (style === 'pub') {
      for (const dx of [-0.5, 0.5]) for (const s of [-1, 1]) {
        if (b.rnd() < 0.2 && !guestAt(x + dx, z + s * 0.86)?.child) continue;
        const bx = x + dx + 0.12 * s, bz = z + s * 0.24, full = 0.3 + b.rnd() * 0.7, turn = b.rnd() * 6;
        b.lathe(at(bx, y, bz), [[0, 0], [0.047, 0], [0.047, 0.0015], [0, 0.0015]], { color: '#d8c79c', wood: -0.6, rough: 0.9 }, 24);
        serve(x + dx, z + s * 0.86, bx, bz, family, () => { beer(p, bx, y + 0.0015, bz, full, turn); return true; });
      }
      b.box(at(x - 0.17, y + 0.012, z, 0, 0.3), 0.095, 0.022, 0.095, { color: '#cbb98c', wood: -0.6, rough: 0.9 });
      if (b.rnd() < 0.6) { const px = x + 0.52, pz = z - 0.26; plate(b, px, y, pz, 0.13); for (let k = 0; k < 4; k++) b.lathe(at(px + 0.045 * Math.cos(k * 0.7 - 1), y + 0.01, pz + 0.045 * Math.sin(k * 0.7 - 1)), [[0, 0.014], [0.024, 0.014], [0.028, 0.007], [0.026, 0]], { color: '#e2c58e', wood: -1, rough: 0.9 }, 14); b.lathe(at(px - 0.045, y + 0.01, pz), [[0.045, 0], [0.04, 0.008], [0, 0.012]], { color: '#7a4a22', rough: 0.25 }, 16); }
    } else {
      tablecloth(b, x, y + 0.002, z, 2.2, 1.0, 0.24, '#d3cbbb');
      for (const dx of [-0.5, 0.5]) for (const s of [-1, 1]) {
        const px = x + dx, pz = z + s * 0.32;
        plate(b, px, y + 0.004, pz, 0.135); plate(b, px, y + 0.016, pz, 0.095); cutlery(b, px, y + 0.004, pz, s);
        b.lathe(at(px, y + 0.026, pz), [[0.045, 0], [0.03, 0.05], [0, 0.11]], { color: '#7d2a2d', wood: -0.6, rough: 0.9 }, 7);
        const wine = b.rnd() < 0.6 ? (b.rnd() < 0.5 ? '#5a0f1c' : '#d9b85a') : undefined, gx = px + s * 0.17, gz = z + s * 0.14;
        serve(x + dx, z + s * 0.86, gx, gz, family, () => { wineGlass(p, gx, y + 0.004, gz, wine, b); return !!wine; });
      }
      b.lathe(at(x, y + 0.004, z), [[0, 0], [0.045, 0], [0.047, 0.012], [0.014, 0.025], [0.012, 0.12], [0.022, 0.135], [0.022, 0.15], [0, 0.15]], BRASS, 20);
      b.lathe(at(x, y + 0.15, z), [[0.011, 0], [0.01, 0.13], [0, 0.132]], { color: '#f2ead6', rough: 0.5, glow: 0.15 }, 12); b.ball(x, y + 0.297, z, 0.007, { color: '#ffc766', glow: 9 }, 8, 2.2);
    }
    condiments(p, x + 0.12, y + (style === 'restaurant' ? 0.004 : 0), z + 0.02);
    lamps.push({ x, y: 2.05, z, power: style === 'restaurant' ? 5 : 6 });
  }
  for (const x of [-W * 0.16, W * 0.16]) lamps.push({ x, y: 2.25, z: cz + 0.1, power: 1.7 });
  // lampy nad pultem visí před očima hosta, svítí proto mírněji
  for (const l of lamps) pendant(lampB, l.x, l.y, l.z, H, style, l.power < 3 ? 0.18 : 1);
  return lamps;
}
