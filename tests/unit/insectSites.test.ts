import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { GameCtx } from '../../src/core/ctx';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';
import { Insects } from '../../src/city/insects';
import { faunaCalendar } from '../../src/city/faunaCalendar';
it('vybere plochy trav a květin, za noci jen rozsvícenou lampu, z vrtulníku nic', () => {
  const camera = new THREE.PerspectiveCamera(),
    scene = new THREE.Scene();
  const lamps = { on: { value: 0 }, nearbyHeads: () => [{ x: 0, y: 4, z: 0 }] };
  const insects = new Insects(
    { scene, camera, terrain: { heightAt: () => 0, isWater: () => false } } as unknown as GameCtx,
    lamps as unknown as StreetLamps,
  );
  insects.addChunk('záhon', [{ id: 1, k: 'flowerbed', p: new Float32Array([-2, -2, 2, -2, 2, 2, -2, 2]) }]);
  const summer = { month: 6, day: 12, hour: 14, elevation: 60, rain: 0, snow: 0, temp: 23, wind: 0 };
  const run = (c: typeof summer) => {
    insects.update(0.25, faunaCalendar(c), false);
    const g = insects.mesh.geometry;
    return insects.mesh.visible ? [...new Set(g.getAttribute('kind').array.slice(0, g.drawRange.count))] : [];
  };
  expect(run(summer)).toEqual([0, 1]);
  camera.position.y = 60;
  expect(run(summer)).toEqual([]);
  camera.position.y = 2;
  insects.removeChunk('záhon');
  expect(run(summer)).toEqual([]);
  const night = { ...summer, elevation: -20, hour: 23 };
  expect(run(night)).toEqual([]);
  lamps.on.value = 1;
  expect(run(night)).toEqual([3]);
  expect(run({ ...night, rain: 0.01 })).toEqual([]);
  expect(scene.children).toHaveLength(1);
});
it('můry nekrouží u svítidel průchodů, jejich výška je jen pro mapu světel', () => {
  const lamps = new StreetLamps({ addVehicleObstacles: () => {} } as unknown as Collision);
  lamps.addPassageLights('průchod', [{ x: 0, z: 0, y: 72, h: 1.3 }]);
  expect(lamps.nearbyHeads(0, 0)).toEqual([]);
  lamps.addFixed('ulice', [{ x: 5, z: 0, y: 72 }]);
  expect(lamps.nearbyHeads(0, 0)).toHaveLength(1);
});
it('opakované přidání stejné dlaždice hmyzu nezdvojí místa', () => {
  const camera = new THREE.PerspectiveCamera(),
    scene = new THREE.Scene();
  const lamps = { on: { value: 0 }, nearbyHeads: () => [] };
  const insects = new Insects(
    { scene, camera, terrain: { heightAt: () => 0, isWater: () => false } } as unknown as GameCtx,
    lamps as unknown as StreetLamps,
  );
  const bed = [{ id: 1, k: 'flowerbed' as const, p: new Float32Array([-2, -2, 2, -2, 2, 2, -2, 2]) }];
  const summer = faunaCalendar({ month: 6, day: 12, hour: 14, elevation: 60, rain: 0, snow: 0, temp: 23, wind: 0 });
  insects.addChunk('z', bed);
  insects.update(0.25, summer, false);
  const first = insects.mesh.geometry.drawRange.count;
  insects.addChunk('z', bed);
  insects.update(0.25, summer, false);
  expect(insects.mesh.geometry.drawRange.count).toBe(first);
  insects.removeChunk('z');
  insects.update(0.25, summer, false);
  expect(insects.mesh.visible).toBe(false);
});
