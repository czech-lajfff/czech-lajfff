// Kostel Ultra: trojlodí s křížovou žebrovou klenbou, svazkovými pilíři, sochami, barokním oltářem, varhanami a lavicemi.
// Obecná vlastní podoba bez předlohy konkrétního kostela; pilíře, lavice, oltář a okna stojí přesně tam, kde v běžné místnosti.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import type { Lamp, Parts } from './roomFurniture';
import { BRASS, LINEN, V } from './roomShell';

/** polovina šířky hlavní lodi (osa pilířů), pata kleneb, vzepětí klenby hlavní a boční lodi */
const NAVE = 8, SPRING = 9.4, RISE = 7, SIDE = 2.6;
/** vnitřní líc boční zdi od hranice místnosti: sklo oken leží 13 cm před hranicí, zeď před ním tvoří špaletu */
const INSET = 0.32;
export const CHURCH_WINDOW = { half: 1.25, y: 6, top: 1.75, bottom: 3 };

const STONE: Surface = { color: '#cbbd9f', wood: -0.6, rough: 0.78 }, PALE: Surface = { color: '#e3d9c3', wood: -0.45, rough: 0.85 }, RIB: Surface = { color: '#b9a583', wood: -0.6, rough: 0.75 };
const MARBLE: Surface = { color: '#7d3f34', wood: -0.8, rough: 0.16 }, WHITE_MARBLE: Surface = { color: '#ded7c8', wood: -0.5, rough: 0.2 };
const GOLD: Surface = { color: '#d8a43c', metal: 0.92, rough: 0.27 }, OAK: Surface = { color: '#5b3a22', rough: 0.34 }, WAX: Surface = { color: '#f1e7cb', wood: -0.2, rough: 0.5 };

export function churchPiers(D: number): number[] { const out: number[] = []; for (let z = -D / 2 + 6; z < D / 2 - 3; z += 7) out.push(z); return out; }
export function churchWindows(D: number): number[] { const out: number[] = []; for (let z = -D / 2 + 3; z < D / 2 - 1; z += 7) out.push(z); return out; }

/** lomený oblouk: 1 ve vrcholu, 0 v patě (|t| = 1) */
const C = 0.35, PEAK = Math.sqrt(1 + 2 * C);
export const arch = (t: number) => Math.sqrt(Math.max(0, (1 + C) ** 2 - (Math.min(1, Math.abs(t)) + C) ** 2)) / PEAK;
const slope = (t: number) => { const a = Math.min(0.997, Math.abs(t)); return -Math.sign(t) * (a + C) / Math.sqrt((1 + C) ** 2 - (a + C) ** 2) / PEAK; };

/** jedno pole křížové klenby: čtyři kápě s přesnými normálami, úhlopříčná a příčná žebra se svorníkem */
export function vaultBay(b: UltraBuilder, x0: number, x1: number, z0: number, z1: number, rise: number, rib: number, spring = SPRING, steps = 48): void {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = (x1 - x0) / 2, h = (z1 - z0) / 2, N = 14, M = 6;
  for (const alongX of [true, false]) for (const s of [-1, 1]) for (const e of [-1, 1]) {
    // kápě závislá na jedné ose; druhá osa jde od úhlopříčky k okraji pole
    const pos: number[] = [], nor: number[] = [], idx: number[] = [], a = alongX ? w : h, o = alongX ? h : w;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
      const t = Math.sin(i / N * Math.PI / 2), u = (t + (1 - t) * j / M) * e * o, p = s * t * a, y = spring + rise * arch(t), f = slope(s * t) * rise / a, l = Math.hypot(f, 1);
      if (alongX) { pos.push(cx + p, y, cz + u); nor.push(f / l, -1 / l, 0); } else { pos.push(cx + u, y, cz + p); nor.push(0, -1 / l, f / l); }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const q = i * (M + 1) + j, r = q + M + 1; if ((s * e > 0) === alongX) idx.push(q, q + 1, r, q + 1, r + 1, r); else idx.push(q, r, q + 1, q + 1, r, r + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    // pořadí vrcholů podle normály (viditelná je spodní strana)
    const v = (k: number) => V(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
    for (let i = 0; i < idx.length; i += 3) {
      const A = v(idx[i]), n = v(idx[i + 1]).sub(A).cross(v(idx[i + 2]).sub(A));
      if (n.x * nor[idx[i] * 3] + n.y * nor[idx[i] * 3 + 1] + n.z * nor[idx[i] * 3 + 2] < 0) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    }
    g.setIndex(idx);
    b.add(g, new THREE.Matrix4(), PALE);
  }
  const curve = (f: (t: number) => THREE.Vector3) => Array.from({ length: 25 }, (_, i) => f(Math.sin((i / 24 - 0.5) * Math.PI)));
  for (const e of [-1, 1]) b.tube(curve((t) => V(cx + t * w, spring + rise * arch(t) - rib * 0.35, cz + e * t * h)), rib, RIB, 8, steps);
  b.lathe(at(cx, spring + rise - rib * 2.4, cz), [[0, 0], [rib * 1.7, 0.03], [rib * 2.1, rib], [rib * 1.4, rib * 2.4]], { ...GOLD, metal: 0.8, rough: 0.4 }, 20);
}

/** příčný pás mezi poli */
export function transverse(b: UltraBuilder, x0: number, x1: number, z: number, rise: number, r: number, spring = SPRING): void {
  const cx = (x0 + x1) / 2, w = (x1 - x0) / 2;
  b.tube(Array.from({ length: 25 }, (_, i) => { const t = Math.sin((i / 24 - 0.5) * Math.PI); return V(cx + t * w, spring + rise * arch(t) - r * 0.3, z); }), r, RIB, 10, 48);
}

/** díl stěny z obrysu v rovině (z, y), tloušťka podél x kolem `x` */
export function slab(b: UltraBuilder, shape: THREE.Shape, x: number, thick: number, s: Surface): void {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 20 });
  // obrys (z, y) → svět: místní x na z, místní z na −x
  b.add(g, new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(x + thick / 2, 0, 0), s);
}

const lancetPath = (cz: number, r: number, bottom: number, top: number, path: THREE.Path) => { path.moveTo(cz - r, bottom); path.lineTo(cz + r, bottom); path.lineTo(cz + r, top); path.absarc(cz, top, r, 0, Math.PI, false); path.lineTo(cz - r, bottom); };

