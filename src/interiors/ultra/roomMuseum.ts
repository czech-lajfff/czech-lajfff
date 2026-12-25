// Muzejní sál Ultra: pilastry s římsou, fabion, světlík, obrazy, vitríny s exponáty a zavěšený kus podle sbírky.
// Vitríny, pokladna, okna a dveře stojí přesně tam, kde v běžné místnosti; exponáty odpovídají popiskům hry.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import type { Piece } from '../museum';
import type { Lamp, Parts } from './roomFurniture';
import { BRASS, door, IRON, type Palette, picture, STEEL, V, wallFrame, windowRows, windows } from './roomShell';

const HALLS: Record<'geology' | 'maps' | 'city' | 'medieval', { wall: string; dado: string }> = {
  geology: { wall: '#7d8b72', dado: '#3d4a42' }, maps: { wall: '#8a4a3d', dado: '#3f3330' }, city: { wall: '#61758a', dado: '#36404b' }, medieval: { wall: '#7d3a35', dado: '#3b2c2a' },
};
const hallOf = (pieces: readonly Piece[]): keyof typeof HALLS => pieces.includes('minerals') ? 'geology' : pieces.includes('globe') ? 'maps' : pieces.includes('tram') ? 'city' : 'medieval';
const STUCCO: Surface = { color: '#e6dcc6', wood: -0.35, rough: 0.82 }, GILT: Surface = { color: '#c79a45', metal: 0.85, rough: 0.34 }, OAK: Surface = { color: '#5f3d24', rough: 0.36 };
const PALETTE: Palette = { wall: '#cccccc', ceiling: '#eee6d4', wood: '#5f3d24', trim: '#4a2f1c', floor: '#c9bda6' };
const DADO = 0.95, ORDER = 6.1, COVE = 7.2, COVE_IN = 1.5;

