// Chodec u hrany a měkká překážka: ani náhradní krok po odmítnutém úhybu nesmí překážkou projít ani spadnout.
import { expect, it } from 'vitest';
import type { Ped } from '../../src/city/Pedestrians';
import { pedRig } from './support/pedRig';

it('u hrany chodec překážkou neprojde, nespadne a otočí se', () => {
  const { ctx, peds, inner } = pedRig(0, 0);
  const ground = (z: number) => z < 0.25 ? -3 : 0;
  ctx.terrain.heightAt = (_x, z) => ground(z);
  ctx.collision.feetAt = (_x, z) => ground(z);
  ctx.collision.vehicleSegmentsNear = () => [];
  peds.addChunk('0,0', [{ id: 1, t: 'footway', w: 2.5, p: new Float32Array([-30, 0, 30, 0]) }], []);
  for (let i = 0; i < 300 && !inner.peds.length; i++) peds.update(1 / 15);
  const walker = inner.peds[0];
  expect(walker, 'žádný chodec').toBeDefined();
  const rig = inner as unknown as { sample(path: Ped['path'], s: number): { x: number; z: number } };
  const east = rig.sample(walker.path, 1).x > rig.sample(walker.path, 0).x ? 1 : -1;
  const s = east > 0 ? -3 - rig.sample(walker.path, 0).x : rig.sample(walker.path, 0).x + 3;
  Object.assign(walker, { s, dir: east, latDir: east, lat: 0.7, x: -3, z: 0.7, y: 0, gy: 0, side: 0, pause: 0, group: undefined, hand: undefined, dog: undefined,
    runner: false, travelGoal: undefined, push: undefined, latKept: undefined });
  inner.peds.length = 0; inner.peds.push(walker); inner.timer = 1e9;
  const obstacle = { x: 0, y: 0, z: 1.04, radius: 0.85 };
  peds.setSoftObstacles([obstacle]);
  let near = Infinity, low = 0, turned = false;
  for (let i = 0; i < 450; i++) {
    peds.update(1 / 15);
    near = Math.min(near, Math.hypot(walker.x - obstacle.x, walker.z - obstacle.z));
    low = Math.min(low, walker.y);
    turned ||= walker.dir !== east;
  }
  expect(near, 'od středu překážky').toBeGreaterThan(obstacle.radius);
  expect(low, 'výška').toBeGreaterThan(-0.5);
  expect(turned, 'otočil se').toBe(true);
});
