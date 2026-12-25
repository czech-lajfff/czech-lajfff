// Vybavení obchodu, lékárny, rychlého občerstvení, hotelové recepce a banky v Ultra. Regály, pulty, křesla a stolky stojí
// přesně tam, kde má běžná místnost kolizi (interiors/Interiors.ts); co je navíc, je do 0,35 m od zdi, kam hráč nedojde.
// Zboží a obaly jsou vlastní, bez značek a nápisů.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import type { Lamp, Parts } from './roomFurniture';
import { BRASS, IRON, type Palette, PALETTES, STEEL, V } from './roomShell';

export const SHOP_STYLES = ['shop', 'pharmacy', 'fast_food', 'hotel', 'bank'] as const;
export type ShopStyle = (typeof SHOP_STYLES)[number];

const CLEAR: Surface = { color: '#2c3433' }, WHITE: Surface = { color: '#e9e8e3', rough: 0.35 }, GREY: Surface = { color: '#9a9d9e', rough: 0.4, metal: 0.3 }, BLACK: Surface = { color: '#1b1d1e', rough: 0.4 };
const PACKS: Record<'shop' | 'pharmacy', readonly string[]> = {
  shop: ['#a5392b', '#c98f2b', '#2f5d7c', '#4d7a43', '#d9cba6', '#7a3f5c', '#d2652c', '#e4e0d2', '#38465a', '#8a5a34'],
  pharmacy: ['#e6ebe9', '#bcd4d8', '#5f9c97', '#d8e2cf', '#8fb1c9', '#e8d9c0', '#d49a86', '#f1efe8'],
};
type Goods = 'krabice' | 'plechovky' | 'lahve' | 'sklenice' | 'sacky' | 'tuby';
const KINDS: Record<'shop' | 'pharmacy', readonly Goods[]> = {
  shop: ['krabice', 'plechovky', 'lahve', 'sklenice', 'sacky', 'krabice'], pharmacy: ['krabice', 'tuby', 'lahve', 'krabice', 'sklenice'],
};
const pick = <T>(b: UltraBuilder, a: readonly T[]): T => a[Math.floor(b.rnd() * a.length)];

/** jeden kus zboží; `m` stojí na polici, čelo +z. Vrací šířku. */
function goods(b: UltraBuilder, m: THREE.Matrix4, kind: Goods, color: string, accent: string, k: number, room: number): void {
  const put = (x: number, y: number, z: number) => m.clone().multiply(at(x, y, z)), s: Surface = { color, rough: 0.45 }, a: Surface = { color: accent, rough: 0.5 };
  if (kind === 'krabice') {
    const h = Math.min(room, 0.16 + 0.05 * (k % 3)), w = 0.1 + 0.02 * (k % 2);
    b.box(put(0, h / 2, 0), w, h, 0.06, s); b.box(put(0, h * 0.62, 0.0305), w * 0.84, h * 0.3, 0.001, a); b.box(put(-w * 0.18, h * 0.25, 0.0305), w * 0.45, h * 0.18, 0.001, { color: '#f0ece0', rough: 0.6 });
  } else if (kind === 'plechovky') {
    b.lathe(m, [[0.03, 0], [0.034, 0.004], [0.034, 0.104], [0.032, 0.11], [0, 0.108]], { color: '#b9bcbd', metal: 0.9, rough: 0.3 }, 14); b.lathe(put(0, 0.012, 0), [[0.0346, 0], [0.0346, 0.084]], s, 14); b.lathe(put(0, 0.036, 0), [[0.0349, 0], [0.0349, 0.03]], a, 14);
  } else if (kind === 'lahve') {
    const h = Math.min(room, 0.27);
    b.lathe(m, [[0, 0], [0.034, 0], [0.036, 0.01], [0.034, h * 0.3], [0.036, h * 0.62], [0.014, h * 0.86], [0.014, h * 0.92]], { color, rough: 0.08 }, 14); b.lathe(put(0, h * 0.28, 0), [[0.0368, 0], [0.037, h * 0.26]], a, 14); b.lathe(put(0, h * 0.91, 0), [[0.0165, 0], [0.0165, h * 0.08], [0, h * 0.085]], a, 10);
  } else if (kind === 'sklenice') {
    b.lathe(m, [[0, 0], [0.036, 0], [0.04, 0.012], [0.04, 0.085], [0.03, 0.1]], { color, rough: 0.07 }, 14); b.lathe(put(0, 0.1, 0), [[0.034, 0], [0.034, 0.018], [0, 0.02]], a, 14); b.lathe(put(0, 0.025, 0), [[0.0405, 0], [0.0405, 0.045]], { color: '#efe8d6', rough: 0.7 }, 14);
  } else if (kind === 'tuby') {
    b.lathe(m, [[0, 0], [0.019, 0], [0.019, 0.028], [0.024, 0.032], [0.024, 0.14], [0, 0.141]], s, 12); b.lathe(m, [[0.02, 0], [0.02, 0.027]], a, 12); b.box(put(0, 0.09, 0.0225), 0.03, 0.05, 0.004, a);
  } else {
    // nafouknutý sáček: líc a rub jsou vlnité plochy, nahoře a dole plochý svařený okraj
    const w = 0.15, h = Math.min(room, 0.215), lean = put(0, h / 2, 0).multiply(at(0, 0, 0, -0.06));
    const sheet = (u: number, v: number, side: number, x1: number, y1: number, lift: number, sf: Surface, nx = 8, ny = 9) => {
      const g = new THREE.PlaneGeometry(2, 2, nx, ny), p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const x = u + p.getX(i) * x1, y = v + p.getY(i) * y1, e = Math.max(0, 1 - Math.pow(Math.abs(y) / 0.88, 3)), c = Math.max(0, 1 - Math.pow(Math.abs(x), 5));
        const t = 0.04 * Math.pow(e * c, 0.55) + 0.0035 * Math.sin(x * 14 + k) * Math.min(1, Math.abs(y)) * c * Math.min(1, e * 4) + 0.001 + lift;
        p.setXYZ(i, side * x * w / 2 * (1 - 0.07 * e * (1 - y * y)), y * h / 2, side * t);
      }
      g.computeVertexNormals(); b.add(g, lean, sf);
    };
    const foil: Surface = { color, rough: 0.3 };
    sheet(0, 0, 1, 1, 1, 0, foil); sheet(0, 0, -1, 1, 1, 0, foil, 4, 5);
    sheet(0, 0.12, 1, 0.74, 0.3, 0.0022, a, 6, 3); sheet(0, -0.52, 1, 0.5, 0.14, 0.0022, { color: '#efe9da', rough: 0.45 }, 4, 1);
  }
}
/** police plná zboží: od x0 do x1 podél místní osy x, zboží hledí po +z */
function row(b: UltraBuilder, m: THREE.Matrix4, x0: number, x1: number, depth: number, room: number, set: 'shop' | 'pharmacy', facings = 2): void {
  for (let x = x0 + 0.06; x < x1 - 0.04;) {
    // týž výrobek stojí vedle sebe několikrát
    const kind = pick(b, KINDS[set]), color = pick(b, PACKS[set]), accent = pick(b, PACKS[set].filter((c) => c !== color)), w = kind === 'sacky' ? 0.165 : kind === 'krabice' ? 0.128 : kind === 'tuby' ? 0.055 : 0.082, n = 3 + Math.floor(b.rnd() * 4), k = Math.floor(b.rnd() * 6);
    for (let i = 0; i < n && x + w < x1 - 0.01; i++, x += w) for (let f = 0; f < facings; f++) {
      if (f === 0 && b.rnd() < 0.05) continue;
      goods(b, m.clone().multiply(at(x + w / 2 - 0.02, 0, depth / 2 - 0.06 - f * 0.1, 0, (b.rnd() - 0.5) * 0.12)), kind, color, accent, k, room);
    }
    if (x > x1 - 0.17) break;
    x += 0.015;
  }
}
/** cenovková lišta podél police */
function rail(b: UltraBuilder, m: THREE.Matrix4, len: number, tint: string): void {
  b.box(m, len, 0.038, 0.012, { color: tint, rough: 0.3 });
  for (let x = -len / 2 + 0.12; x < len / 2 - 0.05; x += 0.19 + b.rnd() * 0.2) b.box(m.clone().multiply(at(x, 0, 0.007)), 0.058, 0.03, 0.002, { color: '#f6f3e6', rough: 0.6 });
}