/** profil [odstup od zdi, výška] zdola nahoru obtažený kolem místnosti s pokosem v rozích; `gap` vynechá dveře, `shift` posune obdélník podél z */
export function moulding(b: UltraBuilder, W: number, D: number, profile: readonly (readonly [number, number])[], s: Surface, gap = 0, sides: readonly number[] = [0, 1, 2, 3], shift = 0): void {
  for (const side of sides) {
    const half = (side % 2 ? D : W) / 2, wall = new THREE.Matrix4().makeTranslation(0, 0, shift).multiply(wallFrame(side, W, D)), pos: number[] = [], nor: number[] = [], idx: number[] = [];
    for (let i = 1; i < profile.length; i++) {
      const [d0, y0] = profile[i - 1], [d1, y1] = profile[i], l = Math.hypot(d1 - d0, y1 - y0);
      if (l < 1e-6) continue;
      const ny = -(d1 - d0) / l, nz = (y1 - y0) / l;
      for (const [a, c] of gap && side === 2 ? [[-1, -gap], [gap, 1]] : [[-1, 1]]) {
        const x = (e: number, d: number) => Math.abs(e) === 1 ? e * (half - d) : e, base = pos.length / 3;
        pos.push(x(a, d0), y0, d0, x(c, d0), y0, d0, x(c, d1), y1, d1, x(a, d1), y1, d1);
        for (let k = 0; k < 4; k++) nor.push(0, ny, nz);
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    b.add(g, wall, s);
  }
}

/** světlík: rozměry skla pod stropem */
export const laylight = (W: number, D: number): { w: number; d: number } => ({ w: W * 0.46, d: D * 0.66 });

function floor(b: UltraBuilder, W: number, D: number): void {
  b.box(at(0, -0.02, 0), W, 0.02, D, { color: '#6d655a', rough: 0.9 });
  const s = 1.2, g = new THREE.PlaneGeometry(s - 0.006, s - 0.006).rotateX(-Math.PI / 2), inset = new THREE.PlaneGeometry(0.34, 0.34).rotateX(-Math.PI / 2).rotateY(Math.PI / 4);
  const nx = Math.floor((W / 2 - 0.9) / s), nz = Math.floor((D / 2 - 0.9) / s), x1 = nx * s, z1 = nz * s, R = 3.1;
  for (let i = -nx; i < nx; i++) for (let k = -nz; k < nz; k++) {
    const x = (i + 0.5) * s, z = (k + 0.5) * s, t = 0.93 + b.rnd() * 0.1;
    b.add(g, at(x, 0, z), { color: (i + k) % 2 ? '#d3c7af' : '#bfb196', wood: -0.6, rough: 0.14 }, () => t);
  }
  for (let i = -nx + 1; i < nx; i++) for (let k = -nz + 1; k < nz; k++) if (Math.hypot(i * s, k * s) > R + 0.3) b.add(inset, at(i * s, 0.002, k * s), { color: '#5a3a33', wood: -0.6, rough: 0.12 });
  // obruba: tmavý a červený pás
  for (const [a, c, col] of [[0, 0.32, '#3b3a38'], [0.32, 0.5, '#d8ccb4'], [0.5, 3, '#8a5a4b']] as const) {
    const xa = x1 + a, xc = Math.min(W / 2, x1 + c), za = z1 + a, zc = Math.min(D / 2, z1 + c), m: Surface = { color: col, wood: -0.7, rough: 0.14 };
    for (const e of [-1, 1]) { b.box(at(e * (xa + xc) / 2, -0.004, 0), xc - xa, 0.006, zc * 2, m); b.box(at(0, -0.004, e * (za + zc) / 2), xa * 2, 0.006, zc - za, m); }
  }
  // hvězdicový medailon uprostřed
  const ring = (r0: number, r1: number, y: number, color: string) => b.add(new THREE.RingGeometry(r0, r1, 72), at(0, y, 0, -Math.PI / 2), { color, wood: -0.6, rough: 0.12 });
  ring(0, R, 0.003, '#d8ccb4'); ring(R - 0.22, R, 0.005, '#3b3a38'); ring(R - 0.5, R - 0.36, 0.005, '#8a5a4b');
  for (let i = 0; i < 16; i++) for (const e of [0, 1]) {
    const a = i * Math.PI / 8, r = i % 2 ? 1.75 : 2.5, w = 0.2, p = [new THREE.Vector2(0, 0), new THREE.Vector2(e ? w : -w, r * 0.32), new THREE.Vector2(0, r)];
    b.add(new THREE.ShapeGeometry(new THREE.Shape(e ? p : p.reverse())), at(0, i % 2 ? 0.006 : 0.008, 0, -Math.PI / 2, 0, a), { color: e ? (i % 2 ? '#8a5a4b' : '#3b3a38') : (i % 2 ? '#b98a6a' : '#7c776d'), wood: -0.6, rough: 0.12 });
  }
  ring(0, 0.34, 0.01, '#c79a45');
}

/** pilastr s kanelurami, patkou a hlavicí */
function pilaster(b: UltraBuilder, m: THREE.Matrix4): void {
  const put = (x: number, y: number, z: number) => m.clone().multiply(at(x, y, z)), h = ORDER - DADO, w = 0.52;
  b.box(put(0, DADO / 2, 0.11), w + 0.18, DADO, 0.22, STUCCO);
  for (const [y, ww, hh, d] of [[DADO + 0.05, w + 0.16, 0.1, 0.24], [DADO + 0.14, w + 0.08, 0.08, 0.2], [ORDER - 0.5, w + 0.05, 0.05, 0.18], [ORDER - 0.05, w + 0.24, 0.1, 0.27]]) b.box(put(0, y, d / 2), ww, hh, d, STUCCO);
  b.box(put(0, DADO + h / 2, 0.06), w, h, 0.12, STUCCO);
  for (let i = 0; i < 5; i++) b.add(new THREE.CapsuleGeometry(0.036, h - 1.2, 3, 10), put((i - 2) * 0.095, DADO + h / 2 - 0.13, 0.118), { ...STUCCO, color: '#efe6d2' });
  // hlavice: listy a voluty
  const leaf = new THREE.SphereGeometry(1, 10, 6);
  for (let i = 0; i < 7; i++) b.add(leaf, put((i - 3) * 0.085, ORDER - 0.33 + (i % 2 ? 0.05 : 0), 0.15).multiply(new THREE.Matrix4().makeScale(0.045, 0.13, 0.035)), GILT);
  for (const e of [-1, 1]) { b.add(new THREE.TorusGeometry(0.07, 0.024, 8, 20), put(e * (w / 2 + 0.02), ORDER - 0.17, 0.2), GILT); b.add(new THREE.SphereGeometry(0.03, 10, 8), put(e * (w / 2 + 0.02), ORDER - 0.17, 0.21), GILT); }
}

export function museumShell(b: UltraBuilder, W: number, D: number, H: number, pieces: readonly Piece[]): void {
  const hall = HALLS[hallOf(pieces)], wall: Surface = { color: hall.wall, wood: -1, rough: 0.92 }, stone: Surface = { color: hall.dado, wood: -0.8, rough: 0.2 };
  floor(b, W, D);
  for (let side = 0; side < 4; side++) {
    const len = side % 2 ? D : W, m = wallFrame(side, W, D);
    b.add(new THREE.PlaneGeometry(len, ORDER, 16, 10), m.clone().multiply(at(0, ORDER / 2, 0)), wall, (q) => 0.8 + 0.2 * Math.min(1, (len / 2 - Math.abs(q.x)) / 1.2));
  }
  moulding(b, W, D, [[0.05, 0], [0.05, 0.16], [0.03, 0.2], [0.03, DADO - 0.12]], stone, 0.98);
  moulding(b, W, D, [[0.03, DADO - 0.12], [0.07, DADO - 0.09], [0.07, DADO - 0.03], [0.04, DADO], [0, DADO]], STUCCO, 0.98);
  // architráv, vlys a římsa se zubořezem, fabion ke stropu
  moulding(b, W, D, [[0, ORDER], [0.16, ORDER], [0.16, ORDER + 0.16], [0.19, ORDER + 0.17], [0.19, ORDER + 0.32], [0.22, ORDER + 0.36], [0.12, ORDER + 0.36]], STUCCO);
  moulding(b, W, D, [[0.12, ORDER + 0.36], [0.12, ORDER + 0.72]], { color: hall.wall, wood: -0.6, rough: 0.8 });
  moulding(b, W, D, [[0.12, ORDER + 0.72], [0.2, ORDER + 0.74], [0.2, ORDER + 0.86], [0.42, ORDER + 0.88], [0.42, ORDER + 0.96], [0.5, ORDER + 1.04], [0.5, COVE - 0.03], [0.14, COVE]], STUCCO);
  moulding(b, W, D, [[0.421, ORDER + 0.905], [0.425, ORDER + 0.94]], GILT);
  moulding(b, W, D, Array.from({ length: 13 }, (_, i) => { const a = i / 12 * Math.PI / 2; return [0.14 + (COVE_IN - 0.14) * (1 - Math.cos(a)), COVE + (H - COVE) * Math.sin(a)] as [number, number]; }), { ...STUCCO, color: '#efe7d6' });
  const dentil = new THREE.BoxGeometry(0.12, 0.12, 0.1), swag = { ...GILT, rough: 0.4 };
  for (let side = 0; side < 4; side++) {
    const len = side % 2 ? D : W, m = wallFrame(side, W, D), n = Math.round((len - 0.6) / 0.24);
    for (let i = 0; i < n; i++) b.add(dentil, m.clone().multiply(at((i - (n - 1) / 2) * 0.24, ORDER + 0.8, 0.25)), STUCCO);
    // festony na vlysu
    const k = Math.round(len / 1.6), step = len / k;
    for (let i = 0; i < k; i++) {
      const c = -len / 2 + (i + 0.5) * step;
      b.tube(Array.from({ length: 7 }, (_, j) => { const t = j / 6 * 2 - 1; return V(c + t * step * 0.4, ORDER + 0.62 - 0.14 * (1 - t * t), 0.14).applyMatrix4(m); }), 0.024, swag, 7, 18);
      b.lathe(m.clone().multiply(at(c - step / 2, ORDER + 0.54, 0.12, Math.PI / 2)), [[0.09, 0], [0.085, 0.02], [0.05, 0.025], [0.04, 0.045], [0, 0.05]], swag, 18);
    }
  }
  // strop s rámem světlíku; sklo je zvlášť (jas podle denní doby)
  b.add(new THREE.PlaneGeometry(W - COVE_IN * 2 + 0.1, D - COVE_IN * 2 + 0.1), at(0, H - 0.005, 0, Math.PI / 2), { ...STUCCO, color: '#efe7d6' });
  const { w, d } = laylight(W, D), bar: Surface = { color: '#4c4a44', metal: 0.5, rough: 0.45 };
  for (const e of [-1, 1]) for (const [o, t, y] of [[0.14, 0.28, 0.1], [0.36, 0.14, 0.06]]) { b.box(at(e * (w / 2 + o), H - y / 2, 0), t, y, d + o * 2 + t, STUCCO); b.box(at(0, H - y / 2, e * (d / 2 + o)), w + o * 2 + t, y, t, STUCCO); }
  const nx = Math.round(w / 1.05), nz = Math.round(d / 1.05);
  for (let i = 0; i <= nx; i++) b.box(at(-w / 2 + i * w / nx, H - 0.06, 0), i % 3 ? 0.035 : 0.09, i % 3 ? 0.05 : 0.09, d, bar);
  for (let i = 0; i <= nz; i++) b.box(at(0, H - 0.06, -d / 2 + i * d / nz), w, i % 3 ? 0.05 : 0.09, i % 3 ? 0.035 : 0.09, bar);
  windows(b, W, D, PALETTE, null); door(b, D, PALETTE);
  // pilastry mezi okny a na čelních stěnách, obrazy nad okny
  for (const side of [1, 3]) { const m = wallFrame(side, W, D); for (const z of windowRows(D)) { const x = side === 1 ? z : -z; if (z + 2 < D / 2 - 0.5) pilaster(b, m.clone().multiply(at(side === 1 ? z + 2 : -z - 2, 0, 0))); picture(b, m.clone().multiply(at(x, 4.45, 0.02)), 2.3, 1.75, GILT); } }
  for (const side of [0, 2]) {
    const m = wallFrame(side, W, D), xs = side ? [W * 0.15, W * 0.36] : [W * 0.17, W * 0.42];
    for (const x of xs) for (const e of [-1, 1]) pilaster(b, m.clone().multiply(at(e * x, 0, 0)));
    if (!side) { picture(b, m.clone().multiply(at(0, 3.5, 0.02)), W * 0.28, 3.4, GILT, 0); for (const e of [-1, 1]) picture(b, m.clone().multiply(at(e * W * 0.295, 3.5, 0.02)), W * 0.17, 3.1, GILT, e < 0 ? 3 : 2); }
    else for (const e of [-1, 1]) picture(b, m.clone().multiply(at(e * W * 0.255, 3.4, 0.02)), W * 0.13, 2.7, GILT, e < 0 ? 5 : 3);
  }
  // hodiny nade dveřmi
  const south = wallFrame(2, W, D), put = (x: number, y: number, z: number, rz = 0) => south.clone().multiply(at(x, y, z, 0, 0, rz));
  b.lathe(south.clone().multiply(at(0, 4.1, 0.0, Math.PI / 2)), [[0.62, 0], [0.62, 0.08], [0.56, 0.13], [0.52, 0.1], [0.5, 0.07], [0, 0.07]], { ...GILT }, 48);
  b.add(new THREE.CircleGeometry(0.5, 48), put(0, 4.1, 0.075), { color: '#f0ead9', rough: 0.35 });
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; b.box(put(Math.sin(a) * 0.42, 4.1 + Math.cos(a) * 0.42, 0.08, -a), i % 3 ? 0.018 : 0.035, 0.09, 0.006, IRON); }
  b.box(put(0.1, 4.16, 0.086, -1.05), 0.03, 0.28, 0.006, IRON); b.box(put(-0.12, 4.22, 0.09, 0.8), 0.022, 0.4, 0.006, IRON);
}

type Put = (x: number, y: number, z: number, rx?: number, ry?: number, rz?: number) => THREE.Matrix4;
const TOP = 1.06;

function minerals(b: UltraBuilder, p: Put, i: number): void {
  const colors = [['#6d4fa8', '#a893d6'], ['#d99a2e', '#f0cf7a'], ['#4f9a8c', '#a9d8cc'], ['#c9d5dc', '#f2f5f5'], ['#b2475c', '#e0a0ac'], ['#3f6fae', '#9fc0e4']];
  for (let j = 0; j < 4; j++) {
    const a = j * Math.PI / 2 + 0.6 + i, cx = Math.cos(a) * 0.36, cz = Math.sin(a) * 0.34, [dark, light] = colors[(i + j) % colors.length], r = 0.13 + b.rnd() * 0.04;
    const rock = new THREE.IcosahedronGeometry(1, 3), q = rock.getAttribute('position');
    for (let k = 0; k < q.count; k++) { const x = q.getX(k), y = q.getY(k), z = q.getZ(k), f = 1 + 0.16 * Math.sin(x * 5 + j) * Math.cos(z * 6 + i) + 0.08 * Math.sin(y * 11 + x * 9); q.setXYZ(k, x * f, y * f, z * f); }
    rock.computeVertexNormals();
    b.add(rock, p(cx, TOP + 0.06, cz).multiply(new THREE.Matrix4().makeScale(r * 1.35, 0.08, r * 1.2)), { color: '#6b6259', wood: -1, rough: 0.8 });
    for (let k = 0; k < 16; k++) {
      const t = k / 16, w = 0.018 + b.rnd() * 0.03, h = (0.12 + b.rnd() * 0.26) * (1.15 - t * 0.6), ang = k * 2.4, d = r * Math.sqrt(t) * 0.9, m = p(cx + Math.cos(ang) * d, TOP + 0.08, cz + Math.sin(ang) * d, Math.sin(ang) * t * 0.75, b.rnd() * 3, -Math.cos(ang) * t * 0.75), s: Surface = { color: k % 3 ? dark : light, rough: 0.05, metal: 0.15 };
      const flat = (g: THREE.BufferGeometry) => { const o = g.toNonIndexed(); o.computeVertexNormals(); return o; };
      b.add(flat(new THREE.CylinderGeometry(w, w * 1.05, h, 6, 1, true)), m.clone().multiply(at(0, h / 2, 0)), s, (v) => 0.6 + 0.6 * (v.y / h + 0.5));
      b.add(flat(new THREE.ConeGeometry(w, w * 1.7, 6, 1, true)), m.clone().multiply(at(0, h + w * 0.85, 0)), { ...s, color: light });
    }
  }
}

function meteorite(b: UltraBuilder, p: Put, i: number): void {
  const g = new THREE.IcosahedronGeometry(1, 16), q = g.getAttribute('position'), pits = Array.from({ length: 34 }, () => new THREE.Vector3(b.rnd() - 0.5, b.rnd() - 0.5, b.rnd() - 0.5).normalize()), v = new THREE.Vector3();
  for (let k = 0; k < q.count; k++) {
    v.fromBufferAttribute(q, k);
    let f = 1 + 0.13 * Math.sin(v.x * 2.7 + i) * Math.cos(v.y * 3.1) + 0.05 * Math.sin(v.z * 6 + i);
    for (const c of pits) { const d = v.distanceTo(c); if (d < 0.36) f -= 0.07 * Math.cos(d / 0.36 * Math.PI / 2); }
    q.setXYZ(k, v.x * f, v.y * f, v.z * f);
  }
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  // sdílené vrcholy podle polohy: hladké stínování
  const map = new Map<string, number>(), pos: number[] = [], idx: number[] = [];
  for (let k = 0; k < q.count; k++) { const key = `${q.getX(k).toFixed(4)},${q.getY(k).toFixed(4)},${q.getZ(k).toFixed(4)}`; let id = map.get(key); if (id === undefined) { id = pos.length / 3; map.set(key, id); pos.push(q.getX(k), q.getY(k), q.getZ(k)); } idx.push(id); }
  const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); s.setIndex(idx); s.computeVertexNormals();
  b.add(s, p(0, TOP + 0.42, 0, 0.2, i, 0.15).multiply(new THREE.Matrix4().makeScale(0.42, 0.29, 0.34)), { color: '#4a4440', wood: -0.5, metal: 0.55, rough: 0.42 });
  for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3; b.tube([p(0, 0, 0), p(0, 0, 0)].map((m, j) => V(Math.cos(a) * (j ? 0.2 : 0.3), TOP + (j ? 0.24 : 0), Math.sin(a) * (j ? 0.16 : 0.26)).applyMatrix4(m)), 0.011, BRASS, 8, 2); }
  b.lathe(p(0, TOP, 0), [[0.36, 0], [0.36, 0.02], [0.33, 0.03], [0, 0.03]], { color: '#221f1d', rough: 0.3 }, 40);
}

