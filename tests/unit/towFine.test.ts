// Podrobná odtahovka v Ultra (src/vehicles/ultra/towFine.ts): rozměry, světla a výška plošiny jako u jednoduchého modelu.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { paintGeometry } from '../../src/vehicles/carBatch';
import { triCount } from '../../src/vehicles/colorGeo';
import { towChassis, towDeck, towLights } from '../../src/vehicles/towModel';
import { registerTow, towFineChassis, towFineDeck, towFineGlass } from '../../src/vehicles/ultra/towFine';

const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const finite = (g: THREE.BufferGeometry) => Object.values(g.attributes).every((a) => (a.array as Float32Array).every(Number.isFinite));

it('podvozek s kabinou drží obrys jednoduchého modelu a stojí na zemi', () => {
  const plain = box(towChassis(true)), g = towFineChassis(), fine = box(g);
  expect(finite(g)).toBe(true);
  expect(Math.abs(fine.min.y - plain.min.y)).toBeLessThan(0.012);
  expect(fine.max.y - plain.max.y).toBeLessThan(0.06);
  for (const side of ['min', 'max'] as const) { expect(Math.abs(fine[side].x - plain[side].x), side).toBeLessThan(0.08); expect(Math.abs(fine[side].z - plain[side].z), side).toBeLessThan(0.16); }
  expect(triCount(g)).toBeLessThan(60_000);
});

it('auto stojí na plošině ve stejné výšce, plošina se nezařízne do kabiny', () => {
  const g = towFineDeck(), p = g.attributes.position, b = box(g);
  expect(finite(g)).toBe(true);
  // jízdní pásy: nejvyšší bod pod koly auta (rozchod 0,7–0,8 m)
  let top = -Infinity;
  for (let i = 0; i < p.count; i++) if (Math.abs(Math.abs(p.getX(i)) - 0.75) < 0.2 && p.getZ(i) < -0.6 && p.getZ(i) > -5) top = Math.max(top, p.getY(i));
  expect(top).toBeGreaterThan(-0.005); expect(top).toBeLessThan(0.015);
  expect(b.max.z).toBeLessThan(0.03);
  expect(b.min.z).toBeGreaterThan(box(towDeck(true)).min.z - 0.2);
});

it('svítící plochy leží těsně před podrobnými svítilnami', () => {
  const g = towFineChassis(), p = g.attributes.position;
  for (const [x, y, z] of [...towLights.head, ...towLights.tail]) {
    const out = Math.sign(z);
    let face = -Infinity;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < 0.2 && Math.abs(p.getY(i) - y) < 0.06) face = Math.max(face, p.getZ(i) * out);
    expect(z * out - face, `${x} ${z}`).toBeGreaterThan(-0.002); expect(z * out - face, `${x} ${z}`).toBeLessThan(0.03);
  }
});

it('do dávky se přihlásí jednou, sklo je zvlášť a kabina nese lak vozu', () => {
  const shapes = new Map<string, () => THREE.BufferGeometry>(), glass = new Map<string, () => THREE.BufferGeometry>(), batch = { roundShapes: shapes, roundGlass: glass };
  registerTow(batch); const first = shapes.get('chassis|0'); registerTow(batch);
  expect(shapes.get('chassis|0')).toBe(first);
  expect([...shapes.keys()].sort()).toEqual(['chassis|0', 'deck|0']); expect([...glass.keys()]).toEqual(['chassis|0']);
  const paint = first!().attributes.aPaint.array as Float32Array;
  expect(paint.some((v) => v === 1)).toBe(true); expect(paint.some((v) => v === 0)).toBe(true);
  expect(finite(towFineGlass())).toBe(true); expect(triCount(paintGeometry(towFineGlass(), false))).toBeLessThan(400);
});
