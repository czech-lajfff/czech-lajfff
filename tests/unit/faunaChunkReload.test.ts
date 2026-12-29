import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { GameCtx } from '../../src/core/ctx';
import type { Collision } from '../../src/world/Collision';
import { Pigeons } from '../../src/city/pigeons';
import { SmallAnimals } from '../../src/city/smallAnimals';
import { StreetLamps } from '../../src/city/StreetLamps';

const park = [{ id: 7, k: 'park' as const, p: new Float32Array([1980, 1980, 2020, 1980, 2020, 2020, 1980, 2020]) }];
const wall = [{ id: 2, t: 'city_wall', h: 2, p: new Float32Array([1990, 2000, 2010, 2000, 2010, 2001, 1990, 2001]) }];

it('opakované přidání stejné dlaždice holubů nezdvojí hejno', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(2000, 2, 2000);
  const ctx = {
    scene: new THREE.Scene(), camera, player: { pos: new THREE.Vector3(2000, 0, 2000) },
    world: { isAreaLoaded: () => true },
    terrain: { heightAt: () => 0 },
    collision: { groundAt: () => ({ y: 0, water: false, bridge: false }), feetAt: () => 0, inside: () => false, resolve: () => ({ hit: false }) },
  };
  const pigeons = new Pigeons(ctx as never);
  const activity = { pigeon: 0, parkBirds: 1, corvidFeeding: 0 };
  pigeons.addChunk('4,4', park, []);
  pigeons.update(0.25, activity, []);
  const first = pigeons.mesh.count;
  expect(first).toBeGreaterThan(0);
  pigeons.addChunk('4,4', park, []);
  pigeons.update(0.25, activity, []);
  expect(pigeons.mesh.count).toBe(first);
  pigeons.removeChunk('4,4');
  pigeons.update(0.25, activity, []);
  expect(pigeons.mesh.count).toBe(0);
});

it('opakované přidání stejné dlaždice drobných savců nezdvojí stanoviště', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(2000, 3, 2000);
  const ctx = {
    scene: new THREE.Scene(), camera, player: { pos: new THREE.Vector3(2000, 0, 2000) },
    settings: { drawDistance: 1400 },
    terrain: { heightAt: () => 0, isWater: () => false },
  };
  const animals = new SmallAnimals(ctx as unknown as GameCtx);
  const sites = (animals as unknown as { sites: { query: (x: number, z: number, r: number) => unknown[] } }).sites;
  animals.addChunk('4,4', wall);
  const first = sites.query(2000, 2000, 20).length;
  expect(first).toBeGreaterThan(0);
  animals.addChunk('4,4', wall);
  expect(sites.query(2000, 2000, 20).length).toBe(first);
  animals.removeChunk('4,4');
  expect(sites.query(2000, 2000, 20).length).toBe(0);
});

it('opakované přidání světel průchodu nezdvojí zdroje', () => {
  const lamps = new StreetLamps({ addVehicleObstacles: () => {}, removeVehicleObstacles: () => {} } as unknown as Collision);
  lamps.addPassageLights('průchod', [{ x: 0, z: 0, y: 4, h: 1.3 }]);
  const first = lamps.nearby(0, 0, 3).length;
  expect(first).toBe(1);
  lamps.addPassageLights('průchod', [{ x: 0, z: 0, y: 4, h: 1.3 }]);
  expect(lamps.nearby(0, 0, 3).length).toBe(first);
});
