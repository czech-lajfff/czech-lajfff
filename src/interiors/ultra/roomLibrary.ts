// Barokní knihovní sál Klementina v Ultra: skříně se zlacenými tordovanými sloupy, tisíce svazků, kovaný ochoz, glóby
// a malovaná klenba. Rozměry, vstup a šňůra odpovídají běžné podobě (interiors/klementinumLibrary.ts). Malba je vlastní
// ornament a nebe v iluzivním rámu, ne kopie skutečné fresky.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import { KLEMENTINUM_HALL } from '../klementinumPlan';
import { twisted } from './roomChurch';
import type { Lamp, Parts } from './roomFurniture';
import { globeBall, moulding, rope } from './roomMuseum';
import { BRASS, IRON, V } from './roomShell';

const { length: L, width: W, springHeight: SPRING, crownHeight: CROWN } = KLEMENTINUM_HALL;
const WOOD: Surface = { color: '#6b4226', rough: 0.3 }, DARK: Surface = { color: '#4a2d1a', rough: 0.34 }, GILT: Surface = { color: '#d2a24a', metal: 0.88, rough: 0.28 }, WALL: Surface = { color: '#e6d9bf', wood: -0.7, rough: 0.9 };
/** skříně: začátek, rozteč a počet polí; lože polic a čelo ochozu (vzdálenost od osy sálu) */
const Z0 = -17.25, BAY = 2.22, BAYS = 15, FACE = 3.86, RAIL = 3.25, GALLERY = 5.86;
const vaultY = (x: number) => SPRING + (CROWN - SPRING) * Math.sqrt(Math.max(0, 1 - (x / (W / 2)) ** 2));

/** kus malby přilepený na klenbu: obdélník v souřadnicích (příčný úhel, z) nebo libovolný obrys; `lift` vrství barvy */
function paint(b: UltraBuilder, points: readonly (readonly [number, number])[], lift: number, color: string, s: Partial<Surface> = {}): void {
  const g = new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)))).toNonIndexed(), src = g.getAttribute('position'), pos: number[] = [], nor: number[] = [];
  const n = (x: number) => { const k = Math.min(0.995, Math.abs(x / (W / 2))) * Math.sign(x), l = V(-(CROWN - SPRING) * k / Math.sqrt(1 - k * k) / (W / 2), -1, 0); return l.normalize(); };
  // trojúhelníky se dělí, aby kopírovaly oblouk
  const split = (t: [number, number][], depth: number): void => {
    const [a, c, d] = t, e = [[a, c], [c, d], [d, a]].map(([p, q]) => Math.abs(p[0] - q[0])), m = e.indexOf(Math.max(...e));
    if (depth && e[m] > 0.45) { const [p, q, r] = [t[m], t[(m + 1) % 3], t[(m + 2) % 3]], h: [number, number] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; split([p, h, r], depth - 1); split([h, q, r], depth - 1); return; }
    for (const [x, z] of t) { const v = n(x); pos.push(x + v.x * lift, vaultY(x) + v.y * lift, z); nor.push(v.x, v.y, v.z); }
  };
  for (let i = 0; i < src.count; i += 3) split([0, 1, 2].map((k) => [src.getX(i + k), src.getY(i + k)] as [number, number]), 7);
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  b.add(o, new THREE.Matrix4(), { color, wood: -0.35, rough: 0.92, ...s });
}
const rect = (x0: number, x1: number, z0: number, z1: number): [number, number][] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const oval = (cx: number, cz: number, rx: number, rz: number, n = 40, wave = 0, k = 0): [number, number][] => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, r = 1 + wave * Math.sin(a * k); return [cx + Math.cos(a) * rx * r, cz + Math.sin(a) * rz * r]; });

