// Obecní dům Ultra: koncertní síň s oválným barevným světlíkem, lóžemi a varhanami, vestibul a kruhový sál s malovanou kopulí.
// Řady, pódium, příčky a pohovky stojí na kolizích běžné podoby (interiors/municipalHouse.ts). Malby jsou vlastní secesní
// ornamenty a siluety, ne kopie skutečných obrazů.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import { saint } from './roomChurch';
import type { Lamp, Parts } from './roomFurniture';
import { moulding } from './roomMuseum';
import { BRASS, drape, V } from './roomShell';
import { chairs, parquet, tier } from './roomTheatre';

const IVORY: Surface = { color: '#e9dcc0', wood: -0.35, rough: 0.7 }, CREAM: Surface = { color: '#d8c5a2', wood: -0.4, rough: 0.78 }, GILT: Surface = { color: '#d0a04a', metal: 0.88, rough: 0.3 }, WALNUT: Surface = { color: '#5a3621', rough: 0.32 };
const MARBLE: Surface = { color: '#8d5b46', wood: -0.8, rough: 0.14 }, TIN: Surface = { color: '#c9ccca', metal: 0.95, rough: 0.22 }, VELVET: Surface = { color: '#7d2a2c', wood: -0.9, rough: 0.96 };
/** síň: střed, polovina šířky a délky, výška vrcholu a pokles stropu ke stěně; kruhový sál: střed a poloměr */
const MID = -4.5, HX = 11, HZ = 13.5, TOP = 14.8, DROP = 3.5, CZ = 20, R = 5.5;
const plain = (s: Surface): Surface => ({ ...s, wood: 0 });

/** díly postavené kolem počátku posune podél z */
function shifted(b: UltraBuilder, dz: number, build: () => void): void {
  const from = b.pos.length; build();
  for (let i = from + 2; i < b.pos.length; i += 3) b.pos[i] += dz;
}

