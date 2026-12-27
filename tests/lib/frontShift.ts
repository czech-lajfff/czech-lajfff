import * as THREE from 'three';
import { FRONT_SHIFT } from '../../src/people/ultra/ultraMaterials';

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const body = FRONT_SHIFT.slice(FRONT_SHIFT.indexOf('{', FRONT_SHIFT.indexOf('void frontShift')))
  .replace(/at \+= n \* ([^;]+);/g, '{ const push = $1; at.x += n.x * push; at.y += n.y * push; at.z += n.z * push; }')
  .replace(/\b(float|int|bool) (?=\w+ =)/g, 'let ').replace(/\bint\(/g, 'Math.floor(');
const run = new Function('p', 'n', 'part', 'mark', 'at', 'turned', 'uClosed', 'uLapels', 'uGap', 'uWearAt', 'smoothstep', 'mix', 'abs', 'clamp', 'fract', 'max', body);
export interface Front { /** 0 rozepnuté, 1 zip, 2 knoflíky */ closed: 0 | 1 | 2; lapels: boolean; gap: number[]; k: number; shoulder: number }
/** Poloha a normála vrcholu bundy nebo kabátu po `FRONT_SHIFT`; GLSL se převede na JS, aby testy nehlídaly jen opis. */
export function frontShift(f: Front, p: number[], n: number[], part: number, mark: number): { at: number[]; turned: number[] } {
  const at = { x: p[0], y: p[1], z: p[2] }, turned = { x: n[0], y: n[1], z: n[2] };
  run({ ...at }, { ...turned }, part, mark, at, turned, f.closed, f.lapels ? 1 : 0, f.gap, { x: f.k, y: f.shoulder }, smooth, THREE.MathUtils.lerp, Math.abs, THREE.MathUtils.clamp, (v: number) => v - Math.floor(v), Math.max);
  return { at: [at.x, at.y, at.z], turned: [turned.x, turned.y, turned.z] };
}
/** celý svršek s posunutým předkem i normálami; ostatní atributy a index sdílí */
export function shiftedFront(g: THREE.BufferGeometry, f: Front): THREE.BufferGeometry {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), meta = g.getAttribute('aMeta'), at = new Float32Array(p.count * 3), turned = new Float32Array(p.count * 3), out = new THREE.BufferGeometry();
  for (let i = 0; i < p.count; i++) {
    const s = frontShift(f, [p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], Math.round(meta.getX(i)), meta.getW(i));
    at.set(s.at, i * 3); turned.set(s.turned, i * 3);
  }
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  out.setAttribute('position', new THREE.BufferAttribute(at, 3)); out.setAttribute('normal', new THREE.BufferAttribute(turned, 3));
  return out.setIndex(g.getIndex());
}