function sideWall(b: UltraBuilder, W: number, D: number, sign: number): void {
  const face = sign * (W / 2 - INSET), rows = churchWindows(D), { half, y, top, bottom } = CHURCH_WINDOW;
  const shape = new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(D / 2, 12.4), new THREE.Vector2(-D / 2, 12.4)]);
  for (const z of rows) { const hole = new THREE.Path(); lancetPath(z, half, y - bottom, y + top, hole); shape.holes.push(hole); }
  slab(b, shape, sign * (W / 2 - INSET / 2 - 0.001), INSET - 0.002, PALE);
  // sokl, kordonová římsa
  b.box(at(face - sign * 0.05, 0.28, 0), 0.1, 0.56, D, STONE); b.box(at(face - sign * 0.07, 0.6, 0), 0.14, 0.08, D, STONE);
  b.box(at(face - sign * 0.045, 2.72, 0), 0.09, 0.1, D, STONE); b.box(at(face - sign * 0.07, 2.79, 0), 0.14, 0.05, D, STONE);
  const x = sign * (W / 2 - 0.22);
  for (const z of rows) {
    // ostění a kružba: dva oblouky, čtyřlist a prut
    const ring = (r: number, inset: number): THREE.Vector3[] => [V(inset, y - bottom, z - r), V(inset, y, z - r), V(inset, y + top, z - r), ...Array.from({ length: 13 }, (_, i) => { const a = Math.PI * (1 - (i + 0.5) / 13); return V(inset, y + top + Math.sin(a) * r, z + Math.cos(a) * r); }), V(inset, y + top, z + r), V(inset, y, z + r), V(inset, y - bottom, z + r)];
    b.tube(ring(half + 0.05, face), 0.075, STONE, 8, 90);
    b.tube(ring(half - 0.02, x), 0.05, STONE, 8, 80);
    b.box(at(x, y - 0.65, z), 0.1, 4.7, 0.085, STONE);
    for (const k of [-1, 1]) {
      const c = z + k * half / 2, r = half / 2 - 0.02, base = y + 1.15;
      b.tube(Array.from({ length: 13 }, (_, i) => { const t = Math.sin((i / 12 - 0.5) * Math.PI); return V(x, base + 0.72 * arch(t), c + t * r); }), 0.04, STONE, 6, 26);
    }
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; b.add(new THREE.TorusGeometry(0.2, 0.034, 8, 20), at(x, y + 2.2 + Math.sin(a) * 0.2, z + Math.cos(a) * 0.2, 0, Math.PI / 2), STONE); }
    b.add(new THREE.TorusGeometry(0.45, 0.045, 8, 32), at(x, y + 2.2, z, 0, Math.PI / 2), STONE);
    b.box(at(face + sign * 0.06, y - bottom - 0.03, z, 0, 0, -sign * 0.35), 0.4, 0.07, half * 2 + 0.3, STONE);
  }
  for (const z of churchPiers(D)) shaft(b, face, z, 0.19);
}

/** ostění a kružba okna v čelní zdi */
function chancelTracery(b: UltraBuilder, x: number, z: number): void {
  const { half, y: mid, top, bottom } = CHURCH_WINDOW, y = mid + CHANCEL_LIFT;
  const ring = (r: number, d: number) => [V(x - r, y - bottom, z + d), V(x - r, y, z + d), V(x - r, y + top, z + d), ...Array.from({ length: 13 }, (_, i) => { const a = Math.PI * (1 - (i + 0.5) / 13); return V(x + Math.cos(a) * r, y + top + Math.sin(a) * r, z + d); }), V(x + r, y + top, z + d), V(x + r, y, z + d), V(x + r, y - bottom, z + d)];
  b.tube(ring(half + 0.13, 0.08), 0.11, STONE, 10, 90); b.tube(ring(half - 0.01, 0.06), 0.06, STONE, 8, 80);
  b.box(at(x, y - 0.65, z + 0.05), 0.085, 4.7, 0.08, STONE); b.box(at(x, y - bottom - 0.05, z + 0.14, 0.3), half * 2 + 0.5, 0.09, 0.34, STONE);
  for (const k of [-1, 1]) b.tube(Array.from({ length: 13 }, (_, i) => { const t = Math.sin((i / 12 - 0.5) * Math.PI); return V(x + k * half / 2 + t * (half / 2 - 0.02), y + 1.15 + 0.72 * arch(t), z + 0.05); }), 0.04, STONE, 6, 26);
  b.add(new THREE.TorusGeometry(0.45, 0.045, 8, 32), at(x, y + 2.2, z + 0.05), STONE);
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; b.add(new THREE.TorusGeometry(0.2, 0.034, 8, 20), at(x + Math.cos(a) * 0.2, y + 2.2 + Math.sin(a) * 0.2, z + 0.05), STONE); }
}

/** přípora na boční zdi */
function shaft(b: UltraBuilder, x: number, z: number, r: number): void {
  b.lathe(at(x, 0, z), [[r * 1.7, 0], [r * 1.7, 0.42], [r * 1.3, 0.52], [r * 1.35, 0.6], [r, 0.68], [r, SPRING - 0.75], [r * 1.25, SPRING - 0.68], [r * 1.05, SPRING - 0.6], [r * 1.75, SPRING - 0.1], [r * 1.9, SPRING - 0.08], [r * 1.9, SPRING + 0.05]], STONE, 20);
}

/** svazkový pilíř: osmiboké jádro, osm příložek, patka a hlavice s listovím; vejde se do kolize ±0,9 m */
function pier(b: UltraBuilder, x: number, z: number): void {
  const drum = (p: THREE.Vector3) => 0.93 + 0.1 * (Math.abs(Math.sin(Math.floor(p.y / 0.62 + z) * 12.9898 + x) * 43.7) % 1);
  // bubny jádra mají vlastní odstín
  for (let i = 0; i < 13; i++) { const y0 = 0.66 + i * 0.622; b.lathe(at(x, y0, z, 0, Math.PI / 8), [[0.6, 0], [0.605, 0.008], [0.605, 0.614], [0.6, 0.622]], STONE, 8, () => drum(V(0, y0 + 0.1, 0))); }
  b.lathe(at(x, 0, z, 0, Math.PI / 8), [[0.9, 0], [0.9, 0.34], [0.86, 0.38], [0.8, 0.4], [0.82, 0.47], [0.74, 0.54], [0.72, 0.6], [0.63, 0.68]], STONE, 8);
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, r = k % 2 ? 0.075 : 0.13, px = x + Math.cos(a) * 0.6, pz = z + Math.sin(a) * 0.6;
    b.lathe(at(px, 0.4, pz), [[r * 1.6, 0], [r * 1.6, 0.12], [r * 1.25, 0.2], [r, 0.26], [r, SPRING - 1.25], [r * 1.3, SPRING - 1.2], [r, SPRING - 1.13]], STONE, 14);
  }
  b.lathe(at(x, SPRING - 0.86, z, 0, Math.PI / 8), [[0.62, 0], [0.66, 0.05], [0.63, 0.1], [0.72, 0.4], [0.93, 0.62], [0.97, 0.66], [0.97, 0.8], [0.9, 0.86]], STONE, 8);
  const leaf = new THREE.SphereGeometry(1, 8, 6);
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, up = k % 2 ? 0.5 : 0.28, r = k % 2 ? 0.83 : 0.72; b.add(leaf, at(x + Math.cos(a) * r, SPRING - 0.86 + up, z + Math.sin(a) * r, 0, -a, -0.5).multiply(new THREE.Matrix4().makeScale(0.05, 0.13, 0.09)), { ...GOLD, rough: 0.42 }); }
}

/** zeď nad arkádou s lomeným obloukem dole, kruhovým oknem a čelem klenby nahoře */
function naveWall(b: UltraBuilder, z0: number, z1: number, sign: number, eye: boolean): void {
  const c = (z0 + z1) / 2, h = (z1 - z0) / 2, r = Math.max(0.4, h - 0.72), n = 22, shape = new THREE.Shape(), rise = Math.min(1.9, r);
  shape.moveTo(z0, SPRING); shape.lineTo(c - r, SPRING);
  for (let i = 1; i < n; i++) { const t = Math.sin((i / n - 0.5) * Math.PI); shape.lineTo(c + t * r, SPRING + rise * arch(t)); }
  shape.lineTo(c + r, SPRING); shape.lineTo(z1, SPRING);
  for (let i = 1; i < n; i++) { const t = Math.sin((0.5 - i / n) * Math.PI); shape.lineTo(c + t * h, SPRING + RISE * arch(t) + 0.12); }
  shape.lineTo(z0, SPRING);
  if (eye) { const hole = new THREE.Path(); hole.absarc(c, EYE.y, EYE.r, 0, Math.PI * 2, true); shape.holes.push(hole); }
  const x = sign * NAVE;
  slab(b, shape, x, 0.62, PALE);
  for (const e of [-0.31, 0.31]) b.tube(Array.from({ length: 21 }, (_, i) => { const t = Math.sin((i / 20 - 0.5) * Math.PI); return V(x + e, SPRING + rise * arch(t), c + t * r); }), 0.085, RIB, 8, 40);
  if (!eye) return;
  const face = x - sign * 0.31;
  b.add(new THREE.TorusGeometry(EYE.r + 0.04, 0.09, 10, 40), at(face, EYE.y, c, 0, Math.PI / 2), STONE);
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; b.add(new THREE.TorusGeometry(0.31, 0.035, 8, 20), at(x, EYE.y + Math.sin(a) * 0.5, c + Math.cos(a) * 0.5, 0, Math.PI / 2), STONE); }
  b.add(new THREE.TorusGeometry(0.2, 0.035, 8, 20), at(x, EYE.y, c, 0, Math.PI / 2), STONE);
}
const EYE = { y: 13.2, r: 0.95 };
/** okna po stranách nástavce; do lodi patří jen tam, kde se vejdou mezi nástavec a pilíře */
const CHANCEL_LIFT = 1.1;
export const chancelWindows = (W: number): number[] => W / 2 > NAVE - 1 ? [-5.75, 5.75] : [];