/** oboustranný regál 0,86 × 1,65 m jako v běžné místnosti, podél osy z */
function gondola(b: UltraBuilder, x: number, len: number, set: 'shop' | 'pharmacy'): void {
  const frame: Surface = set === 'pharmacy' ? WHITE : { color: '#c9c9c3', rough: 0.35, metal: 0.2 }, wood: Surface = set === 'pharmacy' ? { color: '#dfe3dc', rough: 0.35, wood: 0.1 } : { color: '#a57c52', rough: 0.45 }, tint = set === 'pharmacy' ? '#4f8f86' : '#8f2f26', in_ = len - 0.1;
  b.box(at(x, 0.07, 0), 0.84, 0.14, len - 0.04, { color: '#4c4f50', rough: 0.6 });
  b.box(at(x, 0.85, 0), 0.035, 1.5, in_, frame);
  for (const e of [-1, 1]) { for (let i = 0; i < 6; i++) b.board(at(x - 0.3583 + i * 0.14333, 0.82, e * (len / 2 - 0.025), 0, 0, Math.PI / 2), 1.62, 0.1425, 0.035, wood, 0.1); b.box(at(x, 1.64, e * (len / 2 - 0.025)), 0.87, 0.025, 0.05, frame); }
  for (const s of [-1, 1]) {
    // místní +z = od středu regálu ven
    const side = at(x, 0, 0, 0, s * Math.PI / 2);
    for (const [i, y] of [0.16, 0.56, 0.93, 1.28].entries()) {
      const depth = i ? 0.36 : 0.41, shelf = side.clone().multiply(at(0, y, depth / 2 + 0.018));
      b.box(shelf.clone().multiply(at(0, -0.012, 0)), in_, 0.022, depth, frame); rail(b, shelf.clone().multiply(at(0, -0.008, depth / 2 + 0.004)), in_, tint);
      row(b, shelf, -in_ / 2, in_ / 2, depth, [0.36, 0.33, 0.31, 0.3][i], set);
    }
    for (let z = -in_ / 2 + 1; z < in_ / 2; z += 1) b.box(side.clone().multiply(at(z, 0.85, 0.026)), 0.03, 1.5, 0.012, GREY);
  }
}

/** prosklená chladicí skříň u zdi, uvnitř světlo a lahve; hloubka 0,34 m */
function fridge(p: Parts, wall: THREE.Matrix4, x: number, w: number): void {
  const b = p.solid, on = (dx: number, y: number, z: number) => wall.clone().multiply(at(x + dx, y, z)), n = Math.max(1, Math.round(w / 0.7)), dw = w / n;
  b.box(on(0, 1.02, 0.02), w, 2.0, 0.03, { color: '#dfe5e6', rough: 0.4 });
  b.box(on(0, 0.1, 0.17), w, 0.2, 0.34, BLACK); b.box(on(0, 1.98, 0.17), w, 0.16, 0.34, { color: '#2b4a55', rough: 0.3 });
  for (const k of [-1, 1]) b.box(on(k * (w / 2 - 0.012), 1.05, 0.17), 0.024, 1.78, 0.34, GREY);
  b.box(on(0, 1.885, 0.29), w - 0.06, 0.02, 0.03, { color: '#eef6ff', glow: 2.2, rough: 0.3 });
  for (const y of [0.24, 0.56, 0.88, 1.2, 1.52]) { b.box(on(0, y - 0.008, 0.17), w - 0.05, 0.012, 0.28, { color: '#c9ced0', metal: 0.6, rough: 0.35 }); rail(b, on(0, y - 0.004, 0.312), w - 0.05, '#e8ecec'); drinks(b, on(0, y, 0.17), w - 0.08); }
  for (let i = 0; i < n; i++) {
    const c = -w / 2 + (i + 0.5) * dw;
    p.glass.box(on(c, 1.05, 0.342), dw - 0.02, 1.7, 0.008, CLEAR);
    for (const k of [-1, 1]) b.box(on(c + k * (dw / 2 - 0.015), 1.05, 0.345), 0.028, 1.74, 0.02, BLACK);
    for (const y of [0.19, 1.91]) b.box(on(c, y, 0.345), dw, 0.03, 0.02, BLACK);
    b.box(on(c + (i % 2 ? -1 : 1) * (dw / 2 - 0.06), 1.05, 0.375), 0.02, 0.5, 0.02, STEEL);
  }
}
function drinks(b: UltraBuilder, m: THREE.Matrix4, w: number): void {
  const colors = ['#5c2a14', '#c97a1e', '#d9e3e0', '#7fae3f', '#a3262c', '#d8c24a', '#8fb9cf'];
  for (let x = -w / 2 + 0.05; x < w / 2 - 0.03;) { const c = pick(b, colors), a = pick(b, PACKS.shop), can = b.rnd() < 0.35; for (let i = 0; i < 4 && x < w / 2 - 0.03; i++, x += 0.082) goods(b, m.clone().multiply(at(x, 0, 0.07)), can ? 'plechovky' : 'lahve', c, a, i, 0.26); }
}

