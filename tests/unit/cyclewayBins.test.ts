import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { FurniturePlacer } from '../../src/city/furniturePlacer';
import { clearCycleways } from '../../src/city/furnitureFoot';

const distance = (x: number, z: number, p: ArrayLike<number>) => {
  let min = Infinity;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1];
    const t = Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / (dx * dx + dz * dz || 1)));
    min = Math.min(min, Math.hypot(x - p[k] - dx * t, z - p[k + 1] - dz * t));
  }
  return min;
};

describe('koše u cyklostezek', () => {
  it('koš ve vlásence cyklostezky u Florence po umístění stojí mimo obě ramena', async () => {
    const tile = decodeTile(new Uint8Array(readFileSync('public/data/world/t_2_0.bin')).buffer) as unknown as
      Parameters<FurniturePlacer['place']>[0];
    const way = tile.roads.find((r) => r.id === 30761377)!;
    const bins = (f: Float32Array) => Array.from({ length: f.length / 4 }, (_, i) => i * 4)
      .filter((i) => f[i + 2] === FURN_KINDS.indexOf('waste_basket') && Math.hypot(f[i] - 1247.5, f[i + 1] - 223.1) < 3)
      .map((i) => [f[i], f[i + 1]]);
    expect(bins(tile.furn!).length).toBe(1);
    const placed = bins((await new FurniturePlacer([], 500, () => false, async () => []).place(tile))!);
    expect(placed.length).toBe(1);
    // poloměr kola 0,45 m a koše asi 0,25 m
    expect(distance(placed[0][0], placed[0][1], way.p)).toBeGreaterThan(way.w! / 2 + .3);
  });

  const bin = FURN_KINDS.indexOf('waste_basket');
  const lane = (x: number) => ({ id: x, t: 'cycleway', w: 2, p: [x, -10, x, 10] });

  it('koš mezi dvěma rameny neskončí v sousedním pásu', () => {
    const roads = [lane(0), lane(2)] as unknown as Parameters<typeof clearCycleways>[1];
    const out = clearCycleways(new Float32Array([.6, 0, bin, 0]), roads)!;
    for (const way of roads) expect(distance(out[0], out[1], way.p)).toBeGreaterThan(1.3);
  });

  it('nové místo se ověřuje i proti pásům, které u původní polohy nebyly blízko', () => {
    const roads = [-5.3, -3.1, 0, 3.1, 5.3].map((x) => ({ ...lane(x), w: 2.5 })) as unknown as Parameters<typeof clearCycleways>[1];
    const out = clearCycleways(new Float32Array([0, 0, bin, 0]), roads)!;
    // buď zůstane, nebo skončí mimo všechny pásy
    if (out[0] !== 0 || out[1] !== 0) for (const way of roads) expect(distance(out[0], out[1], way.p)).toBeGreaterThan(1.55);
  });

  it('koš posunutý do průjezdu vlaku se po přesunu znovu zkontroluje', async () => {
    const tile = {
      tx: 0, tz: 0, roads: [lane(0)], buildings: [], areas: [], rails: [{ t: 'rail', p: [2, -10, 2, 10] }],
      furn: new Float32Array([.5, 0, bin, 0]),
    } as unknown as Parameters<FurniturePlacer['place']>[0];
    const out = (await new FurniturePlacer([], 500, () => false, async () => []).place(tile))!;
    expect(out.length).toBe(0);
  });
});