/** strop: r = 1 je elipsa vepsaná stěnám, rohy sahají dál */
const vault = (a: number, r: number) => V(HX * r * Math.cos(a), TOP - DROP * r * r, MID + HZ * r * Math.sin(a));
const reach = (a: number) => 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
function vaultBand(b: UltraBuilder | null, a0: number, a1: number, r0: number, r1: number, s: Surface, lift = 0, n = 6): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= 4; j++) {
    const a = a0 + (a1 - a0) * i / n, r = Math.min(reach(a) + 0.002, r0 + (r1 - r0) * j / 4), p = vault(a, r), nn = V(-2 * DROP * p.x / HX ** 2, -1, -2 * DROP * (p.z - MID) / HZ ** 2).normalize();
    pos.push(p.x, p.y - lift, p.z); nor.push(nn.x, nn.y, nn.z);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { const q = i * 5 + j, t = q + 5; idx.push(q, q + 1, t, q + 1, t + 1, t); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  const A = V(pos[0], pos[1], pos[2]), n0 = V(pos[3], pos[4], pos[5]).sub(A).cross(V(pos[15], pos[16], pos[17]).sub(A));
  if (r0 > 0 && n0.y > 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  g.setIndex(idx);
  b?.add(g, new THREE.Matrix4(), s);
  return g;
}

const GLASS = 0.5, CELLS = 48;
/** barevný světlík síně a okna kruhového sálu; barvy vrcholů násobí denní světlo */
export function municipalPanes(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [], c = new THREE.Color();
  const tint = (g: THREE.BufferGeometry, hex: string) => { c.set(hex); const n = g.getAttribute('position').count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const add = (geometries: THREE.BufferGeometry[]) => {
    const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
    for (const g of geometries) { const base = pos.length / 3, i = g.getIndex()!; pos.push(...g.getAttribute('position').array); nor.push(...g.getAttribute('normal').array); col.push(...g.getAttribute('color').array); for (let k = 0; k < i.count; k++) idx.push(base + i.getX(k)); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    out.push(g);
  };
  const cells: THREE.BufferGeometry[] = [], bands = [[0.004, 0.07, ['#f4d79a', '#e9b765']], [0.07, 0.16, ['#e8efe6', '#a9cfc6']], [0.16, 0.24, ['#8fbfd0', '#d9e6d2']], [0.24, 0.36, ['#eef0e2', '#dfe9e6', '#cfe0dc']], [0.36, 0.44, ['#b9d4cc', '#e7d9a8']], [0.44, GLASS, ['#c98f5a', '#7fa9a0', '#d8c088']]] as const;
  for (const [r0, r1, colors] of bands) for (let i = 0; i < CELLS; i++) cells.push(tint(vaultBand(null, i / CELLS * Math.PI * 2, (i + 1) / CELLS * Math.PI * 2, r0, r1, IVORY, 0, 2), colors[i % colors.length]));
  add(cells);
  add([3, 21].flatMap((i) => { const m = bay(i, 0.24), s = new THREE.Shape(); s.moveTo(-0.95, 0); s.lineTo(0.95, 0); s.lineTo(0.95, 2.2); s.absellipse(0, 2.2, 0.95, 0.8, 0, Math.PI); s.lineTo(-0.95, 0); return [tint(new THREE.ShapeGeometry(s, 16).applyMatrix4(m.multiply(at(0, 1.35, 0))), '#e6eef0')]; }));
  return out;
}

/** místo na stěně kruhového sálu: díl `i` z 24, `d` od zdi, místní +z do sálu */
function bay(i: number, d: number): THREE.Matrix4 { const a = i * Math.PI / 12; return at(Math.sin(a) * (R - d), 0, CZ - Math.cos(a) * (R - d), 0, -a); }

function hallCeiling(b: UltraBuilder): void {
  // malovaná pole ve štukových rámech kolem světlíku a hladký náběh ke stěnám
  const N = 20, step = Math.PI * 2 / N, paint = ['#a9bfae', '#d9b98a', '#b7a6b8', '#c8cfa8'];
  for (let i = 0; i < N; i++) {
    const a = i * step;
    vaultBand(b, a, a + step, GLASS, 0.6, IVORY); vaultBand(b, a, a + step, 0.6, 0.86, CREAM); vaultBand(b, a, a + step, 0.86, 1.42, IVORY, 0, 10);
    vaultBand(b, a + 0.022, a + step - 0.022, 0.625, 0.835, { color: paint[i % 4], wood: -0.6, rough: 0.9 }, 0.012);
    // květ s listy uprostřed pole
    const c = a + step / 2, p = vault(c, 0.73), m = at(p.x, p.y - 0.03, p.z, 0, -c, 0);
    for (let k = 0; k < 8; k++) b.add(new THREE.SphereGeometry(1, 10, 6), m.clone().multiply(at(Math.cos(k * Math.PI / 4) * 0.2, 0, Math.sin(k * Math.PI / 4) * 0.2, 0, -k * Math.PI / 4)).multiply(new THREE.Matrix4().makeScale(0.17, 0.035, 0.07)), k % 2 ? { ...IVORY, color: '#f0e4cd' } : GILT);
    b.add(new THREE.SphereGeometry(0.075, 12, 8), m, GILT);
    for (const e of [-1, 1]) for (const f of [-1, 1]) b.tube([V(0, 0, e * 0.25), V(f * 0.25, 0, e * 0.6), V(f * 0.7, 0, e * 0.8), V(f * 0.62, 0, e * 1.15), V(f * 0.35, 0, e * 0.98)].map((v) => v.applyMatrix4(m)), 0.022, GILT, 5, 20);
    b.tube([0.6, 0.7, 0.8, 0.9, 1].map((r) => vault(a, r).add(V(0, -0.03, 0))), 0.075, IVORY, 7, 14); b.tube([0.6, 0.7, 0.8, 0.9, 1].map((r) => vault(a, r).add(V(0, -0.09, 0))), 0.022, GILT, 6, 14);
  }
  for (const [r, w, s] of [[0.07, 0.03, BRASS], [0.24, 0.05, BRASS], [0.44, 0.03, BRASS], [GLASS + 0.005, 0.11, GILT], [0.53, 0.06, IVORY], [0.6, 0.09, IVORY], [0.612, 0.035, GILT], [0.86, 0.11, IVORY], [0.848, 0.035, GILT]] as const) b.tube(Array.from({ length: 96 }, (_, i) => vault(i / 96 * Math.PI * 2, r).add(V(0, -w * 0.4, 0))), w, s, 7, 190, true);
  for (let i = 0; i < CELLS / 2; i++) b.tube([0.07, 0.2, 0.35, GLASS].map((r) => vault(i / CELLS * 4 * Math.PI, r).add(V(0, -0.02, 0))), 0.018, BRASS, 5, 12);
}

function hallShell(b: UltraBuilder): void {
  shifted(b, MID, () => parquet(b, HX * 2, HZ * 2));
  hallCeiling(b);
  for (const s of [-1, 1]) {
    const x = s * (HX - 0.06);
    b.add(new THREE.PlaneGeometry(HZ * 2, 12), at(x, 6, MID, 0, -s * Math.PI / 2), CREAM);
    for (let i = 0; i < 24; i++) { const z = -17.4 + i * 1.12; b.board(at(s * (HX - 0.1), 0.62, z, 0, -s * Math.PI / 2), 1.06, 1.1, 0.05, WALNUT); b.board(at(s * (HX - 0.135), 0.64, z, 0, -s * Math.PI / 2), 0.8, 0.78, 0.024, { ...WALNUT, color: '#71492d' }); }
    b.box(at(s * (HX - 0.14), 1.22, MID), 0.18, 0.07, HZ * 2, GILT); b.box(at(s * (HX - 0.12), 0.06, MID), 0.14, 0.12, HZ * 2, plain(WALNUT));
    // pilastry v místech běžných pilířů, mezi nimi zlacené štítky
    for (const z of [-17, -11.2, -4.7, 1.8, 8.1]) {
      const h = Math.min(11.4, vault(Math.atan2((z - MID) / HZ, 1), Math.hypot(1, (z - MID) / HZ)).y - 0.1);
      b.box(at(s * 10.72, h / 2, z), 0.45, h, 0.9, IVORY);
      for (const dz of [-0.26, 0, 0.26]) b.box(at(s * 10.485, h / 2 + 0.6, z + dz), 0.03, h - 2.6, 0.07, { ...CREAM, color: '#cdb88f' });
      b.box(at(s * 10.62, h - 0.35, z), 0.66, 0.7, 1.06, IVORY); b.box(at(s * 10.6, h - 0.75, z), 0.7, 0.08, 1.12, GILT); b.lathe(at(s * 10.3, h - 0.35, z, 0, 0, s * Math.PI / 2), [[0.24, 0], [0.24, 0.03], [0.18, 0.06], [0.1, 0.03], [0, 0.07]], GILT, 24);
    }
  }
  // čelo za varhanami a zeď ke vestibulu
  const end = (z: number, ry: number, gap: number) => {
    const s = new THREE.Shape(); s.moveTo(-HX, 0); if (gap) { s.lineTo(-gap, 0); s.lineTo(-gap, 3.1); s.lineTo(gap, 3.1); s.lineTo(gap, 0); } s.lineTo(HX, 0); s.lineTo(HX, 12); s.lineTo(-HX, 12);
    b.add(new THREE.ShapeGeometry(s), at(0, 0, z, 0, ry), CREAM);
  };
  end(-17.95, 0, 0); end(8.82, Math.PI, 1.4);
  b.box(at(0, 3.14, 8.76), 3.3, 0.18, 0.2, GILT); for (const s of [-1, 1]) { b.box(at(s * 1.5, 1.55, 8.74), 0.2, 3.1, 0.24, plain(WALNUT)); b.box(at(s * 1.4, 1.55, 9), 0.04, 3.1, 0.38, plain(WALNUT)); for (let i = 0; i < 8; i++) { b.board(at(s * (2.15 + i * 1.12), 0.62, 8.79), 1.06, 1.1, 0.05, WALNUT); b.board(at(s * (2.15 + i * 1.12), 0.64, 8.75), 0.8, 0.78, 0.024, { ...WALNUT, color: '#71492d' }); } b.box(at(s * 6.25, 1.22, 8.74), 9.4, 0.07, 0.16, GILT); }
  b.box(at(0, 3.09, 9), 2.8, 0.04, 0.36, plain(WALNUT));
  moulding(b, HX * 2, HZ * 2, [[0, 2.55], [0.12, 2.6], [0.12, 2.68], [0, 2.72]], GILT, 0, [1, 3], MID);
}

function stage(b: UltraBuilder, lit: UltraBuilder): void {
  for (let i = 0; i < 48; i++) b.board(at(-8.42 + i * 0.3583, 1.155, -14.5, Math.PI / 2, 0, Math.PI / 2), 7.0, 0.355, 0.03, { ...WALNUT, color: '#8a5c36', rough: 0.24 }, 0.12);
  b.box(at(0, 0.56, -14.5), 17, 1.12, 6.9, plain(WALNUT)); b.box(at(0, 1.14, -10.98), 17.2, 0.08, 0.14, GILT);
  for (let i = 0; i < 14; i++) { const x = -7.9 + i * 1.215; b.board(at(x, 0.56, -11.02), 1.12, 0.92, 0.03, WALNUT); b.board(at(x, 0.56, -11.0), 0.86, 0.66, 0.02, { ...WALNUT, color: '#7a4e2f' }); b.lathe(at(x, 0.56, -10.99, Math.PI / 2), [[0.13, 0], [0.12, 0.02], [0.07, 0.02], [0, 0.035]], GILT, 20); }
  // varhany: pět věží pod secesním obloukem
  const pipe = (x: number, y: number, z: number, h: number, r: number) => { b.lathe(at(x, y, z), [[r * 0.25, 0], [r, 0.3], [r, h], [r * 0.92, h], [r * 0.92, h - 0.05]], TIN, 14); b.box(at(x, y + 0.4, z + r * 0.93), r * 0.9, 0.09, r * 0.3, { color: '#2a2622', rough: 0.6 }); b.lathe(at(x, y + 0.31, z), [[r * 1.02, 0], [r * 1.03, 0.012]], GILT, 14); };
  b.box(at(0, 2.05, -17.35), 10.6, 1.8, 0.9, plain(WALNUT)); b.box(at(0, 5.6, -17.75), 10.4, 6.4, 0.2, { color: '#2b1b10', rough: 0.7 });
  for (let i = 0; i < 9; i++) { b.board(at(-4.6 + i * 1.15, 2.05, -16.88), 1.02, 1.4, 0.03, { ...WALNUT, color: '#71492d' }); b.add(new THREE.TorusGeometry(0.26, 0.02, 6, 28), at(-4.6 + i * 1.15, 2.05, -16.855), GILT); }
  b.box(at(0, 2.98, -16.95), 10.8, 0.12, 0.7, GILT);
  for (const [x, n, h] of [[-4.3, 5, 4.3], [-2.35, 9, 3.1], [0, 11, 5.4], [2.35, 9, 3.1], [4.3, 5, 4.3]] as const) {
    const w = n === 9 ? 1.95 : n === 11 ? 2.4 : 1.5, pitch = w / n, round = n !== 9;
    for (let j = 0; j < n; j++) { const t = (j - (n - 1) / 2) / ((n - 1) / 2), hh = h - (round ? 0.5 * Math.abs(t) : 0.55 * (1 - t * t)); pipe(x + t * (w / 2 - pitch / 2), 3.06, round ? -16.95 + 0.35 * Math.sqrt(1 - t * t * 0.95) : -16.95, hh, pitch * 0.44); }
    for (const e of [-1, 1]) b.lathe(at(x + e * w / 2, 3.04, -16.85), [[0.09, 0], [0.06, 0.1], [0.05, h + 0.1], [0.1, h + 0.3], [0.1, h + 0.42]], GILT, 12);
    b.tube(Array.from({ length: 13 }, (_, k) => { const t = k / 6 - 1; return V(x + t * w / 2, 3.45 + h + (round ? 0.35 : -0.2) * (1 - t * t), -16.75); }), 0.09, GILT, 8, 30);
  }
  // koruna: velký oblouk s rozvilinami a zářícím sluncem
  for (const [r, w, s] of [[5.55, 0.2, IVORY], [5.3, 0.06, GILT], [5.8, 0.06, GILT]] as const) b.tube(Array.from({ length: 33 }, (_, i) => { const a = i / 32 * Math.PI; return V(Math.cos(a) * r, 5 + Math.sin(a) * r * 0.86, -17.55); }), w, s, 9, 80);
  for (const s of [-1, 1]) for (const [r, w, c] of [[5.55, 0.2, IVORY], [5.3, 0.06, GILT], [5.8, 0.06, GILT]] as const) b.lathe(at(s * r, 1.2, -17.55), [[w, 0], [w, 3.85]], c, 12);
  for (let i = 0; i < 24; i++) { const a = (i + 0.5) / 24 * Math.PI, l = i % 2 ? 0.75 : 0.45; b.add(new THREE.ConeGeometry(0.05, l, 5).translate(0, l / 2 + 0.42, 0), at(0, 9.75, -17.4, 0, 0, a - Math.PI / 2).multiply(new THREE.Matrix4().makeScale(1, 1, 0.4)), GILT); }
  b.lathe(at(0, 9.75, -17.5, Math.PI / 2), [[0.42, 0], [0.42, 0.06], [0.34, 0.12], [0.1, 0.17], [0, 0.17]], GILT, 32);
  // sousoší hudby a tance po stranách na mramorových soklech
  const stone: Surface = { color: '#ece2cf', wood: -0.35, rough: 0.4 }, dim: Surface = { ...stone, color: '#ddcfb4' };
  for (const s of [-1, 1]) {
    b.box(at(s * 7.15, 1.75, -17.45), 2.3, 1.15, 0.85, MARBLE); b.box(at(s * 7.15, 2.36, -17.45), 2.45, 0.1, 0.95, GILT); b.box(at(s * 7.15, 1.75, -17.01), 1.5, 0.6, 0.03, IVORY);
    for (const [dx, k, turn] of [[-0.68, 0.98, 0.5], [0, 1.28, 0], [0.7, 0.95, -0.45]] as const) saint(b, at(s * 7.15 + dx, 2.41, -17.42 + Math.abs(dx) * 0.15, 0, turn), k, stone, dim, stone, dx ? -1 : -2);
  }
  // pulty orchestru by zakrývaly hráče koncertu, stojí jen řada lamp na hraně pódia
  for (let i = 0; i < 9; i++) { b.lathe(at(-7.6 + i * 1.9, 1.18, -11.15), [[0.07, 0], [0.07, 0.02], [0.02, 0.05], [0.03, 0.09]], BRASS, 14); lit.ball(-7.6 + i * 1.9, 1.31, -11.15, 0.045, { color: '#ffd08a', rough: 1, glow: 3 }, 10); }
}

function vestibule(b: UltraBuilder, lit: UltraBuilder): void {
  const g = new THREE.PlaneGeometry(0.455, 0.455).rotateX(-Math.PI / 2);
  b.box(at(0, -0.03, 12), 4.4, 0.05, 6, { color: '#4a4038', rough: 0.9 });
  for (let i = 0; i < 9; i++) for (let k = 0; k < 13; k++) { const t = 0.92 + b.rnd() * 0.14, edge = i === 0 || i === 8; b.add(g, at(-1.84 + i * 0.46, 0, 9.27 + k * 0.46), { color: edge ? '#5b3a30' : (i + k) % 2 ? '#d8cbb0' : '#8b8f86', wood: -0.8, rough: 0.14 }, () => t); }
  for (const s of [-1, 1]) {
    b.add(new THREE.PlaneGeometry(5.8, 3.7), at(s * 2.08, 1.85, 11.9, 0, -s * Math.PI / 2), IVORY);
    b.box(at(s * 2.05, 0.55, 11.98), 0.06, 1.1, 5.55, MARBLE); b.box(at(s * 2.035, 1.13, 11.98), 0.1, 0.06, 5.55, GILT); b.box(at(s * 2.0, 3.42, 11.98), 0.16, 0.1, 5.55, GILT); b.box(at(s * 1.96, 3.58, 11.98), 0.26, 0.2, 5.55, IVORY);
    for (const z of [9.5, 12.75, 14.45]) { b.box(at(s * 2.03, 2.27, z), 0.09, 2.25, 0.32, { ...CREAM, color: '#cdb88f' }); b.lathe(at(s * 1.99, 3.2, z, 0, 0, s * Math.PI / 2), [[0.13, 0], [0.12, 0.02], [0, 0.04]], GILT, 18); }
    for (const z of [10.1, 13.6]) { b.lathe(at(s * 1.98, 2.2, z, 0, 0, s * Math.PI / 2), [[0.09, 0], [0.08, 0.03], [0, 0.04]], BRASS, 16); lit.ball(s * 1.86, 2.32, z, 0.085, { color: '#ffd79a', rough: 1, glow: 1.6 }, 14, 1.25); }
  }
  // dveře k východu
  for (const e of [-1, 1]) { b.board(at(2.03, 1.18, 11.45 + e * 0.27, 0, -Math.PI / 2, Math.PI / 2), 2.3, 0.52, 0.06, WALNUT); for (const [y, h] of [[0.6, 0.8], [1.65, 0.95]] as const) b.box(at(1.99, y, 11.45 + e * 0.27), 0.02, h, 0.36, { ...plain(WALNUT), color: '#6d4429' }); b.box(at(1.985, 1.18, 11.45 + e * 0.6), 0.1, 2.46, 0.13, GILT); b.ball(1.95, 1.05, 11.45 + e * 0.06, 0.035, BRASS, 12); }
  b.box(at(1.985, 2.44, 11.45), 0.12, 0.13, 1.33, GILT);
  b.add(new THREE.PlaneGeometry(4.4, 5.9), at(0, 3.68, 12, Math.PI / 2), IVORY); for (const [w, d] of [[2.6, 4], [1.9, 3.3]] as const) for (const e of [-1, 1]) { b.box(at(e * w / 2, 3.66, 12), 0.06, 0.05, d, GILT); b.box(at(0, 3.66, 12 + e * d / 2), w, 0.05, 0.06, GILT); }
  for (const s of [-1, 1]) b.add(new THREE.PlaneGeometry(0.7, 3.7), at(s * 1.75, 1.85, 9.19), IVORY);
  b.lathe(at(0, 3.3, 11.6), [[0, 0], [0.04, 0.02], [0.03, 0.12], [0.02, 0.36]], BRASS, 14); lit.lathe(at(0, 3.0, 11.6), [[0, 0], [0.16, 0.05], [0.22, 0.17], [0.17, 0.3], [0.06, 0.34]], { color: '#ffdca4', rough: 1, glow: 1.5 }, 24);
}

/** secesní malba v lunetě: krajina s vycházejícím sluncem a trojice postav v řasnatém šatu */
function lunette(b: UltraBuilder, m: THREE.Matrix4, k: number): void {
  const put = (x: number, y: number, d: number) => m.clone().multiply(at(x, y, d));
  const skies = [['#e6c288', '#b98a62'], ['#cfd6c0', '#7f9c98'], ['#dcb6a0', '#8d6f86'], ['#ead9a6', '#93a878'], ['#c9d3da', '#6e86a0']][k % 5], hills = ['#5c7a68', '#436057', '#2f4844'];
  const clip = (x: number) => 2.2 + 0.8 * Math.sqrt(Math.max(0, 1 - (x / 0.95) ** 2));
  const field = new THREE.Shape(); field.moveTo(-0.95, 0); field.lineTo(0.95, 0); field.lineTo(0.95, 2.2); field.absellipse(0, 2.2, 0.95, 0.8, 0, Math.PI); field.lineTo(-0.95, 0);
  b.add(new THREE.ShapeGeometry(field, 20), put(0, 1.35, 0), { color: skies[0], wood: -0.6, rough: 0.85 }, (p) => 0.75 + 0.35 * Math.exp(-(((p.x - 0.1) / 0.6) ** 2) - ((p.y - 2) / 0.7) ** 2));
  const flat = new THREE.Matrix4().makeScale(1, 1, 0.3);
  b.add(new THREE.CircleGeometry(0.34, 36), put(0.1, 3.38, 0.004), { ...GILT, rough: 0.4 }); for (let i = 0; i < 20; i++) { const a = i * Math.PI / 10, x = 0.1 + Math.cos(a) * 0.5, y = 2.03 + Math.sin(a) * 0.5; if (y + 0.1 < clip(x)) b.add(new THREE.ConeGeometry(0.016, 0.2, 4), put(x, 1.35 + y, 0.004).multiply(at(0, 0, 0, 0, 0, a - Math.PI / 2)).multiply(flat), GILT); }
  for (let q = 0; q < 3; q++) { const s = new THREE.Shape(); s.moveTo(-0.95, 0); for (let i = 0; i <= 18; i++) s.lineTo(-0.95 + i * 1.9 / 18, 1.35 - q * 0.38 + 0.13 * Math.sin(i * 0.6 + q * 2.1 + k)); s.lineTo(0.95, 0); b.add(new THREE.ShapeGeometry(s), put(0, 1.35, 0.005 + q * 0.003), { color: hills[q], wood: -0.6, rough: 0.85 }); }
  const skin: Surface = { color: '#dcb795', rough: 0.6 }, robes = ['#c9a15a', '#8b3f3a', '#e3d6bd', '#4f6f86', '#9a7a9c', '#6f8a5a'];
  for (const [i, x] of [-0.52, 0.02, 0.55].entries()) saint(b, put(x, 1.4 + (i === 1 ? 0.12 : 0), 0.03).multiply(new THREE.Matrix4().makeScale(1, 1, 0.28)), i === 1 ? 0.98 : 0.84, { color: robes[(k + i) % 6], wood: -0.5, rough: 0.8 }, { color: robes[(k + i + 3) % 6], wood: -0.5, rough: 0.8 }, skin, i === 1 ? -2 : -1);
}

function roundHall(b: UltraBuilder, lit: UltraBuilder): void {
  // podlaha: vějířové parkety a intarzovaná růžice
  b.add(new THREE.CircleGeometry(R + 0.1, 72), at(0, -0.02, CZ, -Math.PI / 2), { color: '#2a1a10', rough: 0.9 });
  const wedge = (a0: number, a1: number, r0: number, r1: number, s: Surface, y = 0) => { const g = new THREE.RingGeometry(r0, r1, 6, 1, a0, a1 - a0), t = 0.86 + b.rnd() * 0.24, p = g.getAttribute('position'), v = Math.floor(b.rnd() * 13); b.add(g, at(0, y, CZ, -Math.PI / 2), s, () => t, (i) => [Math.hypot(p.getX(i), p.getY(i)) / 1.9 + v * 0.1, (v + 0.5 + Math.sin(Math.atan2(p.getY(i), p.getX(i)) - a0) * 0.3) / 13]); };
  for (const [r0, r1, n, c] of [[0.95, 1.9, 24, '#8a5c36'], [1.9, 2.9, 48, '#6f4526'], [2.9, 3.7, 72, '#8a5c36'], [3.95, 4.7, 84, '#6f4526'], [4.7, 5.5, 96, '#8a5c36']] as const) for (let i = 0; i < n; i++) { const w = Math.PI * 2 / n; wedge(i * w + 0.0015, (i + 1) * w - 0.0015, r0 + 0.003, r1 - 0.003, { color: c, wood: 1, rough: 0.25 }); }
  for (let i = 0; i < 48; i++) wedge(i * Math.PI / 24, (i + 1) * Math.PI / 24, 3.7, 3.95, { color: i % 2 ? '#d9b980' : '#2f1c11', wood: 1, rough: 0.22 });
  for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, w = Math.PI / 16, l = i % 2 ? 0.7 : 0.94; for (const e of [-1, 1]) { const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(Math.cos(a) * l, Math.sin(a) * l), new THREE.Vector2(Math.cos(a + e * w) * 0.42, Math.sin(a + e * w) * 0.42)]); b.add(new THREE.ShapeGeometry(s), at(0, 0.001 + (i % 2) * 0.0005, CZ, -Math.PI / 2), { color: e > 0 ? '#d9b980' : '#5a2f1a', wood: -0.3, rough: 0.22 }); } }
  // stěna, obklad a římsa; u vchodu otvor
  const arc = (r: number, y0: number, y1: number, s: Surface, skip: boolean, r1 = r) => { const from = skip ? Math.PI / 24 * 1.25 : 0, g = new THREE.CylinderGeometry(r1, r, y1 - y0, 88, 1, true, Math.PI + from, Math.PI * 2 - from * 2); g.scale(-1, 1, 1); const n = g.getAttribute('normal'); void n; b.add(g, at(0, (y0 + y1) / 2, CZ), s); };
  const ring = (r: number, y: number, w: number, s: Surface, skip = false) => { const n = 72, gap = Math.PI / 24 * 1.25, pts = Array.from({ length: n + (skip ? 1 : 0) }, (_, i) => { const a = skip ? gap + i / n * (Math.PI * 2 - 2 * gap) : i / n * Math.PI * 2; return V(Math.sin(a) * r, y, CZ - Math.cos(a) * r); }); b.tube(pts, w, s, 8, 160, !skip); };
  arc(R - 0.02, 0, 3.1, CREAM, true); arc(R - 0.02, 3.1, 5.1, CREAM, false);
  ring(R - 0.1, 0.07, 0.07, plain(WALNUT), true); ring(R - 0.09, 1.1, 0.045, GILT, true); ring(R - 0.06, 4.72, 0.13, IVORY); ring(R - 0.12, 4.6, 0.035, GILT); ring(R - 0.18, 4.82, 0.05, GILT);
  for (let i = 1; i < 24; i++) { const m = bay(i, 0.09); b.board(m.clone().multiply(at(0, 0.58, 0)), 1.36, 0.98, 0.05, WALNUT); b.board(m.clone().multiply(at(0, 0.58, 0.035)), 1.06, 0.68, 0.024, { ...WALNUT, color: '#71492d' }); b.box(m.clone().multiply(at(0.7, 0.58, 0.03)), 0.09, 1.0, 0.06, plain(WALNUT)); }
  // ostění dveří
  for (const s of [-1, 1]) { b.box(at(s * 0.78, 1.55, CZ - R + 0.02), 0.2, 3.1, 0.42, plain(WALNUT)); b.box(at(s * 0.67, 1.55, CZ - R + 0.16), 0.04, 3.1, 0.16, GILT); b.add(new THREE.PlaneGeometry(1.4, 3.7), at(s * 1.55, 1.85, 14.77, 0, Math.PI), IVORY); } b.box(at(0, 3.17, CZ - R + 0.04), 1.8, 0.18, 0.46, plain(WALNUT)); b.box(at(0, 3.29, CZ - R + 0.06), 2.0, 0.07, 0.54, GILT);
  // kopule: náběh s žebry, malovaný prstenec a medailon
  const dome = (r: number) => 4.85 + 1.07 * Math.sin(Math.acos(Math.min(1, r / R)) ** 1.0) ** 0.8;
  const cap = (r0: number, r1: number, s: Surface, lift = 0, a0 = 0, a1 = Math.PI * 2, n = 72) => {
    const pos: number[] = [], idx: number[] = [], M = 5; for (let i = 0; i <= n; i++) for (let j = 0; j <= M; j++) { const a = a0 + (a1 - a0) * i / n, r = r0 + (r1 - r0) * j / M; pos.push(Math.sin(a) * r, dome(r) - lift, CZ - Math.cos(a) * r); }
    for (let i = 0; i < n; i++) for (let j = 0; j < M; j++) { const q = i * (M + 1) + j, t = q + M + 1; idx.push(q, q + 1, t, q + 1, t + 1, t); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    if (g.getAttribute('normal').getY(8) > 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); g.computeVertexNormals(); }
    b.add(g, new THREE.Matrix4(), s);
  };
  cap(0.001, 1.5, { color: '#b9c4b4', wood: -0.6, rough: 0.9 }); cap(1.5, 2.45, { color: '#d8bd8c', wood: -0.6, rough: 0.9 }); cap(2.45, R + 0.02, IVORY);
  for (const [r, w] of [[1.5, 0.045], [2.45, 0.08], [2.62, 0.03], [3.9, 0.03]] as const) ring(r, dome(r) - 0.02, w, GILT);
  for (let i = 0; i < 16; i++) {
    const a = (i + 0.5) * Math.PI / 8, pt = (r: number, d = 0.02) => V(Math.sin(a) * r, dome(r) - d, CZ - Math.cos(a) * r);
    b.tube([2.45, 3.2, 3.9, 4.6, 5.2, 5.42].map((r) => pt(r)), 0.05, GILT, 7, 24);
    cap(2.72, 3.8, { color: ['#7f9c98', '#c49a68', '#8f7a94', '#93a878'][i % 4], wood: -0.6, rough: 0.9 }, 0.012, a + 0.05, a + Math.PI / 8 - 0.05, 8);
    const c = a + Math.PI / 16, m = at(Math.sin(c) * 3.25, dome(3.25) - 0.03, CZ - Math.cos(c) * 3.25, 0, -c);
    for (let k = 0; k < 6; k++) b.add(new THREE.SphereGeometry(1, 8, 5), m.clone().multiply(at(Math.cos(k * Math.PI / 3) * 0.12, 0, Math.sin(k * Math.PI / 3) * 0.12, 0, -k * Math.PI / 3)).multiply(new THREE.Matrix4().makeScale(0.1, 0.02, 0.04)), { ...IVORY, color: '#f4ead2' }); b.add(new THREE.SphereGeometry(0.05, 10, 6), m, GILT);
  }
  // věnec postav kolem medailonu a letící sokol
  const under = (g: THREE.BufferGeometry, x: number, z: number, r: number, turn: number, lift: number, s: Surface) => b.add(g, at(x, dome(r) - lift, CZ + z, Math.PI / 2, 0, turn), s);
  const robes = ['#9e5d49', '#b79c72', '#5f7d78', '#7c6a8c', '#c8b26a', '#8a4a50'];
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12, dir = (r: number) => [Math.sin(a) * r, -Math.cos(a) * r] as const, [x, z] = dir(1.98);
    const s = new THREE.Shape([[-0.16, -0.4], [-0.08, -0.12], [-0.07, 0.03], [-0.23, 0.1], [-0.235, 0.15], [-0.06, 0.15], [0, 0.18], [0.06, 0.15], [0.21, 0.23], [0.23, 0.18], [0.08, 0.04], [0.08, -0.12], [0.18, -0.4]].map(([u, v]) => new THREE.Vector2(u, v)));
    under(new THREE.ShapeGeometry(s), x, z, 1.98, a, 0.03, { color: robes[i % 6], wood: -0.6, rough: 0.9 }); const [hx, hz] = dir(1.735); under(new THREE.CircleGeometry(0.065, 14), hx, hz, 1.735, a, 0.034, { color: '#d9b491', rough: 0.8 });
  }
  ring(1.8, dome(1.8) - 0.04, 0.022, { color: '#4f6b45', wood: -0.6, rough: 0.9 });
  const falcon = new THREE.Shape([[-0.98, 0.42], [-0.67, 0.37], [-0.3, 0.16], [-0.16, -0.02], [-0.18, -0.34], [-0.12, -0.57], [0, -0.46], [0.13, -0.56], [0.19, -0.34], [0.15, -0.03], [0.32, 0.16], [0.73, 0.34], [1.02, 0.37], [0.73, 0.12], [0.45, -0.08], [0.23, -0.33], [0.29, -0.56], [0.09, -0.78], [-0.09, -0.78], [-0.29, -0.56], [-0.23, -0.36], [-0.5, -0.05]].map(([u, v]) => new THREE.Vector2(u, v)));
  under(new THREE.CircleGeometry(0.62, 40), 0, 0, 0.6, 0, 0.0, { ...GILT, rough: 0.42 }); under(new THREE.ShapeGeometry(falcon), 0, 0, 0.9, 0, 0.0, { color: '#2c3337', wood: -0.4, rough: 0.7 });
  // osm polí stěny: okna, malby a u dveří nadsvětlík
  for (let i = 0; i < 24; i += 3) {
    const m = bay(i, 0.2), frame = (r: number, s: Surface, w: number, d: number) => { const pts = [V(-r, 1.3, d), V(-r, 2.4, d), V(-r, 3.55, d), ...Array.from({ length: 11 }, (_, k) => { const a = Math.PI * (1 - (k + 0.5) / 11); return V(Math.cos(a) * r, 3.55 + Math.sin(a) * r * 0.86, d); }), V(r, 3.55, d), V(r, 2.4, d), V(r, 1.3, d)]; b.tube(pts.map((v) => v.applyMatrix4(m)), w, s, 8, 70); };
    if (!i) { for (let k = 0; k < 7; k++) { const a = (k + 1) * Math.PI / 8; b.tube([V(0, 3.34, 0.02), V(Math.cos(a) * 0.5, 3.34 + Math.sin(a) * 0.55, 0.02), V(Math.cos(a) * 0.8, 3.34 + Math.sin(a) * 0.95, 0.02)].map((v) => v.applyMatrix4(m)), 0.03, GILT, 6, 14); } continue; }
    frame(1.02, IVORY, 0.09, 0.02); frame(0.94, GILT, 0.03, 0.06); b.box(m.clone().multiply(at(0, 1.28, 0.05)), 2.2, 0.08, 0.2, GILT);
    if (i === 3 || i === 21) {
      for (const x of [-0.48, 0, 0.48]) b.box(m.clone().multiply(at(x, 2.7, 0.02)), x ? 0.03 : 0.06, x ? 2.6 : 3.1, 0.05, plain(WALNUT)); for (const y of [1.95, 2.6, 3.4]) b.box(m.clone().multiply(at(0, y, 0.02)), 1.86, y > 3 ? 0.06 : 0.03, 0.05, plain(WALNUT));
      for (const e of [-1, 1]) drape(b, m.clone().multiply(at(e * 0.84, 0, 0.13)), 0.46, 1.3, 4.1, VELVET.color);
      b.tube([-1.2, 0, 1.2].map((x) => V(x, 4.12 + (x ? 0 : 0.03), 0.14).applyMatrix4(m)), 0.028, BRASS, 8, 12); for (const e of [-1, 1]) { const p = V(e * 1.24, 4.12, 0.14).applyMatrix4(m); b.ball(p.x, p.y, p.z, 0.055, BRASS, 12); }
    } else lunette(b, bay(i, 0.23), i / 3);
  }
  // mezi poli zlacený pilastr se svícnem
  for (let i = 0; i < 8; i++) {
    const m = bay(i * 3 + 1.5, 0.07); b.box(m.clone().multiply(at(0, 2.85, 0)), 0.42, 3.5, 0.08, IVORY); b.box(m.clone().multiply(at(0, 2.85, 0.045)), 0.2, 3.1, 0.02, { color: '#8aa39a', wood: -0.6, rough: 0.8 });
    b.lathe(m.clone().multiply(at(0, 4.4, 0.04, Math.PI / 2)), [[0.18, 0], [0.17, 0.03], [0.09, 0.03], [0, 0.07]], GILT, 24); for (let k = 0; k < 5; k++) b.add(new THREE.SphereGeometry(1, 8, 6), m.clone().multiply(at((k % 2 ? 1 : -1) * 0.05, 3.2 + k * 0.2, 0.06, 0, 0, (k % 2 ? 1 : -1) * 0.7)).multiply(new THREE.Matrix4().makeScale(0.075, 0.03, 0.015)), GILT);
    for (const e of [-1, 1]) { b.tube([V(0, 2.3, 0.05), V(e * 0.08, 2.2, 0.14), V(e * 0.16, 2.32, 0.17)].map((v) => v.applyMatrix4(m)), 0.012, BRASS, 6, 12); const p = V(e * 0.16, 2.42, 0.17).applyMatrix4(m); lit.ball(p.x, p.y, p.z, 0.062, { color: '#ffd79a', rough: 1, glow: 1.7 }, 14, 1.3); }
  }
}