/** pokladna obchodu a lékárny na pultu */
export const TILL_X = 1.55;
/** monitor pokladny, klávesnice a platební terminál */
function till(b: UltraBuilder, x: number, y: number, z: number): void {
  b.box(at(x, y + 0.05, z - 0.1), 0.38, 0.1, 0.38, { color: '#2a2d2f', rough: 0.45 }); b.box(at(x, y + 0.05, z - 0.292), 0.34, 0.07, 0.006, GREY);
  b.tube([V(x, y + 0.1, z - 0.05), V(x, y + 0.22, z - 0.03)], 0.018, BLACK, 10, 2);
  b.box(at(x, y + 0.3, z - 0.05, 0.25), 0.34, 0.25, 0.022, BLACK); b.box(at(x, y + 0.3, z - 0.065, 0.25), 0.31, 0.215, 0.003, { color: '#7fa8b5', rough: 0.2, glow: 0.5 });
  b.box(at(x, y + 0.36, z + 0.02, -0.2), 0.17, 0.07, 0.03, BLACK); b.box(at(x, y + 0.362, z + 0.037, -0.2), 0.15, 0.05, 0.003, { color: '#9fd0b4', rough: 0.2, glow: 0.5 });
  // terminál na stojánku k zákazníkovi
  b.tube([V(x + 0.36, y, z + 0.18), V(x + 0.36, y + 0.09, z + 0.18)], 0.014, BLACK, 8, 2); b.box(at(x + 0.36, y + 0.115, z + 0.19, 0.6), 0.082, 0.028, 0.17, BLACK); b.box(at(x + 0.36, y + 0.139, z + 0.165, 0.6), 0.062, 0.003, 0.05, { color: '#a9c9d2', rough: 0.2, glow: 0.4 });
  for (let i = 0; i < 12; i++) b.box(at(x + 0.34 + (i % 3) * 0.02, y + 0.118 - Math.floor(i / 3) * 0.011, z + 0.206 + Math.floor(i / 3) * 0.016, 0.6), 0.014, 0.003, 0.011, { color: '#c9cccc', rough: 0.5 });
}

function shopCounter(p: Parts, style: ShopStyle, W: number, z: number, pal: Palette): void {
  const b = p.solid, w = W / 2, y = 1.12, front = z + 0.37, med = style === 'pharmacy';
  b.box(at(0, 0.52, z), w - 0.02, 1.02, 0.72, { color: med ? '#dfe3df' : '#b9b3a6', rough: 0.45 });
  b.box(at(0, 1.09, z), w + 0.12, 0.05, 0.92, med ? { color: '#d7dbd6', wood: -0.5, rough: 0.2 } : { color: '#5a5f61', rough: 0.3 }); b.box(at(0, 1.06, z), w + 0.14, 0.018, 0.94, STEEL);
  b.box(at(0, 0.07, front + 0.012), w, 0.14, 0.02, BLACK);
  for (let i = 0, n = Math.round(w / 0.15); i < n; i++) b.board(at(-w / 2 + (i + 0.5) * w / n, 0.59, front + 0.012, 0, 0, Math.PI / 2), 0.86, w / n - 0.002, 0.022, { color: pal.wood, rough: 0.4, wood: pal.paint ?? 1 }, 0.12);
  // stranou od prodavače (x = 0,9), ať mu monitor nezakrývá obličej
  till(b, TILL_X, y - 0.005, z - 0.02);
  if (med) {
    // ochranné sklo a stojánek s letáky
    p.glass.box(at(-0.9, y + 0.35, z + 0.32), 1.5, 0.66, 0.008, CLEAR); for (const x of [-1.62, -0.18]) b.box(at(x, y + 0.34, z + 0.32), 0.02, 0.68, 0.02, STEEL);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 5; k++) b.box(at(-0.05 + i * 0.12, y + 0.09 + k * 0.004, z + 0.22 - k * 0.012, -0.25), 0.1, 0.17, 0.002, { color: PACKS.pharmacy[(i * 3 + 1) % 8], rough: 0.5 });
    for (let i = 0; i < 9; i++) goods(b, at(w / 2 - 0.55 + (i % 3) * 0.14, y - 0.005, z + 0.06 + Math.floor(i / 3) * 0.12), 'krabice', PACKS.pharmacy[i % 8], PACKS.pharmacy[(i + 3) % 8], i, 0.2);
    return;
  }
  // pás, snímač kódů, oddělovač a nákup
  b.box(at(-w / 4 - 0.12, y - 0.002, z + 0.05), w / 2 - 0.5, 0.012, 0.5, { color: '#232526', rough: 0.6 }); for (const s of [-1, 1]) b.box(at(-w / 4 - 0.12, y + 0.004, z + 0.05 + s * 0.265), w / 2 - 0.46, 0.022, 0.03, STEEL);
  b.box(at(0.38, y - 0.002, z + 0.08), 0.36, 0.01, 0.36, STEEL); b.box(at(0.38, y + 0.005, z + 0.08), 0.22, 0.004, 0.22, { color: '#101415', rough: 0.05 });
  const shop: [Goods, string, string][] = [['sacky', '#c98f2b', '#a5392b'], ['lahve', '#d9e3e0', '#2f5d7c'], ['krabice', '#4d7a43', '#e4e0d2'], ['sklenice', '#a5392b', '#c98f2b'], ['plechovky', '#38465a', '#d2652c']];
  shop.forEach(([k, c, a], i) => goods(b, at(-0.35 - i * 0.2, y + 0.004, z + 0.02 + (i % 2) * 0.12, 0, i), k, c, a, i, 0.26));
  b.box(at(-1.5, y + 0.02, z + 0.05), 0.04, 0.035, 0.46, { color: '#c9a23a', rough: 0.4 });
  // drobnosti před pultem
  for (let r = 0; r < 3; r++) { b.box(at(1.15, 0.42 + r * 0.2, front + 0.1), 0.85, 0.012, 0.16, GREY); for (let i = 0; i < 8; i++) b.box(at(0.8 + i * 0.1, 0.46 + r * 0.2, front + 0.11, -0.2), 0.075, 0.075, 0.09, { color: PACKS.shop[(i + r * 3) % 10], rough: 0.4 }); rail(b, at(1.15, 0.415 + r * 0.2, front + 0.184), 0.85, '#8f2f26'); }
  for (const s of [-1, 1]) b.box(at(1.15 + s * 0.43, 0.56, front + 0.1), 0.014, 0.75, 0.17, GREY);
}

