import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { layoutLamps } from '../../src/city/lampLayout';
import { buildTileGeometry } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import type { Bridges } from '../../src/world/Bridges';
import type { Terrain } from '../../src/world/Terrain';
import { isMainPointWalk } from '../../src/world/passageRoad';
import { passagePlanner } from '../../src/world/passagePlan';
import { PASSAGE_PLASTER } from '../../src/world/passageShape';
import { passageVaults } from '../../src/world/ultra/passageVaults';

it('otevře doložený průchod pod Main Pointem bez ozdob a zachová jeho boky', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_3_-2.bin'));
  const roads = tile.roads.filter(isMainPointWalk);
  expect(roads).toHaveLength(4);
  const rec = tile.buildings.find(b => b.id === 817200047)!;
  const height = () => 0;
  const passage = passagePlanner(roads, height, true)([rec.p])!;
  expect(passage.lights).toEqual([]);

  const terrain = { bbox: { minX: 1000, maxX: 2000, minZ: -1000, maxZ: 0 }, heightAt: height } as unknown as Terrain;
  const collision = new Collision(terrain, { walls: [] } as unknown as Bridges);
  const building = { rec, base: 0, top: rec.h, collisionTop: rec.h, streetHeight: height, passage };
  collision.addTile('3,-2', [building]);
  expect(collision.rayDistance(1647.8, -688.8, 1647.5, -686.8, 1)).toBeCloseTo(Math.hypot(.3, 2));
  expect(collision.rayDistance(1647.8, -688.8, 1647.5, -686.8, 5)).toBeLessThan(1.7);
  expect(collision.inside(1647.5, -686.8, 1)).toBe(false);
  expect(collision.inside(1647.5, -686.8, 5)).toBe(true);
  expect(collision.inside(1653, -676, 1)).toBe(true);
  for (const id of [106901429, 410250746]) {
    const stairs = new Polyline(Array.from(roads.find(r => r.id === id)!.p));
    for (let s = 0; s <= stairs.length; s += .2) {
      const [x, z] = stairs.sample(s);
      expect(collision.resolve(x, z, .35, 0).hit, `${id} v ${s.toFixed(1)} m`).toBe(false);
    }
  }
  const hitsPassage = (x: number, z: number) => collision.insideBuildingPassage(x, z);
  const lampAtMouth = (l: { x: number; z: number }) => Math.hypot(l.x - 1644.8, l.z + 669.9) < 0.15;
  expect(layoutLamps(tile.roads, tile.areas).some(lampAtMouth)).toBe(true);
  expect(layoutLamps(tile.roads, tile.areas, { blocked: hitsPassage }).some(lampAtMouth)).toBe(false);

  const geo = buildTileGeometry([building], () => false)!;
  expect(geo.passageFacade?.ranges.some(value => value > 0)).toBe(true);
  expect(geo.extra.some((v, i) => i % 4 === 0 && v === PASSAGE_PLASTER[0])).toBe(false);
  expect(passageVaults([building])).toBeNull();
});
