import { afterEach, expect, it, vi } from 'vitest';
import { waitForPhotoReady } from '../lib/photo-ready.mjs';

afterEach(() => vi.unstubAllGlobals());

function scene() {
  const area = { missing: [], placeholders: [], pendingApply: 0 };
  const image = { width: 1 };
  const world = { lodDone: true, loadRadius: 500, measurementStatus: vi.fn(() => area) };
  const terrain = { uploading: false, uniforms: { uOverview: { value: { image } } } };
  vi.stubGlobal('window', { game: { player: { pos: { x: 3, z: 7 } }, world, terrain } });
  const page = { evaluate: (fn, radius) => fn(radius), waitForTimeout: vi.fn() };
  return { area, image, world, terrain, page };
}

it('ruční smyčka počká na přehled i poslední přenos a mezi dávkami vrátí řízení', async () => {
  const { page, image, world, terrain } = scene();
  let steps = 0;
  await waitForPhotoReady(page, { step: () => {
    image.width = 4096;
    terrain.uploading = ++steps === 1;
    if (steps > 2) throw new Error('Zbytečný krok');
  } });
  expect(page.waitForTimeout).toHaveBeenCalledTimes(2);
  expect(world.measurementStatus).toHaveBeenCalledWith(3, 7, 500);
});

it('při vypršení limitu vypíše poslední překážky i v zastaveném kroku', async () => {
  const { page, area, world } = scene();
  world.lodDone = false;
  area.missing.push('2,4');
  area.placeholders.push('3,1');
  area.pendingApply = 1;
  await expect(waitForPhotoReady(page, { radius: 110, timeoutMs: 20, step: () => new Promise(() => {}) }))
    .rejects.toThrow(/přehled domů.*přehled země.*2,4.*3,1.*instalace/);
  expect(world.measurementStatus).toHaveBeenCalledWith(3, 7, 110);
});