const bays = (D: number): [number, number][] => { const cuts = [-D / 2, ...churchPiers(D), D / 2]; return cuts.slice(1).map((z, i) => [cuts[i], z]); };

/** skla kruhových oken nad arkádou; souřadnice skla čte stejný shader jako boční okna */
export function clerestoryGlass(D: number, chancel: readonly number[] = []): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], coord: number[] = [], idx: number[] = [], g = new THREE.CircleGeometry(EYE.r + 0.02, 40), p = g.getAttribute('position'), gi = g.getIndex()!;
  for (const [z0, z1] of bays(D)) if (z1 - z0 > 5) for (const s of [-1, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) { pos.push(s * NAVE, EYE.y + p.getY(i), (z0 + z1) / 2 + s * p.getX(i)); nor.push(-s, 0, 0); coord.push(p.getX(i), p.getY(i) + 10); }
    for (let i = 0; i < gi.count; i++) idx.push(base + gi.getX(i));
  }
  const { half, y, top, bottom } = CHURCH_WINDOW, lancet = new THREE.Shape();
  lancetPath(0, half, -bottom, top, lancet);
  const flat = new THREE.ShapeGeometry(lancet, 24), fp = flat.getAttribute('position'), fi = flat.getIndex()!;
  for (const x of chancel) {
    const base = pos.length / 3;
    for (let i = 0; i < fp.count; i++) { pos.push(x + fp.getX(i), y + CHANCEL_LIFT + fp.getY(i), -D / 2 + 0.03); nor.push(0, 0, 1); coord.push(fp.getX(i), fp.getY(i)); }
    for (let i = 0; i < fi.count; i++) idx.push(base + fi.getX(i));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(new Array<number>(pos.length).fill(1), 3));
  out.setAttribute('glassCoord', new THREE.Float32BufferAttribute(coord, 2));
  out.setIndex(idx);
  return out;
}

/** směr ke Slunci, kterým okna vrhají barevné stopy (roomMaterial.ts) */
export const CHURCH_SUN = new THREE.Vector3(-0.8, 0.5, 0.33).normalize();
export function sunShafts(W: number, D: number): THREE.BufferGeometry {
  const { half, y, top, bottom } = CHURCH_WINDOW;
  return shaftGeometry(-W / 2 + INSET + 0.02, churchWindows(D), [[-half, y - bottom], ...Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (1 - i / 8); return [Math.cos(a) * half, y + top + Math.sin(a) * half] as [number, number]; }), [half, y - bottom]], CHURCH_SUN);
}
/** paprsky ve vzduchu: obrys okna `ring` (z, y) v rovině `x` tažený ve směru světla k zemi; `u` klesá od okna k zemi */
export function shaftGeometry(x: number, centres: readonly number[], ring: readonly [number, number][], sun: THREE.Vector3): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], n = V(0, 0, 0);
  for (const z of centres) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length], base = pos.length / 3;
      n.set(0, 0, 0);
      const A = V(x, a[1], z + a[0]), B = V(x, c[1], z + c[0]);
      n.copy(B).sub(A).cross(sun).normalize();
      for (const [q, k] of [[A, 0], [B, 0], [A, 1], [B, 1]] as [THREE.Vector3, number][]) {
        const len = k ? q.y / sun.y : 0;
        pos.push(q.x - sun.x * len, q.y - sun.y * len, q.z - sun.z * len); nor.push(n.x, n.y, n.z); uv.push(k, 0);
      }
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function churchFloor(b: UltraBuilder, W: number, D: number, light = '#cfc2a6', deep = '#8c6a5a'): void {
  b.box(at(0, -0.03, 0), W, 0.05, D, { color: '#6f6656', rough: 0.9 });
  const s = 0.92, nx = Math.ceil(W / 2 / s), nz = Math.ceil(D / 2 / s), g = new THREE.PlaneGeometry(s - 0.007, s - 0.007).rotateX(-Math.PI / 2);
  const cell = (m: THREE.Matrix4, dark: boolean) => { const t = 0.9 + b.rnd() * 0.16; b.add(g, m, { color: dark ? deep : light, wood: -0.7, rough: dark ? 0.2 : 0.26 }, () => t); };
  for (let i = -nx; i <= nx; i++) for (let k = -nz; k <= nz; k++) { const x = i * s, z = k * s; if (Math.abs(x) < W / 2 + 0.03 && Math.abs(z) < D / 2 + 0.03 && Math.abs(x) > 1.4) cell(at(x, 0, z), (i + k) % 2 !== 0); }
  // střední ulička: černobílé kosočtverce s lemem
  const d = 0.62, q = new THREE.PlaneGeometry(d - 0.006, d - 0.006).rotateX(-Math.PI / 2).rotateY(Math.PI / 4), step = d * Math.SQRT2;
  b.box(at(0, -0.004, 0), 2.76, 0.006, D, { color: '#2c2a29', wood: -0.6, rough: 0.16 });
  for (let k = 0; (k + 0.5) * step < D; k++) for (const x of [-step, 0, step]) if (Math.abs(x) < 1.36 - step / 2 + 0.01) b.add(q, at(x, 0.001, -D / 2 + (k + 0.5) * step), { color: '#dcd3bf', wood: -0.7, rough: 0.2 });
  for (const x of [-1.32, 1.32]) b.box(at(x, -0.0005, 0), 0.13, 0.004, D, { color: '#dcd3bf', wood: -0.7, rough: 0.22 });
}

export function churchShell(b: UltraBuilder, W: number, D: number): void {
  churchFloor(b, W, D);
  const inner = W / 2 - INSET, list = bays(D);
  for (const s of [-1, 1]) sideWall(b, W, D, s);
  // čelní zdi
  for (const s of [-1, 1]) {
    b.add(new THREE.PlaneGeometry(W, 17.2), at(0, 8.6, s * D / 2, 0, s > 0 ? Math.PI : 0), PALE);
    b.box(at(0, 0.28, s * (D / 2 - 0.05)), W, 0.56, 0.1, STONE); b.box(at(0, 0.6, s * (D / 2 - 0.07)), W, 0.08, 0.14, STONE);
  }
  for (const x of chancelWindows(W)) chancelTracery(b, x, -D / 2);
  for (const [z0, z1] of list) {
    vaultBay(b, -NAVE, NAVE, z0, z1, RISE, 0.13);
    for (const s of [-1, 1]) { vaultBay(b, s > 0 ? NAVE : -inner, s > 0 ? inner : -NAVE, z0, z1, SIDE, 0.075); naveWall(b, z0, z1, s, z1 - z0 > 5); }
  }
  for (const z of churchPiers(D)) { transverse(b, -NAVE, NAVE, z, RISE, 0.24); for (const s of [-1, 1]) transverse(b, s > 0 ? NAVE : -inner, s > 0 ? inner : -NAVE, z, SIDE, 0.13); }
}

