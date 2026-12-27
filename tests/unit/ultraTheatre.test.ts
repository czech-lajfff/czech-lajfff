import { inStages } from '../lib/inStages';
import { describe, expect, vi } from 'vitest';
import { roomPlan } from '../../src/interiors/roomPlan';
import { theatreSeats } from '../../src/interiors/ultra/roomTheatre';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

// Plášť a vybavení staví buildRoom v jednom volání. Vybavení se tu odloží do dalšího kroku se stejnými vstupy.
const later = vi.hoisted((): (() => void)[] => []);
vi.mock('../../src/interiors/ultra/roomTheatre', async (original) => {
  const real = await original<typeof import('../../src/interiors/ultra/roomTheatre')>();
  return { ...real, theatreFurniture: (...args: Parameters<typeof real.theatreFurniture>) => {
    const lights: ReturnType<typeof real.theatreFurniture> = [];
    later.push(() => { lights.push(...real.theatreFurniture(...args)); });
    return lights;
  } };
});

describe('divadlo Ultra', () => {
  for (const [concert, seed] of [[false, 1], [false, 216], [true, 7]] as const) inStages(`${concert ? 'koncertní sál' : 'divadlo'} ${seed}: platná geometrie, křesla, jeviště a pokladna na kolizích běžného sálu`, 2, function* () {
    const { W, D } = roomPlan('theatre', seed), H = 9, r = buildRoom('theatre', { W, D, H, seed, tables: [], concert }), wrong: string[] = [];
    yield;
    later.pop()!();
    yield;
    let triangles = 0;
    const boxes = [[-W / 4, D / 2 - 4.4, W / 4, D / 2 - 3.6], [-W * 0.45, -D / 2, W * 0.45, -D / 2 + 6], ...theatreSeats(W, D).map(({ z }) => [-W * 0.35, z - 0.3, W * 0.35, z + 0.3])];
    for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
      if (b === r.solid) yield;
      triangles += b.triangles;
      expect(b.pos.every(Number.isFinite)).toBe(true); expect(b.nor.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < b.pos.length; i += 3) {
        const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2];
        const edge = Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z));
        if (edge < -0.1 || y < -0.1 || y > H + 0.1) wrong.push(`mimo ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
        if (y > 0.03 && y < 2.04 && edge > 0.3 && !boxes.some(([x0, z0, x1, z1]) => x > x0 - 0.1 && x < x1 + 0.1 && z > z0 - 0.1 && z < z1 + 0.1)) wrong.push(`průchod ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
      }
    }
    expect([...new Set(wrong)].slice(0, 12)).toEqual([]);
    console.log(triangles);
    expect(triangles).toBeLessThan(1_500_000);
    expect(r.lights.length).toBeLessThanOrEqual(8);
    // každý divák sedí v křesle
    for (const { xs } of theatreSeats(W, D)) for (let k = 0; k < 16; k++) expect(xs.some((x) => Math.abs(x - (-4.5 + k * 0.6)) < 1e-6)).toBe(true);
  }, { setupSteps: 2 });
});
