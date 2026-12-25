import type { Matrix4 } from 'three';
import type { ContactShade } from '../vehicles/contactShade';

/** Skvrny pod psy a ptáky stojícími na zemi, do týchž tabulek jako pod lidmi (`people/feetShade.ts`): žádné volání ani geometrie. */
export interface AnimalSpot { x: number; y: number; z: number; radius: number }
export interface Batch { readonly visible: boolean; readonly count: number; getMatrixAt(i: number, m: Matrix4): void }

/** dál od kamery (m) skvrna pod psem není */
export const DOG_REACH = 20;
const BIRD_REACH = 14;
/** díl modelu sahající tak nízko (m) patří k noze */
const FOOT = 0.06;
/** o kolik (m) skvrna přesáhne tlapky */
const EDGE = 0.12;
/** největší poloměr (m): ocas sedícího psa leží na zemi a skvrnu jen prodlouží, nerozšíří */
const WIDEST = 0.36;

/**
 * Dvě skvrny pod předními a zadními tlapkami, slijí se v protáhlou. Rozměry se berou z dílů `from`…`mesh.count`,
 * které model psa právě vložil do dávky (jednotková koule × matice), takže platí pro každé plemeno i nový model.
 */
export function dogSpots(mesh: Batch, from: number, m: Matrix4, x: number, y: number, z: number, h: number, out: AnimalSpot[]): void {
  const s = Math.sin(h), c = Math.cos(h), e = m.elements;
  let back = Infinity, front = -Infinity, left = Infinity, right = -Infinity;
  for (let i = from; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    if (e[13] - Math.hypot(e[1], e[5], e[9]) > y + FOOT) continue;
    const dx = e[12] - x, dz = e[14] - z, along = dx * s + dz * c, side = dx * c - dz * s;
    const l = Math.hypot(e[0] * s + e[2] * c, e[4] * s + e[6] * c, e[8] * s + e[10] * c), w = Math.hypot(e[0] * c - e[2] * s, e[4] * c - e[6] * s, e[8] * c - e[10] * s);
    back = Math.min(back, along - l); front = Math.max(front, along + l); left = Math.min(left, side - w); right = Math.max(right, side + w);
  }
  if (front < back) return;
  const half = (right - left) / 2, mid = (left + right) / 2, inset = Math.min(half, (front - back) / 4);
  const radius = Math.min(WIDEST, Math.max(half + EDGE, (front - back) * 0.6));
  for (const a of [front - inset, back + inset]) out.push({ x: x + s * a + c * mid, y, z: z + c * a - s * mid, radius });
}

export function shadeDogs(shade: ContactShade, spots: readonly AnimalSpot[], cam: { x: number; y: number; z: number }): void {
  for (const p of spots) shade.addFeet(p.x, p.y, p.z, p.radius, 0.9 * near(p.x - cam.x, p.y - cam.y, p.z - cam.z, DOG_REACH));
}

/** `flight(i)` = 0, když pták stojí nebo chodí; `size` = poloměr modelu na zemi při měřítku 1 */
export function shadeBirds(shade: ContactShade, mesh: Batch, flight: (i: number) => number, size: number, m: Matrix4, cam: { x: number; y: number; z: number }): void {
  if (!mesh.visible) return;
  const e = m.elements;
  for (let i = 0; i < mesh.count; i++) {
    if (flight(i) > 0) continue;
    mesh.getMatrixAt(i, m);
    shade.addFeet(e[12], e[13], e[14], size * Math.hypot(e[4], e[5], e[6]) + 0.04, 0.85 * near(e[12] - cam.x, e[13] - cam.y, e[14] - cam.z, BIRD_REACH));
  }
}

const near = (x: number, y: number, z: number, reach: number) => Math.min(1, Math.max(0, (reach - Math.hypot(x, y, z)) / 5));
