// Lampa nesmí stát uvnitř hřiště (hlášené místo 322, −460 na dětském hřišti ve Starém Městě).
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { StreetLamps } from '../../src/city/StreetLamps';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { TileData } from '../../src/data/types';
import type { Collision } from '../../src/world/Collision';
import { pointInArea } from '../../src/world/Terrain';

const collision = {
  terrain: { isWater: () => false, isPortalCut: () => false, heightAt: () => 0 },
  rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
  addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
} as unknown as Collision;

it('lampy se hřišti vyhnou a jinde zůstanou', () => {
  const tile: TileData = decodeTile(readFileSync(`public/data/world/${tileFile(0, -1)}`));
  const play = tile.areas.filter((a) => a.k.startsWith('pitch') || a.k === 'playground');
  const place = (areas: TileData['areas']) => {
    const lamps = new StreetLamps(collision);
    lamps.addChunk('0,-1', tile.roads, areas);
    lamps.pump(Infinity);
    return lamps['chunks'].get('0,-1')!.lamps!;
  };
  const inside = (l: { x: number; z: number }) => play.some((a) => pointInArea(l.x, l.z, a));
  const before = place(tile.areas.filter((a) => !play.includes(a))), after = place(tile.areas);
  expect(before.some((l) => inside(l) && Math.hypot(l.x - 322, l.z + 460) < 3)).toBe(true);
  expect(after.filter(inside)).toEqual([]);
  expect(after.length).toBeGreaterThan(before.length * 0.95);
});
