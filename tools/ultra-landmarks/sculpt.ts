// Sochař památek Ultra: postava MakeHuman (public/people-ultra, CC0) v póze + drapérie, vlasy a atributy jako pole
// vzdáleností, z něj povrchová síť, zjednodušení a zastínění koutů. Běží jen při přípravě dat (statues.ts), ve hře ne.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

export type V3 = [number, number, number];
const V = (p: V3) => new THREE.Vector3(...p);
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ---- tělo ------------------------------------------------------------------------------------------------------------
const PARENT: Record<string, string> = {
  SPINE: 'PELVIS', CHEST: 'SPINE', HEAD: 'CHEST', L_UPPER_ARM: 'CHEST', R_UPPER_ARM: 'CHEST', L_FOREARM: 'L_UPPER_ARM', R_FOREARM: 'R_UPPER_ARM',
  L_THIGH: 'PELVIS', R_THIGH: 'PELVIS', L_SHIN: 'L_THIGH', R_SHIN: 'R_THIGH', L_FOOT: 'L_SHIN', R_FOOT: 'R_SHIN', L_EYE: 'HEAD', R_EYE: 'HEAD',
  L_SHOULDER_HALF: 'CHEST', R_SHOULDER_HALF: 'CHEST', L_ELBOW_HALF: 'L_UPPER_ARM', R_ELBOW_HALF: 'R_UPPER_ARM', L_HIP_HALF: 'PELVIS', R_HIP_HALF: 'PELVIS',
  L_KNEE_HALF: 'L_THIGH', R_KNEE_HALF: 'R_THIGH', L_HAND: 'L_FOREARM', R_HAND: 'R_FOREARM', L_FINGERS: 'L_HAND', R_FINGERS: 'R_HAND',
  L_FINGERTIPS: 'L_FINGERS', R_FINGERTIPS: 'R_FINGERS', L_THUMB: 'L_HAND', R_THUMB: 'R_HAND', L_TOES: 'L_FOOT', R_TOES: 'R_FOOT',
};
const HALF: Record<string, string> = {
  L_SHOULDER_HALF: 'L_UPPER_ARM', R_SHOULDER_HALF: 'R_UPPER_ARM', L_ELBOW_HALF: 'L_FOREARM', R_ELBOW_HALF: 'R_FOREARM',
  L_HIP_HALF: 'L_THIGH', R_HIP_HALF: 'R_THIGH', L_KNEE_HALF: 'L_SHIN', R_KNEE_HALF: 'R_SHIN',
};
interface Part { pos: Float32Array; idx: ArrayLike<number>; ji: Uint8Array; jw: Uint8Array }
interface Body { bones: V3[]; names: string[]; parts: Map<string, Part> }
const bodies = new Map<string, Body>();
function loadBody(id: string): Body {
  let b = bodies.get(id);
  if (b) return b;
  const f = readFileSync(`public/people-ultra/${id}.glb`), n = f.readUInt32LE(12), j = JSON.parse(f.subarray(20, 20 + n).toString()), bin = f.subarray(28 + n);
  const read = (i: number) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = ({ 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as Record<number, any>)[a.componentType];
    const c = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), s = (v.byteStride ?? c * T.BYTES_PER_ELEMENT) / T.BYTES_PER_ELEMENT;
    const src = new T(bin.buffer.slice(at, at + ((a.count - 1) * s + c) * T.BYTES_PER_ELEMENT)), out = new T(a.count * c);
    for (let k = 0; k < a.count; k++) for (let e = 0; e < c; e++) out[k * c + e] = src[k * s + e];
    return { out, norm: a.normalized ? ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[a.componentType] : 1 };
  };
  const parts = new Map<string, Part>();
  for (const node of j.nodes) {
    if (node.mesh === undefined) continue;
    const p = j.meshes[node.mesh].primitives[0], raw = read(p.attributes.POSITION), s = (node.scale?.[0] ?? 1) / raw.norm, o = node.translation ?? [0, 0, 0];
    const pos = new Float32Array(raw.out.length);
    for (let i = 0; i < pos.length; i++) pos[i] = raw.out[i] * s + o[i % 3];
    parts.set(node.name, { pos, idx: read(p.indices).out, ji: read(p.attributes.JOINTS_0).out, jw: read(p.attributes.WEIGHTS_0).out });
  }
  b = { bones: j.asset.extras.bones, names: j.asset.extras.boneNames, parts };
  bodies.set(id, b);
  return b;
}

