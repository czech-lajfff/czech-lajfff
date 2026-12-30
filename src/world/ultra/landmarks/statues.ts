// Sochy podrobných památek (tools/ultra-landmarks/statues.ts): stažení, rozbalení a vložení do stavebnice.
import * as THREE from 'three';
import { fetchIdleBytes } from '../../../data/idleFetch';
import type { Mason, P2, Stone } from './mason';

const STATUES_IDLE_MS = 15_000;

export interface Statue { geometry: THREE.BufferGeometry; min: THREE.Vector3; max: THREE.Vector3; marks: Record<string, [number, number, number]> }
export type Statues = Map<string, Statue>;

interface Head { marks?: Statue['marks']; n: number; t: number; lo: number[]; hi: number[]; pos: number; nor: number; idx: number; /** hrubá podoba do dálky nad týmiž vrcholy */ far?: number; ft?: number }

export function parseStatues(data: ArrayBuffer): Statues {
  const size = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))) as Record<string, Head>;
  const at = 4 + size, out: Statues = new Map();
  for (const [id, h] of Object.entries(head)) {
    const q = new Uint16Array(data, at + h.pos, h.n * 3), na = new Int8Array(data, at + h.nor, h.n * 4), p = new Float32Array(h.n * 3);
    for (let i = 0; i < p.length; i++) p[i] = h.lo[i % 3] + q[i] / 65535 * (h.hi[i % 3] - h.lo[i % 3]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    // xyz normála, w světlost koutu
    g.setAttribute('normal', new THREE.BufferAttribute(na, 4, true));
    g.setIndex(new THREE.BufferAttribute(h.n < 65536 ? new Uint16Array(data, at + h.idx, h.t * 3) : new Uint32Array(data, at + h.idx, h.t * 3), 1));
    const min = new THREE.Vector3(...h.lo), max = new THREE.Vector3(...h.hi), marks = h.marks ?? {};
    out.set(id, { geometry: g, min, max, marks });
    if (h.far === undefined || !h.ft) continue;
    const src = h.n < 65536 ? new Uint16Array(data, at + h.far, h.ft * 3) : new Uint32Array(data, at + h.far, h.ft * 3), seen = new Map<number, number>(), idx = new Uint32Array(src.length);
    src.forEach((v, i) => { let k = seen.get(v); if (k === undefined) seen.set(v, (k = seen.size)); idx[i] = k; });
    const fp = new Float32Array(seen.size * 3), fn = new Int8Array(seen.size * 4), f = new THREE.BufferGeometry();
    for (const [v, k] of seen) { fp.set(p.subarray(v * 3, v * 3 + 3), k * 3); fn.set(na.subarray(v * 4, v * 4 + 4), k * 4); }
    f.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    f.setAttribute('normal', new THREE.BufferAttribute(fn, 4, true));
    f.setIndex(new THREE.BufferAttribute(idx, 1));
    out.set(`${id}~`, { geometry: f, min, max, marks });
  }
  return out;
}

export async function loadStatues(set: string, root: string): Promise<Statues> {
  const res = await fetchIdleBytes(`${root}models/ultra/sochy-${set}.bin`, { idleMs: STATUES_IDLE_MS, label: `sochy-${set}.bin` });
  if (!res.ok || !res.bytes) throw new Error(`sochy-${set}: HTTP ${res.status}`);
  const inflated = await new Response(new Blob([res.bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  return parseStatues(inflated);
}

/** vloží sochu do památky; `m` ji postaví a natočí (čelem k +z) */
export function place(m: Mason, statues: Statues, id: string, at: THREE.Matrix4, s: Stone | ((p: THREE.Vector3) => Stone)): void {
  const st = statues.get(id);
  if (!st) throw new Error(`socha ${id}`);
  const g = st.geometry, na = g.getAttribute('normal');
  m.solid(g, at, s, (p): P2 => [p.x + p.z * 0.73, p.y], (i) => na.getW(i));
}
