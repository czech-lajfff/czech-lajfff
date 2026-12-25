import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { WorldStream } from '../../src/world/WorldStream';
import { Collision } from '../../src/world/Collision';
import { CECHOVA_ENTRANCES, FrontGardenEdges, frontGardenMesh, frontGardenPoint, frontGardenSpans } from '../../src/world/frontGardenEdges';

const tile = { key: '-1,-4' };

describe('předzahrádky Čechovy ulice', () => {
  it('přeruší plot s kolizí ve všech zaměřených vstupech', () => {
    const terrain = { bbox: { minX: -500, maxX: 0, minZ: -2000, maxZ: -1500 }, heightAt: () => 10 };
    const collision = new Collision(terrain as unknown as Collision['terrain'], { walls: [] } as unknown as Collision['bridges']);
    const world = { onTileLoaded: [] as ((t: typeof tile) => void)[], onTileUnloaded: [] as ((t: typeof tile) => void)[], forEachTile: () => {} };
    new FrontGardenEdges(world as unknown as WorldStream, collision);
    world.onTileLoaded[0](tile);
    for (const { at } of CECHOVA_ENTRANCES) {
      for (let d = -.8; d <= 1; d += .2) {
        expect(collision.resolve(...frontGardenPoint(at, d), .35, 10).hit).toBe(false);
      }
    }
    for (const { start, end } of frontGardenSpans()) {
      const [x, z] = frontGardenPoint((start + end) / 2, -.1);
      expect(collision.resolve(x, z, .35, 10).hit).toBe(true);
    }
    world.onTileUnloaded[0](tile);
    expect(collision.resolve(...frontGardenPoint(1560, -.1), .35, 10).hit).toBe(false);
  });

  it('drží veškerou geometrii mimo existující pěší pás a pod limitem 800 tris', () => {
    const t = decodeTile(readFileSync('public/data/world/t_-1_-4.bin'));
    const walk = t.roads.find(r => r.id === 562284021)!;
    const axisX = (z: number) => {
      for (let i = 0; i + 3 < walk.p.length; i += 2) {
        const [ax, az, bx, bz] = Array.from(walk.p.slice(i, i + 4));
        if (ax < 0 && bx < 0 && z <= Math.max(az, bz) && z >= Math.min(az, bz)) return ax + (bx - ax) * (z - az) / (bz - az);
      }
      throw new Error(`Chodník nepokrývá stanici ${z}`);
    };
    const meshes = frontGardenSpans().map((s, i) => frontGardenMesh(s, i, () => 10));
    expect(meshes.reduce((n, m) => n + m.verts / 3, 0)).toBeLessThanOrEqual(800);
    for (const m of meshes) for (let i = 0; i < m.pos.length; i += 3) {
      expect(m.pos[i] - axisX(m.pos[i + 2])).toBeGreaterThan(walk.w / 2 * Math.hypot(1, .2875) + .35);
    }
  });
});