/** hrubé obrysy světadílů [délka, šířka] */
const LANDS: readonly (readonly (readonly [number, number])[])[] = [
  [[-165, 65], [-130, 70], [-95, 72], [-80, 63], [-60, 55], [-66, 45], [-80, 32], [-81, 25], [-97, 26], [-90, 16], [-78, 8], [-95, 15], [-112, 27], [-124, 40], [-130, 54], [-150, 59]],
  [[-78, 8], [-60, 9], [-35, -6], [-40, -22], [-56, -36], [-68, -54], [-74, -45], [-70, -18], [-81, -5]],
  [[-17, 15], [-6, 35], [10, 37], [32, 31], [43, 12], [51, 11], [40, -10], [34, -25], [19, -35], [12, -18], [9, 4], [-8, 5]],
  [[-9, 37], [-9, 43], [0, 48], [8, 57], [20, 70], [60, 70], [100, 77], [140, 73], [178, 67], [160, 58], [140, 52], [128, 40], [121, 30], [108, 20], [103, 2], [97, 17], [88, 22], [78, 8], [70, 21], [57, 26], [50, 14], [43, 13], [35, 30], [36, 37], [26, 39], [20, 40], [12, 45], [3, 42]],
  [[114, -22], [131, -12], [142, -11], [153, -27], [147, -38], [131, -32], [115, -34]], [[-50, 60], [-22, 70], [-30, 82], [-60, 80], [-55, 68]],
];
const inside = (x: number, y: number, ring: readonly (readonly [number, number])[]) => { let r = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
export const onLand = (lon: number, lat: number): boolean => lat < -70 || LANDS.some((r) => inside(lon, lat, r));

export function globeBall(b: UltraBuilder, m: THREE.Matrix4, r: number): void {
  b.add(new THREE.SphereGeometry(r, 64, 40), m, { color: '#7ea6a4', wood: -0.2, rough: 0.32 }, (q) => 0.85 + 0.15 * Math.sin(q.y / r * 9) ** 2);
  const N = 144, M = 72, pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const lon = -180 + (i + 0.5) * 360 / N, lat = -90 + (j + 0.5) * 180 / M;
    if (!onLand(lon, lat)) continue;
    const base = pos.length / 3;
    for (const [e, f] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const a = (i + e) / N * Math.PI * 2, c = -Math.PI / 2 + (j + f) / M * Math.PI, x = Math.sin(a) * Math.cos(c), y = Math.sin(c), z = Math.cos(a) * Math.cos(c); pos.push(x * r * 1.006, y * r * 1.006, z * r * 1.006); nor.push(x, y, z); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  b.add(g, m, { color: '#c9a469', wood: -0.3, rough: 0.4 }, (q) => 0.8 + 0.3 * Math.abs(Math.sin(q.x / r * 7 + q.y / r * 5)));
  const line: Surface = { color: '#5d5140', rough: 0.5 };
  for (let k = 0; k < 6; k++) b.add(new THREE.TorusGeometry(r * 1.007, r * 0.0035, 4, 72), m.clone().multiply(at(0, 0, 0, 0, k * Math.PI / 6)), line);
  for (const lat of [-66, -45, -23, 0, 23, 45, 66]) { const a = lat * Math.PI / 180; b.add(new THREE.TorusGeometry(r * 1.007 * Math.cos(a), r * 0.0035, 4, 72), m.clone().multiply(at(0, r * 1.007 * Math.sin(a), 0, Math.PI / 2)), line); }
}

function globe(b: UltraBuilder, p: Put): void {
  const y = TOP + 0.47;
  b.lathe(p(0, TOP, 0), [[0.26, 0], [0.27, 0.02], [0.2, 0.05], [0.07, 0.07], [0.05, 0.1], [0, 0.1]], { ...OAK, wood: 0 }, 32);
  globeBall(b, p(0, y, 0, 0, 0.6, 0.41), 0.3);
  b.add(new THREE.TorusGeometry(0.335, 0.012, 8, 64), p(0, y, 0), BRASS);
  b.add(new THREE.RingGeometry(0.35, 0.43, 64).rotateX(-Math.PI / 2), p(0, y + 0.006, 0), { ...OAK, wood: 0 }); b.add(new THREE.RingGeometry(0.35, 0.43, 64).rotateX(Math.PI / 2), p(0, y - 0.012, 0), { ...OAK, wood: 0 });
  b.add(new THREE.CylinderGeometry(0.43, 0.43, 0.018, 64, 1, true), p(0, y - 0.003, 0), BRASS);
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); b.lathe(p(c * 0.39, TOP + 0.015, s * 0.39), [[0.03, 0], [0.018, 0.03], [0.026, 0.1], [0.014, 0.2], [0.026, 0.32], [0.016, 0.44]], { ...OAK, wood: 0 }, 14); b.tube([V(c * 0.39, TOP + 0.09, s * 0.39), V(0, TOP + 0.08, 0)].map((v) => v.applyMatrix4(p(0, 0, 0))), 0.012, { ...OAK, wood: 0 }, 8, 2); }
}

