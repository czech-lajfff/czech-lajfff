// Kotouč vrtule: za letu rovnoměrný (nebliká), při volnoběhu a rozbíhání se stopami listů.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Propeller, streakAt } from '../../src/vehicles/ultra/propeller';

/** krytí kotouče po 5° obvodu na daném poloměru: součet viditelných průhledných vrstev */
function coverage(p: Propeller, radius: number): number[] {
  const out: number[] = [];
  for (const m of p.root.children) {
    if (!(m instanceof THREE.Mesh) || !m.visible || !m.material.transparent) continue;
    const at = m.geometry.getAttribute('position'), c = m.geometry.getAttribute('color'), layer: number[] = [];
    for (let i = 0; i < at.count; i++) if (Math.abs(Math.hypot(at.getX(i), at.getY(i)) - radius) < 0.02)
      layer[Math.round(Math.atan2(at.getY(i), at.getX(i)) * 36 / Math.PI + 72) % 72] = c.getW(i) * m.material.opacity;
    layer.forEach((a, k) => { out[k] = (out[k] ?? 0) + a; });
  }
  return out;
}
const run = (throttle: number, on = true) => { const p = new Propeller(); for (let i = 0; i < 600; i++) p.spin(throttle, on, 1 / 60); return p; };

it('za letu je kotouč po celém obvodu stejný a drží průměr dřívějších stop, při volnoběhu jsou stopy vidět', () => {
  const full = coverage(run(1), 0.56), cruise = coverage(run(0.5), 0.56), idle = coverage(run(0), 0.56);
  expect(full.length).toBe(72);
  for (const c of [full, cruise]) expect(Math.max(...c) - Math.min(...c)).toBeLessThan(1e-6);
  expect(Math.max(...idle) / Math.min(...idle)).toBeGreaterThan(2);
  const mean = (a: number[]) => a.reduce((x, y) => x + y) / a.length;
  expect(mean(full) / mean(idle)).toBeCloseTo(1, 1);
});

it('stopy slábnou s otáčkami plynule, stojící vrtule má listy bez kotouče', () => {
  expect([0.28, 0.4, 0.6, 1].map(streakAt)).toEqual([1, 1, 0, 0]);
  expect(streakAt(0.5)).toBeCloseTo(0.5);
  expect(coverage(run(0, false), 0.56)).toEqual([]);
});
