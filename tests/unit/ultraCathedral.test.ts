import { expect, it } from 'vitest';
import { buildVitCathedral } from '../../src/interiors/vitCathedral';
import { cathedralGlass } from '../../src/interiors/ultra/roomCathedral';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

it('katedrála v Ultra: platná geometrie, do výšky hráče jen na kolizích běžné podoby', () => {
  const built = buildVitCathedral({} as never, '', () => {}), info = built.ultra!, r = buildRoom('cathedral', info), wrong: string[] = [];
  const boxes = (built.collision as unknown as { boxes: { x0: number; x1: number; z0: number; z1: number }[] }).boxes;
  let triangles = 0;
  for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
    triangles += b.triangles;
    let finite = true;
    for (const v of b.pos) finite &&= Number.isFinite(v); for (const v of b.nor) finite &&= Number.isFinite(v);
    expect(finite).toBe(true);
    for (let i = 0; i < b.pos.length; i += 3) {
      const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2], floor = built.collision.groundAt!(x, z, 0).y;
      if (Math.abs(x) > info.W / 2 + 0.05 || Math.abs(z) > info.D / 2 + 0.05 || y < -0.1 || y > info.H + 0.3) wrong.push(`mimo ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
      // u obvodových zdí smí být římsy a přípory
      if (y > floor + 0.32 && y < 1.9 && Math.abs(x) < 13.05 && Math.abs(z) < 28 && !boxes.some((q) => x > q.x0 - 0.08 && x < q.x1 + 0.08 && z > q.z0 - 0.08 && z < q.z1 + 0.08)) wrong.push(`průchod ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`);
    }
  }
  expect([...new Set(wrong)].slice(0, 20)).toEqual([]);
  console.log(triangles);
  expect(triangles).toBeLessThan(1_500_000);
  expect(r.lights.length).toBeLessThanOrEqual(8);
  expect(cathedralGlass().getAttribute('glassCoord').count).toBeGreaterThan(1000);
});