/** triptych se zlatým pozadím a postavami svatých, vlastní kompozice bez předlohy */
function panel(b: UltraBuilder, p: Put): void {
  const robe = ['#9d3a40', '#2f4f7d', '#3f6248', '#7b5a2c', '#6a3f6e'];
  const figure = (m: THREE.Matrix4, h: number, k: number) => {
    const s = h / 0.42, q = (x: number, y: number, z: number) => m.clone().multiply(at(x * s, y * s, z));
    const body = new THREE.Shape([[-0.075, 0], [0.075, 0], [0.06, 0.16], [0.07, 0.27], [0.03, 0.315], [-0.03, 0.315], [-0.07, 0.27], [-0.06, 0.16]].map(([x, y]) => new THREE.Vector2(x * s, y * s)));
    b.add(new THREE.ExtrudeGeometry(body, { depth: 0.006, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.004, bevelSegments: 2 }), q(0, 0, 0.004), { color: robe[k % 5], wood: -0.2, rough: 0.45 });
    b.add(new THREE.ShapeGeometry(new THREE.Shape([[-0.02, 0.01], [0.055, 0.01], [0.03, 0.28], [-0.005, 0.28]].map(([x, y]) => new THREE.Vector2(x * s, y * s)))), q(0, 0, 0.0155), { color: robe[(k + 2) % 5], rough: 0.45 });
    b.add(new THREE.CircleGeometry(0.058 * s, 28), q(0, 0.355, 0.006), { color: '#e8c45a', metal: 0.8, rough: 0.22 });
    b.add(new THREE.SphereGeometry(0.03 * s, 14, 10), q(0, 0.35, 0.01).multiply(new THREE.Matrix4().makeScale(0.85, 1.15, 0.4)), { color: '#dcb290', rough: 0.5 });
    b.add(new THREE.SphereGeometry(0.014 * s, 8, 6), q(-0.01, 0.2, 0.017), { color: '#dcb290', rough: 0.5 });
  };
  const wing = (m: THREE.Matrix4, w: number, h: number, count: number, k: number) => {
    const q = (x: number, y: number, z: number, rz = 0) => m.clone().multiply(at(x, y, z, 0, 0, rz));
    b.board(q(0, h / 2, -0.012), w, h, 0.02, { ...OAK, wood: 0.6 }); b.box(q(0, h / 2, 0.001), w - 0.05, h - 0.05, 0.004, { color: '#cfa040', wood: -0.3, metal: 0.8, rough: 0.3 });
    for (const e of [-1, 1]) { b.box(q(e * (w / 2 - 0.014), h / 2, 0.006), 0.028, h, 0.028, GILT); b.box(q(0, h / 2 + e * (h / 2 - 0.014), 0.006), w, 0.028, 0.028, GILT); }
    const step = (w - 0.06) / count;
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * step, r = step * 0.42, big = count > 1 && i === (count - 1) / 2;
      b.tube(Array.from({ length: 9 }, (_, j) => { const t = j / 8 * 2 - 1; return V(x + t * r, h - 0.13 + 0.07 * Math.sqrt(1 - t * t), 0.01).applyMatrix4(m); }), 0.006, GILT, 6, 20);
      figure(q(x, 0.05, 0), big ? h * 0.74 : h * 0.66, k + i);
    }
  };
  b.board(p(0, TOP + 0.04, 0.02), 0.84, 0.08, 0.2, { ...OAK, wood: 0.7 });
  wing(p(0, TOP + 0.08, 0), 0.62, 0.68, 3, 0);
  for (const e of [-1, 1]) wing(p(e * 0.43, TOP + 0.08, 0.11, 0, -e * 0.72), 0.3, 0.68, 1, e + 3);
}

function print(b: UltraBuilder, p: Put, i: number): void {
  b.board(p(0, TOP + 0.05, 0.02, -Math.PI / 2 + 0.3), 0.9, 0.62, 0.02, OAK); b.box(p(0, TOP + 0.055, 0.31), 0.9, 0.035, 0.02, { ...OAK, wood: 0 });
  const tilt = (x: number, y: number, z: number) => p(0, TOP + 0.075, 0.02, 0.3).multiply(at(x, y, z)), ink: Surface = { color: '#3b2f28', rough: 0.9 };
  for (const e of [-1, 1]) {
    b.box(tilt(e * 0.2, 0.0, 0), 0.4, 0.014, 0.56, { color: '#5b2f22', wood: -0.6, rough: 0.6 });
    // blok listů prohnutý ke hřbetu
    const g = new THREE.BoxGeometry(0.37, 0.05, 0.52, 14, 1, 1), q = g.getAttribute('position');
    for (let k = 0; k < q.count; k++) { const t = (e * q.getX(k)) / 0.37 + 0.5; if (q.getY(k) > 0) q.setY(k, 0.012 + 0.032 * Math.sin(Math.min(1, t * 1.25 + 0.1) * Math.PI * 0.75)); }
    g.computeVertexNormals();
    b.add(g, tilt(e * 0.19, 0.03, 0), { color: '#e6d8b4', wood: -0.4, rough: 0.9 });
    const y = 0.069;
    const picturePage = e < 0;
    if (picturePage) {
      // rytina: rámeček, kopce a věž
      for (const [w, d, x, z] of [[0.28, 0.004, 0, -0.18], [0.28, 0.004, 0, 0.06], [0.004, 0.24, -0.14, -0.06], [0.004, 0.24, 0.14, -0.06]]) b.box(tilt(e * 0.19 + x, y, z), w, 0.002, d, ink);
      for (let k = 0; k < 9; k++) b.box(tilt(e * 0.19 + (k - 4) * 0.026, y, 0.0 - 0.02 * Math.sin(k * 1.3 + i)), 0.012, 0.002, 0.05 + 0.03 * (k % 3), ink);
      for (let k = 0; k < 5; k++) b.box(tilt(e * 0.19, y, 0.11 + k * 0.022), 0.26 - (k === 4 ? 0.1 : 0), 0.002, 0.005, ink);
    } else for (const c of [-1, 1]) for (let k = 0; k < 18; k++) { const l = 0.12 * (k === 17 ? 0.5 : 0.92 + 0.08 * b.rnd()), first = c < 0 && k < 4; b.box(tilt(e * 0.19 + c * 0.072 - (0.12 - l) / 2 + (first ? 0.022 : 0), y, -0.2 + k * 0.023), first ? l - 0.045 : l, 0.002, 0.005, ink); }
    if (!picturePage) b.box(tilt(0.077, y, -0.166), 0.036, 0.003, 0.07, { color: '#a5342c', rough: 0.7 });
  }
  b.box(tilt(0.03, 0.073, 0.05), 0.014, 0.003, 0.5, { color: '#8a2a2a', rough: 0.7 });
}