/** police za pokladnou přes šířku pultu */
function wallShelves(b: UltraBuilder, D: number, w: number, set: 'shop' | 'pharmacy'): void {
  const z0 = -D / 2, frame: Surface = set === 'pharmacy' ? WHITE : { color: '#a57c52', rough: 0.42 }, n = Math.round(w / 0.9), dw = w / n;
  b.box(at(0, 1.4, z0 + 0.02), w, 2.75, 0.03, set === 'pharmacy' ? { color: '#c9d9d5', rough: 0.5 } : { color: '#7a5a3c', rough: 0.6 });
  for (let i = 0; i <= n; i++) b.board(at(-w / 2 + i * dw, 1.4, z0 + 0.16, 0, Math.PI / 2, Math.PI / 2), 2.75, 0.3, 0.03, set === 'pharmacy' ? { ...frame, wood: 0 } : frame, 0.1);
  b.box(at(0, 2.8, z0 + 0.17), w + 0.08, 0.06, 0.34, frame); b.box(at(0, 2.755, z0 + 0.29), w - 0.05, 0.016, 0.03, { color: '#fff3df', glow: 1.8, rough: 0.3 });
  if (set === 'pharmacy') {
    // lékárnické zásuvky s porcelánovými knoflíky
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) for (let r = 0; r < 5; r++) {
      const x = -w / 2 + i * dw + (c + 0.5) * (dw - 0.03) / 3 + 0.015, y = 0.15 + r * 0.17;
      b.box(at(x, y, z0 + 0.3), (dw - 0.03) / 3 - 0.012, 0.156, 0.02, { color: '#dcd8c8', rough: 0.4 }); b.box(at(x, y + 0.03, z0 + 0.312), 0.09, 0.03, 0.003, { color: '#f4f1e6', rough: 0.6 }); b.ball(x, y - 0.03, z0 + 0.32, 0.011, { color: '#f3f1ea', rough: 0.15 }, 10);
    }
  }
  const rows = set === 'pharmacy' ? [1.02, 1.36, 1.7, 2.04, 2.38] : [0.1, 0.48, 0.86, 1.24, 1.62, 2.0, 2.38];
  for (const y of rows) for (let i = 0; i < n; i++) { const m = at(-w / 2 + (i + 0.5) * dw, y, z0 + 0.17); b.box(m.clone().multiply(at(0, -0.012, 0)), dw - 0.03, 0.022, 0.28, frame); row(b, m, -dw / 2 + 0.01, dw / 2 - 0.01, 0.28, 0.31, set, 1); }
}

/** stropní svítidlo z panelů; světla rozloží rovnoměrně po místnosti */
function panels(b: UltraBuilder, W: number, D: number, H: number, power: number): Lamp[] {
  const out: Lamp[] = [], nz = Math.max(2, Math.round(D / 4.4));
  for (let i = 0; i < nz; i++) for (const s of [-1, 1]) {
    const x = s * W * 0.25, z = -D / 2 + (i + 0.5) * D / nz;
    b.box(at(x, H - 0.03, z), 0.34, 0.05, 1.7, { color: '#d5d6d3', rough: 0.4, metal: 0.4 }); b.box(at(x, H - 0.057, z), 0.28, 0.006, 1.64, { color: '#fff6e8', rough: 0.4, glow: 1.5 });
    out.push({ x, y: H - 0.35, z, power, color: '#fff0dc' });
  }
  return out;
}

export function armchair(b: UltraBuilder, x: number, z: number, h: number, color: string): void {
  // sedák ve výšce 0,45 m, půdorys 0,5 × 0,5 m jako běžné křeslo
  const m = at(x, 0, z, 0, h), s: Surface = { color, wood: -0.35, rough: 0.8 }, put = (q: THREE.Matrix4) => m.clone().multiply(q), soft = (w: number, hh: number, d: number, q: THREE.Matrix4) => {
    const g = new THREE.BoxGeometry(w, hh, d, 8, 6, 8), p = g.getAttribute('position'), r = Math.min(w, hh, d) * 0.42, v = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); c.set(THREE.MathUtils.clamp(v.x, -w / 2 + r, w / 2 - r), THREE.MathUtils.clamp(v.y, -hh / 2 + r, hh / 2 - r), THREE.MathUtils.clamp(v.z, -d / 2 + r, d / 2 - r)); v.sub(c); if (v.lengthSq() > 1e-9) v.setLength(r); v.add(c); p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals(); b.add(g, put(q), s);
  };
  soft(0.5, 0.13, 0.5, at(0, 0.385, 0.02)); soft(0.52, 0.2, 0.5, at(0, 0.24, 0)); soft(0.54, 0.56, 0.14, at(0, 0.66, -0.23, -0.12));
  for (const k of [-1, 1]) { soft(0.11, 0.4, 0.5, at(k * 0.27, 0.41, 0)); for (const q of [-1, 1]) b.lathe(put(at(k * 0.21, 0, q * 0.19)), [[0.013, 0], [0.02, 0.14], [0, 0.14]], { color: '#4a2f1c', rough: 0.4 }, 10); }
}
export function plant(b: UltraBuilder, x: number, z: number, h: number): void {
  b.lathe(at(x, 0, z), [[0, 0], [0.13, 0], [0.17, 0.3], [0.18, 0.32], [0.16, 0.32], [0.15, 0.28], [0, 0.28]], { color: '#d9d5ca', rough: 0.35 }, 24); b.lathe(at(x, 0.27, z), [[0, 0.012], [0.155, 0.01]], { color: '#2c1f15', wood: -1, rough: 1 }, 18);
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, l = h * (0.45 + 0.4 * b.rnd()), out = 0.08 + 0.13 * b.rnd(), base = V(x, 0.28, z), tip = V(x + Math.sin(a) * out, 0.28 + l, z + Math.cos(a) * out), top = V(x + Math.sin(a) * out * 1.6, 0.28 + l * 0.93, z + Math.cos(a) * out * 1.6), side = V(Math.cos(a), 0, -Math.sin(a)), n = 9, pos: number[] = [], idx: number[] = [];
    const curve = new THREE.QuadraticBezierCurve3(base, tip, top);
    for (let k = 0; k <= n; k++) { const t = k / n, q = curve.getPoint(t), w = 0.032 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) + 0.002; for (const s of [-1, 1]) pos.push(q.x + side.x * w * s, q.y + 0.004 * Math.abs(s), q.z + side.z * w * s); }
    for (let k = 0; k < n; k++) { const o = k * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const back = g.clone(); back.setIndex(idx.map((_, j) => idx[j - (j % 3) + [0, 2, 1][j % 3]])); back.computeVertexNormals();
    const s: Surface = { color: ['#3f6b35', '#4d7d40', '#335a2e'][i % 3], rough: 0.4 }; b.add(g, at(0, 0, 0), s); b.add(back, at(0, 0, 0), s);
  }
}
export function rug(b: UltraBuilder, x: number, z: number, w: number, d: number): void {
  b.box(at(x, 0.006, z), w, 0.012, d, { color: '#5c2226', wood: -1, rough: 1 });
  for (const [k, c] of [[0.08, '#c0a265'], [0.13, '#2f3a48'], [0.3, '#7b3034'], [0.36, '#c0a265'], [0.38, '#5c2226']] as const) b.box(at(x, 0.0075 + k * 0.012, z), w - k * 2, 0.012, d - k * 2, { color: c, wood: -1, rough: 1 });
  for (let i = -2; i <= 2; i++) for (let k = -1; k <= 1; k++) for (const [r, c] of [[0.16, '#c0a265'], [0.12, '#2f3a48'], [0.06, '#c9b78a']] as const) b.box(at(x + k * w * 0.24, 0.0125 + (0.16 - r) * 0.02, z + i * d * 0.155, 0, Math.PI / 4), r, 0.012, r, { color: c, wood: -1, rough: 1 });
}
/** kovová lampa se skleněnou koulí na mosazném závěsu */
function globe(b: UltraBuilder, x: number, y: number, z: number, H: number): void {
  b.tube([V(x, y + 0.2, z), V(x, H, z)], 0.008, BRASS, 8, 2); b.lathe(at(x, H, z, Math.PI), [[0, 0.04], [0.04, 0.03], [0.07, 0]], BRASS, 20);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2, X = x + Math.sin(a) * 0.3, Z = z + Math.cos(a) * 0.3; b.tube([V(x, y + 0.22, z), V(x + Math.sin(a) * 0.16, y + 0.14, z + Math.cos(a) * 0.16), V(X, y + 0.12, Z), V(X, y + 0.06, Z)], 0.008, BRASS, 8, 16); b.ball(X, y, Z, 0.07, { color: '#fff0d6', rough: 0.3, glow: 1.1 }, 20); b.lathe(at(X, y + 0.055, Z), [[0.032, 0], [0.034, 0.02], [0, 0.03]], BRASS, 14); }
}

