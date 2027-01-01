// Úhyb před hráčem: žádné skoky stranou a žádné kmitání u hrany.
import { expect, it } from 'vitest';
import type { Ped } from '../../src/city/Pedestrians';
import { pedRig } from './support/pedRig';

const DT = 1 / 30;

/** jeden chodec jde po rovném chodníku na východ od x = -6 */
function walk(drop: (z: number) => boolean, width = 2.5) {
  const rig = pedRig(0, 0);
  const { ctx, peds, inner } = rig;
  const ground = (z: number) => drop(z) ? -3 : 0;
  ctx.terrain.heightAt = (_x, z) => ground(z);
  ctx.collision.feetAt = (_x, z) => ground(z);
  ctx.collision.vehicleSegmentsNear = () => [];
  peds.addChunk('0,0', [{ id: 1, t: 'footway', w: width, p: new Float32Array([-30, 0, 30, 0]) }], []);
  for (let i = 0; i < 300 && !inner.peds.length; i++) peds.update(1 / 15);
  const walker = inner.peds[0];
  const sample = (inner as unknown as { sample(path: Ped['path'], s: number): { x: number } }).sample.bind(inner);
  const at0 = sample(walker.path, 0).x, east = sample(walker.path, 1).x > at0 ? 1 : -1;
  Object.assign(walker, { s: east > 0 ? -6 - at0 : at0 + 6, dir: east, latDir: east, lat: 0.3, x: -6, z: 0.3 * east, y: 0, gy: 0, side: 0, pause: 0, group: undefined,
    hand: undefined, dog: undefined, runner: false, travelGoal: undefined, push: undefined, latKept: undefined, speed: 1.3, walkSpeed: 1.3 });
  inner.peds.length = 0; inner.peds.push(walker); inner.timer = 1e9;
  return { ...rig, walker, east };
}

/** hráč drží metr před chodcem a přešlapuje z jedné strany na druhou, jako když jde davem proti němu */
function run(rig: ReturnType<typeof walk>, sway: number) {
  const { ctx, peds, walker, east } = rig;
  Object.assign(ctx, { outdoors: true });
  ctx.player.mode = 'foot';
  let most = 0, turns = 0, way = 0, low = 0, still = 0, longest = 0;
  for (let i = 0; i < 30 * 20; i++) {
    ctx.player.pos.set(walker.x + east, 0, walker.z + (Math.floor(i / 3) % 2 ? sway : -sway));
    const x0 = walker.x, z0 = walker.z;
    peds.update(DT);
    const moved = Math.hypot(walker.x - x0, walker.z - z0);
    most = Math.max(most, moved);
    const step = walker.z - z0;
    if (Math.abs(step) > 0.02) { if (way && Math.sign(step) !== way) turns++; way = Math.sign(step); }
    low = Math.min(low, walker.y);
    still = moved < 0.002 ? still + DT : 0;
    longest = Math.max(longest, still);
  }
  return { most, turns, low, longest };
}

it('před přešlapujícím hráčem chodec neskáče ani nekmitá', () => {
  const r = run(walk(() => false), 0.3);
  expect(r.most).toBeLessThan(0.11);
  expect(r.turns).toBeLessThanOrEqual(3);
});

it('u hrany chodec drží stranu, nekmitá, nespadne a dlouho nestojí', () => {
  for (const edge of [1, -1]) {
    const r = run(walk((z) => z * edge > 1.1), 0.3);
    expect(r.most, `hrana ${edge}`).toBeLessThan(0.11);
    expect(r.turns, `hrana ${edge}`).toBeLessThanOrEqual(6);
    expect(r.low, `hrana ${edge}`).toBeGreaterThan(-0.5);
    expect(r.longest, `hrana ${edge}`).toBeLessThan(5);
  }
});

it('ani dlouhé odsunutí chodce nepřenese skokem nebo skrz zábradlí', () => {
  for (const fence of [false, true]) {
    const { ctx, peds, walker } = walk(() => false);
    if (fence) ctx.collision.rayDistance = () => 0.2;
    // překážka, která chodce odsouvá o několik metrů
    peds.setSoftObstacles([{ x: walker.x + 0.2, y: 0, z: walker.z + 0.1, radius: 5 }]);
    const x = walker.x, z = walker.z;
    peds.update(DT);
    expect(Math.hypot(walker.x - x, walker.z - z), `zábradlí ${fence}`).toBeLessThan(fence ? 1e-9 : 0.11);
  }
});

it('před zábradlím, za kterým leží jeho stopa, chodec neuvázne', () => {
  const { ctx, peds, walker } = walk(() => false, 4);
  // kdo vyjde z úzkého pásu, toho kolize vystrčí daleko za zábradlí
  ctx.collision.resolve = (x: number, z: number) => ({ x, z: Math.abs(z) > 0.5 ? z + 3 * Math.sign(z) : z, hit: Math.abs(z) > 0.5, nx: 0, nz: 0 });
  ctx.collision.rayDistance = (ax: number, az: number, bx: number, bz: number) => Math.abs(bz) > 0.5 ? 0 : Math.hypot(bx - ax, bz - az);
  walker.lat = 1.2;
  peds.setSoftObstacles([]);
  const x = walker.x;
  let worst = 0;
  for (let i = 0; i < 300; i++) { peds.update(DT); worst = Math.max(worst, Math.abs(walker.z)); }
  expect(worst, 'za zábradlí').toBeLessThanOrEqual(0.5);
  expect(Math.abs(walker.x - x), 'ušel').toBeGreaterThan(3);
});