function fresco(b: UltraBuilder): void {
  const half = W / 2 - 0.02, n = 5, step = L / n, mix = (a: string, c: string, t: number) => `#${new THREE.Color(a).lerp(new THREE.Color(c), t).getHexString()}`;
  paint(b, rect(-half, half, -L / 2, L / 2), 0, '#d9c7a0');
  for (let i = 0; i < n; i++) {
    const zc = -L / 2 + (i + 0.5) * step;
    // iluzivní pas mezi poli s kazetami a růžicemi
    for (const e of [-1, 1]) {
      const z = zc + e * (step / 2 - 0.42);
      paint(b, rect(-half, half, z - 0.4, z + 0.4), 0.004, '#b99a6c'); paint(b, rect(-half, half, z - 0.4, z - 0.34), 0.008, '#e9d9b4'); paint(b, rect(-half, half, z + 0.34, z + 0.4), 0.008, '#7d623f');
      for (let k = -6; k <= 6; k++) { const x = k * 0.68; paint(b, rect(x - 0.27, x + 0.27, z - 0.27, z + 0.27), 0.008, '#8c6c46'); paint(b, rect(x - 0.23, x + 0.27, z - 0.23, z + 0.27), 0.012, '#cbb083'); for (let p = 0; p < 6; p++) { const a = p * Math.PI / 3; paint(b, oval(x + 0.02 + Math.cos(a) * 0.1, z + 0.02 + Math.sin(a) * 0.1, 0.06, 0.06, 10), 0.016, '#ecd9a8'); } paint(b, oval(x + 0.02, z + 0.02, 0.05, 0.05, 10), 0.02, '#b98a3a', { metal: 0.6, rough: 0.4 }); }
    }
    // boční pole s vázami a festony
    for (const e of [-1, 1]) for (const f of [-1, 1]) {
      const x = e * 3.45, z = zc + f * 1.45, flip = (p: [number, number][]) => p.map(([u, w]) => [x + e * u, z + w] as [number, number]);
      paint(b, rect(x - 0.95, x + 0.95, z - 1.15, z + 1.15), 0.004, '#a4744f'); paint(b, rect(x - 0.86, x + 0.86, z - 1.06, z + 1.06), 0.008, f * e > 0 ? '#6f8f8a' : '#b5695a');
      paint(b, flip([[0.5, -0.16], [0.5, 0.16], [0.3, 0.12], [0.22, 0.26], [-0.02, 0.32], [-0.14, 0.2], [-0.14, -0.2], [-0.02, -0.32], [0.22, -0.26], [0.3, -0.12]]), 0.012, '#d8b567'); paint(b, flip([[0.45, -0.05], [0.45, 0.12], [0.2, 0.2], [0, 0.26], [-0.08, 0.1], [0.1, 0.02]]), 0.016, '#f0d998');
      for (let k = 0; k < 11; k++) paint(b, oval(x + e * (-0.28 - 0.18 * Math.sin(k * 1.9)), z + (k - 5) * 0.085, 0.085, 0.085, 9, 0.2, 4), 0.016 + k * 0.0004, ['#d9695a', '#f1dfc0', '#e0a94a', '#7e9a58'][k % 4]);
    }
    // vlastní nebe v oválném rámu: stupňovaná obloha, oblaka a zlaté slunce
    const rx = 2.25, rz = 2.75;
    paint(b, oval(0, zc, rx + 0.34, rz + 0.34, 64), 0.006, '#7a5b39'); paint(b, oval(0, zc, rx + 0.3, rz + 0.3, 64), 0.01, '#e4cf9c'); paint(b, oval(0, zc, rx + 0.16, rz + 0.16, 64), 0.014, '#a9803f', { metal: 0.6, rough: 0.4 }); 
    for (let k = 0; k < 10; k++) { const t = k / 10; paint(b, oval(0, zc, rx * (1 - t * 0.93), rz * (1 - t * 0.93), 56), 0.018 + k * 0.003, mix(i % 2 ? '#5f8fb5' : '#6f97a8', '#f6e2b2', t ** 1.3)); }
    for (let k = 0; k < 26; k++) { const a = b.rnd() * Math.PI * 2, r = 0.45 + b.rnd() * 0.42, cx = Math.cos(a) * rx * r, cz = zc + Math.sin(a) * rz * r, s = 0.22 + b.rnd() * 0.22; for (let j = 0; j < 4; j++) { const ox = (b.rnd() - 0.5) * s * 1.6, oz = (b.rnd() - 0.5) * s * 1.6; paint(b, oval(cx + ox * 0.8, cz + oz * 0.8, s * 0.62, s * 0.55, 14), 0.05 + (k * 4 + j) * 0.0004, ['#f4e6cd', '#e8cdb0', '#cfd4d3', '#f8efdd'][j]); } }
    for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12, l = k % 2 ? 1.05 : 0.75; paint(b, [[Math.cos(a - 0.06) * 0.3, zc + Math.sin(a - 0.06) * 0.3], [Math.cos(a) * l, zc + Math.sin(a) * l], [Math.cos(a + 0.06) * 0.3, zc + Math.sin(a + 0.06) * 0.3]], 0.1, '#d9a53f', { metal: 0.6, rough: 0.35 }); }
    paint(b, oval(0, zc, 0.3, 0.3, 28), 0.104, '#f3cf73', { metal: 0.4, rough: 0.35 });
    // ptáci v letu
    for (let k = 0; k < 5; k++) { const a = b.rnd() * 6, x = Math.cos(a) * 1.35, z = zc + Math.sin(a) * 1.7; for (const e of [-1, 1]) paint(b, [[x, z], [x + e * 0.11, z - 0.07], [x + e * 0.24, z + 0.01], [x + e * 0.11, z - 0.035]], 0.106, '#4d4640'); }
  }
}

