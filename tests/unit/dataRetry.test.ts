import { afterEach, expect, it, vi } from 'vitest';
import { loadAddresses, type BuildingAddress } from '../../src/data/addresses';
import { OutdoorFitness } from '../../src/city/OutdoorFitness';
import type { GameCtx } from '../../src/core/ctx';
import { retryDelay } from '../../src/world/tileRetry';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('adresy po výpadku opakuje přes retryDelay a po obnově je vrátí', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const rows: BuildingAddress[] = [{ id: 'way/1', x: 10, z: 20, street: 'Hlavní', number: '12' }];
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) })
    .mockResolvedValueOnce(response(rows));
  vi.stubGlobal('fetch', fetchMock);
  const pending = loadAddresses();
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('addresses.json'));
  expect(warn).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(retryDelay(1) - 1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(retryDelay(2) - 1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  await expect(pending).resolves.toEqual(rows);
  expect(warn).toHaveBeenCalledTimes(2);
});

it('outdoor-fitness.json se po výpadku opakuje přes retryDelay a po obnově načte nářadí', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const payload = { version: 1, places: [{ id: 'way/1', x: 10, z: 20, heading: 0, equipment: ['parallelBars', 'fitnessBench'] }] };
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: false, status: 503, json: async () => payload })
    .mockResolvedValueOnce(response(payload));
  vi.stubGlobal('fetch', fetchMock);
  const addSegs = vi.fn();
  const ctx = {
    terrain: { heightAt: () => 10 },
    collision: { addSegs },
  } as unknown as GameCtx;
  const fitness = new OutdoorFitness(ctx);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('outdoor-fitness.json'));
  expect(fitness.equipment).toHaveLength(0);
  expect(addSegs).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(retryDelay(1) - 1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(retryDelay(2) - 1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  await fitness.ready;
  expect(fitness.equipment.length).toBeGreaterThan(0);
  expect(fitness.dirty).toBe(true);
  expect(addSegs).toHaveBeenCalledWith('outdoor-fitness', expect.any(Array));
  expect(warn).toHaveBeenCalledTimes(2);
});