function lobby(p: Parts, lampB: UltraBuilder, style: 'hotel' | 'bank', W: number, D: number, H: number, pal: Palette): Lamp[] {
  const b = p.solid, z = -D / 2 + 1.5, w = W / 2, y = 1.12, front = z + 0.37, wood: Surface = { color: pal.wood, rough: 0.3 }, trim: Surface = { color: pal.trim, rough: 0.3 }, stone: Surface = { color: style === 'hotel' ? '#3a3532' : '#8b8478', wood: -0.6, rough: 0.12 };
  b.box(at(0, 0.52, z), w - 0.02, 1.0, 0.72, trim); b.box(at(0, 1.095, z), w + 0.12, 0.05, 0.92, stone); b.box(at(0, 1.062, z), w + 0.08, 0.018, 0.88, BRASS);
  b.board(at(0, 0.08, front + 0.02), w, 0.16, 0.05, trim); b.board(at(0, 0.98, front + 0.015), w, 0.12, 0.05, wood);
  for (let i = 0, n = Math.round(w / 0.8); i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n, pw = w / n; b.board(at(x, 0.54, front, 0, 0, Math.PI / 2), 0.78, pw - 0.02, 0.014, wood, 0.2); b.board(at(x, 0.54, front + 0.014, 0, 0, Math.PI / 2), 0.62, pw - 0.22, 0.026, wood, 0.2); for (const s of [-1, 1]) { b.box(at(x + s * (pw / 2 - 0.14), 0.54, front + 0.03), 0.008, 0.5, 0.004, BRASS); b.box(at(x, 0.54 + s * 0.25, front + 0.03), pw - 0.28, 0.008, 0.004, BRASS); } }
  const z0 = -D / 2, bw = w + 0.6;
  b.board(at(0, 0.45, z0 + 0.14), bw, 0.9, 0.26, trim, 0.08); b.box(at(0, 0.915, z0 + 0.15), bw + 0.06, 0.03, 0.32, stone);
  if (style === 'hotel') {
    // přihrádky s klíči na mosazných háčcích, zvonek, kniha hostů a květiny
    const n = 9, m = 5, cw = 0.32, ch = 0.27;
    b.board(at(0, 1.72, z0 + 0.03), n * cw + 0.1, m * ch + 0.1, 0.03, trim, 0.08);
    for (let i = 0; i <= n; i++) b.board(at((i - n / 2) * cw, 1.72, z0 + 0.12, 0, Math.PI / 2, Math.PI / 2), m * ch, 0.17, 0.018, wood);
    for (let k = 0; k <= m; k++) b.board(at(0, 1.72 + (k - m / 2) * ch, z0 + 0.12, Math.PI / 2), n * cw + 0.02, 0.17, 0.018, wood);
    for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) {
      const x = (i - n / 2 + 0.5) * cw, yy = 1.72 + (k - m / 2 + 0.5) * ch;
      if (b.rnd() < 0.35) for (let q = 0; q < 2; q++) b.box(at(x + 0.05 + q * 0.02, yy - 0.05 + q * 0.01, z0 + 0.13, 0, 0, 0.12 + q * 0.06), 0.02, 0.14, 0.1, { color: q ? '#ece6d6' : '#d6cdb6', rough: 0.8 });
      b.tube([V(x - 0.06, yy + 0.09, z0 + 0.05), V(x - 0.06, yy + 0.09, z0 + 0.17), V(x - 0.06, yy + 0.105, z0 + 0.18)], 0.004, BRASS, 6, 6);
      if (b.rnd() < 0.72) { b.add(new THREE.TorusGeometry(0.014, 0.0025, 5, 14), at(x - 0.06, yy + 0.075, z0 + 0.175), BRASS); b.box(at(x - 0.06, yy + 0.035, z0 + 0.175), 0.006, 0.06, 0.003, BRASS); b.box(at(x - 0.047, yy + 0.014, z0 + 0.175), 0.02, 0.014, 0.003, BRASS); b.lathe(at(x - 0.045, yy - 0.06, z0 + 0.18), [[0, 0], [0.017, 0.006], [0.02, 0.03], [0.008, 0.055], [0, 0.06]], { color: '#7a2a2c', rough: 0.3 }, 12); }
    }
    b.board(at(0, 1.72 + m * ch / 2 + 0.07, z0 + 0.13), n * cw + 0.2, 0.08, 0.24, trim);
    till(b, -1.05, y, z - 0.02);
    b.lathe(at(0.35, y, z + 0.22), [[0, 0.005], [0.05, 0.005], [0.052, 0.012], [0.046, 0.016], [0.044, 0.03], [0.03, 0.046], [0.006, 0.052], [0.006, 0.06], [0.01, 0.064], [0, 0.068]], BRASS, 24);
    for (const s of [-1, 1]) b.box(at(-0.15 + s * 0.12, y + 0.012, z + 0.12, 0, 0, s * 0.05), 0.235, 0.022, 0.31, { color: '#f2ecdc', wood: -0.4, rough: 0.9 }); b.box(at(-0.15, y + 0.002, z + 0.12), 0.5, 0.006, 0.33, { color: '#5a1f22', rough: 0.5 });
    b.tube([V(0.02, y + 0.034, z + 0.22), V(0.1, y + 0.036, z + 0.1)], 0.004, IRON, 6, 2);
    flowers(b, w / 2 - 0.35, y, z);
  } else {
    // skleněné přepážky mezi okénky, za nimi trezor
    for (const x of [-w / 3, 0, w / 3]) { b.box(at(x, y + 0.42, z), 0.045, 0.84, 0.16, BRASS); b.ball(x, y + 0.87, z, 0.04, BRASS, 16); }
    for (const x of [-w / 3, 0, w / 3]) p.glass.box(at(x, y + 0.6, z + 0.02), w / 3 - 0.07, 0.42, 0.012, CLEAR);
    b.box(at(0, y + 0.82, z + 0.02), w, 0.02, 0.03, BRASS);
    till(b, -w / 6, y, z - 0.08); till(b, w / 6, y, z - 0.08);
    b.lathe(at(0, 1.78, z0 + 0.02, Math.PI / 2), [[0.86, 0], [0.86, 0.07], [0.78, 0.09], [0.76, 0.05], [0.68, 0.05], [0.66, 0.15], [0.3, 0.17], [0.28, 0.2], [0, 0.2]], { color: '#8f9496', metal: 0.95, rough: 0.28 }, 64);
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; b.lathe(at(Math.sin(a) * 0.72, 1.78 + Math.cos(a) * 0.72, z0 + 0.06, Math.PI / 2), [[0.028, 0], [0.028, 0.05], [0.02, 0.06], [0, 0.06]], STEEL, 14); }
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; b.tube([V(0, 1.78, z0 + 0.27), V(Math.sin(a) * 0.24, 1.78 + Math.cos(a) * 0.24, z0 + 0.27)], 0.014, BRASS, 10, 2); b.ball(Math.sin(a) * 0.25, 1.78 + Math.cos(a) * 0.25, z0 + 0.27, 0.026, BRASS, 14); }
    b.lathe(at(0, 1.78, z0 + 0.2, Math.PI / 2), [[0.05, 0], [0.05, 0.06], [0.03, 0.09], [0, 0.09]], BRASS, 24); b.add(new THREE.TorusGeometry(0.16, 0.012, 8, 40), at(0, 1.78, z0 + 0.27), BRASS);
    b.box(at(0.98, 1.78, z0 + 0.06), 0.16, 1.1, 0.1, { color: '#6f7476', metal: 0.9, rough: 0.35 });
  }
  // křesla u východní zdi, mezi nimi stolek s lampou
  for (const q of [-1, 0.8]) armchair(b, W / 2 - 0.6, q, -Math.PI / 2, style === 'hotel' ? '#4b5b45' : '#38485a');
  const tx = W / 2 - 0.22, tz = -0.1; b.lathe(at(tx, 0, tz), [[0.1, 0], [0.1, 0.02], [0.018, 0.04], [0.018, 0.5], [0.16, 0.52], [0.165, 0.54], [0, 0.541]], trim, 28);
  b.lathe(at(tx, 0.541, tz), [[0.05, 0], [0.055, 0.02], [0.02, 0.05], [0.035, 0.12], [0.012, 0.2], [0.01, 0.24]], BRASS, 20); b.lathe(at(tx, 0.74, tz), [[0.13, 0], [0.085, 0.15]], { color: '#f3dcae', wood: -0.3, rough: 0.8, glow: 0.8 }, 28); b.lathe(at(tx, 0.74, tz), [[0.128, 0.001], [0.083, 0.149]].reverse() as [number, number][], { color: '#f3dcae', rough: 0.8, glow: 0.9 }, 28);
  const lamps: Lamp[] = [{ x: tx - 0.05, y: 0.98, z: tz, power: 0.9 }];
  rug(b, 0, 0.6, Math.min(W * 0.42, 3.6), Math.min(D * 0.42, 5));
  for (const s of [-1, 1]) plant(b, s * (W / 2 - 0.27), D / 2 - 0.27, 1.3);
  for (let k = 0, n = Math.max(2, Math.round(D / 5)); k < n; k++) { const q = -D / 2 + 2.2 + k * (D - 3.6) / (n - 1); globe(lampB, 0, 2.55, q, H); lamps.push({ x: 0, y: 2.45, z: q, power: 10 }); }
  return lamps;
}
export function flowers(b: UltraBuilder, x: number, y: number, z: number, size = 1): void {
  b.lathe(at(x, y, z), ([[0, 0], [0.05, 0], [0.075, 0.08], [0.05, 0.19], [0.06, 0.22], [0.05, 0.22], [0.04, 0.18], [0, 0.17]] as [number, number][]).map(([r, h]): [number, number] => [r * (0.4 + 0.6 * size), h * (0.4 + 0.6 * size)]), { color: '#41606a', rough: 0.12 }, 24);
  for (let i = 0; i < 24 * size; i++) {
    const a = i * 2.4, r = 0.03 + 0.17 * size * Math.sqrt((i + 0.5) / (24 * size)), h = 0.5 * (0.4 + 0.6 * size) - r * 0.9 + 0.05 * b.rnd(), c = V(x + Math.sin(a) * r, y + h, z + Math.cos(a) * r);
    b.tube([V(x, y + 0.18 * (0.4 + 0.6 * size), z), V(x + Math.sin(a) * r * 0.5, y + 0.3 * (0.4 + 0.6 * size), z + Math.cos(a) * r * 0.5), c], 0.0028, { color: '#4a6b38', rough: 0.7 }, 5, 6);
    const color = ['#e9e0d2', '#c9646c', '#e4b7a8', '#f1ead9'][i % 4]; b.ball(c.x, c.y, c.z, 0.022, { color, rough: 0.7 }, 8);
    for (let k = 0; k < 7; k++) { const q = k / 7 * 6.283; b.add(new THREE.SphereGeometry(0.018, 7, 5), at(c.x, c.y, c.z, -0.5 * Math.cos(a), 0, 0.5 * Math.sin(a)).multiply(at(Math.sin(q) * 0.024, 0.004, Math.cos(q) * 0.024)).multiply(new THREE.Matrix4().makeScale(1, 0.5, 1)), { color, rough: 0.75 }); }
  }
}