function floor(b: UltraBuilder): void {
  b.box(at(0, -0.03, 0), W, 0.04, L, { color: '#6d6251', rough: 0.9 });
  const s = 0.62, d = s * Math.SQRT1_2, g = new THREE.PlaneGeometry(s - 0.005, s - 0.005).rotateX(-Math.PI / 2).rotateY(Math.PI / 4), inner = 2.95;
  for (let i = -8; i <= 8; i++) for (let k = -46; k <= 46; k++) {
    if ((i + k) % 2) continue;
    const x = i * d, z = k * d; if (Math.abs(x) > inner - d + 0.02 || Math.abs(z) > L / 2 - d - 0.3) continue;
    const t = 0.92 + b.rnd() * 0.14; b.add(g, at(x, 0.03, z), { color: ['#d8c9aa', '#a5705a', '#d8c9aa', '#6f6a62'][((i % 4) + 4) % 4], wood: -0.7, rough: 0.12 }, () => t);
  }
  b.box(at(0, 0.024, 0), inner * 2, 0.004, L - 0.6, { color: '#cdbd9c', wood: -0.6, rough: 0.16 });
  for (const e of [-1, 1]) { b.box(at(e * (inner + 0.12), 0.026, 0), 0.24, 0.01, L, { color: '#5b5348', wood: -0.6, rough: 0.14 }); b.box(at(e * (inner + 0.99), 0.024, 0), 1.5, 0.01, L, { color: '#c9b894', wood: -0.6, rough: 0.18 }); }
}

/** svazek: hřbet s vazy a štítkem, čelem k ose sálu */
function books(b: UltraBuilder, side: number, z0: number, z1: number, y: number, room: number): void {
  const spine = new THREE.CylinderGeometry(0.5, 0.5, 1, 7, 1, true, -Math.PI / 2, Math.PI), top = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), label = new THREE.PlaneGeometry(1, 1), turn = side > 0 ? -Math.PI / 2 : Math.PI / 2;
  const cream = ['#e6dcc2', '#ddd0b0', '#efe6d0', '#d3c39d'], leather = ['#7a4328', '#5d2f1f', '#8f5a34', '#4a3524', '#6e2a24', '#39453a'];
  for (let z = z0 + 0.03; z < z1 - 0.05;) {
    const run = 3 + Math.floor(b.rnd() * 9), set = b.rnd() < 0.62 ? cream[Math.floor(b.rnd() * 4)] : leather[Math.floor(b.rnd() * 6)], w0 = 0.036 + b.rnd() * 0.045, h0 = room * (0.62 + b.rnd() * 0.24), red = b.rnd() < 0.6;
    for (let i = 0; i < run && z < z1 - 0.05; i++) {
      const w = Math.min(w0 * (0.94 + b.rnd() * 0.12), z1 - z), h = h0 * (0.985 + b.rnd() * 0.03), x = side * (FACE + 0.055 + b.rnd() * 0.012), t = 0.86 + b.rnd() * 0.24, c = z + w / 2, s: Surface = { color: set, wood: -0.5, rough: 0.62 };
      b.add(spine, at(x, y + h / 2, c, 0, turn).multiply(new THREE.Matrix4().makeScale(w * 0.98, h, 0.03)), s, () => t);
      b.add(top, at(x + side * 0.08, y + h, c).multiply(new THREE.Matrix4().makeScale(0.16, 1, w * 0.96)), { color: '#cdbb93', rough: 0.9 }, () => 0.7);
      b.add(label, at(x - side * 0.0165, y + h * 0.76, c, 0, turn).multiply(new THREE.Matrix4().makeScale(w * 0.62, h * 0.1, 1)), red ? { color: '#a03328', rough: 0.6 } : { ...GILT, rough: 0.4 });
      if (b.rnd() < 0.4) b.add(label, at(x - side * 0.0165, y + h * 0.2, c, 0, turn).multiply(new THREE.Matrix4().makeScale(w * 0.62, 0.006, 1)), GILT);
      z += w + 0.001;
    }
    if (b.rnd() < 0.12) z += 0.05 + b.rnd() * 0.1;
  }
}

