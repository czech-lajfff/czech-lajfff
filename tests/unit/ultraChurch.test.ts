import { describe, expect, it } from 'vitest';
import { roomPlan } from '../../src/interiors/roomPlan';
import { churchPiers, clerestoryGlass, sunShafts } from '../../src/interiors/ultra/roomChurch';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

describe('kostel Ultra', () => {
  for (const footprint of [undefined, [40, 90], [18, 30]] as const) for (const seed of [1, 216]) it(`půdorys ${footprint ?? 'bez obrysu'} ${seed}: platná geometrie, lavice, pilíře a oltář stojí na kolizích běžného kostela`, () => {
    const { W, D } = roomPlan('church', seed, footprint), H = 22, r = buildRoom('church', { W, D, H, seed, tables: [] }), wrong: string[] = [];
    let triangles = 0;
    for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
      triangles += b.triangles;
      expect(b.pos.every(Number.isFinite)).toBe(true); expect(b.nor.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < b.pos.length; i += 3) { const [x, y, z] = b.pos.slice(i, i + 3); if (Math.abs(x) > W / 2 + 0.5 || Math.abs(z) > D / 2 + 0.5 || y < -0.1 || y > H) wrong.push(`mimo ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`); }
    }
    const boxes: number[][] = [[-2, -D / 2 + 3.2, 2, -D / 2 + 4.8]];
    for (let z = -D / 2 + 12; z < D / 2 - 6; z += 2) for (const x of [-4.5, 4.5]) boxes.push([x - 2.5, z - 0.3, x + 2.5, z + 0.3]);
    for (const z of churchPiers(D)) for (const x of [-8, 8]) boxes.push([x - 0.9, z - 0.9, x + 0.9, z + 0.9]);
    for (const b of [r.solid, r.glass]) for (let i = 0; i < b.pos.length; i += 3) {
      const [x, y, z] = b.pos.slice(i, i + 3);
      // stupně před oltářem jsou jen nízké, nástavec a portál jsou u zdi
      if (y > 2.1 || (y < 0.32 && z < -D / 2 + 5.8) || Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z)) < 0.85) continue;
      if (!boxes.some(([x0, z0, x1, z1]) => x > x0 - 0.12 && x < x1 + 0.12 && z > z0 - 0.12 && z < z1 + 0.12)) wrong.push(`průchod ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
    }
    expect([...new Set(wrong)].slice(0, 12)).toEqual([]);
    expect(triangles).toBeLessThan(1_500_000);
    expect(r.lights.length).toBeLessThanOrEqual(8);
    for (const g of [clerestoryGlass(D), sunShafts(W, D)]) for (const v of g.getAttribute('position').array) expect(Number.isFinite(v)).toBe(true);
  });
});
