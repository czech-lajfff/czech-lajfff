import { inStages } from '../lib/inStages';
import { areaOf, worldNear } from '../lib/worldNear';
import { readFileSync } from 'node:fs';
import { Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask, type RiverData } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { sightseeingPose, sightseeingRoute } from '../../src/transit/Sightseeing';
import { cruiseOutline } from '../../src/transit/cruiseCollision';
import { CRUISE_SIZE } from '../../src/transit/cruiseModels';
import { readRiver } from '../../tools/lib/river-files.mjs';

inStages('vyhlídková plavba projede pod mosty s celým trupem i cestujícími na palubě', 3, function* () {
  const base = decodeBase(readFileSync('public/data/world/base.bin'));
  const heights = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const river: RiverData = readRiver();
  const terrain = new Terrain(heights, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
  yield;
  // celá trasa plavby, dosah 200 m bohatě pokryje i obrys lodi
  const route = Array.from({ length: 2000 }, (_, i) => sightseeingPose(i / 2000)).flatMap(([x, z]) => [x, z]);
  const bridges = new Bridges(worldNear(base, areaOf(route)), terrain);
  yield;
  const collision = new Collision(terrain, bridges);
  const hull = cruiseOutline(CRUISE_SIZE.modern);
  const [startX, startZ] = sightseeingPose(0);
  const pool = terrain.water.pool(startX, startZ);
  expect(pool).toBeTruthy();
  // Stejný obrys a průchozí prostor nad horní palubou jako v prohlížečové zkoušce.
  const footprint = [...hull, ...[-7, 0, 6.8].flatMap(v => [-2.65, 0, 2.65].map(u => [u, v]))];
  const count = Math.ceil(sightseeingRoute.length);
  const clearance = 5.15;
  bridges.group.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(), new Vector3(0, 1, 0), 0, clearance);
  const crossings = new Set<number>();
  for (let i = 0; i < count; i++) {
    if (i === Math.floor(count / 3) || i === Math.floor(2 * count / 3)) yield;
    const [x, z, h] = sightseeingPose(i / count);
    const c = Math.cos(h), s = Math.sin(h);
    if (bridges.deckAt(x, z) !== null && z > -280 && z < -170) crossings.add(Math.sign(c));
    for (const [u, v] of footprint) {
      const px = x + c * u + s * v, pz = z - s * u + c * v;
      const water = terrain.waterLevelAt(px, pz);
      if (terrain.water.pool(px, pz) !== pool || collision.resolve(px, pz, .7, water).hit ||
          collision.hitsBridgeNavigation(px, pz, .7, water, clearance)) {
        throw new Error(`Trasa mimo volný plavební profil u ${px}, ${pz}`);
      }
      if (v === 0 && bridges.deckAt(px, pz) !== null) {
        ray.ray.origin.set(px, water, pz);
        if (ray.intersectObject(bridges.group, true).length) throw new Error(`Nízký podjezd u ${px}, ${pz}`);
      }
    }
  }
  // Mánesův most musí trasa skutečně podplout v obou směrech.
  expect(crossings).toEqual(new Set([-1, 1]));
}, { setupSteps: 2 });
