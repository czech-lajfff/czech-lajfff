// Hlava pod účesem (čistá logika bez materiálů): obrys ucha při pohledu z boku a vzdálenost vlasů od lebky. Vlasy podle
// nich nezakryjí boltec a pod kloboukem nebo u koutů přilehnou ke kůži, místo aby zůstaly viset ve vzduchu.
import * as THREE from 'three';
import { Nearest } from './ultraNearest';

export interface Points { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }
/** konvexní obrys ucha v rovině (z, y) v metrech, proti směru hodinových ručiček */
export type EarOutline = readonly (readonly [z: number, y: number])[];

/** poloviční šířka lebky těsně nad uchem (m) */
export function skullSide(skin: Points, eye: readonly number[]): number {
  let w = 0;
  for (let i = 0; i < skin.count; i++) {
    const y = (skin.getY(i) - eye[1]) / eye[0], z = (skin.getZ(i) - eye[2]) / eye[0];
    if (y > 0.9 && y < 1.6 && z > -4.4 && z < -1.2) w = Math.max(w, skin.getX(i));
  }
  return w;
}
const mouths = new WeakMap<Points, readonly [number, number, number]>();
/** střed rtů na povrchu tváře v klidové poloze (m); ústa jsou 2,12 poloviční rozteče očí pod očima jako ve shaderu tváře */
export function lipsOf(skin: Points, eye: readonly number[]): readonly [number, number, number] {
  let at = mouths.get(skin);
  if (at) return at;
  const u = eye[0], y = eye[1] - 2.12 * u;
  let z = eye[2];
  for (let i = 0; i < skin.count; i++) if (Math.abs(skin.getX(i)) < 0.35 * u && Math.abs(skin.getY(i) - y) < 0.3 * u) z = Math.max(z, skin.getZ(i));
  mouths.set(skin, at = [0, y, z]);
  return at;
}
/** obrys levého ucha: body, které z boku hlavy vyčnívají dál než lebka nad uchem; `null` = síť ucho nemá */
const outlines = new WeakMap<Points, EarOutline | null>();
export function earOutline(skin: Points, eye: readonly number[]): EarOutline | null {
  let ear = outlines.get(skin);
  if (ear === undefined) outlines.set(skin, ear = findEar(skin, eye));
  return ear;
}
function findEar(skin: Points, eye: readonly number[]): EarOutline | null {
  const u = eye[0], near: [number, number, number][] = [], skull = skullSide(skin, eye);
  for (let i = 0; i < skin.count; i++) {
    const x = skin.getX(i), y = (skin.getY(i) - eye[1]) / u, z = (skin.getZ(i) - eye[2]) / u;
    if (x <= 0 || y < -2.4 || y > 1.6 || z < -4.4 || z > -1.2) continue;
    if (y < 0.5) near.push([z, y, x]);
  }
  // boltec odstává; lebka hned nad ním a za ním je sama skoro stejně široká a do obrysu nepatří
  const out = Math.max(skull, ...near.map((v) => v[2])), p = near.filter((v) => v[2] > skull + 0.12 * (out - skull)).map((v) => [eye[2] + v[0] * u, eye[1] + v[1] * u] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 8) return null;
  const turn = (a: readonly number[], b: readonly number[], c: readonly number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const chain = (list: [number, number][]) => { const h: [number, number][] = []; for (const v of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], v) <= 0) h.pop(); h.push(v); } h.pop(); return h; };
  return [...chain(p), ...chain(p.slice().reverse())];
}
/** jak hluboko uvnitř obrysu místo leží (m, venku záporné) */
export function insideEar(ear: EarOutline, z: number, y: number): number {
  let d = Infinity;
  for (let i = 0; i < ear.length; i++) {
    const a = ear[i], b = ear[(i + 1) % ear.length], ez = b[0] - a[0], ey = b[1] - a[1];
    d = Math.min(d, (ez * (y - a[1]) - ey * (z - a[0])) / Math.hypot(ez, ey));
  }
  return d;
}

export const EAR_SIDES = 16;
/** ucho pro shader vlasů: tečny obrysu v šestnácti směrech jako poloroviny (normála dovnitř v rovině z, y a posun) */
export function earPlanes(ear: EarOutline | null): THREE.Vector3[] {
  return Array.from({ length: EAR_SIDES }, (_, i) => {
    const a = (i / EAR_SIDES) * Math.PI * 2, z = Math.cos(a), y = Math.sin(a);
    return ear ? new THREE.Vector3(-z, -y, Math.max(...ear.map((v) => v[0] * z + v[1] * y))) : new THREE.Vector3(0, 0, -1);
  });
}
/** patří bod kůže boltci? Lebka schovaná za ním ne, tam vlasy rostou */
export function onEar(ear: EarOutline, x: number, y: number, z: number, skull: number): boolean {
  const d = insideEar(ear, z, y);
  return d > 0.004 || d > -0.002 && Math.abs(x) > skull;
}

/** posun každého vrcholu účesu kolmo na nejbližší místo lebky (m, xyz); mimo dosah hlavy nula */
export function* scalpOffset(hair: Points, skin: Points, normal: Points, eye: readonly number[], ear: EarOutline | null): Generator<void, Float32Array> {
  const out = new Float32Array(hair.count * 3), head: number[] = [], n = new THREE.Vector3();
  for (let i = 0; i < skin.count; i++) if (skin.getY(i) > eye[1] - 0.12 && Math.abs(skin.getX(i)) < 0.13 && !(ear && insideEar(ear, skin.getZ(i), skin.getY(i)) > -0.003)) head.push(i);
  yield;
  const grid = new Nearest(skin, head);
  for (let i = 0; i < hair.count; i++) {
    if (i % 256 === 0) yield;
    const x = hair.getX(i), y = hair.getY(i), z = hair.getZ(i);
    if (!grid.find(x, y, z, 3, 0.05)) continue;
    let sum = 0;
    for (let k = 0; k < grid.count; k++) {
      const s = grid.index[k], w = 1 / (grid.square[k] + 1e-6);
      n.set(normal.getX(s), normal.getY(s), normal.getZ(s)).normalize();
      const up = (x - skin.getX(s)) * n.x + (y - skin.getY(s)) * n.y + (z - skin.getZ(s)) * n.z;
      out[i * 3] -= n.x * up * w; out[i * 3 + 1] -= n.y * up * w; out[i * 3 + 2] -= n.z * up * w;
      sum += w;
    }
    for (let c = 0; c < 3; c++) out[i * 3 + c] /= sum;
  }
  return out;
}
