import { beforeAll, expect, it, vi } from 'vitest';
import { buildMunicipalHouse } from '../../src/interiors/municipalHouse';
import { municipalPanes } from '../../src/interiors/ultra/roomMunicipal';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

// buildRoom staví plášť i vybavení v jednom volání. Vybavení se tu odloží a po sedadlech přeruší: další krok ho
// spustí znovu se stejnými vstupy, sedadla už ve stavebnici jsou a přeskočí se. Pořadí i výsledek jsou stejné.
const work = vi.hoisted(() => ({ furnish: null as (() => void) | null, seats: 'stop' as 'stop' | 'done', skipped: 0, pause: new Error('sedadla hotová') }));
vi.mock('../../src/interiors/ultra/roomTheatre', async (original) => {
  const real = await original<typeof import('../../src/interiors/ultra/roomTheatre')>();
  return { ...real, chairs: (...args: Parameters<typeof real.chairs>) => {
    if (work.seats === 'done') { work.skipped++; return; }
    real.chairs(...args);
    work.seats = 'done';
    throw work.pause;
  } };
});
vi.mock('../../src/interiors/ultra/roomMunicipal', async (original) => {
  const real = await original<typeof import('../../src/interiors/ultra/roomMunicipal')>();
  return { ...real, municipalFurniture: (...args: Parameters<typeof real.municipalFurniture>) => {
    const lights: ReturnType<typeof real.municipalFurniture> = [];
    work.furnish = () => { lights.push(...real.municipalFurniture(...args)); };
    return lights;
  } };
});

let built: ReturnType<typeof buildMunicipalHouse>, r: ReturnType<typeof buildRoom>;
beforeAll(() => { built = buildMunicipalHouse(() => {}, false); }, 5000);
beforeAll(() => { r = buildRoom('municipal', built.ultra!); }, 5000);
beforeAll(() => {
  try { work.furnish!(); } catch (e) { if (e === work.pause) return; throw e; }
  throw new Error('Vybavení se po sedadlech nepřerušilo');
}, 5000);
beforeAll(() => {
  work.furnish!();
  if (work.skipped !== 1) throw new Error(`Přeskočená sedadla: ${work.skipped}, má být 1`);
}, 5000);

it('Obecní dům v Ultra: platná geometrie, do výšky hráče jen na kolizích běžné podoby', () => {
  const wrong: string[] = [];
  const boxes = (built.collision as unknown as { boxes: { x0: number; x1: number; z0: number; z1: number }[] }).boxes;
  let triangles = 0;
  for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
    triangles += b.triangles;
    let finite = true;
    for (const v of b.pos) finite &&= Number.isFinite(v); for (const v of b.nor) finite &&= Number.isFinite(v);
    expect(finite).toBe(true);
    for (let i = 0; i < b.pos.length; i += 3) {
      const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2], round = Math.hypot(x, z - 20);
      if (Math.abs(x) > 11.2 || z < -18.2 || z > 26.2 || y < -0.1 || y > 15) wrong.push(`mimo ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`);
      if (y < 0.1 || y > 1.9 || Math.abs(x) > 10.4 || (z > 14.7 ? round > 5 : z > 9 ? Math.abs(x) > 1.9 : z > 8.5)) continue;
      // pohovky jsou natočené podle kruhu a stejně jako v běžné podobě přesahují osově rovnou kolizi v rozích
      if ([4, 8, 12, 16, 20].some((k) => { const a = k * Math.PI / 12, u = x - Math.sin(a) * 4.32, v = z - 20 + Math.cos(a) * 4.32; return Math.abs(u * Math.cos(a) + v * Math.sin(a)) < 0.75 && Math.abs(-u * Math.sin(a) + v * Math.cos(a)) < 0.4; })) continue;
      if (!boxes.some((q) => x > q.x0 - 0.08 && x < q.x1 + 0.08 && z > q.z0 - 0.08 && z < q.z1 + 0.08)) wrong.push(`průchod ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`);
    }
  }
  expect([...new Set(wrong)].slice(0, 20)).toEqual([]);
  console.log(triangles);
  expect(triangles).toBeLessThan(1_800_000);
  expect(r.lights.length).toBeLessThanOrEqual(8);
  for (const g of municipalPanes()) expect(g.getAttribute('position').array.every(Number.isFinite)).toBe(true);
});
