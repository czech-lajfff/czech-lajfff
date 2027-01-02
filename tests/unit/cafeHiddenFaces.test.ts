import { expect, it } from 'vitest';
import { furnitureGeometry } from '../../src/city/furnitureModels';

it('stolek zahrádky nekreslí spodky na zemi ani čela nohou v sedácích', () => {
  const g = furnitureGeometry('cafe_table'), p = g.getAttribute('position');
  let ground = 0, legTops = 0;
  for (let i = 0; i < p.count; i += 3) {
    const ys = [p.getY(i), p.getY(i + 1), p.getY(i + 2)], x = Math.abs(p.getX(i));
    if (Math.max(...ys) < 0.001) ground++;
    if (x > 0.4 && ys.every((y) => Math.abs(y - 0.45) < 0.001) && Math.abs(Math.abs(p.getZ(i)) - 0.18) < 0.02) legTops++;
  }
  expect(ground).toBe(0);
  expect(legTops).toBe(0);
  expect(p.count / 3).toBe(196);
});
