import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GardenRepaint, gardenPatches, PATCH_PX } from '../../src/world/overviewGardens';
import { writeAlpha } from '../../src/world/groundShade';

const garden = (x: number, z: number) => ({ tint: 0, p: Float32Array.of(x, z, x + 10, z, x + 10, z + 10) });
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('po výpadku zkouší přehled znovu a po návratu sítě hned', async () => {
  const painted = vi.fn();
  let online = false;
  const load = vi.fn(async () => { if (!online) throw new Error('bez sítě'); return [garden(0, 0)]; });
  const repaint = new GardenRepaint(load, async () => [painted], () => false), done = repaint.run();
  await vi.advanceTimersByTimeAsync(0);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(3900);
  expect(load).toHaveBeenCalledTimes(2);
  online = true;
  repaint.retryNow();
  await vi.advanceTimersByTimeAsync(50); // pauzy mezi kroky; plánovaný pokus by přišel až za 100 ms
  await done;
  expect(load).toHaveBeenCalledTimes(3);
  expect(painted).toHaveBeenCalledOnce();
});

it('po výpadku při čtení podkladů města nestahuje zahrady podruhé', async () => {
  const load = vi.fn(async () => [garden(0, 0)]), painted = vi.fn();
  const steps = vi.fn(async () => [painted]).mockRejectedValueOnce(new Error('bez sítě'));
  const done = new GardenRepaint(load, steps, () => false).run();
  await vi.advanceTimersByTimeAsync(2100);
  await done;
  expect(load).toHaveBeenCalledOnce();
  expect(painted).toHaveBeenCalledOnce();
});

it('dlaždice mají přednost: dokud se načítají, dílky čekají, a mezi dílky se worker dostane ke zprávám', async () => {
  const log: string[] = [];
  let busy = true;
  const done = new GardenRepaint(async () => [], async () => ['a', 'b'].map((name) => () => {
    log.push(name);
    setTimeout(() => { log.push('zpráva'); }, 0);
  }), () => busy).run();
  await vi.advanceTimersByTimeAsync(5000);
  expect(log).toEqual([]);
  busy = false;
  await vi.advanceTimersByTimeAsync(100);
  await done;
  expect(log).toEqual(['a', 'zpráva', 'b', 'zpráva']);
});

it('maluje jen dílky, do kterých zasahuje zahrada', () => {
  const rect = { minX: -1024, minZ: -1024, maxX: 1024, maxZ: 1024 }, layers = { areas: [], roads: [], rails: [], buildings: [] };
  const at = (...shapes: ReturnType<typeof garden>[]) => gardenPatches({ layers, rect, px: 2048 }, shapes).map(({ x, y }) => [x, y]);
  expect(at(garden(-1000, -1000))).toEqual([[0, 0]]);
  expect(at(garden(-5, 600))).toEqual([[PATCH_PX, 3 * PATCH_PX], [2 * PATCH_PX, 3 * PATCH_PX]]);
  expect(at(garden(3000, 0))).toEqual([]);
});

it('zastínění dílku je stejné jako v celé textuře', () => {
  const px = 64, part = 16, n = 20, open = Float32Array.from({ length: n * n }, (_, i) => (i * 37 % 101) / 100);
  const whole = new Uint8ClampedArray(px * px * 4);
  writeAlpha(whole, px, open, n);
  for (const [ox, oy] of [[0, 0], [16, 48], [48, 32]]) {
    const patch = new Uint8ClampedArray(part * part * 4);
    writeAlpha(patch, part, open, n, px, ox, oy);
    for (let y = 0; y < part; y++) for (let x = 0; x < part; x++) expect(patch[(y * part + x) * 4 + 3]).toBe(whole[((oy + y) * px + ox + x) * 4 + 3]);
  }
});

it('podklady po obnově workeru připraví, až se nenačítají dlaždice', async () => {
  let busy = true;
  const steps = vi.fn(async () => []), done = new GardenRepaint(async () => [garden(0, 0)], steps, () => busy).run();
  await vi.advanceTimersByTimeAsync(1000);
  expect(steps).not.toHaveBeenCalled();
  busy = false;
  await vi.advanceTimersByTimeAsync(100);
  await done;
  expect(steps).toHaveBeenCalledOnce();
});
