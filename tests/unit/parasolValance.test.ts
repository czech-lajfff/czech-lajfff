import { expect, it } from 'vitest';
import { furnitureGeometry } from '../../src/city/furnitureModels';

it('slunečník má svislý lem po celém obvodu a vejde se do 48 trojúhelníků', () => {
  const g = furnitureGeometry('parasol'), p = g.getAttribute('position'), n = g.getAttribute('normal');
  expect(p.count / 3).toBe(48);
  const angles = new Set<number>();
  let base = 0, under = 0;
  for (let i = 0; i < p.count; i += 3) {
    const ys = [p.getY(i), p.getY(i + 1), p.getY(i + 2)], r = [0, 1, 2].map((k) => Math.hypot(p.getX(i + k), p.getZ(i + k)));
    if (r.every((v) => Math.abs(v - 1.35) < 0.01) && Math.abs(n.getY(i)) < 0.01 && Math.min(...ys) < 2.01 && Math.max(...ys) > 2.11)
      angles.add((Math.round((Math.atan2(n.getX(i), n.getZ(i)) * 8) / (2 * Math.PI) - 0.5) + 8) % 8);
    // spodní strana stříšky uzavírá lem zdola: stěny lemu nemají rub, ten by z pohledu zespodu zmizel
    if (n.getY(i) < -0.99 && Math.max(...r) > 1.3) { expect(Math.max(...ys)).toBeCloseTo(2, 5); under++; }
    // patka leží na zemi: spodní stěnu nemá
    if (ys.every((y) => y < 0.001)) base++;
  }
  expect(angles.size).toBe(8);
  expect(base).toBe(0);
  expect(under).toBe(8);
  // z dálky se nic nemění
  expect(furnitureGeometry('parasol', 1).getAttribute('position').count / 3).toBeLessThanOrEqual(36);
});
