// Pomník mistra Jana Husa podrobně (Ladislav Šaloun, 1915, autor † 1946; rozvržení a rozměry v world/monumentModels.ts):
// žulové stupně, dvoudílný oblý sokl s vlnami a nápisy, zvlněný bronzový nános, postava Husa, Boží bojovníci za pavézou,
// exulanti a matka s dítětem. Figury jsou vlastní, rozvržení podle fotografií z obou stran.
import * as THREE from 'three';

import { HUS_FOOTPRINT, HUS_GARDEN, HUS_KERB, gardenInward } from '../../landmarkRules';
import { KIND, at, type Mason, type P2, type Profile, type Stone } from './mason';
import { glyphWidth, lettering } from './ornament';
import { place, type Statues } from './statues';

const GRANITE: Stone = { color: '#86827a', kind: KIND.granite, rough: 0.82, soot: 0.22 }, STEP: Stone = { color: '#8b867c', kind: KIND.granite, rough: 0.8, soot: 0.12 }, ROCK: Stone = { color: '#5b5852', kind: KIND.granite, rough: 0.9, soot: 0.35 };
const SEAM: Stone = { color: '#4b4944', kind: KIND.paint, rough: 0.9 }, INK: Stone = { color: '#1c1a18', kind: KIND.paint, rough: 0.9 }, BRONZE: Stone = { color: '#4c6457', kind: KIND.bronze, metal: 1, rough: 0.5 }, DARK: Stone = { ...BRONZE, color: '#3f5046' };
const HUS = { ...HUS_FOOTPRINT, feet: 4 } as const;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** oblý díl soklu: elipsa o polosách rx, rz se středem (x, z) a výškou top */
interface Drum { x: number; z: number; rx: number; rz: number; top: number }
const WEST: Drum = { x: -1.5, z: -0.35, rx: 6.0, rz: 4.5, top: 2.3 }, EAST: Drum = { x: 4.3, z: -0.05, rx: 5.6, rz: 3.9, top: 1.8 };
const FLOOR = 0.66;

