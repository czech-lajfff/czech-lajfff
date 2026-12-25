import { expect, it } from 'vitest';
import { FANTA_EDGES, FANTA_FURNITURE, FANTA_VOID } from '../../src/interiors/fantaPlan';
import { fantaPanes } from '../../src/interiors/ultra/roomFanta';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

it('Fantova hala v Ultra: platná geometrie, do výšky hráče jen na kolizích běžné podoby', () => {
  const r = buildRoom('fanta', { W: 25, D: 22, H: 21, seed: 1909, tables: [] }), wrong = new Set<string>(), v = FANTA_VOID;
  let triangles = 0;
  for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
    triangles += b.triangles;
    let finite = true;
    for (const q of b.pos) finite &&= Number.isFinite(q); for (const q of b.nor) finite &&= Number.isFinite(q);
    expect(finite).toBe(true);
    for (let i = 0; i < b.pos.length; i += 3) {
      const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2], place = `${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`, wall = Math.min(...FANTA_EDGES.map((e) => (x - e.x) * e.nx + (z - e.z) * e.nz));
      if (wall < -0.6 || y < -4.9 || y > 21.1) wrong.add(`mimo ${place}`);
      if (y < 0.05 || y > 1.9 || wall < 0.35 || Math.hypot((x - v.x) / (v.rx + 0.2), (z - v.z) / (v.rz + 0.2)) < 1) continue;
      if (!FANTA_FURNITURE.some((q) => x > q.x0 - 0.08 && x < q.x1 + 0.08 && z > q.z0 - 0.08 && z < q.z1 + 0.08)) wrong.add(`průchod ${place}`);
    }
  }
  expect([...wrong].slice(0, 20)).toEqual([]);
  console.log(triangles, r.shell.triangles, r.solid.triangles);
  expect(triangles).toBeLessThan(1_800_000);
  expect(r.lights.length).toBeLessThanOrEqual(8);
  for (const g of fantaPanes()) for (const q of g.getAttribute('position').array) expect(Number.isFinite(q)).toBe(true);
}, 30000);
