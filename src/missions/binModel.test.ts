import { expect, it } from 'vitest';
import * as THREE from 'three';
import { BIN_SIZE, BinModel, binStance, hookGeometry } from './binModel';

const box = (melt: number, raked = 0) => {
  const m = new BinModel();
  m.set(melt, raked);
  return m.geometry.boundingBox!;
};

it('nepoškozený kontejner má rozměry nádoby 1 100 l a stojí na zemi', () => {
  const { min, max } = box(0);
  expect(max.y).toBeCloseTo(BIN_SIZE.height, 2);
  expect(max.z - min.z).toBeCloseTo(BIN_SIZE.length, 1);
  expect(min.y).toBeCloseTo(0, 3);
});

it('s požárem se plynule sesedá a černá, geometrie se přitom nezvětší', () => {
  const m = new BinModel(), count = m.geometry.index!.count / 3;
  let top = Infinity, light = Infinity;
  for (const melt of [0, 0.25, 0.5, 0.75, 1]) {
    m.set(melt, 0);
    const { max } = m.geometry.boundingBox!, c = Array.from(m.geometry.attributes.color.array);
    const sum = c.reduce((s, v) => s + v, 0);
    expect(max.y).toBeLessThan(top);
    expect(sum).toBeLessThan(light);
    top = max.y; light = sum;
  }
  expect(top).toBeLessThan(0.95);
  expect(m.geometry.index!.count / 3).toBe(count);
  expect(count).toBeLessThan(1200);
  expect(m.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
});

it('rozhrabaný obsah leží před kontejnerem, do té doby není vidět', () => {
  expect(box(0.8, 1).max.x).toBeGreaterThan(box(0.8).max.x + 0.4);
});

it('hroty háku jsou na dolním konci násady', () => {
  const g = hookGeometry();
  g.computeBoundingBox();
  expect(g.boundingBox!.min.y).toBeLessThan(0);
  expect(g.boundingBox!.max.y).toBeGreaterThan(1.7);
});

it('ve svahu do obou stran stojí na dlažbě všechna čtyři kolečka', () => {
  const street = (x: number, z: number) => 193.4 + 0.08 * x - 0.11 * z, { y, slopeX, slopeZ } = binStance(street);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-slopeX, 1, -slopeZ).normalize());
  const m = new BinModel(), at = m.geometry.attributes.position, seen = [Infinity, Infinity, Infinity, Infinity];
  for (let i = 0; i < at.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(at, i), wheel = Number(p.x > 0) * 2 + Number(p.z > 0);
    if (p.y > 0.12 || Math.abs(Math.abs(p.z) - 0.5) > 0.03 || Math.abs(Math.abs(p.x) - 0.36) > 0.11) continue;
    p.applyQuaternion(q);
    seen[wheel] = Math.min(seen[wheel], p.y + y - street(p.x, p.z));
  }
  for (const gap of seen) expect(Math.abs(gap)).toBeLessThan(0.01);
});