const hash = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** hladká síť z bodů po řadách, `ao` podle vyvýšení nad okolím */
function sheet(m: Mason, nu: number, nv: number, p: (i: number, j: number) => THREE.Vector3, s: Stone, uv: (v: THREE.Vector3, i: number, j: number) => P2, flip = false): void {
  const g = new THREE.BufferGeometry(), pos = new Float32Array((nu + 1) * (nv + 1) * 3), idx: number[] = [], u: P2[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const q = p(i, j); q.toArray(pos, (j * (nu + 1) + i) * 3); u.push(uv(q, i, j)); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  m.mesh(g, null, s, true, (i) => u[i]);
}

const inside = (d: Drum, x: number, z: number, k = 0) => 1 - Math.hypot((x - d.x) / (d.rx - k), (z - d.z) / (d.rz - k));
/** výška bronzového nánosu: skála pod Husem, hřbety pod skupinami a řasení látek, u kraje soklu mizí pod jeho hranu */
export function mound(x: number, z: number): number {
  const w = inside(WEST, x, z, 0.12), e = inside(EAST, x, z, 0.12), top = w > 0 ? WEST.top : EAST.top;
  const hill = (cx: number, cz: number, rx: number, rz: number, h: number) => h * Math.exp(-(((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2));
  const ripple = Math.sin(x * 2.1 + z * 3.4 + noise(x * 0.9, z * 0.9) * 7) * 0.075 + (noise(x * 2.3, z * 2.3) - 0.5) * 0.3 + (noise(x * 6, z * 6) - 0.5) * 0.09;
  const h = WEST.top + 0.12 + hill(0, -0.4, 1.5, 1.35, 1.62) + hill(-2.9, -0.5, 1.9, 1.7, 0.6) + hill(1.9, -0.9, 1.3, 1.6, 1.0) + ripple;
  const low = EAST.top + 0.12 + hill(5.2, -0.5, 2.0, 1.7, 0.75) + hill(2.6, -0.6, 1.4, 1.7, 1.25) + hill(8, 0.1, 1.2, 1.4, 0.25) + ripple;
  // přechod mezi vyšším a nižším dílem jako stékající látka
  const mix = step(-0.04, 0.12, w + noise(x * 1.7, z * 1.7) * 0.05), body = low + (Math.max(h, low) - low) * mix;
  const rim = Math.max(w, e), edge = step(-0.03, 0.13, rim + (noise(x * 1.3 + 9, z * 1.3) - 0.5) * 0.09);
  const flat = Math.min(1, Math.max(0, 1.25 - Math.hypot(x, z + 0.4) / 1.0));
  return THREE.MathUtils.lerp(top - 0.16 + (body - top + 0.16) * edge, HUS.feet, step(0, 1, flat));
}

/** bod pláště soklu ve směru t (0 = čelo +z, roste doprava při pohledu zvenku) a jeho rámec */
function rim(d: Drum, t: number, y: number, k = 0): THREE.Matrix4 {
  return at(d.x + Math.sin(t) * (d.rx + k), y, d.z + Math.cos(t) * (d.rz + k), Math.atan2(Math.sin(t) / d.rx, Math.cos(t) / d.rz));
}
const speed = (d: Drum, t: number) => Math.hypot(Math.cos(t) * d.rx, Math.sin(t) * d.rz);
/** úhel ve vzdálenosti `s` po obvodu od úhlu t0 */
function along(d: Drum, t0: number, s: number): number { let t = t0; const n = Math.max(1, Math.ceil(Math.abs(s) / 0.1)); for (let i = 0; i < n; i++) t += s / n / speed(d, t); return t; }

function drum(m: Mason, d: Drum, waves: (s: number, y: number) => number): void {
  const nu = 180, h = d.top - FLOOR, ys = [0, 0.04, 0.16, 0.3, 0.42, 0.54, 0.66, 0.78, 0.86, 0.875, 0.89, 1].map((q) => FLOOR + q * h * (q > 0.9 ? 1 : 0.6 / 0.89)), joint = 9;
  const total = (() => { let s = 0; for (let i = 0; i < nu; i++) s += speed(d, i / nu * Math.PI * 2) * Math.PI * 2 / nu; return s; })();
  const run = [0]; for (let i = 0; i < nu; i++) run.push(run[i] + speed(d, i / nu * Math.PI * 2) * Math.PI * 2 / nu);
  const signed = (s: number) => (s > total / 2 ? s - total : s);
  sheet(m, nu, ys.length - 1, (i, j) => {
    const t = i / nu * Math.PI * 2, y = ys[j], k = (j < joint ? 0.05 : 0) - (j === joint ? 0.03 : 0) + (j > 0 && j < joint ? waves(signed(run[i]), y) : 0);
    return V(0, 0, 0).setFromMatrixPosition(rim(d, t, y, k + (d.top - y) * 0.03));
  }, GRANITE, (v, i) => [run[i], v.y]);
  // svislé spáry kvádrů a sražená horní hrana
  const ring: P2[] = Array.from({ length: 72 }, (_, i) => { const t = i / 72 * Math.PI * 2; return [d.x + Math.sin(t) * d.rx, d.z + Math.cos(t) * d.rz]; });
  m.course(ring, [[0, -0.02], [-0.04, 0.03], [-0.5, 0.035]], d.top - 0.03, GRANITE);
  m.prism(ring.map(([x, z]) => [d.x + (x - d.x) * 0.99, d.z + (z - d.z) * 0.99] as P2), d.top - 0.05, d.top - 0.01, GRANITE);
  m.fine(() => { for (let s = 0.8; s < total; s += 1.55) for (const [y0, y1, o] of [[ys[joint], d.top - 0.02, 0], [FLOOR, ys[joint - 1], 0.7]]) { const t = along(d, 0, s + o), f = rim(d, t, 0, y0 === FLOOR ? 0.075 : 0.012); m.quad(...([[-0.005, y0], [0.005, y0], [0.005, y1], [-0.005, y1]].map(([a, b]) => V(a, b, 0).applyMatrix4(f)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), SEAM); } });
}

/** nápis po obvodu soklu, střed řádku v úhlu t0 */
function inscription(m: Mason, d: Drum, t0: number, y: number, text: string, h: number): void {
  const chars = [...text], total = chars.reduce((a, c) => a + glyphWidth(c) * h, 0);
  let s = -total / 2;
  m.fine(() => { for (const c of chars) { const w = glyphWidth(c) * h; if (c !== ' ') lettering(m, rim(d, along(d, t0, s + w / 2), y, 0.03 + (d.top - y) * 0.03), c, h, INK, 0.15); s += w; } });
}

/** pavéza: vyklenutý štít se středním žebrem a okrajem; `m4` má +y podél štítu, +z ven */
function pavise(m: Mason, m4: THREE.Matrix4, w: number, h: number): void {
  const z = (x: number, y: number) => 0.2 * Math.exp(-((x / (w * 0.13)) ** 2)) + 0.1 * (1 - (2 * x / w) ** 2) + (Math.abs(x) > w * 0.44 || y < h * 0.05 || y > h * 0.95 ? 0.05 : 0) + 0.02 * Math.sin(y * 21) * Math.exp(-((x / (w * 0.11)) ** 2)) + (Math.abs(x) > w * 0.2 && Math.abs(x) < w * 0.4 ? 0.03 * (noise(x * 14, y * 9) - 0.3) : 0);
  const P = (i: number, j: number, back: number) => { const x = (i / 28 - 0.5) * w, y = j / 30 * h, top = h * (1 - 0.06 * (2 * x / w) ** 2); return V(x, y / h * top, z(x, y) - back).applyMatrix4(m4); };
  sheet(m, 28, 30, (i, j) => P(i, j, 0), DARK, (_, i, j) => [i * 0.05, j * 0.08]);
  sheet(m, 28, 30, (i, j) => P(i, j, 0.09), DARK, (_, i, j) => [i * 0.05, j * 0.08], true);
  for (const s of [0, 28]) sheet(m, 1, 30, (i, j) => P(s, j, i * 0.09), DARK, (_, i, j) => [i, j * 0.08], s === 28 ? false : true);
  sheet(m, 28, 1, (i, j) => P(i, 30, j * 0.09), DARK, (_, i, j) => [i * 0.05, j]);
}

export function hus(m: Mason, st: Statues): void {
  // stupně kolem dokola
  const oval = (rx: number, rz: number, z = 0): P2[] => Array.from({ length: 96 }, (_, i) => { const t = i / 96 * Math.PI * 2; return [Math.sin(t) * rx, z + Math.cos(t) * rz] as P2; });
  for (const [i, k] of [[0, 0], [1, 0.55], [2, 1.1], [3, 1.65]] as const) {
    const y1 = 0.18 + i * 0.16, r = oval(HUS.rx - k, HUS.rz - k, -0.05 * i);
    m.prism(r, i ? y1 - 0.17 : -m.under, y1 - 0.025, STEP, false);
    m.course(r, [[0, 0], [0.014, 0.01], [0, 0.025], [i < 3 ? -0.62 : -4.2, 0.025]], y1 - 0.025, STEP);
  }
  m.prism(oval(HUS.rx - 5.6, HUS.rz - 5.6), 0.5, FLOOR, STEP);
  // sokl: vlny tesané do čela, nápisy
  const wave = (s: number, y: number) => { const front = step(6.5, 3, Math.abs(s)); return front * 0.055 * Math.sin((y - FLOOR) * 13 + Math.sin(s * 0.9) * 2.2 + noise(s * 0.8, y * 2) * 5) * step(0, 0.25, y - FLOOR); };
  drum(m, WEST, wave); drum(m, EAST, () => 0);
  inscription(m, WEST, 0, 1.9, 'MILUJTE SE · PRAVDY KAŽDÉMU PŘEJTE', 0.25);
  inscription(m, WEST, Math.PI + 0.1, 1.99, 'VĚŘÍM · ŽE VLÁDA VĚCÍ TVÝCH K TOBĚ SE ZASE', 0.2);
  inscription(m, WEST, Math.PI + 0.35, 1.71, 'NAVRÁTÍ · Ó LIDE ČESKÝ', 0.2);
  inscription(m, EAST, Math.PI - 0.62, 1.47, 'KDOŽ JSÚ BOŽÍ BOJOVNÍCI', 0.2);
  // zvlněný bronzový nános
  const x0 = -7.6, x1 = 10, z0 = -4.95, z1 = 4.3, cell = 0.11, nu = Math.round((x1 - x0) / cell), nv = Math.round((z1 - z0) / cell);
  const g = new THREE.BufferGeometry(), pos: number[] = [], idx: number[] = [], id = new Int32Array((nu + 1) * (nv + 1)).fill(-1);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const x = x0 + i * cell, z = z0 + j * cell;
    if (Math.max(inside(WEST, x, z, 0.02), inside(EAST, x, z, 0.02)) < 0) continue;
    id[j * (nu + 1) + i] = pos.length / 3; pos.push(x, mound(x, z), z);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = id[j * (nu + 1) + i], b = id[j * (nu + 1) + i + 1], c = id[(j + 1) * (nu + 1) + i], d = id[(j + 1) * (nu + 1) + i + 1]; if (Math.min(a, b, c, d) >= 0) idx.push(a, c, b, b, c, d); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  m.mesh(g, null, BRONZE, true, (_, p) => [p.x + p.y * 0.4, p.z + p.y * 0.4]);
  // postavy: x, z, natočení, měřítko, zapuštění do nánosu
  const fig = (id: string, x: number, z: number, yaw: number, k: number, sink = 0.12, tilt = 0) => place(m, st, id, at(x, mound(x, z) - sink, z, yaw).multiply(new THREE.Matrix4().makeRotationX(tilt)).multiply(new THREE.Matrix4().makeScale(k, k, k)), BRONZE);
  place(m, st, 'hus', at(0, HUS.feet - 0.1, -0.4, 0.5).multiply(new THREE.Matrix4().makeScale(2.16, 2.18, 2.16)), BRONZE);
  fig('husita-prapor', 4.75, -0.75, 1.15, 2.02, 0.2); fig('husita-kniha', 3.75, -1.55, 2.85, 1.95, 0.2);
  m.fine(() => {
    fig('husita-kniha', 5.7, -1.65, 2.2, 1.9, 0.2); fig('husita-kniha', 5.75, 0.25, 0.9, 1.84, 0.2); fig('husita-prapor', 6.75, -0.7, 1.9, 1.8, 0.2);
    fig('husita-sedi', 6.3, 1.45, 0.75, 1.75, 0.2); fig('klecici', 3.95, 0.95, 0.35, 1.85, 0.2); fig('husita-sedi', 2.75, -2.75, 3.3, 1.7, 0.2);
    fig('matka', 8.15, 0.1, 1.45, 1.7, 0.2); fig('klecici', 7.4, -1.75, 2.4, 1.6, 0.2); fig('lezici', 2.35, 2.05, 0.65, 1.8, 0.2);
    // exulanti na opačném konci
    fig('lezici', -3.3, 1.75, -0.5, 1.9, 0.2); fig('klecici', -2.7, -1.9, 3.6, 1.75, 0.2); fig('husita-sedi', -4.5, -0.55, -1.7, 1.7, 0.2); fig('matka', -1.5, -2.9, 3.1, 1.6, 0.2); fig('lezici', -3.75, -2.55, 3.9, 1.7, 0.2);
    pavise(m, at(1.75, mound(1.75, -2.5) - 0.25, -2.3, Math.PI - 0.12).multiply(new THREE.Matrix4().makeRotationX(-0.2)), 1.95, 2.35);
    pavise(m, at(5.0, mound(5, 2.2) - 0.3, 1.95, 0.35).multiply(new THREE.Matrix4().makeRotationX(-0.38)).multiply(new THREE.Matrix4().makeRotationZ(-0.14)), 1.45, 2.4);
  });
  // hrubé žulové kameny u paty zadní strany
  m.fine(() => { for (let i = 0; i < 34; i++) {
    const row = i % 2, t = Math.PI + (i / 33 - 0.5) * 2.3, x = Math.sin(t) * (HUS.rx - (row ? 1.15 : 2.3)), z = Math.cos(t) * (HUS.rz - (row ? 1.15 : 2.3)), b = new THREE.BoxGeometry(1.25, 0.36, 0.95, 6, 2, 5), p = b.getAttribute('position');
    for (let q = 0; q < p.count; q++) { const a = p.getX(q), c = p.getY(q), e = p.getZ(q); p.setXYZ(q, a + (noise(a * 3 + i * 7, e * 3 + c * 5) - 0.5) * 0.22, c + (noise(a * 2.6 + i, e * 2.6) - 0.5) * 0.24, e + (noise(e * 3 + i * 5, a * 3 + c * 5) - 0.5) * 0.22); }
    m.mesh(b, at(x, (row ? 0.5 : 0.68) - 0.04, z, t + (hash(i, 3) - 0.5) * 0.5), ROCK);
  } });
  // kovové mísy na žulových blocích vpředu
  for (const e of [-1, 1]) {
    const x = e * 8.3, z = 4.3; m.box(x, z, 1.5, 1.2, 0.1, 0.95, GRANITE, e * 0.5);
    m.loft(x, z, [[0.25, 0.95], [0.3, 1.02], [0.7, 1.14], [0.86, 1.25], [0.88, 1.29], [0.82, 1.29], [0.6, 1.19], [0.01, 1.15]], 28, DARK, 0, true);
  }
  // nízká obruba záhonu, stojí na zemi pod sebou
  const stone: Profile = [[0, -0.35], [0, HUS_KERB.top - 0.03], [-0.03, HUS_KERB.top], [-HUS_KERB.w + 0.03, HUS_KERB.top], [-HUS_KERB.w, HUS_KERB.top - 0.03], [-HUS_KERB.w, -0.35]];
  for (let i = 0; i + 3 < HUS_GARDEN.length; i += 2) {
    const [ax, az, bx, bz] = HUS_GARDEN.slice(i, i + 4), len = Math.hypot(bx - ax, bz - az), [nx, nz] = gardenInward(ax, az, bx, bz), n = Math.max(1, Math.ceil(len / 1.6));
    for (let j = 0; j < n; j++) {
      const A = V(ax + (bx - ax) * j / n, 0, az + (bz - az) * j / n), B = V(ax + (bx - ax) * (j + 1) / n, 0, az + (bz - az) * (j + 1) / n), ya = m.ground(A.x, A.z), yb = m.ground(B.x, B.z), pt = (p: THREE.Vector3, y: number, [o, h]: P2) => V(p.x - nx * o, y + h, p.z - nz * o);
      for (let k = 0; k + 1 < stone.length; k++) { const q = [pt(A, ya, stone[k]), pt(A, ya, stone[k + 1]), pt(B, yb, stone[k + 1]), pt(B, yb, stone[k])] as const, out = q[1].clone().sub(q[0]).cross(q[3].clone().sub(q[0])), want = V(-nx, 0, -nz).multiplyScalar(k < 2 ? 1 : k > 2 ? -1 : 0).add(V(0, k === 2 || k === 1 || k === 3 ? 1 : 0, 0)); if (out.dot(want) > 0) m.quad(q[0], q[1], q[2], q[3], STEP); else m.quad(q[3], q[2], q[1], q[0], STEP); }
    }
  }
}