function cases(b: UltraBuilder, solid: UltraBuilder): void {
  const mid = Z0 + BAY * BAYS / 2, len = BAY * BAYS + 0.4;
  for (const side of [-1, 1]) {
    const X = (d: number) => side * d;
    b.box(at(X(4.42), 4.0, mid), 0.06, 8, len, { ...DARK, wood: 0, color: '#2f1d11' });
    // police, sokl s výplněmi, římsa pod ochozem a horní korunní římsa
    const shelves = [[0.62, 0.8], [1.52, 0.86], [2.46, 0.9], [3.44, 0.88], [4.4, 0.8]], upper = [[6.02, 0.86], [6.96, 0.82]];
    for (const [y] of [...shelves, ...upper]) { b.board(at(X(4.14), y - 0.02, mid, Math.PI / 2, 0, Math.PI / 2), len, 0.56, 0.035, WOOD); b.box(at(X(FACE - 0.012), y - 0.02, mid), 0.008, 0.02, len, GILT); }
    b.box(at(X(4.1), 0.3, mid), 0.6, 0.56, len, { ...DARK, wood: 0 }); b.board(at(X(3.78), 0.09, mid, 0, Math.PI / 2), len, 0.16, 0.06, DARK); b.board(at(X(3.78), 0.55, mid, 0, Math.PI / 2), len, 0.08, 0.05, WOOD);
    for (const [y, d, h, s] of [[5.36, 3.72, 0.16, WOOD], [5.5, 3.6, 0.12, DARK], [5.6, 3.5, 0.08, GILT], [5.7, 3.42, 0.12, WOOD], [8.02, 3.8, 0.14, WOOD], [8.13, 3.68, 0.08, GILT], [8.22, 3.6, 0.1, WOOD]] as const) b.box(at(X((d + 4.45) / 2), y, mid), 4.45 - d, h, len, { ...s, wood: 0 });
    // ochoz: podlaha, spodní pohled, okraj
    b.box(at(X((RAIL - 0.05 + 4.4) / 2), GALLERY - 0.06, mid), 4.4 - RAIL + 0.05, 0.12, len, { ...WOOD, wood: 0 }); b.box(at(X(RAIL - 0.07), GALLERY - 0.05, mid), 0.03, 0.1, len, GILT);
    for (let i = 0; i <= BAYS; i++) {
      const z = Z0 + i * BAY;
      b.board(at(X(4.12), 2.95, z, 0, 0, Math.PI / 2), 4.8, 0.62, 0.09, WOOD); b.board(at(X(3.83), 2.95, z, 0, Math.PI / 2, Math.PI / 2), 4.8, 0.2, 0.04, WOOD); b.board(at(X(4.12), 6.95, z, 0, 0, Math.PI / 2), 2.05, 0.6, 0.08, WOOD); b.board(at(X(3.83), 6.95, z, 0, Math.PI / 2, Math.PI / 2), 2.05, 0.16, 0.035, WOOD);
      // tordovaný sloup nese ochoz, na něm konzola a nad ním pilastr horního patra
      b.box(at(X(3.5), 0.35, z), 0.36, 0.7, 0.36, { ...DARK, wood: 0 }); b.box(at(X(3.5), 0.72, z), 0.42, 0.05, 0.42, { ...WOOD, wood: 0 }); b.box(at(X(3.31), 0.35, z), 0.012, 0.44, 0.22, GILT);
      twisted(solid, X(3.5), z, 1.05, 3.85, 0.115, { ...WOOD, wood: 0, rough: 0.18 }); b.box(at(X(3.5), 5.35, z), 0.36, 0.06, 0.36, { ...WOOD, wood: 0 });
      b.box(at(X(3.8), 6.95, z), 0.05, 1.9, 0.12, { ...WOOD, wood: 0 }); for (const [y, r] of [[7.86, 0.07], [7.76, 0.05]]) b.add(new THREE.SphereGeometry(r, 10, 8), at(X(3.77), y, z), GILT);
      // vázy na korunní římse
      b.lathe(at(X(3.76), 8.27, z), [[0.07, 0], [0.03, 0.04], [0.09, 0.14], [0.08, 0.2], [0.03, 0.24], [0.05, 0.27], [0, 0.34]], GILT, 16);
      if (i === BAYS) continue;
      for (const [y, h] of [...shelves, ...upper]) books(solid, side, z + 0.06, z + BAY - 0.06, y, h);
      // výplň soklu a kartuše se jménem oboru nad polem (bez textu)
      const c = z + BAY / 2; b.board(at(X(3.79), 0.32, c, 0, Math.PI / 2), BAY - 0.7, 0.3, 0.03, { ...WOOD, color: '#7d5231' });
      b.lathe(at(X(3.6), 5.5, c, 0, 0, side * Math.PI / 2), [[0.16, 0], [0.15, 0.025], [0.11, 0.03], [0, 0.04]], GILT, 20); for (const e of [-1, 1]) b.tube([V(X(3.57), 5.5, c + e * 0.17), V(X(3.55), 5.57, c + e * 0.34), V(X(3.55), 5.47, c + e * 0.52), V(X(3.55), 5.53, c + e * 0.62)], 0.018, GILT, 6, 16);
      // kované zábradlí: hlavní sloupek, spirály a madlo
      const rail = X(RAIL);
      solid.box(at(rail, GALLERY + 0.42, z), 0.03, 0.84, 0.03, IRON); solid.ball(rail, GALLERY + 0.9, z, 0.045, GILT, 12);
      for (let k = 0; k < 3; k++) {
        const q = z + (k + 0.5) * BAY / 3, w = BAY / 3;
        for (const e of [-1, 1]) solid.tube(Array.from({ length: 18 }, (_, j) => { const a = j / 17 * Math.PI * 3.2, r = 0.155 * (1 - j / 19); return V(rail, GALLERY + 0.42 + e * (0.17 + Math.cos(a) * r * 0.9 - 0.02), q + e * Math.sin(a) * r); }), 0.0085, IRON, 5, 40);
        solid.add(new THREE.TorusGeometry(0.07, 0.008, 5, 20).rotateY(Math.PI / 2), at(rail, GALLERY + 0.42, q + w / 2), IRON); solid.add(new THREE.SphereGeometry(0.028, 8, 6), at(rail, GALLERY + 0.42, q), GILT);
        solid.box(at(rail, GALLERY + 0.42, q - w / 2 + 0.12), 0.012, 0.78, 0.012, IRON); solid.box(at(rail, GALLERY + 0.42, q + w / 2 - 0.12), 0.012, 0.78, 0.012, IRON);
      }
    }
    for (const [y, t, s] of [[0.06, 0.02, IRON], [0.78, 0.02, IRON], [0.85, 0.05, BRASS]] as const) solid.box(at(X(RAIL), GALLERY + y, mid), t, t * 0.8, len, s);
  }
}