function fastFood(p: Parts, lampB: UltraBuilder, W: number, D: number, H: number, pal: Palette): Lamp[] {
  const b = p.solid, z = -D / 2 + 1.5, z0 = -D / 2, w = W / 2, y = 1.12, front = z + 0.37, tile: Surface = { color: '#e7e2d4', rough: 0.12 };
  b.box(at(0, 0.52, z), w - 0.02, 1.0, 0.72, { color: pal.trim, rough: 0.5 }); b.box(at(0, 1.095, z), w + 0.12, 0.05, 0.92, STEEL);
  // čelo z lesklých obdélníkových obkladaček
  for (let r = 0; r < 9; r++) for (let x = -w / 2 + (r % 2 ? 0.1 : 0.2), k = 0; x < w / 2 - 0.05; x += 0.2, k++) b.box(at(x, 0.155 + r * 0.1, front + 0.006), Math.min(0.194, 2 * (w / 2 - Math.abs(x))), 0.094, 0.014, { ...tile, color: (k + r) % 7 === 3 ? '#a63b2a' : ['#e7e2d4', '#ded8c8', '#ece8dc'][(k * 3 + r) % 3] });
  b.box(at(0, 0.06, front + 0.01), w, 0.1, 0.02, BLACK);
  // válečkový gril s klobásami pod sklem
  const gx = -0.95; b.box(at(gx, y + 0.06, z), 0.9, 0.12, 0.5, STEEL);
  for (let i = 0; i < 7; i++) b.add(new THREE.CylinderGeometry(0.018, 0.018, 0.84, 14), at(gx, y + 0.14, z - 0.2 + i * 0.066, 0, 0, Math.PI / 2), { color: '#c8cbcc', metal: 0.95, rough: 0.18 });
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) if (b.rnd() < 0.85) b.add(new THREE.CapsuleGeometry(0.0175, 0.2, 6, 14), at(gx + s * 0.2, y + 0.166, z - 0.167 + i * 0.066, 0, 0, Math.PI / 2), { color: ['#8d3f1f', '#a14e26', '#7c3318'][i % 3], rough: 0.25 });
  p.glass.box(at(gx, y + 0.36, z + 0.24, -0.25), 0.9, 0.36, 0.006, CLEAR); for (const s of [-1, 1]) b.tube([V(gx + s * 0.44, y + 0.12, z + 0.23), V(gx + s * 0.44, y + 0.5, z + 0.15)], 0.009, STEEL, 8, 2);
  // trdelníky na válcích
  for (let i = 0; i < 4; i++) { const x = w / 2 - 0.75 + i * 0.15; b.box(at(x, y + 0.01, z + 0.1), 0.13, 0.02, 0.3, { color: '#a57c52', rough: 0.6 }); for (let k = 0; k < 7; k++) b.add(new THREE.TorusGeometry(0.036, 0.0135, 9, 22), at(x, y + 0.075, z - 0.01 + k * 0.024, 0, 0, 0.1), { color: k % 2 ? '#b67631' : '#c4883f', wood: -0.8, rough: 0.65 }); }
  till(b, 0.35, y, z - 0.02);
  // zadní stěna: obkladačky, pracovní deska, fritéza, digestoř, výčep limonád
  for (let r = 0; r < 14; r++) for (let x = -W / 2 + (r % 2 ? 0.1 : 0.2); x < W / 2; x += 0.2) b.box(at(x, 1.05 + r * 0.1, z0 + 0.008), 0.194, 0.094, 0.012, { ...tile, color: ['#e7e2d4', '#ded8c8', '#ece8dc'][Math.floor(b.rnd() * 3)] });
  b.box(at(0, 0.45, z0 + 0.15), w + 1, 0.86, 0.28, STEEL); b.box(at(0, 0.9, z0 + 0.16), w + 1.04, 0.04, 0.32, STEEL);
  for (let x = -w / 2 - 0.2; x < w / 2 + 0.3; x += 0.62) { b.box(at(x, 0.46, z0 + 0.296), 0.58, 0.72, 0.012, { color: '#aeb2b3', metal: 0.9, rough: 0.32 }); b.box(at(x, 0.76, z0 + 0.312), 0.3, 0.018, 0.02, IRON); }
  b.box(at(-1.2, 2.25, z0 + 0.17, 0.12), 1.6, 0.42, 0.3, STEEL); b.box(at(-1.2, 2.04, z0 + 0.2), 1.5, 0.02, 0.24, { color: '#53585a', metal: 0.7, rough: 0.5 });
  for (const x of [-1.5, -0.95]) { b.box(at(x, 0.98, z0 + 0.17), 0.42, 0.13, 0.26, STEEL); b.box(at(x, 1.047, z0 + 0.17), 0.36, 0.004, 0.2, { color: '#c08a2a', rough: 0.05 }); b.tube([V(x, 1.06, z0 + 0.24), V(x, 1.12, z0 + 0.36), V(x, 1.13, z0 + 0.44)], 0.009, IRON, 8, 8); }
  b.box(at(1.3, 1.24, z0 + 0.17), 0.7, 0.62, 0.28, { color: '#8c2a22', rough: 0.22 }); b.box(at(1.3, 0.94, z0 + 0.2), 0.7, 0.03, 0.3, IRON);
  for (let i = 0; i < 4; i++) { b.lathe(at(1.05 + i * 0.165, 1.13, z0 + 0.33, Math.PI), [[0.012, 0], [0.018, 0.03], [0.02, 0.07], [0, 0.07]], STEEL, 12); b.box(at(1.05 + i * 0.165, 1.33, z0 + 0.315), 0.13, 0.16, 0.006, { color: ['#c9791f', '#7fae3f', '#c94f6a', '#e4d15a'][i], rough: 0.3, glow: 0.35 }); }
  for (let i = 0; i < 5; i++) for (let k = 0; k < 9; k++) b.lathe(at(0.45 + (i % 5) * 0.09, 0.92 + k * 0.012, z0 + 0.17), [[0.028, 0], [0.038, 0.09], [0.04, 0.092]], { color: '#e9e4d6', rough: 0.6 }, 12);
  // světelné tabule s obrázky jídla
  for (const [i, x] of [-1.55, 0, 1.55].entries()) {
    const m = at(x, 2.68, z0 + 0.12, 0.12); b.box(m, 1.42, 0.62, 0.05, BLACK); b.box(m.clone().multiply(at(0, 0, 0.027)), 1.34, 0.55, 0.004, { color: ['#d9b26a', '#e2d3ad', '#c9835a'][i], rough: 0.4, glow: 0.55 });
    for (const k of [-0.42, 0, 0.42]) {
      const q = (dx: number, dy: number, dz: number, rz = 0) => m.clone().multiply(at(k + dx, dy, 0.032 + dz, 0, 0, rz));
      b.add(new THREE.CircleGeometry(0.16, 28), q(0, 0, 0), { color: '#f3ead4', rough: 0.4, glow: 0.45 });
      if (i === 0) { b.add(new THREE.CapsuleGeometry(0.04, 0.17, 5, 12), q(0, 0.01, 0.004, 1.2).multiply(new THREE.Matrix4().makeScale(1, 1, 0.15)), { color: '#c99550', rough: 0.4, glow: 0.4 }); b.add(new THREE.CapsuleGeometry(0.022, 0.2, 5, 12), q(0, 0.02, 0.01, 1.2).multiply(new THREE.Matrix4().makeScale(1, 1, 0.15)), { color: '#8a3518', rough: 0.4, glow: 0.4 }); }
      else if (i === 1) for (let t = 0; t < 6; t++) b.add(new THREE.TorusGeometry(0.052, 0.013, 6, 20), q(0, -0.07 + t * 0.028, 0.004).multiply(new THREE.Matrix4().makeScale(1, 0.4, 0.2)), { color: t % 2 ? '#a86526' : '#c4883f', rough: 0.4, glow: 0.4 });
      else { b.box(q(0, -0.02, 0.004), 0.09, 0.17, 0.004, { color: ['#c9791f', '#7fae3f', '#c94f6a'][Math.round(k / 0.42) + 1], rough: 0.4, glow: 0.45 }); b.box(q(0.02, 0.1, 0.004, -0.2), 0.012, 0.12, 0.004, { color: '#a5392b', rough: 0.4, glow: 0.4 }); }
    }
  }
  // stolky na stání
  for (const x of [-W * 0.3, W * 0.3]) {
    b.lathe(at(x, 0, 1.5), [[0, 0], [0.26, 0], [0.265, 0.012], [0.05, 0.03], [0.03, 0.05], [0.03, 1.03], [0.12, 1.05], [0, 1.05]], STEEL, 32);
    b.board(at(x, 1.07, 1.5, Math.PI / 2), 0.6, 0.6, 0.035, { color: '#b28a5c', rough: 0.35 }, 0.08); b.box(at(x, 1.07, 1.5), 0.61, 0.028, 0.61, { color: '#3a3431', rough: 0.4 });
    for (const [k, c] of [[-0.05, '#a3221c'], [0.05, '#d1a21f']] as const) b.lathe(at(x + k, 1.088, 1.38), [[0, 0], [0.028, 0], [0.03, 0.02], [0.03, 0.13], [0.012, 0.15], [0.005, 0.185], [0, 0.185]], { color: c, rough: 0.3 }, 16);
    b.box(at(x + 0.17, 1.13, 1.38), 0.1, 0.085, 0.12, STEEL); b.box(at(x + 0.17, 1.175, 1.38), 0.085, 0.02, 0.1, { color: '#f1ede2', wood: -0.5, rough: 0.9 });
    b.box(at(x - 0.08, 1.092, 1.6, 0, 0.3), 0.2, 0.004, 0.13, { color: '#e2d8c2', wood: -0.6, rough: 0.9 }); b.add(new THREE.CapsuleGeometry(0.026, 0.13, 6, 12), at(x - 0.08, 1.115, 1.6, 0, 0.3, Math.PI / 2), { color: '#c58f49', wood: -0.6, rough: 0.7 }); b.add(new THREE.CapsuleGeometry(0.014, 0.17, 6, 12), at(x - 0.08, 1.135, 1.6, 0, 0.3, Math.PI / 2), { color: '#8d3f1f', rough: 0.25 });
  }
  const lamps = panels(lampB, W, D, H, 7);
  return lamps;
}