/** stojící postava v řasnatém rouchu; čelem k místnímu +z, výška 1,75 m × `k` */
export function saint(b: UltraBuilder, m: THREE.Matrix4, k: number, robe: Surface, cloak: Surface, skin: Surface, kind: number): void {
  const put = (q: THREE.Matrix4) => m.clone().multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(q);
  const folded = (profile: [number, number][], amp: number, waves: number, twist: number, from = Math.PI, len = Math.PI * 2) => {
    const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 44, from, len), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z), f = 1 + amp * Math.max(0, 1 - y / 1.35) * (Math.sin(a * waves + y * twist) + 0.5 * Math.sin(a * (waves + 4) - y * 3));
      p.setXYZ(i, x * f, y, z * f * 0.82);
    }
    g.computeVertexNormals();
    return g;
  };
  const shade = (p: THREE.Vector3) => 0.72 + 0.3 * Math.min(1, Math.hypot(p.x, p.z) / 0.25);
  b.add(folded([[0, 0], [0.27, 0], [0.26, 0.12], [0.215, 0.5], [0.18, 0.85], [0.165, 0.95], [0.185, 1.1], [0.19, 1.25], [0.13, 1.38], [0.055, 1.44], [0.05, 1.5]], 0.11, 9, 1.5), put(at(0, 0, 0)), robe, shade);
  b.add(folded([[0.31, 0.12], [0.285, 0.4], [0.24, 0.85], [0.225, 1.1], [0.215, 1.28], [0.15, 1.4], [0.08, 1.46]], 0.09, 7, -2, Math.PI * 0.42, Math.PI * 1.16), put(at(0, 0, -0.01)), cloak, shade);
  for (const s of [-1, 1]) {
    const lift = kind % 3 === 0 ? 0.12 : s > 0 && kind % 3 === 1 ? 0.3 : 0, hand = V(s * (kind % 3 === 0 ? 0.03 : 0.17), 1.1 + lift, 0.25);
    const pts = [V(s * 0.19, 1.3, 0), V(s * 0.25, 1.06, 0.06), hand].map((v) => v.applyMatrix4(put(at(0, 0, 0))));
    b.tube(pts, 0.062 * k, robe, 10, 12);
    b.ball(pts[2].x, pts[2].y, pts[2].z, 0.042 * k, skin, 10);
  }
  b.add(new THREE.SphereGeometry(0.1, 18, 14), put(at(0, 1.6, 0.015).multiply(new THREE.Matrix4().makeScale(0.86, 1.15, 0.95))), skin);
  b.add(new THREE.SphereGeometry(0.112, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), put(at(0, 1.615, -0.02, -0.5).multiply(new THREE.Matrix4().makeScale(0.92, 1.12, 1))), cloak);
  b.add(new THREE.SphereGeometry(0.018, 8, 6), put(at(0, 1.595, 0.112)), skin);
  if (kind % 3 === 2) { b.add(new THREE.BoxGeometry(0.15, 0.2, 0.05), put(at(-0.15, 1.17, 0.27, -0.3)), GOLD); }
  if (kind % 3 === 1) { b.add(new THREE.CylinderGeometry(0.014, 0.014, 1.75, 8), put(at(0.2, 0.92, 0.29)), GOLD); b.add(new THREE.BoxGeometry(0.2, 0.03, 0.03), put(at(0.2, 1.6, 0.29)), GOLD); }
  if (kind >= 0) b.add(new THREE.TorusGeometry(0.17, 0.011, 8, 32), put(at(0, 1.64, -0.08)), GOLD); // záporný druh = světská postava bez svatozáře
}

/** svíce s plamenem; `lit` jde do svítících dílů */
export function candle(b: UltraBuilder, lit: UltraBuilder, x: number, y: number, z: number, h: number, r = 0.014): void {
  b.lathe(at(x, y, z), [[r, 0], [r, h - 0.004], [r * 0.7, h], [0, h - 0.004]], WAX, 12);
  lit.lathe(at(x, y + h + 0.006, z), [[0, 0], [0.008, 0.012], [0.009, 0.022], [0.004, 0.045], [0, 0.06]], { color: '#ffb452', rough: 1, glow: 5 }, 8);
}

export function candlestick(b: UltraBuilder, lit: UltraBuilder, x: number, y: number, z: number, h: number): void {
  b.lathe(at(x, y, z), [[0.085, 0], [0.09, 0.015], [0.05, 0.05], [0.022, 0.09], [0.032, 0.13], [0.016, 0.17], [0.026, h * 0.55], [0.014, h * 0.62], [0.018, h - 0.04], [0.055, h - 0.015], [0.055, h], [0, h]], { ...BRASS, rough: 0.18 }, 20);
  candle(b, lit, x, y + h, z, 0.3, 0.018);
}

/** lavice: tvarované bočnice, opěradlo s výplněmi, sedák, police na zpěvníky a klekátko; místní +z = za opěradlem */
export function pew(b: UltraBuilder, x: number, z: number, half = 2.44): void {
  const inner = half * 2 - 0.04, n = Math.round(inner / 0.8), w = inner / n;
  const side = new THREE.Shape();
  side.moveTo(-0.24, 0); side.lineTo(0.29, 0); side.lineTo(0.3, 0.9); side.quadraticCurveTo(0.3, 1.04, 0.2, 1.04); side.quadraticCurveTo(0.1, 1.02, 0.13, 0.86); side.quadraticCurveTo(0.12, 0.66, -0.1, 0.66); side.quadraticCurveTo(-0.27, 0.64, -0.26, 0.48); side.quadraticCurveTo(-0.17, 0.25, -0.24, 0);
  const end = new THREE.ExtrudeGeometry(side, { depth: 0.045, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 10 }), p = end.getAttribute('position');
  for (const e of [-1, 1]) {
    const off = b.rnd() * 0.5;
    b.add(end, new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(x + e * half + 0.0225, 0, z), { ...OAK, wood: 1 }, () => 0.92, (i) => [p.getY(i) / 1.9 + off, 0.5 + p.getX(i) * 0.13]);
    b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 20), at(x + e * (half + 0.038), 0.83, z + 0.21, 0, 0, Math.PI / 2), GOLD);
  }
  b.board(at(x, 0.44, z - 0.02, Math.PI / 2), inner, 0.4, 0.034, OAK); b.board(at(x, 0.38, z - 0.17), inner, 0.07, 0.025, OAK);
  const lean = 0.09;
  for (let i = 0; i < n; i++) b.board(at(x - inner / 2 + (i + 0.5) * w, 0.7, z + 0.225, lean, 0, 0), w - 0.014, 0.4, 0.018, OAK, 0.1);
  b.board(at(x, 0.95, z + 0.25, lean), inner, 0.12, 0.034, OAK); b.board(at(x, 0.49, z + 0.205, lean), inner, 0.05, 0.034, OAK);
  b.board(at(x, 1.015, z + 0.255, Math.PI / 2), inner, 0.075, 0.03, OAK);
  b.board(at(x, 0.66, z + 0.3, Math.PI / 2), inner - 0.04, 0.085, 0.016, OAK);
  for (let k = 0; k < Math.floor(inner / 0.69); k++) if (b.rnd() < 0.7) b.box(at(x - inner / 2 + 0.32 + k * 0.7 + (b.rnd() - 0.5) * 0.2, 0.755, z + 0.305, 0.12), 0.11, 0.165, 0.028, { color: ['#5c1f1d', '#22304a', '#2c4030'][k % 3], wood: -0.3, rough: 0.6 });
  b.board(at(x, 0.05, z + 0.02), inner - 0.04, 0.07, 0.05, OAK);
}