/** okna v severním čele (matné světlé sklo dodá místnost podle denní doby): střed x, dolní hrana, šířka, výška k patě oblouku */
export const LIBRARY_WINDOWS = [-2.75, 2.75].map((x) => ({ x, y: 1.5, w: 1.5, h: 3.1 }));
export function libraryPanes(): THREE.BufferGeometry[] {
  return LIBRARY_WINDOWS.map(({ x, y, w, h }) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.absarc(0, h, w / 2, 0, Math.PI, false); s.lineTo(-w / 2, 0); return new THREE.ShapeGeometry(s, 20).translate(x, y, -L / 2 + 0.32); });
}

function ends(b: UltraBuilder): void {
  for (const e of [-1, 1]) {
    const z = e * (L / 2 - 0.29), ry = e > 0 ? Math.PI : 0, put = (x: number, y: number, d: number, rz = 0) => at(0, 0, z, 0, ry).multiply(at(x, y, d, 0, 0, rz));
    // čelo sahá až ke klenbě
    const s = new THREE.Shape(); s.moveTo(-W / 2, 0); s.lineTo(W / 2, 0); for (let i = 0; i <= 24; i++) { const x = W / 2 - i / 24 * W; s.lineTo(x, vaultY(x) + 0.02); } s.lineTo(-W / 2, 0);
    b.add(new THREE.ShapeGeometry(s), put(0, 0, 0), WALL);
    // portál se sloupy, rozeklaným štítem a hodinami
    for (const k of [-1, 1]) {
      for (let i = 0; i < 3; i++) { b.board(put(k * (0.18 + i * 0.36), 1.25, 0.05, Math.PI / 2), 2.45, 0.35, 0.05, WOOD); }
      for (const [y, h] of [[0.6, 0.7], [1.75, 1.1]]) { b.board(put(k * 0.55, y, 0.085), 0.72, h, 0.03, { ...WOOD, color: '#7d5231' }); for (const t of [-1, 1]) { b.box(put(k * 0.55, y + t * h / 2, 0.1), 0.74, 0.02, 0.02, GILT); b.box(put(k * 0.55 + t * 0.36, y, 0.1), 0.02, h, 0.02, GILT); } }
      b.lathe(put(k * 1.45, 0, 0.16), [[0.2, 0], [0.2, 0.45], [0.15, 0.52], [0.13, 0.6], [0.115, 2.5], [0.14, 2.54], [0.19, 2.76], [0.2, 2.8]], { color: '#8a4a3d', wood: -0.7, rough: 0.14 }, 22);
      b.tube(Array.from({ length: 9 }, (_, i) => { const t = i / 8; return V(k * (1.65 - 1.05 * t), 3.2 + 0.65 * Math.sin(t * 2.1), 0.2).applyMatrix4(put(0, 0, 0)); }), 0.08, GILT, 8, 24);
      b.add(new THREE.SphereGeometry(0.025, 10, 8), put(k * 0.1, 1.2, 0.12), BRASS);
    }
    b.box(put(0, 2.92, 0.16), 3.4, 0.24, 0.34, { ...WOOD, wood: 0 }); b.box(put(0, 3.07, 0.19), 3.6, 0.07, 0.42, GILT);
    b.lathe(put(0, 3.75, 0.08).multiply(at(0, 0, 0, Math.PI / 2)), [[0.46, 0], [0.46, 0.08], [0.4, 0.12], [0.36, 0.08], [0, 0.08]], GILT, 40); b.add(new THREE.CircleGeometry(0.35, 40), put(0, 3.75, 0.165), { color: '#f1e8d2', rough: 0.3 });
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; b.box(put(Math.sin(a) * 0.29, 3.75 + Math.cos(a) * 0.29, 0.17, -a), i % 3 ? 0.012 : 0.024, 0.07, 0.004, IRON); } b.box(put(0.06, 3.79, 0.175, -1), 0.02, 0.2, 0.004, IRON); b.box(put(-0.05, 3.86, 0.178, 0.45), 0.014, 0.28, 0.004, IRON);
    if (e < 0) for (const { x, y, w, h } of LIBRARY_WINDOWS) {
      const arc = (r: number, d: number) => [V(x - r, y, d), V(x - r, y + h / 2, d), V(x - r, y + h, d), ...Array.from({ length: 11 }, (_, i) => { const a = Math.PI * (1 - (i + 0.5) / 11); return V(x + Math.cos(a) * r, y + h + Math.sin(a) * r, d); }), V(x + r, y + h, d), V(x + r, y + h / 2, d), V(x + r, y, d)].map((v) => v.applyMatrix4(put(0, 0, 0)));
      b.tube(arc(w / 2 + 0.06, 0.05), 0.075, { ...WALL, color: '#cbb893' }, 8, 70); b.tube(arc(w / 2 - 0.02, 0.06), 0.035, { ...WOOD, wood: 0 }, 8, 70);
      for (let i = -1; i <= 1; i++) b.box(put(x + i * w / 4, y + h / 2 + (i ? 0.28 : 0.36), 0.06), i ? 0.025 : 0.06, h + (i ? 0.56 : 0.72), 0.04, { ...WOOD, wood: 0 }); for (let k = 1; k < 7; k++) b.box(put(x, y + k * h / 6, 0.06), w, k === 4 ? 0.06 : 0.025, 0.04, { ...WOOD, wood: 0 });
      b.box(put(x, y - 0.05, 0.12), w + 0.4, 0.08, 0.26, { ...WALL, color: '#cbb893' });
    }
  }
}

