import { afterEach, expect, it, vi } from 'vitest';
import { waitForTravel } from '../../src/world/waitForTravel';

afterEach(() => vi.useRealTimers());
it('počká i na pomalé načítání delší než deset sekund', async () => {
  vi.useFakeTimers();
  let steps = 0;
  const world = { travelReady: () => steps >= 400, travelFailed: () => false, update: vi.fn(() => { steps++; }) };
  const result = waitForTravel(world, 1, 2, 80);
  await vi.advanceTimersByTimeAsync(12_100);
  expect(await result).toBe(true);
  expect(world.update).toHaveBeenCalled();
});
it('skončí ihned při trvalém selhání dlaždice', async () => {
  const world = { travelReady: () => false, travelFailed: () => true, update: vi.fn() };
  expect(await waitForTravel(world, 1, 2, 80)).toBe(false);
  expect(world.update).not.toHaveBeenCalled();
});

it('předává požadovaný poloměr do kontroly připravenosti i chyby', async () => {
  const world = { travelReady: vi.fn(() => false), travelFailed: vi.fn(() => true), update: vi.fn() };
  expect(await waitForTravel(world, 3, 4, 45)).toBe(false);
  expect(world.travelReady).toHaveBeenCalledWith(3, 4, 45);
  expect(world.travelFailed).toHaveBeenCalledWith(3, 4, 45);
});