function tram(b: UltraBuilder, p: Put, i: number): void {
  const red: Surface = { color: ['#9b3a2c', '#7a2f2a'][i % 2], rough: 0.22 }, cream: Surface = { color: '#e5dbc0', rough: 0.25 }, y = TOP + 0.05;
  b.board(p(0, TOP + 0.012, 0), 1.16, 0.024, 0.42, { ...OAK, wood: 0 }); b.box(p(0, TOP + 0.027, 0), 1.12, 0.008, 0.36, { color: '#6d675e', wood: -1, rough: 0.95 });
  for (const e of [-1, 1]) b.box(p(0, TOP + 0.036, e * 0.1), 1.12, 0.012, 0.012, STEEL);
  b.box(p(0, y + 0.07, 0), 0.94, 0.05, 0.27, IRON);
  for (const x of [-0.2, 0.2]) for (const e of [-1, 1]) { b.add(new THREE.CylinderGeometry(0.055, 0.055, 0.014, 28).rotateX(Math.PI / 2), p(x, y + 0.045, e * 0.1), STEEL); b.box(p(x, y + 0.075, e * 0.145), 0.15, 0.045, 0.02, IRON); for (let k = 0; k < 4; k++) b.add(new THREE.TorusGeometry(0.011, 0.003, 5, 12).rotateX(Math.PI / 2), p(x - 0.055, y + 0.06 + k * 0.009, e * 0.155), STEEL); }
  // skříň: dolní díl, okenní sloupky, střecha s nástavbou
  b.box(p(0, y + 0.18, 0), 0.72, 0.17, 0.32, red); b.box(p(0, y + 0.268, 0), 0.73, 0.012, 0.33, cream); b.box(p(0, y + 0.13, 0.161), 0.7, 0.006, 0.004, BRASS); b.box(p(0, y + 0.13, -0.161), 0.7, 0.006, 0.004, BRASS);
  for (let k = 0; k <= 6; k++) for (const e of [-1, 1]) b.box(p(-0.35 + k * 0.7 / 6, y + 0.34, e * 0.154), 0.016, 0.15, 0.012, cream);
  for (const e of [-1, 1]) { b.box(p(0, y + 0.415, e * 0.154), 0.72, 0.02, 0.014, cream); b.box(p(e * 0.352, y + 0.34, 0), 0.012, 0.15, 0.3, cream); }
  b.box(p(0, y + 0.33, 0), 0.68, 0.13, 0.29, { color: '#26343a', rough: 0.05 });
  for (const [w, h, d, yy] of [[1.02, 0.018, 0.36, 0.435], [0.98, 0.016, 0.31, 0.45], [0.7, 0.045, 0.17, 0.475], [0.74, 0.012, 0.21, 0.503]]) b.box(p(0, y + yy, 0), w, h, d, { color: '#8d8675', rough: 0.5 });
  for (const e of [-1, 1]) {
    // plošiny s čelem, zábradlím, reflektorem a nárazníkem
    b.box(p(e * 0.425, y + 0.105, 0), 0.14, 0.02, 0.3, { ...OAK, wood: 0 }); b.box(p(e * 0.485, y + 0.19, 0), 0.02, 0.17, 0.3, red);
    for (const s of [-1, 1]) { b.add(new THREE.CylinderGeometry(0.006, 0.006, 0.34, 8), p(e * 0.485, y + 0.27, s * 0.145), BRASS); b.box(p(e * 0.42, y + 0.06, s * 0.17), 0.1, 0.008, 0.045, IRON); }
    b.add(new THREE.CylinderGeometry(0.026, 0.02, 0.025, 20).rotateZ(-e * Math.PI / 2), p(e * 0.505, y + 0.22, 0), BRASS); b.add(new THREE.SphereGeometry(0.02, 14, 10), p(e * 0.513, y + 0.22, 0), { color: '#fff2cc', rough: 0.1, glow: 0.4 });
    b.box(p(e * 0.52, y + 0.09, 0), 0.02, 0.03, 0.18, IRON);
  }
  b.tube([V(0, y + 0.51, 0), V(0.05, y + 0.58, 0), V(-0.42, y + 0.8, 0)].map((v) => v.applyMatrix4(p(0, 0, 0))), 0.006, IRON, 8, 16);
}

/** dřevěný model města nad řekou s mostem a kostelem */
function model(b: UltraBuilder, p: Put, i: number): void {
  b.board(p(0, TOP + 0.02, 0), 1.16, 0.04, 1.1, { ...OAK, wood: 0 }); b.box(p(0, TOP + 0.045, 0), 1.1, 0.012, 1.04, { color: '#a7a07f', wood: -1, rough: 0.95 });
  const y = TOP + 0.051, bend = (x: number) => 0.18 + 0.09 * Math.sin(x * 4 + i);
  const river = new THREE.Shape(); river.moveTo(-0.55, bend(-0.55) - 0.075); for (let k = 1; k <= 20; k++) river.lineTo(-0.55 + k * 0.055, bend(-0.55 + k * 0.055) - 0.075); for (let k = 20; k >= 0; k--) river.lineTo(-0.55 + k * 0.055, bend(-0.55 + k * 0.055) + 0.075);
  b.add(new THREE.ShapeGeometry(river).rotateX(Math.PI / 2), p(0, y + 0.002, 0).multiply(new THREE.Matrix4().makeScale(1, -1, 1)), { color: '#4f7480', rough: 0.06 });
  const wallC = ['#e7d8b8', '#d9c3a0', '#efe5cf', '#cfae8e'], roofC = ['#a4553c', '#8e4431', '#b5654a'], roof = new THREE.CylinderGeometry(0.5, 0.5, 1, 3, 1).rotateX(-Math.PI / 2).rotateZ(0);
  for (let gx = -6; gx <= 6; gx++) for (let gz = -6; gz <= 6; gz++) {
    const x = gx * 0.08 + (b.rnd() - 0.5) * 0.014, z = gz * 0.078 + (b.rnd() - 0.5) * 0.014;
    if (Math.abs(z - bend(x)) < 0.13 || Math.hypot(x + 0.16, z + 0.2) < 0.13 || gx % 4 === 1) continue;
    const w = 0.05 + b.rnd() * 0.018, d = 0.05 + b.rnd() * 0.02, h = 0.045 + b.rnd() * 0.045, turn = b.rnd() < 0.5 ? 0 : Math.PI / 2;
    b.box(p(x, y + h / 2, z, 0, turn), w, h, d, { color: wallC[Math.floor(b.rnd() * 4)], wood: -0.2, rough: 0.7 });
    b.add(roof, p(x, y + h + 0.012, z, 0, turn).multiply(new THREE.Matrix4().makeScale(w * 1.2, 0.05, d * 1.06)), { color: roofC[Math.floor(b.rnd() * 3)], wood: -0.3, rough: 0.75 });
  }
  // kostel na náměstí
  b.box(p(-0.15, y + 0.06, -0.2), 0.14, 0.12, 0.06, { color: '#d8ccb2', rough: 0.7 }); b.add(roof, p(-0.15, y + 0.138, -0.2, 0, Math.PI / 2).multiply(new THREE.Matrix4().makeScale(0.075, 0.07, 0.145)), { color: '#5c6b66', rough: 0.5 });
  for (const e of [-1, 1]) { b.box(p(-0.235, y + 0.11, -0.2 + e * 0.022), 0.034, 0.22, 0.034, { color: '#cbbd9f', rough: 0.7 }); b.add(new THREE.ConeGeometry(0.026, 0.13, 8), p(-0.235, y + 0.285, -0.2 + e * 0.022), { color: '#4d5a56', rough: 0.45 }); }
  const mx = 0.08, mz = bend(mx);
  b.box(p(mx, y + 0.04, mz), 0.035, 0.014, 0.26, { color: '#b9a888', rough: 0.8 }); for (let k = -2; k <= 2; k++) b.box(p(mx, y + 0.018, mz + k * 0.045), 0.045, 0.035, 0.014, { color: '#a59475', rough: 0.8 });
  for (let k = 0; k < 40; k++) { const x = (b.rnd() - 0.5) * 1.04, z = bend(x) + (b.rnd() < 0.5 ? -1 : 1) * (0.09 + b.rnd() * 0.025); if (Math.abs(z) < 0.5 && Math.abs(x - mx) > 0.04) b.add(new THREE.SphereGeometry(0.014, 8, 6), p(x, y + 0.02, z), { color: '#5c7042', wood: -1, rough: 0.95 }); }
}