export function libraryShell(b: UltraBuilder): void {
  floor(b); fresco(b); ends(b);
  for (const e of [-1, 1]) b.add(new THREE.PlaneGeometry(L, SPRING), at(e * (W / 2 - 0.02), SPRING / 2, 0, 0, -e * Math.PI / 2), WALL);
  moulding(b, W, L, [[0.02, 8.2], [0.14, 8.24], [0.14, 8.3], [0.24, 8.36], [0.24, 8.42], [0, 8.46]], GILT, 0, [1, 3]);
}

/** nebeský glóbus: tmavá obloha se zlatými hvězdami a čarami souhvězdí */
function starBall(b: UltraBuilder, m: THREE.Matrix4, r: number): void {
  b.add(new THREE.SphereGeometry(r, 56, 36), m, { color: '#22395a', wood: -0.2, rough: 0.3 });
  let last: THREE.Vector3 | null = null;
  for (let i = 0; i < 110; i++) {
    const a = i * 2.39996 + Math.sin(i) * 0.4, y = 1 - 2 * (i + 0.5) / 110, q = Math.sqrt(1 - y * y), p = V(Math.cos(a) * q, y, Math.sin(a) * q).multiplyScalar(r * 1.004);
    b.add(new THREE.OctahedronGeometry(r * (0.012 + b.rnd() * 0.022)), m.clone().multiply(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)), GILT);
    if (last && last.distanceTo(p) < r * 0.7) b.tube([last.clone().applyMatrix4(m), last.clone().add(p).normalize().multiplyScalar(r * 1.006).applyMatrix4(m), p.clone().applyMatrix4(m)], r * 0.003, GILT, 4, 6);
    last = p;
  }
  for (const lat of [0, 0.41, -0.41]) b.add(new THREE.TorusGeometry(r * 1.007 * Math.cos(lat), r * 0.004, 4, 72).rotateX(Math.PI / 2), m.clone().multiply(at(0, r * 1.007 * Math.sin(lat), 0)), GILT);
}

