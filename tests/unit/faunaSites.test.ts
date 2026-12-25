import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { GameCtx } from '../../src/core/ctx';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { RiverMask } from '../../src/world/river';
import { toLocal } from '../../src/geo/proj';
import { SmallAnimals } from '../../src/city/smallAnimals';
import { faunaCalendar } from '../../src/city/faunaCalendar';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(new URL('../../public/data/' + file, import.meta.url));
it('najde skutečný okraj vody na všech třech pražských stanovištích nutrií', () => {
  const river = readRiver();
  const mask = new RiverMask(decodeBase(read('world/base.bin')).water, river, river.bbox);
  const camera = new THREE.PerspectiveCamera(),
    tr = new THREE.Matrix4();
  const ctx = {
    scene: new THREE.Scene(),
    camera,
    player: { pos: new THREE.Vector3() },
    settings: { drawDistance: 1400 },
    terrain: {
      heightAt: () => 1,
      waterLevelNear: () => 1,
      isWater: mask.isWater.bind(mask),
      waterLevelAt: mask.levelAt.bind(mask),
    },
  };
  const animals = new SmallAnimals(ctx as unknown as GameCtx);
  const winter = faunaCalendar({ month: 0, day: 15, hour: 12, elevation: 13, rain: 0, snow: 0, wind: 2, temp: 1 });
  for (const [lat, lon] of [
    [50.0846, 14.4091],
    [50.0814, 14.4094],
    [50.071, 14.411],
  ]) {
    const [x, z] = toLocal(lat, lon);
    let found = false;
    for (let offset = -100; offset <= 100; offset += 25) {
      camera.position.set(x + offset, 3, z);
      animals.update(0.25, winter, false);
      if (!animals.batch.mesh.visible) continue;
      animals.batch.mesh.getMatrixAt(0, tr);
      const bx = tr.elements[12],
        bz = tr.elements[14];
      expect(Math.abs(bz - z)).toBeLessThan(0.01);
      expect(mask.isWater(bx, bz)).toBe(false);
      expect(mask.isWater(bx + 1, bz) || mask.isWater(bx - 1, bz)).toBe(true);
      found = true;
      break;
    }
    expect(found).toBe(true);
  }
  camera.position.y = 200;
  animals.update(0.25, winter, false);
  expect(animals.batch.mesh.visible).toBe(false);
});

it('kočka se objeví po západu, odběhne po zdi a s dlaždicí zmizí', () => {
  const camera = new THREE.PerspectiveCamera(),
    tr = new THREE.Matrix4();
  const player = new THREE.Vector3(-15, 0, -15);
  const ctx = {
    scene: new THREE.Scene(),
    camera,
    player: { pos: player },
    settings: { drawDistance: 1400 },
    terrain: { heightAt: () => 0, isWater: () => false },
  };
  const animals = new SmallAnimals(ctx as unknown as GameCtx);
  animals.addChunk('zed', [{ id: 2, t: 'city_wall', h: 2, p: new Float32Array([-10, 0, 10, 0, 10, 1, -10, 1]) }]);
  const c = { month: 0, day: 15, hour: 12, elevation: 13, rain: 0, snow: 0, wind: 0, temp: 1 };
  animals.update(0.25, faunaCalendar(c), false);
  expect(animals.batch.mesh.visible).toBe(false);
  const night = faunaCalendar({ ...c, hour: 22, elevation: -18 });
  animals.update(0.25, night, false);
  expect(animals.batch.mesh.visible).toBe(true);
  animals.batch.mesh.getMatrixAt(0, tr);
  const before = tr.elements.slice(12, 15);
  player.set(before[0] - 1, before[1], before[2] - 1);
  animals.update(0.25, night, false);
  animals.batch.mesh.getMatrixAt(0, tr);
  expect(tr.elements[12]).toBeGreaterThan(before[0]);
  expect(tr.elements[13]).toBeCloseTo(2);
  expect(tr.elements[14]).toBeCloseTo(before[2]);
  animals.removeChunk('zed');
  animals.update(0.25, night, false);
  expect(animals.batch.mesh.visible).toBe(false);
});