function showcase(parts: Parts, lit: UltraBuilder, x: number, z: number, piece: Piece, i: number): void {
  const b = parts.solid, east = x > 0 ? -1 : 1, p: Put = (dx, y, dz, rx = 0, ry = 0, rz = 0) => at(x, 0, z, 0, east * 0.0).multiply(at(dx, y, dz, rx, ry, rz)), S = 1.4;
  // sokl s výplněmi
  b.box(p(0, 0.5, 0), S - 0.1, 0.98, S - 0.1, { color: '#4a2f1c', rough: 0.4 });
  for (let k = 0; k < 4; k++) {
    const m = at(x, 0, z, 0, k * Math.PI / 2), q = (dx: number, y: number, dz: number, rz = 0) => m.clone().multiply(at(dx, y, dz, 0, 0, rz)), f = S / 2 - 0.05;
    b.board(q(0, 0.07, f + 0.02), S - 0.02, 0.14, 0.05, OAK); b.board(q(0, 0.96, f + 0.015), S - 0.04, 0.08, 0.05, OAK); b.board(q(0, 0.19, f + 0.008), S - 0.1, 0.1, 0.03, OAK);
    for (const e of [-1, 0, 1]) b.board(q(e * (S / 2 - 0.1), 0.56, f + 0.008, Math.PI / 2), 0.7, 0.1, 0.03, OAK);
    for (const e of [-1, 1]) b.board(q(e * 0.3, 0.56, f + 0.006, Math.PI / 2), 0.56, 0.36, 0.022, { ...OAK, color: '#6d482b' });
    // mosazný rám skla
    b.add(new THREE.CylinderGeometry(0.014, 0.014, 0.96, 10), q(S / 2 - 0.03, 1.49, S / 2 - 0.03), BRASS);
    for (const y of [1.02, 1.97]) b.box(q(0, y, S / 2 - 0.03), S - 0.06, 0.026, 0.026, BRASS);
    parts.glass.add(new THREE.PlaneGeometry(S - 0.08, 0.93), q(0, 1.495, S / 2 - 0.03), { color: '#e9f1ee' });
    lit.box(q(0, 1.95, S / 2 - 0.065), S - 0.2, 0.012, 0.02, { color: '#ffe9c8', rough: 1, glow: 1.6 });
  }
  parts.glass.add(new THREE.PlaneGeometry(S - 0.08, S - 0.08), p(0, 1.98, 0, -Math.PI / 2), { color: '#e9f1ee' });
  b.box(p(0, 1.03, 0), S - 0.1, 0.03, S - 0.1, { color: ['#3a2430', '#26333b', '#2d3a2c', '#4a2323'][i % 4], wood: -0.9, rough: 1 });
  // popiska na obou podélných stranách
  for (const e of [-1, 1]) { const m = p(0.36, 1.075, e * 0.56, e * 0.5 - Math.PI / 2 + (e < 0 ? Math.PI : 0)); b.box(m, 0.26, 0.15, 0.006, { color: '#efe7d2', rough: 0.8 }); }
  const show: Put = (dx, y, dz, rx = 0, ry = 0, rz = 0) => at(x, 0, z, 0, 0).multiply(at(dx, y, dz, rx, ry, rz));
  switch (piece) {
    case 'minerals': minerals(b, show, i); break;
    case 'meteorite': meteorite(b, show, i); break;
    case 'globe': globe(b, show); break;
    case 'panel': panel(b, show); break;
    case 'print': print(b, show, i); break;
    case 'tram': tram(b, show, i); break;
    case 'model': model(b, show, i); break;
  }
}

export const rope = (b: UltraBuilder, a: THREE.Vector3, top: number) => b.tube([a, V(a.x, (a.y + top) / 2, a.z), V(a.x, top, a.z)], 0.009, IRON, 5, 2);

/** kostra velryby pod světlíkem */
function whale(b: UltraBuilder, D: number, H: number): void {
  const bone: Surface = { color: '#d9cba8', wood: -0.6, rough: 0.6 }, L = Math.min(17, D * 0.52), y = 6.1, z0 = -L / 2;
  const spine = (t: number) => V(0.35 * Math.sin(t * 2.6), y + 0.55 * Math.sin(t * Math.PI) - 0.25 * t, z0 + 3.4 + t * (L - 3.4));
  const n = 46;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), c = spine(t), r = 0.17 * (1 - t * 0.78) * (0.8 + 0.4 * Math.sin(Math.min(1, t * 3) * Math.PI / 2)), next = spine(Math.min(1, t + 0.01)), yaw = Math.atan2(next.x - c.x, next.z - c.z), len = (L - 3.4) / n * 0.72;
    const m = at(c.x, c.y, c.z, 0, yaw);
    b.lathe(m.clone().multiply(at(0, 0, -len / 2, Math.PI / 2)), [[0, 0], [r * 1.08, 0], [r * 1.1, len * 0.12], [r * 0.82, len * 0.4], [r * 0.82, len * 0.6], [r * 1.1, len * 0.88], [r * 1.08, len], [0, len]], bone, 16);
    if (t < 0.85) { const h = r * 2.6 * (1 - t * 0.5); b.board(m.clone().multiply(at(0, r + h / 2, 0.05, 0.25, Math.PI / 2, 0)), len * 0.9, h, 0.035, { ...bone, wood: -0.6 }); for (const e of [-1, 1]) b.add(new THREE.SphereGeometry(1, 10, 6), m.clone().multiply(at(e * r * 2, 0.0, 0)).multiply(new THREE.Matrix4().makeScale(r * 1.3, 0.022, len * 0.42)), bone); }
    else b.add(new THREE.ConeGeometry(r * 0.7, r * 1.5, 8), m.clone().multiply(at(0, -r * 1.4, 0, Math.PI)), bone);
  }
  // žebra
  for (let i = 0; i < 14; i++) for (const e of [-1, 1]) {
    const c = spine(0.03 + i * 0.031), k = Math.sin((i + 2.2) / 16 * Math.PI), w = 1.25 * k, h = 2.0 * k;
    b.tube([V(0.1, 0.05, 0), V(w * 0.62, 0.02, 0.05), V(w, -h * 0.3, 0.16), V(w * 0.92, -h * 0.68, 0.3), V(w * 0.45, -h, 0.42)].map((v) => V(c.x + e * v.x, c.y + v.y, c.z + v.z)), 0.042 - i * 0.0012, bone, 8, 24);
  }
  // lebka: horní čelist se zužuje, dolní tvoří široký oblouk; kostice visí podél horní čelisti
  const s = spine(0), jaw = (x: number, yy: number, z: number) => V(s.x + x, s.y + yy, s.z + z);
  const skull = new THREE.SphereGeometry(1, 28, 18), q = skull.getAttribute('position');
  for (let k = 0; k < q.count; k++) { const z = q.getZ(k), f = z < 0 ? 1 - 0.55 * -z : 1; q.setX(k, q.getX(k) * f); q.setY(k, q.getY(k) * (z < 0 ? 1 - 0.4 * -z : 1)); }
  skull.computeVertexNormals();
  b.add(skull, at(s.x, s.y + 0.02, s.z - 0.5).multiply(new THREE.Matrix4().makeScale(0.78, 0.4, 0.72)), bone);
  for (const e of [-1, 1]) {
    b.tube([jaw(e * 0.4, 0.1, -0.7), jaw(e * 0.36, 0.2, -1.6), jaw(e * 0.2, 0.12, -2.7), jaw(e * 0.05, -0.12, -3.5)], 0.1, bone, 10, 30);
    b.tube([jaw(e * 0.62, -0.18, -0.35), jaw(e * 1.02, -0.4, -1.3), jaw(e * 0.86, -0.42, -2.6), jaw(e * 0.12, -0.3, -3.65)], 0.105, bone, 10, 36);
    for (let k = 0; k < 34; k++) { const t = k / 33, z = -0.95 - t * 2.2; b.box(at(s.x + e * (0.4 - 0.24 * t), s.y - 0.1 - 0.02 * t, s.z + z, 0, 0, e * 0.12), 0.02, 0.5 * (1 - t * 0.6), 0.05, { color: '#4d4335', wood: -0.6, rough: 0.8 }); }
    // ploutev
    const f = spine(0.05), P = (x: number, yy: number, z: number) => V(f.x + e * x, f.y + yy, f.z + z);
    b.add(new THREE.SphereGeometry(1, 14, 10), at(f.x + e * 0.95, f.y - 0.75, f.z + 0.05, 0, 0, e * 0.4).multiply(new THREE.Matrix4().makeScale(0.05, 0.42, 0.32)), bone);
    b.tube([P(1.05, -1.15, 0.05), P(1.2, -1.5, 0.25)], 0.075, bone, 8, 4); for (const d of [0, 0.13]) b.tube([P(1.2 + d, -1.52, 0.2 + d), P(1.42 + d, -1.9, 0.6 + d)], 0.045, bone, 8, 4);
    for (let k = 0; k < 4; k++) for (let j = 0; j < 4 - (k === 0 || k === 3 ? 1 : 0); j++) { const a = 0.1 * k; b.add(new THREE.CapsuleGeometry(0.028 - j * 0.004, 0.13, 3, 8), at(f.x + e * (1.52 + a + j * 0.1), f.y - 2.02 - j * 0.14, f.z + 0.72 + k * 0.05 + j * 0.13, 0.75, 0, e * 0.6), bone); }
  }
  // ocelový nosník a lana
  for (const t of [0.02, 0.25, 0.5, 0.78]) { const c = spine(t); rope(b, V(c.x, c.y + 0.1, c.z), H - 0.05); }
  rope(b, jaw(0, 0.2, -2.2), H - 0.05);
}

