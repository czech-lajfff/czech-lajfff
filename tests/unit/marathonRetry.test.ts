import { afterEach, expect, it, vi } from 'vitest';
import { Marathon } from '../../src/attractions/Marathon';
import type { Attractions } from '../../src/attractions/Attractions';
import { retryDelay } from '../../src/world/tileRetry';

function fakeAttractions(): Attractions {
  return {
    deps: {
      dress: () => ({ temp: 16, month: 5 }),
      roadGraph: () => null,
      setEventRoadClosures: vi.fn(),
    },
    ctx: {
      world: { onTileUnloaded: [], tilesNear: () => [] },
      player: { pos: { x: 0, y: 0, z: 0 }, mode: 'foot' },
      hud: { notify: vi.fn(), dialog: vi.fn() },
      offerInteraction: vi.fn(),
    },
    day: { y: 2026, m: 5, d: 3 },
    hour: 9,
  } as unknown as Attractions;
}

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('po selhání stahování trasy zkouší maraton znovu s rostoucí prodlevou, ne každý snímek', async () => {
  vi.useFakeTimers();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const load = vi.fn<() => Promise<never>>().mockRejectedValue(new Error('trasa nedostupná'));
  const marathon = new Marathon(fakeAttractions(), load as never);

  marathon.update(0);
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledTimes(1);

  marathon.update(0);
  marathon.update(0);
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledTimes(1);

  const first = retryDelay(1);
  const second = retryDelay(2);
  expect(second).toBeGreaterThan(first);
  await vi.advanceTimersByTimeAsync(first - 1);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(load).toHaveBeenCalledTimes(2);
  expect(error).toHaveBeenCalledTimes(2);

  await vi.advanceTimersByTimeAsync(second - 1);
  expect(load).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  await flush();
  expect(load).toHaveBeenCalledTimes(3);
  expect(error).toHaveBeenCalledTimes(3);
});