/** natočení kostí ve stupních kolem os klidové pózy (x doleva z pohledu postavy, y nahoru, z vpřed) */
export type Pose = Record<string, V3>;
export class Figure {
  readonly at: Record<string, V3> = {};
  private mats: THREE.Matrix4[] = [];
  constructor(readonly body: string, pose: Pose, readonly root: V3 = [0, 0, 0], lean: V3 = [0, 0, 0]) {
    const b = loadBody(body), R = new Map<string, THREE.Quaternion>(), P = new Map<string, THREE.Vector3>();
    const q = (e: V3) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...e.map((v) => v * Math.PI / 180) as V3, 'YXZ'));
    const solve = (name: string): void => {
      if (R.has(name)) return;
      const i = b.names.indexOf(name), par = PARENT[name];
      let local = q(pose[name] ?? [0, 0, 0]);
      if (HALF[name]) local = new THREE.Quaternion().slerp(q(pose[HALF[name]] ?? [0, 0, 0]), 0.5);
      if (!par) { R.set(name, q(lean).multiply(local)); P.set(name, V(b.bones[i]).add(V(root))); return; }
      solve(par);
      const off = V(b.bones[i]).sub(V(b.bones[b.names.indexOf(par)]));
      P.set(name, P.get(par)!.clone().add(off.applyQuaternion(R.get(par)!)));
      R.set(name, R.get(par)!.clone().multiply(local));
    };
    b.names.forEach(solve);
    this.mats = b.names.map((n, i) => new THREE.Matrix4().compose(P.get(n)!, R.get(n)!, new THREE.Vector3(1, 1, 1)).multiply(new THREE.Matrix4().makeTranslation(-b.bones[i][0], -b.bones[i][1], -b.bones[i][2])));
    for (const n of b.names) this.at[n] = P.get(n)!.toArray() as V3;
  }
  /** bod daný v klidové póze a nesený kostí */
  on(bone: string, p: V3): V3 { return V(p).applyMatrix4(this.mats[loadBody(this.body).names.indexOf(bone)]).toArray() as V3; }
  /** bod v místě kosti posunutý v jejím natočení */
  near(bone: string, o: V3): V3 { const b = loadBody(this.body); return this.on(bone, add(b.bones[b.names.indexOf(bone)], o)); }
  /** těleso zadané v klidové póze kolem kosti (počátek v kosti), nesené jejím natočením */
  local(bone: string, g: Sdf): Sdf {
    const b = loadBody(this.body), i = b.names.indexOf(bone), m = this.mats[i].clone().invert().elements, [bx, by, bz] = b.bones[i];
    return (x, y, z) => g(m[0] * x + m[4] * y + m[8] * z + m[12] - bx, m[1] * x + m[5] * y + m[9] * z + m[13] - by, m[2] * x + m[6] * y + m[10] * z + m[14] - bz);
  }
  mesh(part: string): { pos: Float32Array; idx: ArrayLike<number> } {
    const p = loadBody(this.body).parts.get(part);
    if (!p) throw new Error(`${this.body}: ${part}`);
    const pos = new Float32Array(p.pos.length), v = new THREE.Vector3(), w = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < pos.length / 3; i++) {
      v.fromArray(p.pos, i * 3); s.set(0, 0, 0);
      let sum = 0;
      for (let k = 0; k < 4; k++) { const c = p.jw[i * 4 + k]; if (!c) continue; sum += c; s.addScaledVector(w.copy(v).applyMatrix4(this.mats[p.ji[i * 4 + k]]), c); }
      s.divideScalar(sum || 1).toArray(pos, i * 3);
    }
    return { pos, idx: p.idx };
  }
}