/** čalouněná pohovka ve výklenku */
function settee(b: UltraBuilder, i: number): void {
  const m = bay(i, R - 4.32), put = (x: number, y: number, z: number, rx = 0) => m.clone().multiply(at(x, y, z, rx)), cloth: Surface = { color: '#59705f', wood: -0.9, rough: 0.92 };
  const cushion = (w: number, h: number, d: number) => { const s = new THREE.Shape(), r = Math.min(h, d) * 0.4; s.moveTo(-w / 2 + r, -d / 2); s.lineTo(w / 2 - r, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r); s.lineTo(w / 2, d / 2 - r); s.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2); s.lineTo(-w / 2 + r, d / 2); s.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r); s.lineTo(-w / 2, -d / 2 + r); s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2); return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 4, curveSegments: 5 }).translate(0, 0, -h / 2); };
  for (const x of [-0.33, 0.33]) { b.add(cushion(0.56, 0.08, 0.4), put(x, 0.45, 0.04, -Math.PI / 2), cloth); b.add(cushion(0.56, 0.07, 0.36), put(x, 0.78, -0.21, -0.12), cloth); for (const dx of [-0.14, 0, 0.14]) for (const dy of [-0.08, 0.08]) b.add(new THREE.SphereGeometry(0.012, 8, 6), put(x + dx, 0.78 + dy, -0.142), GILT); }
  b.box(put(0, 0.34, 0.0), 1.3, 0.09, 0.5, plain(WALNUT)); b.box(put(0, 0.335, 0.255), 1.2, 0.02, 0.012, GILT);
  b.tube([V(-0.66, 0.86, -0.27), V(-0.34, 1.05, -0.28), V(0, 1.1, -0.28), V(0.34, 1.05, -0.28), V(0.66, 0.86, -0.27)].map((v) => v.applyMatrix4(m)), 0.028, plain(WALNUT), 8, 30);
  for (const e of [-1, 1]) {
    for (const z of [-0.22, 0.22]) b.lathe(put(e * 0.6, 0, z), [[0.018, 0], [0.024, 0.04], [0.018, 0.09], [0.034, 0.26], [0.04, 0.3]], plain(WALNUT), 12);
    b.tube([V(e * 0.655, 0.36, -0.25), V(e * 0.66, 0.86, -0.26)].map((v) => v.applyMatrix4(m)), 0.024, plain(WALNUT), 8, 6); b.tube([V(e * 0.655, 0.68, -0.25), V(e * 0.66, 0.69, 0), V(e * 0.655, 0.62, 0.2), V(e * 0.65, 0.4, 0.2)].map((v) => v.applyMatrix4(m)), 0.024, plain(WALNUT), 8, 20);
  }
}

