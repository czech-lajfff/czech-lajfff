// Kde má vůz MHD svítilny: záře v beams.ts sedí na nich, ne na pevné výšce společné pro všechny vozy.
import * as THREE from 'three';
import type { BeamSource } from '../vehicles/beams';
import { MAT } from '../vehicles/ultra/parts';
import type { PackedMesh } from '../vehicles/ultra/shellPack';

/** střed svítilny v souřadnicích článku; `x` = vzdálenost od osy (m) */
export interface LampSpot { x: number; y: number; z: number }
export interface LampSpots { head: LampSpot | null; tail: LampSpot | null }

/** střed vybraných bodů vlevo od osy do `reach` od konce vozu */
export function lampSpot(pos: { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }, dir: 1 | -1, lit: (i: number) => boolean, reach = 2.2): LampSpot | null {
  let end = -Infinity;
  for (let i = 0; i < pos.count; i++) end = Math.max(end, pos.getZ(i) * dir);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i) * dir;
    // cedule linky a horní obrysová světla mají stejnou barvu, jsou ale výš
    if (z < end - reach || x < 0.01 || y > 2 || !lit(i)) continue;
    lo[0] = Math.min(lo[0], x); hi[0] = Math.max(hi[0], x);
    lo[1] = Math.min(lo[1], y); hi[1] = Math.max(hi[1], y);
    hi[2] = Math.max(hi[2], z);
  }
  return lo[0] < Infinity ? { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: dir * hi[2] } : null;
}

const HEAD_COLORS = ['#fff3c4', '#f2d28d', '#ffd27a', '#fff1c3'], TAIL_COLORS = ['#c4161c', '#9d342f', '#bd262b'];
const measured = new WeakMap<THREE.BufferGeometry, LampSpots>();

/** svítilny běžného modelu podle barev vrcholů */
export function bodyLamps(g: THREE.BufferGeometry): LampSpots {
  let out = measured.get(g);
  if (out) return out;
  const pos = g.attributes.position, col = g.attributes.color;
  const like = (list: readonly string[]) => {
    const want = list.map((c) => new THREE.Color(c));
    return (i: number) => want.some((c) => Math.abs(col.getX(i) - c.r) + Math.abs(col.getY(i) - c.g) + Math.abs(col.getZ(i) - c.b) < 0.02);
  };
  measured.set(g, out = { head: lampSpot(pos, 1, like(HEAD_COLORS)), tail: lampSpot(pos, -1, like(TAIL_COLORS)) });
  return out;
}

/** svítilny podrobného článku v Ultra podle materiálu ploch */
export function coachLamps(m: Pick<PackedMesh, 'position' | 'aInfo'>): LampSpots {
  const pos = new THREE.BufferAttribute(m.position, 3), of = (id: number) => (i: number) => m.aInfo[i * 4] === id;
  return { head: lampSpot(pos, 1, of(MAT.HEAD)), tail: lampSpot(pos, -1, of(MAT.TAIL)) };
}

const at = new THREE.Vector3(), ahead = new THREE.Vector3();
/** zdroj světla pro jeden konec článku; `matrix` = poloha článku, `ground` = výška vozovky nebo koleje pod ním */
export function lampBeam(spot: LampSpot, end: 'head' | 'tail', matrix: THREE.Matrix4, ground: number, slope: number, brake: boolean): BeamSource {
  at.set(0, spot.y, spot.z).applyMatrix4(matrix);
  ahead.setFromMatrixColumn(matrix, 2);
  // lanovka se na konečné neotáčí: bílé světlo pak svítí z konce, který je v souřadnicích vozu zadní
  const dir = end === 'head' ? 1 : -1, back = spot.z * dir < 0, h = Math.atan2(ahead.x, ahead.z) + (back ? Math.PI : 0), length = 2 * Math.abs(spot.z), y = at.y - ground;
  return { x: at.x - Math.sin(h) * dir * length / 2, y: ground, z: at.z - Math.cos(h) * dir * length / 2, h, length, half: spot.x, headY: y, tailY: y, slope: back ? -slope : slope, brake, only: end };
}

/**
 * Kužel světlometu tramvaje vede od čela po vozovce před ní: sklon změřený kolem středu dlouhého vozu by ho ve vypuklém
 * nebo vydutém profilu poslal pod zem (uříznutý okraj). `height` je výška jízdní plochy. Vrací výšku ve středu vozu
 * a sklon jen pro kužel; svítilny a mokrý odraz zůstávají podle vozu.
 */
export function coneFit(b: BeamSource, height: (x: number, z: number) => number): [y: number, slope: number] {
  const half = b.length / 2, fx = Math.sin(b.h), fz = Math.cos(b.h), at = (s: number) => height(b.x + fx * (half + s), b.z + fz * (half + s));
  const front = at(0), slope = Math.max(...[6, 10, 14].map((s) => (at(s) - front) / s));
  return [front - slope * half, slope];
}

/** Drží `coneFit` pro vůz, dokud stojí nebo se neposunul aspoň o půl metru. */
export function heldCone(): (car: object, b: BeamSource, height: (x: number, z: number) => number) => [y: number, slope: number] {
  const held = new WeakMap<object, { x: number; z: number; fit: [number, number] }>();
  return (car, b, height) => {
    const last = held.get(car);
    if (last && Math.hypot(b.x - last.x, b.z - last.z) < 0.5) return last.fit;
    const fit = coneFit(b, height);
    held.set(car, { x: b.x, z: b.z, fit });
    return fit;
  };
}