// ---- pole vzdáleností ------------------------------------------------------------------------------------------------
export type Sdf = (x: number, y: number, z: number) => number;
/** koule tažená z a do b s měnícím se poloměrem */
export function cap(a: V3, b: V3, ra: number, rb = ra): Sdf {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l = bx * bx + by * by + bz * bz || 1e-9;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2], t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / l));
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
  };
}
/** trojúhelník s tloušťkou (poloměry ve vrcholech): látka napnutá mezi klouby */
export function sheet(a: V3, b: V3, c: V3, ra: number, rb = ra, rc = ra): Sdf {
  const T = new THREE.Triangle(V(a), V(b), V(c)), p = new THREE.Vector3(), q = new THREE.Vector3(), w = new THREE.Vector3();
  return (x, y, z) => { T.closestPointToPoint(p.set(x, y, z), q); T.getBarycoord(q, w); return p.distanceTo(q) - (ra * w.x + rb * w.y + rc * w.z); };
}
export const ball = (c: V3, r: number, sx = 1, sy = 1, sz = 1): Sdf => { const m = Math.min(sx, sy, sz); return (x, y, z) => { const k = Math.hypot((x - c[0]) / sx, (y - c[1]) / sy, (z - c[2]) / sz); return (k - r) * m; }; };
export const smin = (a: number, b: number, k: number): number => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const union = (k: number, ...f: Sdf[]): Sdf => (x, y, z) => { let d = f[0](x, y, z); for (let i = 1; i < f.length; i++) { const e = f[i](x, y, z); d = k ? smin(d, e, k) : Math.min(d, e); } return d; };
export function hash(x: number, y: number, z: number): number { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
export function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), s = (t: number) => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j), w = s(z - k), L = (a: number, b: number, t: number) => a + (b - a) * t;
  return L(L(L(hash(i, j, k), hash(i + 1, j, k), u), L(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v), L(L(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), L(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
}
/** záhyb látky: oblý hřbet, ostrý žlábek; 0 na dně, 1 na hřbetu */
export const pleat = (t: number): number => Math.pow(Math.abs(Math.sin(t * Math.PI)), 0.8);
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export { ss };

/** svislé záhyby kolem osy z a do b (shora dolů): `n` hřbetů po obvodu, hloubka od `a0` nahoře po `a1` dole */
export function hang(f: Sdf, a: V3, b: V3, n: number, a0: number, a1: number, seed = 0, twist = 0.6): Sdf {
  return (x, y, z) => {
    const d = f(x, y, z);
    if (d > 0.16) return d;
    const t = Math.min(1.2, Math.max(0, (a[1] - y) / (a[1] - b[1] || 1))), cx = a[0] + (b[0] - a[0]) * t, cz = a[2] + (b[2] - a[2]) * t;
    const th = Math.atan2(x - cx, z - cz) / (Math.PI * 2);
    const warp = (noise(Math.cos(th * 6.283) * 1.4 + seed, Math.sin(th * 6.283) * 1.4 + seed, t * 1.3) - 0.5) * 2.6 + twist * t * (noise(th * 3 + 9, seed, 2) - 0.5);
    const big = pleat(th * n + warp), small = pleat(th * n * 2.7 + warp * 2.1 + y * 0.9 + seed);
    const amp = (a0 + (a1 - a0) * t) * (0.55 + 0.9 * noise(Math.cos(th * 6.283) * 2 + seed + 5, Math.sin(th * 6.283) * 2, t * 2));
    return d + amp * (0.62 - big) + amp * 0.3 * (0.6 - small);
  };
}
/** příčné záhyby rukávu nebo látky stažené přes tělo: hřbety kolmo k ose a–b s náklonem */
export function gather(f: Sdf, a: V3, b: V3, perM: number, amp: number, seed = 0, tilt = 0.5): Sdf {
  const d = V(b).sub(V(a)).normalize(), u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
  return (x, y, z) => {
    const e = f(x, y, z);
    if (e > 0.08) return e;
    const px = x - a[0], py = y - a[1], pz = z - a[2], s = px * d.x + py * d.y + pz * d.z, o = px * u.x + py * u.y + pz * u.z;
    return e + amp * (0.6 - pleat(s * perM + o * perM * tilt + (noise(x * 7 + seed, y * 7, z * 7) - 0.5) * 1.8)) * (0.5 + noise(x * 5, y * 5 + seed, z * 5));
  };
}
/** podélné záhyby látky tažené z a do b (šerpa, rukáv, cíp): hřbety podél osy, místy se slévají */
export function drape(f: Sdf, a: V3, b: V3, n: number, amp: number, seed = 0): Sdf {
  const d = V(b).sub(V(a)), l = d.length(); d.divideScalar(l);
  const u = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), v = new THREE.Vector3().crossVectors(d, u);
  return (x, y, z) => {
    const e = f(x, y, z);
    if (e > 0.1) return e;
    const px = x - a[0], py = y - a[1], pz = z - a[2], t = (px * d.x + py * d.y + pz * d.z) / l, th = Math.atan2(px * u.x + py * u.y + pz * u.z, px * v.x + py * v.y + pz * v.z) / 6.2832;
    const warp = (noise(Math.cos(th * 6.283) * 1.3 + seed, Math.sin(th * 6.283) * 1.3, t * 2.4) - 0.5) * 2.8;
    return e + amp * (0.6 - pleat(th * n + warp + t * 0.7)) * (0.35 + 1.1 * noise(x * 6 + seed, y * 6, z * 6));
  };
}
/** pramínky vlasů a vousů */
export const strands = (f: Sdf, amp: number, freq: number, seed = 0): Sdf => (x, y, z) => {
  const d = f(x, y, z);
  return d > 0.06 ? d : d + amp * (0.5 - pleat((Math.atan2(x, z) * 0.12 + x * 0.7 + z * 0.5 + (noise(x * 9 + seed, y * 6, z * 9) - 0.5) * 0.09) * freq));
};
export const cut = (f: Sdf, g: Sdf): Sdf => (x, y, z) => Math.max(f(x, y, z), g(x, y, z));

/**
 * Plášť přehozený přes ramena: skořepina kolem osy od krku k lemu, otevřená vpředu. `open` = polovina otevření (rad)
 * nahoře a dole, rx a rz poloosy nahoře a dole.
 */
export function cloak(top: V3, hem: V3, rx: [number, number], rz: [number, number], open: [number, number], folds: number, depth: number, seed = 0, face = 0, t = 0.02): Sdf {
  return (x, y, z) => {
    const k = (top[1] - y) / (top[1] - hem[1]), kk = Math.min(1, Math.max(0, k)), e = Math.pow(kk, 0.8);
    const cx = top[0] + (hem[0] - top[0]) * kk, cz = top[2] + (hem[2] - top[2]) * kk;
    // ramena: nahoře se plášť zavírá ke krku
    const cap = 0.42 + 0.58 * ss(0, 0.13, k), ax = (rx[0] + (rx[1] - rx[0]) * e) * cap, az = (rz[0] + (rz[1] - rz[0]) * e) * cap;
    const px = x - cx, pz = z - cz, th = Math.atan2(px / ax, pz / az), rho = Math.hypot(px / ax, pz / az), u = th / 6.2832;
    const warp = (noise(Math.cos(th) * 1.3 + seed, Math.sin(th) * 1.3, kk * 1.2) - 0.5) * 2.4;
    const amp = depth * (0.12 + 0.88 * kk);
    const wave = amp * (pleat(u * folds + warp) - 0.6) + amp * 0.3 * (pleat(u * folds * 2.6 + warp * 2 + 1.7) - 0.6);
    let d = Math.abs((rho - 1) * Math.min(ax, az) - wave) - t;
    const o = open[0] + (open[1] - open[0]) * kk;
    let a = th - face; a = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    if (o > 0) d = Math.max(d, (o - a) * Math.min(ax, az) * rho);
    return Math.max(d, y - top[1], hem[1] - y + 0.02 * pleat(u * folds * 0.5));
  };
}

/** ptačí křídlo: kost z ramene ke špičce a tři řady per */
export function wing(root: V3, elbow: V3, tip: V3, down: V3, len: number): Sdf {
  const list: Sdf[] = [cap(root, elbow, 0.045, 0.035), cap(elbow, tip, 0.035, 0.018)], n = 17;
  const D = V(down).normalize();
  for (const [row, k, w] of [[0, 1, 0.034], [1, 0.62, 0.04], [2, 0.34, 0.044]]) for (let i = 0; i < n; i++) {
    const t = (i + 0.4) / n, p = t < 0.45 ? mix(root, elbow, t / 0.45) : mix(elbow, tip, (t - 0.45) / 0.55);
    const out = V(tip).sub(V(elbow)).normalize(), dir = D.clone().multiplyScalar(1 - 0.75 * t * t).addScaledVector(out, 0.15 + 0.95 * t * t).normalize();
    const l = len * k * (0.45 + 0.75 * Math.sin(Math.PI * (0.25 + 0.6 * t)));
    const q = add(p, dir.clone().multiplyScalar(l).toArray() as V3), side = new THREE.Vector3().crossVectors(D, V(tip).sub(V(root))).normalize();
    const off = side.multiplyScalar(0.012 * (row as number) + 0.004 * (i % 2)).toArray() as V3;
    list.push(sheet(add(p, off), add(q, off), add(mix(p, q, 0.6), add(off, out.multiplyScalar(w as number).toArray() as V3)), 0.007, 0.004, 0.005));
  }
  // blána pod pery: křídlo je plné i z dálky
  const out = V(tip).sub(V(elbow)).normalize().multiplyScalar(len * 0.35).toArray() as V3, low = (p: V3, k: number): V3 => add(p, D.clone().multiplyScalar(len * k).toArray() as V3);
  list.push(sheet(root, elbow, low(root, 0.62), 0.014, 0.014, 0.006), sheet(elbow, low(elbow, 0.86), low(root, 0.62), 0.014, 0.006, 0.006), sheet(elbow, tip, low(elbow, 0.86), 0.014, 0.01, 0.006), sheet(tip, add(low(tip, 0.3), out), low(elbow, 0.86), 0.01, 0.005, 0.006));
  return union(0.006, ...list);
}

export interface Block { fig?: Figure; parts?: string[]; hair?: string[]; sdf?: Sdf[]; carve?: Sdf[]; blend?: number; /** význačné body sochy (ruce s atributy) */ marks?: Record<string, V3> }
export interface Solid { pos: Float32Array; nor: Float32Array; ao: Float32Array; idx: Uint32Array }

/** vytesá sochu: obal `min`–`max` (m), krok mřížky h, cílový počet trojúhelníků */
export async function carve(block: Block, min: V3, max: V3, h: number, target: number): Promise<Solid> {
  await MeshoptSimplifier.ready;
  const nx = Math.ceil((max[0] - min[0]) / h) + 1, ny = Math.ceil((max[1] - min[1]) / h) + 1, nz = Math.ceil((max[2] - min[2]) / h) + 1, N = nx * ny * nz;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const F = new Float32Array(N).fill(9);
  const splat = (pos: Float32Array, idx: ArrayLike<number>, band: number, signed: boolean, out: Float32Array, thick = 0) => {
    const T = new THREE.Triangle(), p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3(), D = signed ? new Float32Array(N).fill(9) : out;
    for (let t = 0; t < idx.length; t += 3) {
      T.a.fromArray(pos, idx[t] * 3); T.b.fromArray(pos, idx[t + 1] * 3); T.c.fromArray(pos, idx[t + 2] * 3);
      if (T.getArea() < 1e-10) continue;
      T.getNormal(n);
      const lo = [0, 1, 2].map((e) => Math.max(0, Math.floor((Math.min(T.a.getComponent(e), T.b.getComponent(e), T.c.getComponent(e)) - band - min[e]) / h)));
      const hi = [0, 1, 2].map((e) => Math.min([nx, ny, nz][e] - 1, Math.ceil((Math.max(T.a.getComponent(e), T.b.getComponent(e), T.c.getComponent(e)) + band - min[e]) / h)));
      for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
        p.set(min[0] + i * h, min[1] + j * h, min[2] + k * h);
        T.closestPointToPoint(p, q);
        const d = p.distanceTo(q), c = at(i, j, k);
        if (signed) { if (d < Math.abs(D[c]) - 1e-7) { D[c] = p.sub(q).dot(n) < 0 ? -d : d; if (!D[c]) D[c] = 1e-7; } } else D[c] = Math.min(D[c], d - thick);
      }
    }
    if (!signed) return;
    // zvenku dosažitelné buňky jsou venku, všechno ostatní je hmota (i vnitřní plochy překrytých údů)
    const seen = new Uint8Array(N), stack: number[] = [];
    const push = (i: number, j: number, k: number) => { if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return; const c = at(i, j, k); if (!seen[c] && D[c] > h * 0.95) { seen[c] = 1; stack.push(c); } };
    push(0, 0, 0); push(nx - 1, ny - 1, nz - 1); push(nx - 1, 0, 0); push(0, ny - 1, nz - 1);
    while (stack.length) { const c = stack.pop()!, i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / nx / ny); push(i + 1, j, k); push(i - 1, j, k); push(i, j + 1, k); push(i, j - 1, k); push(i, j, k + 1); push(i, j, k - 1); }
    // úzkou škvírou (víčka, ústa) se dovnitř neteče; tenká vrstva venku u povrchu se připojí až teď
    for (let round = 0; round < 2; round++) {
      const more: number[] = [];
      for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const c = at(i, j, k); if (!seen[c] && D[c] > 0 && D[c] < 9 && (seen[c - 1] || seen[c + 1] || seen[c - nx] || seen[c + nx] || seen[c - nx * ny] || seen[c + nx * ny])) more.push(c); }
      for (const c of more) seen[c] = 1;
    }
    for (let c = 0; c < N; c++) { const d = Math.abs(D[c]); D[c] = seen[c] ? d : -d; }
    // dál od povrchu stačí hrubá vzdálenost
    const relax = (c: number, e: number, w: number) => { if (D[c] > 0) { const v = Math.max(0, D[e]) + w; if (v < D[c]) D[c] = v; } else { const v = Math.min(0, D[e]) - w; if (v > D[c]) D[c] = v; } };
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = at(i, j, k); if (Math.abs(D[c]) < band) continue; if (i) relax(c, c - 1, h); if (j) relax(c, c - nx, h); if (k) relax(c, c - nx * ny, h); }
      for (let k = nz - 1; k >= 0; k--) for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const c = at(i, j, k); if (Math.abs(D[c]) < band) continue; if (i < nx - 1) relax(c, c + 1, h); if (j < ny - 1) relax(c, c + nx, h); if (k < nz - 1) relax(c, c + nx * ny, h); }
    }
    for (let c = 0; c < N; c++) out[c] = Math.min(out[c], D[c]);
  };
  if (block.fig) {
    for (const p of block.parts ?? ['skin', 'eyes']) { const m = block.fig.mesh(p); splat(m.pos, m.idx, h * 2.5, true, F); }
    for (const p of block.hair ?? []) { const m = block.fig.mesh(p); splat(m.pos, m.idx, h * 2.5 + 0.008, false, F, 0.007); }
  }
  const blend = block.blend ?? 0.012;
  const eva = (x: number, y: number, z: number, d: number) => {
    for (const f of block.sdf ?? []) d = smin(d, f(x, y, z), blend);
    for (const f of block.carve ?? []) d = Math.max(d, -f(x, y, z));
    return d;
  };
  // po krychlích 4³: daleko od povrchu stačí hodnota ve středu
  const Q = 4;
  if (block.sdf?.length || block.carve?.length) for (let k0 = 0; k0 < nz; k0 += Q) for (let j0 = 0; j0 < ny; j0 += Q) for (let i0 = 0; i0 < nx; i0 += Q) {
    const mid = eva(min[0] + (i0 + 1.5) * h, min[1] + (j0 + 1.5) * h, min[2] + (k0 + 1.5) * h, 9), far = Math.abs(mid) > 0.07 + h * Q;
    for (let k = k0; k < Math.min(nz, k0 + Q); k++) for (let j = j0; j < Math.min(ny, j0 + Q); j++) for (let i = i0; i < Math.min(nx, i0 + Q); i++) {
      const c = at(i, j, k);
      F[c] = far && !block.carve?.length ? Math.min(F[c], mid) : eva(min[0] + i * h, min[1] + j * h, min[2] + k * h, F[c]);
    }
  }
  // okraj mřížky je vždy venku, ať je těleso uzavřené
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!i || !j || !k || i === nx - 1 || j === ny - 1 || k === nz - 1) { const c = at(i, j, k); F[c] = Math.max(F[c], h * 0.5); }
  // povrchové sítě (naive surface nets)
  const cell = new Int32Array(N).fill(-1), P: number[] = [], I: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, n = 0;
    const g = [0, 1, 2, 3, 4, 5, 6, 7].map((e) => F[at(i + (e & 1), j + ((e >> 1) & 1), k + (e >> 2))]);
    for (const [a, b] of EDGES) if ((g[a] < 0) !== (g[b] < 0)) { const t = g[a] / (g[a] - g[b]); sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++; }
    if (!n) continue;
    cell[at(i, j, k)] = P.length / 3;
    P.push(min[0] + (i + sx / n) * h, min[1] + (j + sy / n) * h, min[2] + (k + sz / n) * h);
  }
  const face = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const c = at(i, j, k), s = F[c] < 0, X = 1, Y = nx, Z = nx * ny;
    if (s !== F[c + X] < 0) face(cell[c], cell[c - Y], cell[c - Y - Z], cell[c - Z], s);
    if (s !== F[c + Y] < 0) face(cell[c], cell[c - Z], cell[c - Z - X], cell[c - X], s);
    if (s !== F[c + Z] < 0) face(cell[c], cell[c - X], cell[c - X - Y], cell[c - Y], s);
  }
  let pos = new Float32Array(P), idx = new Uint32Array(I);
  // odštípnuté drobky pryč: jen kusy nad 3 % sítě
  idx = dropCrumbs(idx, pos.length / 3, idx.length / 3 * 0.03);
  if (idx.length / 3 > target) idx = MeshoptSimplifier.simplify(idx, pos, 3, target * 3, 0.02, [])[0] as Uint32Array;
  const map = new Int32Array(pos.length / 3).fill(-1), q: number[] = [];
  const out = new Uint32Array(idx.length);
  idx.forEach((v, i) => { if (map[v] < 0) { map[v] = q.length / 3; q.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } out[i] = map[v]; });
  pos = new Float32Array(q);
  const sample = (x: number, y: number, z: number) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - min[0]) / h)), fy = Math.min(ny - 1.001, Math.max(0, (y - min[1]) / h)), fz = Math.min(nz - 1.001, Math.max(0, (z - min[2]) / h));
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), u = fx - i, v = fy - j, w = fz - k, c = at(i, j, k), Y = nx, Z = nx * ny;
    const L = (a: number, b: number, t: number) => a + (b - a) * t;
    return L(L(L(F[c], F[c + 1], u), L(F[c + Y], F[c + Y + 1], u), v), L(L(F[c + Z], F[c + Z + 1], u), L(F[c + Z + Y], F[c + Z + Y + 1], u), v), w);
  };
  const nor = new Float32Array(pos.length), ao = new Float32Array(pos.length / 3), e = h * 1.1;
  for (let i = 0; i < ao.length; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let a = sample(x + e, y, z) - sample(x - e, y, z), b = sample(x, y + e, z) - sample(x, y - e, z), c = sample(x, y, z + e) - sample(x, y, z - e);
    const l = Math.hypot(a, b, c) || 1; a /= l; b /= l; c /= l;
    nor.set([a, b, c], i * 3);
    let occ = 0, sum = 0;
    for (const s of [0.02, 0.05, 0.1, 0.18]) { const w = 1 / (1 + s * 6); occ += w * Math.min(1, Math.max(0, (s - sample(x + a * s, y + b * s, z + c * s)) / s)); sum += w; }
    ao[i] = Math.max(0.12, 1 - 1.25 * occ / sum);
  }
  return { pos, nor, ao, idx: out };
}
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

function dropCrumbs(idx: Uint32Array, n: number, least: number): Uint32Array {
  const r = new Int32Array(n).map((_, i) => i), find = (a: number) => { while (r[a] !== a) a = r[a] = r[r[a]]; return a; };
  for (let i = 0; i < idx.length; i += 3) { const a = find(idx[i]); r[find(idx[i + 1])] = a; r[find(idx[i + 2])] = a; }
  const count = new Map<number, number>();
  for (let i = 0; i < idx.length; i += 3) { const a = find(idx[i]); count.set(a, (count.get(a) ?? 0) + 1); }
  return idx.filter((_, i) => count.get(find(idx[i - (i % 3)]))! >= least);
}