/** tordovaný sloup se zlatou révou */
export function twisted(b: UltraBuilder, x: number, z: number, y0: number, h: number, r: number, body = MARBLE): void {
  const N = 60, M = 20, pos: number[] = [], idx: number[] = [];
  const c = (t: number) => [Math.sin(t * Math.PI * 7) * r * 0.32, Math.cos(t * Math.PI * 7) * r * 0.32];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) { const t = i / N, a = j / M * Math.PI * 2, [ox, oz] = c(t), q = r * (0.86 + 0.06 * Math.cos(t * Math.PI * 2)); pos.push(x + ox + Math.sin(a) * q, y0 + t * h, z + oz + Math.cos(a) * q); }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, d = a + M + 1; idx.push(a, a + 1, d, a + 1, d + 1, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  b.add(g, new THREE.Matrix4(), body);
  b.tube(Array.from({ length: 57 }, (_, i) => { const t = i / 56, [ox, oz] = c(t), a = t * Math.PI * 7 + Math.PI; return V(x + ox + Math.sin(a) * r * 0.9, y0 + t * h, z + oz + Math.cos(a) * r * 0.9); }), r * 0.13, GOLD, 6, 120);
  const leaf = new THREE.SphereGeometry(1, 7, 5);
  for (let i = 1; i < 28; i++) { const t = i / 28, [ox, oz] = c(t), a = t * Math.PI * 7 + Math.PI + (i % 2 ? 0.45 : -0.45); b.add(leaf, at(x + ox + Math.sin(a) * r, y0 + t * h, z + oz + Math.cos(a) * r, 0, a, i % 2 ? 0.7 : -0.7).multiply(new THREE.Matrix4().makeScale(r * 0.3, r * 0.45, r * 0.12)), GOLD); }
  b.lathe(at(x, y0 - 0.3, z), [[r * 1.4, 0], [r * 1.4, 0.1], [r * 1.15, 0.16], [r * 1.25, 0.24], [r, 0.3]], GOLD, 24);
  b.lathe(at(x, y0 + h, z), [[r * 0.95, 0], [r * 1.1, 0.04], [r, 0.08], [r * 1.35, 0.34], [r * 1.5, 0.36], [r * 1.5, 0.42]], GOLD, 24);
}

/** převis ubrusu: mírně zvlněné plátno, vyšívaný pás a krajka z obloučků; místní +z od oltáře, y = 0 na hraně desky */
export function altarCloth(b: UltraBuilder, m: THREE.Matrix4, w: number, h: number): void {
  const wave = (x: number, t: number) => 0.007 * t * Math.sin(x * 9) + 0.004 * t * Math.sin(x * 23 + 1);
  const g = new THREE.PlaneGeometry(w, h, Math.ceil(w * 24), 5).translate(0, -h / 2, 0), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, wave(p.getX(i), -p.getY(i) / h));
  g.computeVertexNormals();
  b.add(g, m, LINEN);
  const n = Math.round(w / 0.085), step = w / n, put = (x: number, y: number, z: number) => m.clone().multiply(at(x, y, z));
  b.box(put(0, -h + 0.035, 0.012), w, 0.014, 0.004, { ...GOLD, rough: 0.5 });
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * step, z = wave(x, 1);
    b.add(new THREE.TorusGeometry(step * 0.44, 0.006, 5, 12, Math.PI), put(x, -h, z).multiply(at(0, 0, 0, 0, 0, Math.PI)), LINEN);
    b.add(new THREE.TorusGeometry(step * 0.2, 0.005, 5, 10), put(x, -h - step * 0.16, z), LINEN);
    if (i % 6 === 3) for (const [ww, hh] of [[0.05, 0.012], [0.012, 0.05]] as const) b.box(put(x, -h + 0.085, 0.012), ww, hh, 0.004, { ...GOLD, rough: 0.5 });
  }
}

function altar(b: UltraBuilder, lit: UltraBuilder, D: number): void {
  const z0 = -D / 2;
  // stupně a koberec
  b.box(at(0, 0.075, z0 + 3.84), 7.5, 0.15, 3.6, WHITE_MARBLE); b.box(at(0, 0.21, z0 + 3.79), 6.7, 0.12, 2.9, WHITE_MARBLE);
  for (const [w, y, z] of [[7.56, 0.135, 5.64], [6.76, 0.255, 5.24]] as const) b.box(at(0, y, z0 + z), w, 0.035, 0.06, MARBLE);
  b.box(at(0, 0.274, z0 + 4.99), 2.3, 0.012, 0.5, { color: '#6b1a1f', wood: -1, rough: 1 });
  // mensa
  const z = z0 + 4;
  b.box(at(0, 0.73, z), 3.86, 0.94, 1.46, WHITE_MARBLE); b.box(at(0, 0.34, z), 3.98, 0.14, 1.58, MARBLE); b.box(at(0, 1.2, z), 4, 0.09, 1.6, MARBLE);
  for (let i = -1; i <= 1; i++) { b.box(at(i * 1.25, 0.76, z + 0.735), 1.06, 0.6, 0.02, MARBLE); for (const [w, h, x, y] of [[1.08, 0.03, 0, 0.3], [1.08, 0.03, 0, -0.3], [0.03, 0.6, 0.53, 0], [0.03, 0.6, -0.53, 0]] as const) b.box(at(i * 1.25 + x, 0.76 + y, z + 0.748), w, h, 0.025, GOLD); }
  b.box(at(0, 0.76, z + 0.755), 0.07, 0.44, 0.03, GOLD); b.box(at(0, 0.83, z + 0.755), 0.28, 0.07, 0.03, GOLD);
  b.box(at(0, 1.252, z), 4.02, 0.012, 1.0, LINEN);
  for (const s of [-1, 1]) altarCloth(b, at(s * 2.012, 1.256, z, 0, s * Math.PI / 2), 1.0, 0.46);
  altarCloth(b, at(0, 1.256, z + 0.812), 4.02, 0.2);
  b.box(at(0, 1.252, z + 0.655), 4.02, 0.012, 0.32, LINEN);
  for (const x of [-1.62, -1.2, -0.78, 0.78, 1.2, 1.62]) candlestick(b, lit, x, 1.258, z - 0.2, 0.42);
  // kříž, pulpit s knihou
  b.lathe(at(0, 1.258, z - 0.25), [[0.14, 0], [0.13, 0.04], [0.05, 0.09], [0.03, 0.2]], GOLD, 20); b.box(at(0, 1.86, z - 0.25), 0.045, 0.85, 0.03, GOLD); b.box(at(0, 2.02, z - 0.25), 0.44, 0.045, 0.03, GOLD);
  b.add(new THREE.TorusGeometry(0.12, 0.01, 8, 28), at(0, 2.02, z - 0.25), GOLD);
  b.board(at(-0.42, 1.36, z + 0.14, -0.9), 0.4, 0.3, 0.02, OAK); for (const s of [-1, 1]) b.box(at(-0.42 + s * 0.09, 1.38, z + 0.15, -0.9, 0, s * 0.02), 0.175, 0.25, 0.022, { color: '#efe4c8', wood: -0.3, rough: 0.9 });
}

