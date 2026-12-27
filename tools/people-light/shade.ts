import * as THREE from 'three';
import { lidRims } from '../../src/people/ultra/ultraAssets';

/** směry pohledu (stupně do strany), ze kterých zavřené rty dutinu kryjí, a o kolik musí být krycí kůže blíž (m) */
const FROM = [0, 25, -25], COVER = 0.0008;
/** takhle hluboko za rty (m) už o vnitřku rozhoduje jen souvislost: šikmý pohled sem může škvírou mezi rty dosáhnout */
const DEEP = 0.012;

/**
 * Vnitřek úst: kůže, na kterou je při otevřených ústech vidět mezi rty, a vše, co s ní souvisí a při zavřených je zakryté.
 * Nosní dírky ani záhyb nad bradou s dutinou nesouvisí, takže světlé zůstanou.
 */
export function insideMouth(skin: THREE.BufferGeometry, index: ArrayLike<number>, eye: readonly number[]): number[] {
  const p = skin.getAttribute('position'), open = skin.morphAttributes.position![2], fu = Math.abs(eye[0]), id = new Map<string, number>(), same = new Int32Array(p.count);
  for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join(); if (!id.has(k)) id.set(k, i); same[i] = id.get(k)!; }
  const at = (i: number, wide: number) => new THREE.Vector3(p.getX(i) + wide * open.getX(i), p.getY(i) + wide * open.getY(i), p.getZ(i) + wide * open.getZ(i));
  const near = (i: number) => Math.abs(p.getX(i)) < 2 * fu && p.getY(i) < eye[1] - fu && p.getY(i) > eye[1] - 5 * fu && p.getZ(i) > eye[2] - 5 * fu;
  const faces: number[][] = [], next = new Map<number, Set<number>>();
  for (let t = 0; t < index.length; t += 3) {
    const f = [index[t], index[t + 1], index[t + 2]]; if (!f.every(near)) continue;
    faces.push(f);
    for (const a of f) for (const b of f) if (a !== b) { if (!next.has(same[a])) next.set(same[a], new Set()); next.get(same[a])!.add(same[b]); }
  }
  const rest = faces.map((f) => f.map((i) => at(i, 0))), ray = new THREE.Ray(), hit = new THREE.Vector3();
  // škvíra: vrcholy, které leží na sobě a při otevření se rozejdou; pohled jejím středem dopadne dovnitř
  const lips = [...next.keys()].filter((i) => [...next.keys()].some((j) => at(i, 0).distanceTo(at(j, 0)) < 0.0015 && at(i, 1).distanceTo(at(j, 1)) > 0.004)).map((i) => at(i, 1));
  const y = lips.map((v) => v.y), back = Math.min(...lips.map((v) => v.z)) - DEEP; ray.set(new THREE.Vector3(0.0005, (Math.min(...y) + Math.max(...y)) / 2, eye[2] + 5 * fu), new THREE.Vector3(0, 0, -1));
  let seed = -1, far = Infinity;
  for (const f of faces) { const [a, b, c] = f.map((i) => at(i, 1)); if (ray.intersectTriangle(a, b, c, true, hit) && ray.origin.distanceTo(hit) < far) { far = ray.origin.distanceTo(hit); seed = f[0]; } }
  if (seed < 0) return [];
  const dirs = FROM.map((a) => new THREE.Vector3(Math.sin(a * THREE.MathUtils.DEG2RAD), 0, Math.cos(a * THREE.MathUtils.DEG2RAD)));
  const hidden = (i: number) => p.getZ(i) < back || dirs.every((d) => { ray.set(at(i, 0), d); return rest.some(([a, b, c]) => ray.intersectTriangle(a, b, c, false, hit) && ray.origin.distanceTo(hit) > COVER); });
  const inside = new Set<number>(), stack = [same[seed]], asked = new Set(stack);
  while (stack.length) { const i = stack.pop()!; if (!hidden(i)) continue; inside.add(i); for (const j of next.get(i)!) if (!asked.has(j)) { asked.add(j); stack.push(j); } }
  return Array.from({ length: p.count }, (_, i) => i).filter((i) => inside.has(same[i]));
}

/**
 * Hrana dolního víčka míří nahoru do světla a mezi řasami by svítila jako bílá čárka, do úst zase světlo nedosáhne: zjednodušená
 * kůže obojí podle `aMeta.w` ztmaví. Hustá síť Ultra to nepotřebuje.
 */
export function markShade(skin: THREE.BufferGeometry, index: ArrayLike<number>, eye: readonly number[]): void {
  const meta = skin.getAttribute('aMeta'), rims = lidRims(skin);
  for (let i = 0; i < meta.count; i++) meta.setW(i, rims[i] === 2 ? 255 : 0);
  for (const i of insideMouth(skin, index, eye)) meta.setW(i, 255);
}
