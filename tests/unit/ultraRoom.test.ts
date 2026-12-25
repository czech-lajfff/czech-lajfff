import { describe, expect, it } from 'vitest';
import { roomPlan } from '../../src/interiors/roomPlan';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

describe('místnosti Ultra', () => {
  for (const type of ['pub', 'restaurant', 'cafe'] as const) for (const seed of [1, 216, 977]) {
    it(`${type} ${seed}: platná geometrie uvnitř místnosti`, () => {
      const { W, D, tables } = roomPlan(type, seed), H = 3.6, r = buildRoom(type, { W, D, H, seed, tables });
      let triangles = 0;
      for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
        triangles += b.triangles;
        for (let i = 0; i < b.pos.length; i += 3) {
          const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2];
          if (!(Math.abs(x) < W / 2 + 0.2 && Math.abs(z) < D / 2 + 0.2 && y > -0.1 && y < H + 0.1)) throw new Error(`mimo místnost: ${x} ${y} ${z}`);
        }
        expect(b.nor.every(Number.isFinite)).toBe(true);
      }
      expect(triangles).toBeLessThan(450_000);
      // vybavení je jen nad půdorysem kolizí: pult, bar za ním a stoly s lavicemi
      const s = r.solid;
      for (let i = 0; i < s.pos.length; i += 3) {
        const x = s.pos[i], z = s.pos[i + 2];
        const bar = z < -D / 2 + 2.12, seats = type === 'cafe' ? z < -D / 2 + 8.6 && z > -D / 2 + 4.4 : tables.some((t) => Math.abs(x - t.x) < 1.16 && Math.abs(z - t.z) < 1.1);
        if (!bar && !seats) throw new Error(`v průchodu: ${x} ${s.pos[i + 1]} ${z}`);
      }
      expect(r.lights.length).toBeLessThanOrEqual(10);
    });
  }
  for (const type of ['shop', 'pharmacy', 'fast_food', 'hotel', 'bank'] as const) for (const seed of [1, 216, 977]) {
    it(`${type} ${seed}: vybavení stojí na kolizi běžné místnosti nebo těsně u zdi`, () => {
      const { W, D, tables } = roomPlan(type, seed), H = 3.6, r = buildRoom(type, { W, D, H, seed, tables });
      let triangles = 0;
      for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
        triangles += b.triangles;
        expect(b.nor.every(Number.isFinite)).toBe(true);
        for (let i = 0; i < b.pos.length; i += 3) if (!(Math.abs(b.pos[i]) < W / 2 + 0.2 && Math.abs(b.pos[i + 2]) < D / 2 + 0.2 && b.pos[i + 1] > -0.1 && b.pos[i + 1] < H + 0.1)) throw new Error(`mimo místnost: ${b.pos.slice(i, i + 3)}`);
      }
      expect(triangles).toBeLessThan(700_000);
      for (const b of [r.solid, r.glass]) for (let i = 0; i < b.pos.length; i += 3) {
        const [x, y, z] = b.pos.slice(i, i + 3), wall = Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z)) < 0.4 || W / 2 - Math.abs(x) + D / 2 - Math.abs(z) < 1.2;
        if (y < 0.03 || y > 2.1 || wall || z < -D / 2 + 2.12) continue;
        const ok = type === 'hotel' || type === 'bank' ? x > W / 2 - 1 && z > -1.4 && z < 1.2
          : type === 'fast_food' ? Math.abs(Math.abs(x) - W * 0.3) < 0.32 && Math.abs(z - 1.5) < 0.32
          : Math.abs(z) < D / 4 + 0.03 && [-W / 3.5, 0, W / 3.5].some((q) => Math.abs(x - q) < 0.47);
        if (!ok) throw new Error(`v průchodu: ${x} ${y} ${z}`);
      }
      expect(r.lights.length).toBeLessThanOrEqual(10);
    });
  }
});