/** barokní oltářní nástavec s nikou, sochou a svatozáří na závěru lodi */
function retable(b: UltraBuilder, lit: UltraBuilder, D: number): void {
  const z = -D / 2;
  b.box(at(0, 0.85, z + 0.21), 6.9, 1.7, 0.42, MARBLE); b.box(at(0, 1.74, z + 0.24), 7.1, 0.1, 0.5, WHITE_MARBLE); b.box(at(0, 0.62, z + 0.22), 7, 0.08, 0.46, WHITE_MARBLE);
  for (const x of [-2.75, 0, 2.75]) { b.box(at(x, 1.18, z + 0.425), x ? 1.1 : 2.9, 0.72, 0.03, WHITE_MARBLE); b.box(at(x, 1.18, z + 0.44), x ? 0.8 : 2.5, 0.44, 0.03, GOLD); }
  b.box(at(0, 4.4, z + 0.1), 6.2, 5.3, 0.2, MARBLE);
  for (const s of [-1, 1]) {
    twisted(b, s * 2.95, z + 0.44, 2.12, 4.35, 0.2); twisted(b, s * 2.15, z + 0.52, 2.12, 4.35, 0.2);
    // sochy po stranách stojí na soklu vedle sloupů
    b.lathe(at(s * 3.85, 1.79, z + 0.42), [[0.3, 0], [0.3, 0.12], [0.24, 0.18], [0.24, 0.3], [0.3, 0.36], [0, 0.36]], MARBLE, 24);
    saint(b, at(s * 3.85, 2.15, z + 0.42, 0, -s * 0.25), 1.25, { ...PALE, rough: 0.35, color: '#efe8d9' }, { ...GOLD, rough: 0.35 }, { ...PALE, rough: 0.35, color: '#efe8d9' }, s > 0 ? 1 : 2);
  }
  // nika: rám, tmavomodré pozadí s hvězdami, socha
  const ring = (r: number) => [V(-r, 2.0, 0), V(-r, 3.4, 0), V(-r, 4.55, 0), ...Array.from({ length: 11 }, (_, i) => { const a = Math.PI * (1 - (i + 0.5) / 11); return V(Math.cos(a) * r, 4.6 + Math.sin(a) * r, 0); }), V(r, 4.55, 0), V(r, 3.4, 0), V(r, 2.0, 0)].map((v) => v.setZ(z + 0.24));
  const back = new THREE.Shape(); back.moveTo(-1.35, 2); back.lineTo(1.35, 2); back.lineTo(1.35, 4.6); back.absarc(0, 4.6, 1.35, 0, Math.PI, false);
  b.add(new THREE.ShapeGeometry(back, 24), at(0, 0, z + 0.215), { color: '#1b2f5c', wood: -0.5, rough: 0.6 }, (p) => 0.7 + 0.9 * Math.exp(-((p.x / 0.9) ** 2 + ((p.y - 4.2) / 1.3) ** 2)));
  b.tube(ring(1.42), 0.11, GOLD, 10, 90); b.tube(ring(1.26), 0.035, GOLD, 8, 90);
  for (let i = 0; i < 40; i++) { const x = (b.rnd() - 0.5) * 2.4, y = 2.3 + b.rnd() * 3.2; if (Math.hypot(x, Math.max(0, y - 4.6)) < 1.15 && Math.hypot(x, y - 3.6) > 0.8) b.add(new THREE.OctahedronGeometry(0.03), at(x, y, z + 0.225), GOLD); }
  for (let i = 0; i < 36; i++) { const a = i * Math.PI / 18, l = i % 2 ? 1.0 : 0.72; b.add(new THREE.ConeGeometry(0.035, l, 5).translate(0, l / 2 + 0.42, 0), at(0, 4.15, z + 0.26, 0, 0, a).multiply(new THREE.Matrix4().makeScale(1, 1, 0.4)), GOLD); }
  for (let i = 0; i < 9; i++) b.ball(-0.72 + i * 0.18, 2.12 + 0.07 * Math.sin(i * 2.1), z + 0.42, 0.17 + 0.05 * Math.cos(i * 1.7), { color: '#e9e4da', wood: -0.4, rough: 0.55 }, 12, 0.7);
  saint(b, at(0, 2.2, z + 0.5), 1.45, { color: '#a8302c', wood: -0.3, rough: 0.5 }, { color: '#24458c', wood: -0.3, rough: 0.45 }, { color: '#dfb795', rough: 0.5 }, 0);
  // kladí, rozeklaný štít a gloriola
  for (const [w, h, d, y, s] of [[7.0, 0.22, 0.8, 7.0, MARBLE], [6.9, 0.26, 0.72, 7.24, WHITE_MARBLE], [7.3, 0.1, 0.92, 7.42, GOLD], [7.5, 0.08, 1.0, 7.5, MARBLE]] as const) b.box(at(0, y, z + d / 2), w, h, d, s);
  for (const s of [-1, 1]) {
    b.tube(Array.from({ length: 13 }, (_, i) => { const t = i / 12; return V(s * (3.5 - 2.1 * t), 7.6 + 1.35 * Math.sin(t * 2.2), z + 0.5); }), 0.13, MARBLE, 10, 40);
    b.tube(Array.from({ length: 13 }, (_, i) => { const t = i / 12; return V(s * (3.5 - 2.1 * t), 7.76 + 1.35 * Math.sin(t * 2.2), z + 0.52); }), 0.05, GOLD, 8, 40);
    b.lathe(at(s * 3.45, 7.54, z + 0.5), [[0.16, 0], [0.08, 0.08], [0.2, 0.34], [0.17, 0.5], [0.09, 0.56], [0.12, 0.62], [0.05, 0.75], [0, 0.9]], GOLD, 20);
  }
  const g = V(0, 9.05, z + 0.42);
  for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24, l = [1.75, 1.15, 1.45, 0.95][i % 4]; b.add(new THREE.ConeGeometry(0.06, l, 5).translate(0, l / 2 + 0.45, 0), at(g.x, g.y, g.z - 0.08, 0, 0, a).multiply(new THREE.Matrix4().makeScale(1, 1, 0.3)), GOLD); }
  for (let i = 0; i < 18; i++) { const a = i * Math.PI / 9; b.ball(g.x + Math.cos(a) * 0.62, g.y + Math.sin(a) * 0.62, g.z, 0.17 + 0.05 * Math.sin(i * 2.4), { color: '#efe9dc', wood: -0.4, rough: 0.5 }, 12, 0.85); }
  lit.add(new THREE.CircleGeometry(0.5, 40), at(g.x, g.y, g.z - 0.02), { color: '#ffd27a', rough: 1, glow: 0.9 });
  // holubice
  const dove: Surface = { color: '#f6f3ea', rough: 0.4 };
  b.add(new THREE.SphereGeometry(1, 14, 10), at(g.x, g.y, g.z + 0.06).multiply(new THREE.Matrix4().makeScale(0.07, 0.16, 0.06)), dove); b.ball(g.x, g.y - 0.17, g.z + 0.07, 0.05, dove);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.add(new THREE.SphereGeometry(1, 10, 6), at(g.x + s * (0.13 + i * 0.05), g.y + 0.05 + i * 0.012, g.z + 0.05, 0, 0, s * (0.35 + i * 0.13) - s * Math.PI / 2).multiply(new THREE.Matrix4().makeScale(0.045, 0.14 + i * 0.02, 0.012)), dove);
}