/** kluzák z dřevěných žeber a plátna */
function glider(b: UltraBuilder, H: number): void {
  const y = 6, wood: Surface = { ...OAK, color: '#a8794a', wood: 0 }, cloth: Surface = { color: '#e6d7b4', wood: -0.5, rough: 0.85 }, span = 5.6;
  for (const [h, chord] of [[0, 1.5], [1.35, 1.6]] as const) {
    const g = new THREE.PlaneGeometry(span * 2, chord, 48, 8).rotateX(-Math.PI / 2), q = g.getAttribute('position'), lift = (x: number, z: number) => 0.13 * Math.cos(z / chord * 2.4) - 0.02 * Math.abs(Math.sin(x / span * Math.PI * 11)) + 0.03 * Math.abs(x);
    for (let k = 0; k < q.count; k++) q.setY(k, lift(q.getX(k), q.getZ(k)));
    g.computeVertexNormals();
    b.add(g, at(0, y + h, 0), cloth); const under = g.clone(), n = under.getAttribute('normal'); for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k)); const id = under.getIndex()!; for (let k = 0; k < id.count; k += 3) { const t = id.getX(k + 1); id.setX(k + 1, id.getX(k + 2)); id.setX(k + 2, t); }
    b.add(under, at(0, y + h - 0.012, 0), { ...cloth, color: '#d8c59c' });
    for (let k = -11; k <= 11; k++) { const x = k / 11 * (span - 0.02); b.tube(Array.from({ length: 6 }, (_, j) => { const z = (j / 5 - 0.5) * chord; return V(x, y + h + lift(x, z) - 0.03, z); }), 0.014, wood, 6, 10); }
    for (const z of [-chord / 2, chord * 0.2]) b.tube([-1, -0.5, 0, 0.5, 1].map((t) => V(t * span, y + h + lift(t * span, z) - 0.03, z)), 0.026, wood, 8, 20);
  }
  for (const x of [-4.4, -2.2, -0.55, 0.55, 2.2, 4.4]) for (const z of [-0.6, 0.35]) b.tube([V(x, y + 0.1, z), V(x, y + 0.75, z), V(x, y + 1.45, z)], 0.022, wood, 8, 3);
  const X = [-4.4, -2.2, -0.55, 0.55, 2.2, 4.4];
  for (let k = 0; k < 5; k++) for (const z of [-0.6, 0.35]) for (const [a, c] of [[X[k], X[k + 1]], [X[k + 1], X[k]]]) b.tube([V(a, y + 0.12, z), V((a + c) / 2, y + 0.78, z), V(c, y + 1.44, z)], 0.004, STEEL, 4, 2);
  // trup z latí, ocasní plochy, lyže
  for (const x of [-0.35, 0.35]) { b.tube([V(x, y - 0.3, -1.2), V(x, y - 0.1, 0.4), V(x * 0.4, y + 0.35, 4.4)], 0.025, wood, 8, 16); b.tube([V(x, y + 0.1, -0.6), V(x, y - 0.3, -0.9), V(x, y - 0.75, -0.9)], 0.02, wood, 8, 8); b.tube([V(x, y - 0.68, -1.7), V(x, y - 0.8, -1.2), V(x, y - 0.8, 0.8)], 0.024, wood, 8, 12); b.tube([V(x, y + 1.3, 0.4), V(x * 0.4, y + 0.6, 4.4)], 0.02, wood, 8, 6); }
  b.box(at(0, y + 0.45, 4.2, 0.03), 2.6, 0.02, 0.8, cloth); b.box(at(0, y + 0.85, 4.35), 0.02, 0.95, 0.75, cloth);
  b.board(at(0, y - 0.28, -0.5, Math.PI / 2), 0.7, 0.35, 0.03, OAK);
  for (const x of [-3.4, 3.4]) for (const z of [-0.6, 0.6]) rope(b, V(x, y + 1.45, z), H - 0.05);
  rope(b, V(0, y + 0.7, 4.2), H - 0.05);
}

/** velká armilární sféra na mosazných kruzích */
function armillary(b: UltraBuilder, H: number): void {
  const y = 6.1, R = 1.65, c = at(0, y, 0, 0.41);
  globeBall(b, c.clone(), 0.42);
  const band = (r: number, w: number, m: THREE.Matrix4) => { b.add(new THREE.CylinderGeometry(r, r, w, 96, 1, true), m, BRASS); b.add(new THREE.CylinderGeometry(r - 0.012, r - 0.012, w, 96, 1, true), m.clone().multiply(new THREE.Matrix4().makeScale(1, 1, -1)), BRASS); const inner = new THREE.CylinderGeometry(r - 0.012, r - 0.012, w, 96, 1, true), n = inner.getAttribute('normal'), id = inner.getIndex()!; for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), 0, -n.getZ(k)); for (let k = 0; k < id.count; k += 3) { const t = id.getX(k + 1); id.setX(k + 1, id.getX(k + 2)); id.setX(k + 2, t); } b.add(inner, m, BRASS); for (const e of [-1, 1]) b.add(new THREE.TorusGeometry(r - 0.006, 0.011, 6, 96).rotateX(Math.PI / 2), m.clone().multiply(at(0, e * w / 2, 0)), BRASS); };
  band(R, 0.12, at(0, y, 0, Math.PI / 2)); band(R * 0.97, 0.12, at(0, y, 0));
  band(R * 0.9, 0.09, c.clone()); band(R * 0.88, 0.2, c.clone().multiply(at(0, 0, 0, 0.41)));
  for (const lat of [0.41, -0.41, 1.16, -1.16]) band(R * 0.9 * Math.cos(lat), 0.05, c.clone().multiply(at(0, R * 0.9 * Math.sin(lat), 0)));
  for (const a of [0, Math.PI / 2]) band(R * 0.92, 0.05, c.clone().multiply(at(0, 0, 0, Math.PI / 2, 0, a)));
  b.add(new THREE.CylinderGeometry(0.018, 0.018, R * 2.05, 12), c.clone(), IRON);
  for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3; rope(b, V(Math.cos(a) * R * 0.97, y + 0.06, Math.sin(a) * R * 0.97), H - 0.05); }
}

