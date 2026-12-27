import { afterEach, expect, it, vi } from 'vitest';
import { prepareTitleBlocks } from '../../src/core/titleBlocks';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function clock() {
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
  return Date.now();
}

it('před nabídkou převezme i poslední bloky, které worker dodal v další zprávě', async () => {
  clock();
  let pending = 0, finished = false, built = 0;
  const world = {
    get lodPending() { return pending; }, get lodDone() { return finished && !pending; },
    lodFailed: false,
    pumpLod() { const n = Math.min(12, pending); built += n; pending -= n; return n; },
  };
  setTimeout(() => { pending = 24; }, 25);
  setTimeout(() => { pending += 11; finished = true; }, 100);
  const ready = prepareTitleBlocks(world, 8000);
  await vi.runAllTimersAsync();
  await ready;
  expect(built).toBe(35);
  expect(world.lodDone).toBe(true);
});

it.each([[1000, 500], [10000, 8000]])('při nedostupném workeru omezí čekání po startu za %i ms', async (ms, max) => {
  const start = clock();
  const ready = prepareTitleBlocks({ lodPending: 0, lodDone: false, lodFailed: false, pumpLod: () => 0 }, ms);
  await vi.runAllTimersAsync();
  await ready;
  expect(Date.now() - start).toBeLessThanOrEqual(max);
  expect(Date.now() - start).toBeGreaterThan(0);
});

it('na opakovaný přenos po chybě nečeká', async () => {
  const start = clock();
  await prepareTitleBlocks({ lodPending: 0, lodDone: false, lodFailed: true, pumpLod: () => 0 }, 9000);
  expect(Date.now()).toBe(start);
});