/** kůr s varhanami nad vchodem */
function organ(b: UltraBuilder, D: number): void {
  const z = D / 2, y = 4.5, w = 14.6, tin: Surface = { color: '#c9ccca', metal: 0.95, rough: 0.22 };
  b.box(at(0, y, z - 1.7), w, 0.32, 3.4, PALE);
  b.box(at(0, y - 0.2, z - 3.36), w, 0.1, 0.12, STONE); b.box(at(0, y + 0.2, z - 3.38), w, 0.1, 0.2, STONE);
  for (let i = 0; i <= 6; i++) { const x = -w / 2 + 0.3 + i * (w - 0.6) / 6; const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(1.1, 0); s.quadraticCurveTo(0.35, -0.2, 0, -1.2); b.add(new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: false, curveSegments: 10 }), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x - 0.13, y - 0.16, z), STONE); }
  // poprsnice s výplněmi
  const n = 12, pw = w / n;
  for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * pw; b.board(at(x, y + 0.72, z - 3.3), pw - 0.04, 0.8, 0.03, OAK); b.board(at(x, y + 0.72, z - 3.325), pw - 0.36, 0.5, 0.022, { ...OAK, color: '#6d4a2c' }); for (const [ww, hh, dx, dy] of [[pw - 0.34, 0.018, 0, 0.26], [pw - 0.34, 0.018, 0, -0.26], [0.018, 0.52, (pw - 0.34) / 2, 0], [0.018, 0.52, -(pw - 0.34) / 2, 0]] as const) b.box(at(x + dx, y + 0.72 + dy, z - 3.34), ww, hh, 0.02, GOLD); }
  b.board(at(0, y + 1.17, z - 3.32), w, 0.09, 0.2, OAK); b.board(at(0, y + 0.29, z - 3.32), w, 0.1, 0.12, OAK);
  // skříň: tři věže a dvě pole píšťal
  const zc = z - 0.75, base = y + 0.16;
  b.board(at(0, base + 0.75, zc - 0.62), 6.4, 1.5, 0.05, OAK); b.box(at(0, base + 0.75, zc), 6.38, 1.5, 1.2, { color: '#3e2817', rough: 0.5 });
  b.board(at(0, base + 1.56, zc - 0.6, Math.PI / 2), 6.6, 0.24, 0.1, OAK);
  const tower = (x: number, r: number, h: number, count: number) => {
    b.lathe(at(x, base + 1.6, zc - 0.5), [[r * 0.5, -0.5], [r + 0.02, -0.06], [r + 0.08, 0], [r + 0.08, 0.1], [r, 0.12]], { ...OAK, wood: 0 }, 28);
    for (let i = 0; i < count; i++) { const a = Math.PI + (i / (count - 1) - 0.5) * Math.PI, t = Math.abs(i / (count - 1) - 0.5) * 2, k = r * 0.94, hh = h * (1 - 0.16 * t), pr = Math.PI * r / count * 0.46; pipe(x + Math.sin(a) * k, base + 1.72, zc - 0.5 + Math.cos(a) * k, hh, pr); }
    b.lathe(at(x, base + 1.8 + h, zc - 0.5), [[r, 0], [r + 0.1, 0.04], [r + 0.14, 0.14], [r + 0.02, 0.2], [r * 0.6, 0.45], [0.06, 0.62], [0.1, 0.74], [0, 0.9]], { ...OAK, wood: 0 }, 28);
    b.lathe(at(x, base + 1.93 + h, zc - 0.5), [[r + 0.145, 0], [r + 0.145, 0.03]], GOLD, 28);
  };
  const pipe = (x: number, py: number, pz: number, h: number, r: number) => { b.lathe(at(x, py, pz), [[r * 0.25, 0], [r, 0.32], [r, h], [r * 0.93, h], [r * 0.93, h - 0.05]], tin, 14); b.box(at(x, py + 0.4, pz - r * 0.93), r * 0.9, 0.1, r * 0.3, { color: '#2a2622', rough: 0.6 }); b.lathe(at(x, py + 0.33, pz), [[r * 1.02, 0], [r * 1.03, 0.012]], GOLD, 14); };
  tower(0, 0.75, 4.6, 9); for (const s of [-1, 1]) tower(s * 2.65, 0.55, 3.7, 7);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) { const x = s * (0.98 + i * 0.13), hh = 3.3 - 0.95 * Math.sin(i / 8 * Math.PI) ; pipe(x, base + 1.72, zc - 0.62, hh, 0.055); }
    b.tube(Array.from({ length: 11 }, (_, i) => V(s * (0.86 + i * 0.128), base + 5.2 - 0.95 * Math.sin(i / 10 * Math.PI) + 0.06, zc - 0.64)), 0.05, GOLD, 8, 30);
    saint(b, at(s * 3.6, base + 1.56, zc - 0.35, 0, Math.PI + s * 0.3), 0.95, { ...GOLD, rough: 0.35 }, { color: '#efe8d9', rough: 0.35 }, { color: '#efe8d9', rough: 0.35 }, 1);
  }
  b.box(at(0, base + 3.2, zc + 0.25), 6.3, 3.4, 0.6, { color: '#2b1b10', rough: 0.7 });
}

export function portal(b: UltraBuilder, D: number): void {
  const z = D / 2;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) b.board(at(s * (0.17 + i * 0.29), 1.56, z - 0.07, 0, 0, Math.PI / 2), 3.1, 0.28, 0.06, OAK, 0.1);
    for (const y of [0.55, 1.56, 2.6]) { b.board(at(s * 0.6, y, z - 0.115), 1.16, 0.16, 0.035, OAK); b.box(at(s * 0.95, y, z - 0.137), 0.44, 0.05, 0.012, { color: '#22201e', metal: 0.7, rough: 0.5 }); for (let k = 0; k < 4; k++) b.ball(s * (0.2 + k * 0.28), y + 0.05, z - 0.135, 0.016, { color: '#22201e', metal: 0.7, rough: 0.45 }, 8); }
    b.lathe(at(s * 1.42, 0, z - 0.16), [[0.2, 0], [0.2, 0.3], [0.15, 0.38], [0.13, 0.44], [0.13, 3.1], [0.17, 3.16], [0.2, 3.34], [0.2, 3.42]], STONE, 18);
  }
  b.add(new THREE.TorusGeometry(0.055, 0.011, 8, 20), at(0.13, 1.4, z - 0.15), { color: '#22201e', metal: 0.7, rough: 0.45 });
  b.box(at(0, 3.27, z - 0.16), 2.7, 0.3, 0.3, STONE); b.box(at(0, 3.47, z - 0.2), 3.4, 0.1, 0.4, STONE);
}