export function municipalShell(b: UltraBuilder): void { hallShell(b); }

export function municipalFurniture(p: Parts, lit: UltraBuilder): (Lamp & { range: number })[] {
  const b = p.solid, right = Array.from({ length: 10 }, (_, i) => 1.365 + i * 0.712), rows = Array.from({ length: 13 }, (_, r) => 6.75 - r * 1.14);
  chairs(b, rows.flatMap((z) => [{ z, xs: right }, { z, xs: right.map((x) => -x).reverse() }]), 0.712);
  shifted(b, MID - 3, () => shifted(lit, MID - 3, () => { for (const [y, top] of [[3.5, 6.2], [6.5, 8.6]] as const) tier(b, lit, HX * 2 - 0.3, HZ * 2 + 6 - 0.4, y, top); }));
  stage(b, lit); vestibule(b, lit); roundHall(b, lit);
  for (const i of [4, 8, 12, 16, 20]) settee(b, i);
  // věnec žárovek kolem světlíku
  for (let i = 0; i < 40; i++) { const q = vault((i + 0.5) / 40 * Math.PI * 2, 0.565); b.lathe(at(q.x, q.y - 0.16, q.z), [[0.05, 0], [0.09, 0.08], [0.1, 0.16]], GILT, 14); lit.ball(q.x, q.y - 0.21, q.z, 0.085, { color: '#ffd79a', rough: 1, glow: 1.9 }, 12, 1.15); }
  return [
    { x: 0, y: 8.4, z: -11, power: 105, range: 26, color: '#ffd7a2' }, { x: 0, y: 8.4, z: -4.5, power: 105, range: 26, color: '#ffd7a2' }, { x: 0, y: 8.4, z: 2.5, power: 105, range: 26, color: '#ffd7a2' },
    { x: 0, y: 6.5, z: -14.4, power: 45, range: 12, color: '#ffc98c' }, { x: 0, y: 2.75, z: 11.6, power: 9, range: 7, color: '#ffce94' }, { x: 0, y: 3.6, z: 18.4, power: 42, range: 10, color: '#ffce94' }, { x: 0, y: 3.6, z: 22, power: 42, range: 10, color: '#ffce94' },
  ];
}
