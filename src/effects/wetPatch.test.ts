import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { WetPatch } from './wetPatch';

it('skvrna leží na svahu, míří vzhůru a po stranách mizí', () => {
  const p = new WetPatch(10, 5, 0, 5, 3, x => x * 0.1), g = p.mesh.geometry, at = g.attributes.position, n = g.attributes.normal, c = g.attributes.color;
  let long = 0, wide = 0;
  for (let i = 0; i < at.count; i++) {
    expect(at.getY(i) + p.mesh.position.y).toBeCloseTo((at.getX(i) + 10) * 0.1 + 0.065);
    long = Math.max(long, Math.abs(at.getZ(i))); wide = Math.max(wide, Math.abs(at.getX(i)));
    if (i >= at.count - 30) expect(c.getW(i)).toBeCloseTo(0);
  }
  expect(long).toBeGreaterThan(wide);
  expect(new Vector3().fromBufferAttribute(n, 100).y).toBeGreaterThan(0.9);
  expect(p.mesh.visible).toBe(false);
  p.amount = 1;
  expect(p.mesh.visible).toBe(true);
});
