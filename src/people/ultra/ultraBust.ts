// Hrudník trička a košile: předloha má u ženských těl v nejvyšším místě jediný vrchol a z profilu tam byl ostrý hrot.
import * as THREE from 'three';
import { BONE } from '../../player/avatarPose';

/** kolikrát (košile má síť řidší) a jak silně se hloubka vrcholu přiblíží průměru sousedů */
const TIMES = { tee: 12, shirt: 3 } as const, PULL = 0.6;
/** menší posun (m) se u košile vynechá: ploché hrudníky zůstanou, jak byly, a popruhy tašek na nich dál leží */
const LEAST = { tee: 0, shirt: 0.0015 } as const;
const smooth = THREE.MathUtils.smoothstep;

/**
 * Zaoblí hrudník: v předku trupu pod rameny vyhladí jen hloubku (z), takže se šířka, výšky ani lemy nezmění.
 * Normály se natočí o tolik, o kolik se natočila plocha.
 */
export function* roundBust(name: keyof typeof TIMES, g: THREE.BufferGeometry, index: ArrayLike<number>, bones: number[][], arm: ReadonlySet<number>): Generator<void> {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
  const shoulder = bones[BONE.L_UPPER_ARM][1], k = shoulder / 1.459, own = new Map<string, number>(), at = new Int32Array(p.count), first: number[] = [];
  // vrcholy rozdělené švem textury se počítají jako jeden
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    let j = own.get(key);
    if (j === undefined) { own.set(key, j = first.length); first.push(i); }
    at[i] = j;
  }
  yield;
  const near = first.map(() => new Set<number>()), depth = Float32Array.from(first, (i) => p.getZ(i)), weight = Float32Array.from(first, (i) => {
    const down = (shoulder - p.getY(i)) / k;
    let held = 0;
    for (let c = 0; c < 4; c++) if (arm.has(si.getComponent(i, c))) held += sw.getComponent(i, c);
    return smooth(down, 0.03, 0.09) * (1 - smooth(down, 0.25, 0.33)) * (1 - smooth(Math.abs(p.getX(i)) / k, 0.13, 0.17)) * smooth(p.getZ(i) / k, 0.015, 0.05) * (1 - smooth(held, 0.1, 0.4));
  });
  for (let t = 0; t < index.length; t += 3) for (let c = 0; c < 3; c++) { const a = at[index[t + c]], b = at[index[t + (c + 1) % 3]]; if (a !== b) { near[a].add(b); near[b].add(a); } }
  yield;
  const before = facing(p, index, at, first.length);
  for (let r = 0; r < TIMES[name]; r++) {
    const from = depth.slice();
    for (let j = 0; j < depth.length; j++) {
      if (!weight[j] || !near[j].size) continue;
      let sum = 0;
      for (const o of near[j]) sum += from[o];
      depth[j] += (sum / near[j].size - from[j]) * PULL * weight[j];
    }
  }
  yield;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), d = depth[at[i]] - z; p.setZ(i, z + Math.sign(d) * Math.max(0, Math.abs(d) - LEAST[name] * k)); }
  const after = facing(p, index, at, first.length), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const j = at[i] * 3;
    v.set(n.getX(i) + after[j] - before[j], n.getY(i) + after[j + 1] - before[j + 1], n.getZ(i) + after[j + 2] - before[j + 2]).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
}

/** normály svařených vrcholů */
function facing(p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, index: ArrayLike<number>, at: Int32Array, count: number): Float32Array {
  const out = new Float32Array(count * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < index.length; t += 3) {
    a.fromBufferAttribute(p, index[t]); b.fromBufferAttribute(p, index[t + 1]).sub(a); c.fromBufferAttribute(p, index[t + 2]).sub(a); b.cross(c);
    for (let e = 0; e < 3; e++) { const j = at[index[t + e]] * 3; out[j] += b.x; out[j + 1] += b.y; out[j + 2] += b.z; }
  }
  for (let j = 0; j < out.length; j += 3) { const l = Math.hypot(out[j], out[j + 1], out[j + 2]) || 1; out[j] /= l; out[j + 1] /= l; out[j + 2] /= l; }
  return out;
}