/** kruhové lustry se svícemi */
function wheels(b: UltraBuilder, lit: UltraBuilder, H: number, D: number): void {
  for (const z of [-D * 0.2, D * 0.12]) {
    const y = 5.4, r = 1.35;
    b.add(new THREE.CylinderGeometry(r, r, 0.14, 64, 1, true), at(0, y, z), IRON); b.add(new THREE.TorusGeometry(r, 0.025, 8, 64).rotateX(Math.PI / 2), at(0, y + 0.07, z), BRASS); b.add(new THREE.TorusGeometry(r, 0.025, 8, 64).rotateX(Math.PI / 2), at(0, y - 0.07, z), BRASS);
    for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, x = Math.cos(a) * r, w = z + Math.sin(a) * r; b.lathe(at(x, y + 0.07, w), [[0.02, 0], [0.06, 0.04], [0.02, 0.05], [0.018, 0.2], [0, 0.2]], { color: '#efe4c6', rough: 0.6 }, 12); lit.lathe(at(x, y + 0.275, w), [[0, 0], [0.011, 0.02], [0.006, 0.05], [0, 0.07]], { color: '#ffb452', rough: 1, glow: 5 }, 8); if (k % 4 === 0) b.tube([V(x, y + 0.07, w), V(0, y + 1.4, z)], 0.01, IRON, 6, 2); }
    rope(b, V(0, y + 1.4, z), H - 0.05);
  }
}

export function desk(parts: Parts, W: number, z: number): void {
  const b = parts.solid, w = W / 2, n = Math.round(w / 1.05), pw = w / n;
  b.box(at(0, 0.5, z), w - 0.06, 1, 0.72, { color: '#4a2f1c', rough: 0.4 });
  for (const e of [-1, 1]) {
    const m = at(0, 0, z, 0, e > 0 ? 0 : Math.PI), q = (x: number, y: number, d: number, rz = 0) => m.clone().multiply(at(x, y, d, 0, 0, rz));
    b.board(q(0, 0.07, 0.375), w, 0.14, 0.05, OAK); b.board(q(0, 0.98, 0.375), w, 0.09, 0.05, OAK);
    for (let i = 0; i <= n; i++) b.board(q(-w / 2 + i * pw + (i ? i === n ? -0.05 : 0 : 0.05), 0.53, 0.37, Math.PI / 2), 0.8, 0.1, 0.034, OAK);
    for (let i = 0; i < n; i++) { b.board(q(-w / 2 + (i + 0.5) * pw, 0.53, 0.362), pw - 0.22, 0.62, 0.024, { ...OAK, color: '#6d482b' }); for (const s of [-1, 1]) b.box(q(-w / 2 + (i + 0.5) * pw, 0.53 + s * 0.31, 0.378), pw - 0.2, 0.012, 0.012, BRASS); }
  }
  b.box(at(0, 1.075, z), w + 0.12, 0.05, 0.92, { color: '#2f3a36', wood: -0.7, rough: 0.12 }); b.box(at(0, 1.042, z), w + 0.08, 0.02, 0.88, BRASS);
  const y = 1.1;
  // pokladna stranou od obličeje pokladní, tiskárna, zvonek, katalogy, stojánek s pohlednicemi, letáky
  b.box(at(1.75, y + 0.03, z - 0.12), 0.36, 0.06, 0.3, { color: '#2b2c2e', rough: 0.4 }); b.box(at(1.75, y + 0.13, z - 0.14), 0.05, 0.16, 0.05, { color: '#2b2c2e', rough: 0.4 }); b.box(at(1.75, y + 0.3, z - 0.12, -0.15), 0.36, 0.24, 0.025, { color: '#1b1c1e', rough: 0.25 });
  b.lathe(at(0.35, y, z + 0.2), [[0.055, 0], [0.055, 0.012], [0.045, 0.016], [0.042, 0.04], [0.02, 0.06], [0.006, 0.066], [0.008, 0.08], [0, 0.084]], BRASS, 24);
  const cover = ['#7a2f2a', '#2f4a5f', '#c2a05a', '#3d5a45', '#5c3a5c'];
  for (let s = 0; s < 3; s++) for (let k = 0; k < 5 - s; k++) b.box(at(-2.4 - s * 0.36, y + 0.012 + k * 0.024, z + 0.12, 0, (b.rnd() - 0.5) * 0.14), 0.24, 0.022, 0.31, { color: cover[(s + (k === 4 - s ? 0 : k)) % 5], rough: 0.35 });
  for (let k = 0; k < 5; k++) { b.box(at(2.1 + k * 0.2, y + 0.11, z + 0.1, -0.25), 0.17, 0.2, 0.006, { color: ['#d9cba8', '#a9bcae', '#c98f6a', '#8fa3b8', '#d6b45c'][k], rough: 0.6 }); b.box(at(2.1 + k * 0.2, y + 0.13, z + 0.106, -0.25), 0.13, 0.09, 0.006, { color: cover[k], rough: 0.6 }); }
  b.box(at(2.5, y + 0.02, z + 0.12), 1.06, 0.04, 0.12, { ...OAK, wood: 0 });
  b.lathe(at(-3.8, y, z), [[0.13, 0], [0.13, 0.015], [0.012, 0.03], [0.012, 0.62], [0.02, 0.64], [0, 0.66]], IRON, 20);
  for (let k = 0; k < 4; k++) for (let r = 0; r < 3; r++) { const m = at(-3.8, y + 0.14 + r * 0.18, z, 0, k * Math.PI / 2 + 0.3).multiply(at(0, 0, 0.1, -0.12)); b.box(m, 0.15, 0.105, 0.008, { color: '#f0e9d8', rough: 0.4 }); b.box(m.clone().multiply(at(0, 0.006, 0.005)), 0.135, 0.08, 0.004, { color: ['#7fa0bb', '#c98a2c', '#8d9479', '#a85a48', '#6c7f92'][(k * 3 + r) % 5], rough: 0.35 }); }
}

export function museumFurniture(parts: Parts, lit: UltraBuilder, W: number, D: number, H: number, pieces: readonly Piece[]): (Lamp & { range: number })[] {
  const b = parts.solid, hall = hallOf(pieces);
  for (let i = 0; i < 8; i++) showcase(parts, lit, (i % 2 ? 1 : -1) * W * 0.3, -D / 2 + 5 + Math.floor(i / 2) * 6, pieces[i % pieces.length], i);
  desk(parts, W, D / 2 - 4);
  if (hall === 'geology') whale(b, D, H); else if (hall === 'city') glider(b, H); else if (hall === 'maps') armillary(b, H); else wheels(b, lit, H, D);
  // mléčné koule nad vitrínami
  const lamps: (Lamp & { range: number })[] = [];
  for (const s of [-1, 1]) for (const z of [-D / 2 + 5, -D / 2 + 14, -D / 2 + 23]) {
    const x = s * W * 0.3, y = 4.6;
    b.add(new THREE.CylinderGeometry(0.012, 0.012, H - y - 0.4, 8), at(x, (H + y + 0.35) / 2, z), BRASS); b.lathe(at(x, H, z, Math.PI), [[0.16, 0], [0.15, 0.03], [0.05, 0.07], [0, 0.07]], BRASS, 24);
    b.lathe(at(x, y + 0.21, z), [[0.13, 0], [0.14, 0.03], [0.05, 0.09], [0.03, 0.16], [0, 0.18]], BRASS, 24);
    lit.add(new THREE.SphereGeometry(0.25, 28, 20), at(x, y, z), { color: '#fff0d6', rough: 0.4, glow: 1.5 });
    lamps.push({ x, y: y - 0.3, z, power: 30, range: 15, color: '#ffdfb4' });
  }
  return lamps;
}