/** zastavení křížové cesty: kamenný reliéf kříže s postavou v profilovaném rámu, pod ním tolik zlatých bodů, kolikáté je v řadě */
function station(b: UltraBuilder, m: THREE.Matrix4, k: number): void {
  const put = (x: number, y: number, z: number, rz = 0) => m.clone().multiply(at(x, y, z, 0, 0, rz)), w = 0.72, h = 0.9, dark: Surface = { color: '#8f7d63', wood: -0.7, rough: 0.85 };
  b.box(put(0, 0, 0.02), w, h, 0.04, dark);
  for (const [r, d, t, s] of [[0.045, 0.1, 0, OAK], [0.012, 0.115, -0.04, GOLD]] as const) for (const e of [-1, 1]) { b.box(put(e * (w / 2 + t), 0, d / 2), r * 2, h + r * 2 + t * 2, d, { ...s, wood: 0 }); b.box(put(0, e * (h / 2 + t), d / 2), w + r * 2 + t * 2, r * 2, d, { ...s, wood: 0 }); }
  const roof = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.09, 0), new THREE.Vector2(w / 2 + 0.09, 0), new THREE.Vector2(0, 0.26)]);
  b.add(new THREE.ExtrudeGeometry(roof, { depth: 0.1, bevelEnabled: false }), put(0, h / 2 + 0.05, 0), { ...OAK, wood: 0 });
  b.box(put(0, h / 2 + 0.4, 0.05), 0.022, 0.2, 0.03, GOLD); b.box(put(0, h / 2 + 0.42, 0.05), 0.12, 0.022, 0.03, GOLD);
  // reliéf: kříž se od zastavení k zastavení jinak naklání, postava jde s ním nebo pod ním klečí
  const lean = [-0.5, -0.36, -0.62, -0.28][k % 4], low = k % 3 === 2 ? 0.78 : 1;
  b.box(put(0.05, 0.03, 0.06, lean), 0.055, 0.74, 0.04, RIB); b.box(put(0.05 - Math.sin(lean) * 0.18, 0.03 + Math.cos(lean) * 0.18, 0.06, lean), 0.4, 0.055, 0.04, RIB);
  saint(b, put(-0.12, -h / 2 + 0.05, 0.045).multiply(new THREE.Matrix4().makeScale(1, 1, 0.3)), 0.4 * low, { ...PALE, rough: 0.6 }, { ...STONE, rough: 0.6 }, { ...PALE, rough: 0.6 }, 0);
  if (k % 2) saint(b, put(0.2, -h / 2 + 0.05, 0.045).multiply(new THREE.Matrix4().makeScale(1, 1, 0.3)), 0.33, { ...STONE, rough: 0.6 }, { ...PALE, rough: 0.6 }, { ...PALE, rough: 0.6 }, 3);
  const dot = new THREE.SphereGeometry(0.014, 8, 6);
  for (let i = 0; i <= k % 7; i++) b.add(dot, put((i - (k % 7) / 2) * 0.06, -h / 2 - 0.075, 0.08), GOLD);
}

export interface ChurchLamp extends Lamp { range: number }

export function chandelier(p: Parts, lit: UltraBuilder, z: number, top: number): ChurchLamp {
  const b = p.solid, y = 5.6, brass: Surface = { ...BRASS, rough: 0.2 };
  for (let k = 0; k < Math.floor((top - y - 1.1) / 0.16); k++) b.add(new THREE.TorusGeometry(0.05, 0.011, 6, 12), at(0, y + 1.15 + k * 0.16, z, 0, k % 2 ? Math.PI / 2 : 0).multiply(new THREE.Matrix4().makeScale(0.7, 1.9, 1)), { color: '#3a3128', metal: 0.8, rough: 0.4 });
  b.lathe(at(0, y - 0.35, z), [[0, 0], [0.05, 0.02], [0.03, 0.07], [0.16, 0.2], [0.18, 0.3], [0.1, 0.42], [0.04, 0.5], [0.05, 0.62], [0.11, 0.7], [0.06, 0.82], [0.03, 1.0], [0.05, 1.3], [0.07, 1.36], [0, 1.45]], brass, 28);
  for (const [n, r, h] of [[12, 0.95, 0.06], [6, 0.52, 0.55]] as const) for (let i = 0; i < n; i++) {
    const a = i * Math.PI * 2 / n, c = Math.cos(a), s = Math.sin(a), pt = (q: number, v: number) => V(c * q, y + v, z + s * q);
    b.tube([pt(0.08, h - 0.05), pt(r * 0.4, h - 0.2), pt(r * 0.8, h - 0.16), pt(r, h + 0.02)], 0.014, brass, 7, 18);
    b.lathe(at(c * r, y + h, z + s * r), [[0.012, 0], [0.065, 0.025], [0.07, 0.035], [0.022, 0.03], [0.022, 0.07], [0, 0.07]], brass, 16);
    candle(b, lit, c * r, y + h + 0.07, z + s * r, 0.13);
    for (let k = 0; k < 3; k++) p.glass.add(new THREE.OctahedronGeometry(0.024), at(c * r, y + h - 0.05 - k * 0.055, z + s * r).multiply(new THREE.Matrix4().makeScale(0.8, 1.3, 0.8)), { color: '#f3efe6' });
  }
  b.add(new THREE.TorusGeometry(0.95, 0.012, 8, 60), at(0, y - 0.02, z, Math.PI / 2), brass);
  return { x: 0, y: y + 0.25, z, power: 60, range: 18, color: '#ffc684' };
}

export function churchFurniture(p: Parts, lit: UltraBuilder, W: number, D: number): ChurchLamp[] {
  const b = p.solid, z0 = -D / 2;
  const robe: Surface = { color: '#e9e1cf', wood: -0.3, rough: 0.45 }, cloak: Surface = { ...GOLD, rough: 0.36 };
  churchPiers(D).forEach((z, i) => {
    for (const s of [-1, 1]) {
      pier(b, s * NAVE, z);
      // socha na konzole s baldachýnem, čelem do hlavní lodi
      const x = s * (NAVE - 0.98);
      b.lathe(at(x, 3.0, z), [[0, 0], [0.08, 0.04], [0.14, 0.2], [0.3, 0.38], [0.34, 0.4], [0.34, 0.5], [0, 0.5]], STONE, 20);
      saint(b, at(x, 3.5, z, 0, -s * Math.PI / 2), 1.08, robe, cloak, robe, i * 2 + (s > 0 ? 1 : 0));
      b.lathe(at(x, 5.75, z, 0, Math.PI / 8), [[0.3, 0], [0.36, 0.04], [0.36, 0.14], [0.27, 0.2], [0.1, 0.75], [0.05, 0.8], [0.09, 0.88], [0, 1.0]], STONE, 8);
      b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 10), at(s * (NAVE - 0.72), 3.3, z, 0, 0, Math.PI / 2), STONE);
    }
  });
  for (let z = z0 + 12; z < D / 2 - 6; z += 2) for (const x of [-4.5, 4.5]) pew(b, x, z);
  altar(b, lit, D); retable(b, lit, D); organ(b, D); portal(b, D);
  // zastavení křížové cesty pod okny
  churchWindows(D).forEach((z, i) => { for (const s of [-1, 1]) station(b, at(s * (W / 2 - INSET), 1.68, z, 0, -s * Math.PI / 2), i * 2 + (s > 0 ? 1 : 0)); });
  const lamps: ChurchLamp[] = [
    { x: 0, y: 2.6, z: z0 + 4.3, power: 16, range: 11, color: '#ffbd74' }, { x: -3.3, y: 6.4, z: z0 + 2.6, power: 14, range: 10, color: '#ffcf96' }, { x: 3.3, y: 6.4, z: z0 + 2.6, power: 14, range: 10, color: '#ffcf96' },
  ];
  // věčné světlo
  b.tube([V(-3.0, SPRING + 3, z0 + 2.5), V(-3.0, 4.6, z0 + 2.5)], 0.008, BRASS, 5, 4);
  b.lathe(at(-3.0, 4.1, z0 + 2.5), [[0, 0], [0.05, 0.02], [0.12, 0.12], [0.13, 0.16], [0.1, 0.18]], BRASS, 20); lit.lathe(at(-3.0, 4.28, z0 + 2.5), [[0.07, 0], [0.09, 0.08], [0.06, 0.16]], { color: '#ff2a1c', rough: 0.4, glow: 1.8 }, 16);
  const list = bays(D).filter(([a, c]) => c - a > 5), mid = list.map(([a, c]) => (a + c) / 2);
  for (const i of [1, Math.max(2, list.length - 2)]) lamps.push(chandelier(p, lit, mid[i], SPRING + RISE));
  lamps.push({ x: 0, y: 7.6, z: D / 2 - 4.2, power: 16, range: 10, color: '#ffcf96' });
  return lamps;
}