/** zařídí místnost, vrátí světla */
export function shopFurniture(p: Parts, lampB: UltraBuilder, style: ShopStyle, W: number, D: number, H: number): Lamp[] {
  const b = p.solid, pal = PALETTES[style], south = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, D / 2);
  if (style === 'fast_food') return fastFood(p, lampB, W, D, H, pal);
  if (style === 'hotel' || style === 'bank') return lobby(p, lampB, style, W, D, H, pal);
  const len = D * 0.5, bw = Math.min(W * 0.62, W - 1);
  for (const x of [-W / 3.5, 0, W / 3.5]) gondola(b, x, len, style);
  shopCounter(p, style, W, -D / 2 + 1.5, pal); wallShelves(b, D, bw, style);
  // jižní stěna vedle dveří: chladicí skříně, na druhé straně košíky nebo kosmetika (místní x míří na západ)
  const fw = W / 2 - 1.55;
  if (style === 'shop') {
    fridge(p, south, -(1.2 + fw / 2), fw);
    for (let i = 0; i < 7; i++) for (const s of [0]) { const m = south.clone().multiply(at(1.55 + s, 0.05 + i * 0.075, 0.19)); b.box(m, 0.42, 0.012, 0.28, { color: '#8f2f26', rough: 0.4 }); for (const k of [-1, 1]) { b.box(m.clone().multiply(at(k * 0.21, 0.09, 0, 0, 0, -k * 0.08)), 0.01, 0.19, 0.29, { color: '#a5392b', rough: 0.4 }); b.box(m.clone().multiply(at(0, 0.09, k * 0.145, k * 0.08)), 0.42, 0.19, 0.01, { color: '#a5392b', rough: 0.4 }); } }
    // stojan s pohlednicemi
    const px = Math.min(W / 2 - 0.5, 2.6); b.tube([V(-px, 0, D / 2 - 0.2), V(-px, 1.8, D / 2 - 0.2)], 0.014, STEEL, 8, 2); b.lathe(at(-px, 0, D / 2 - 0.2), [[0, 0], [0.16, 0], [0.16, 0.014], [0.02, 0.03]], STEEL, 24);
    for (let r = 0; r < 6; r++) for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, m = at(-px, 0.65 + r * 0.2, D / 2 - 0.2, 0, a).multiply(at(0, 0, 0.13, -0.18)); b.box(m, 0.115, 0.16, 0.004, { color: '#f0ebdd', rough: 0.4 }); b.box(m.clone().multiply(at(0, 0.02, 0.0025)), 0.1, 0.1, 0.001, { color: ['#7da3b8', '#c98f5a', '#6f8f5c', '#a85d4a', '#d8c08a', '#4f6480'][(r + k * 2) % 6], rough: 0.3 }); b.box(m.clone().multiply(at(0.01, -0.005, 0.0032)), 0.05, 0.05, 0.001, { color: ['#7a4230', '#5a6b48', '#c9b48a'][(r + k) % 3], rough: 0.4 }); }
  } else for (const s of [-1, 1]) {
    const m = south.clone().multiply(at(s * (1.2 + fw / 2), 0, 0)); b.box(m.clone().multiply(at(0, 1.05, 0.02)), fw, 2.0, 0.03, { color: '#c9d9d5', rough: 0.5 });
    for (const k of [-1, 1]) b.box(m.clone().multiply(at(k * fw / 2, 1.05, 0.15)), 0.03, 2.0, 0.28, WHITE);
    for (const y of [0.12, 0.5, 0.88, 1.26, 1.64]) { const q = m.clone().multiply(at(0, y, 0.16)); b.box(q.clone().multiply(at(0, -0.012, 0)), fw, 0.022, 0.27, WHITE); rail(b, q.clone().multiply(at(0, -0.008, 0.139)), fw, '#4f8f86'); row(b, q, -fw / 2, fw / 2, 0.27, 0.32, 'pharmacy', 1); }
    b.box(m.clone().multiply(at(0, 2.03, 0.16)), fw + 0.04, 0.04, 0.3, WHITE);
  }
  if (style === 'pharmacy') for (const [cw, ch] of [[0.46, 0.15], [0.15, 0.46]]) b.box(at(0, 3.02, -D / 2 + 0.06), cw, ch, 0.05, { color: '#3fb27a', rough: 0.3, glow: 1.1 });
  return panels(lampB, W, D, H, 8);
}
