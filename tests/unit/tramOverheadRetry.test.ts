import { Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import type { LoadedTile } from '../../src/world/WorldStream';
import { retryDelay } from '../../src/world/tileRetry';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function fixture() {
  const unload: ((t: LoadedTile) => void)[] = [];
  const tile = {
    key: '0,0', tx: 0, tz: 0,
    data: { rails: [{ t: 'tram', p: [0, 0, 20, 0] }] },
  } as unknown as LoadedTile;
  const ctx = {
    terrain: { heightAt: (_x: number, z: number) => z / 10 },
    collision: { groundAt: () => ({ y: 8 }) },
    world: {
      onTileLoaded: [],
      onTileUnloaded: unload,
      forEachTile: (f: (t: LoadedTile) => void) => f(tile),
      tilesNear: () => [tile],
    },
  } as unknown as GameCtx;
  return { ctx, tile, unload };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.doUnmock('../../src/transit/tramSupportsLoader');
  vi.resetModules();
});

it('po selhání načte podpěry tramvajového vedení dalším pokusem s rostoucí prodlevou', async () => {
  vi.useFakeTimers();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const supports = { '0,0': [10, 10, 0, 0, 100, 0, 100, 0, 0] };
  const load = vi.fn<() => Promise<Record<string, number[]>>>()
    .mockRejectedValueOnce(new Error('podpěry nedostupné'))
    .mockRejectedValueOnce(new Error('podpěry nedostupné'))
    .mockResolvedValueOnce(supports);
  vi.resetModules();
  vi.doMock('../../src/transit/tramSupportsLoader', () => ({
    initialTramSupports: null,
    loadTramSupports: load,
  }));
  const { TramOverhead } = await import('../../src/transit/tramOverhead');
  const { ctx } = fixture();
  const oh = new TramOverhead(ctx);
  const poles = (oh as unknown as { poles: { count: number } }).poles;
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledTimes(1);

  const camera = new Vector3(1, 2, 1);
  oh.update(camera);
  expect(poles.count).toBe(0);

  const first = retryDelay(1);
  const second = retryDelay(2);
  expect(second).toBeGreaterThan(first);
  await vi.advanceTimersByTimeAsync(first - 1);
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(load).toHaveBeenCalledTimes(2);
  expect(error).toHaveBeenCalledTimes(2);

  await vi.advanceTimersByTimeAsync(second - 1);
  await flush();
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(load).toHaveBeenCalledTimes(3);
  oh.update(camera);
  expect(poles.count).toBeGreaterThan(0);
});