function globes(b: UltraBuilder): void {
  for (let i = 0; i < 5; i++) {
    const z = -15 + i * 6, r = i === 2 ? 0.62 : 0.48, y = 1.24 + r, wood: Surface = { ...WOOD, wood: 0, rough: 0.2 };
    if (i % 2) starBall(b, at(0, y, z, 0.41, i), r); else globeBall(b, at(0, y, z, 0.41, i * 1.2), r);
    // meridián, horizont a stojan se čtyřmi soustruženými nohami
    b.add(new THREE.TorusGeometry(r * 1.09, 0.018, 8, 72), at(0, y, z, 0, 0.5), BRASS);
    for (const f of [1, -1]) b.add(new THREE.RingGeometry(r * 1.13, r * 1.36, 72).rotateX(-f * Math.PI / 2), at(0, y + f * 0.02, z), { ...wood, color: f > 0 ? '#c9a468' : '#5f3b22' });
    b.add(new THREE.CylinderGeometry(r * 1.36, r * 1.36, 0.04, 72, 1, true), at(0, y, z), wood); b.add(new THREE.TorusGeometry(r * 1.36, 0.012, 6, 72).rotateX(Math.PI / 2), at(0, y + 0.02, z), GILT);
    const h = y - 0.09;
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2, x = Math.cos(a) * r * 1.22, q = z + Math.sin(a) * r * 1.22; b.lathe(at(x, 0.03, q), [[0.05, 0], [0.065, 0.05], [0.035, 0.1], [0.06, h * 0.25], [0.03, h * 0.32], [0.05, h * 0.4], [0.045, h * 0.7], [0.028, h * 0.76], [0.05, h * 0.85], [0.03, h * 0.92], [0.045, h]], wood, 18); b.tube([V(x, 0.3, q), V(x * 0.5, 0.36, (q + z) / 2), V(0, 0.32, z)], 0.028, wood, 8, 10); }
    b.lathe(at(0, 0.18, z), [[0, 0], [0.09, 0.02], [0.05, 0.08], [0.1, 0.16], [0.05, 0.24], [0.02, 0.36], [0, 0.4]], GILT, 24); b.tube([V(0, 0.5, z), V(0, (y - r) * 0.8, z), V(0, y - r * 1.08, z)], 0.02, BRASS, 8, 4);
  }
}

export function libraryFurniture(parts: Parts, lit: UltraBuilder): (Lamp & { range: number })[] {
  const b = parts.solid, lamps: (Lamp & { range: number })[] = [];
  cases(b, b); globes(b);
  for (const z of [-11.7, -3.9, 3.9, 11.7]) {
    const y = 7.2;
    rope(b, V(0, y + 0.55, z), vaultY(0)); b.lathe(at(0, y - 0.3, z), [[0, 0], [0.05, 0.03], [0.03, 0.08], [0.14, 0.2], [0.15, 0.3], [0.06, 0.42], [0.03, 0.6], [0.05, 0.8], [0, 0.88]], BRASS, 24);
    for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5, c = Math.cos(a), s = Math.sin(a); b.tube([V(c * 0.08, y - 0.02, z + s * 0.08), V(c * 0.3, y - 0.2, z + s * 0.3), V(c * 0.52, y - 0.12, z + s * 0.52), V(c * 0.58, y + 0.04, z + s * 0.58)], 0.012, BRASS, 7, 16); b.lathe(at(c * 0.58, y + 0.04, z + s * 0.58), [[0.01, 0], [0.05, 0.02], [0.018, 0.03], [0.015, 0.14], [0, 0.14]], { color: '#f0e6cc', rough: 0.5 }, 12); lit.lathe(at(c * 0.58, y + 0.185, z + s * 0.58), [[0, 0], [0.012, 0.016], [0.008, 0.04], [0, 0.06]], { color: '#ffb866', rough: 1, glow: 5 }, 8); }
    lamps.push({ x: 0, y: y - 0.35, z, power: 24, range: 13, color: '#ffca8e' });
  }
  // sloupky a sametová šňůra
  for (const x of [-1.82, 1.82]) { b.lathe(at(x, 0.03, 15.3), [[0.17, 0], [0.17, 0.02], [0.05, 0.05], [0.024, 0.08], [0.024, 0.9], [0.045, 0.92], [0.045, 0.96], [0.02, 0.98], [0, 1.06]], BRASS, 24); b.ball(x, 1.09, 15.3, 0.045, BRASS, 14); }
  b.tube(Array.from({ length: 13 }, (_, i) => { const t = i / 12 * 2 - 1; return V(t * 1.8, 0.93 - 0.24 * (1 - t * t), 15.3); }), 0.026, { color: '#8a1c26', wood: -0.9, rough: 0.95 }, 10, 60);
  for (const x of [-1.77, 1.77]) b.add(new THREE.CylinderGeometry(0.032, 0.032, 0.09, 14), at(x, 0.915, 15.3, 0, 0, Math.sign(x) * 1.1), BRASS);
  return lamps;
}
