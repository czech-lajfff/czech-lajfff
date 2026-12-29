import { describe, expect, it, vi } from 'vitest';
import { STATUES_LOAD_DIST, statuesWithin } from '../../src/world/charlesFiguresLoad';
import { waitForTravel } from '../../src/world/waitForTravel';

const world = { travelReady: () => true, travelFailed: () => false, update: () => {} };

describe('sochy Karlova mostu až u mostu', () => {
  it('od startu na Staroměstském náměstí se nestahují, u mostu ano', () => {
    const tower = [{ x: -570, z: 140 }];
    expect(statuesWithin(tower, 0, 0, STATUES_LOAD_DIST)).toBe(false);
    expect(statuesWithin(tower, -200, 100, STATUES_LOAD_DIST)).toBe(true);
  });

  it('přesun počká na doplňky cíle, ale nejvýš 2 s', async () => {
    let done = false;
    await waitForTravel({ ...world, travelExtra: async () => { done = true; } }, 0, 0, 45);
    expect(done).toBe(true);
    vi.useFakeTimers();
    const slow = waitForTravel({ ...world, travelExtra: () => new Promise(() => {}) }, 0, 0, 45);
    await vi.advanceTimersByTimeAsync(2000);
    await expect(slow).resolves.toBe(true);
    vi.useRealTimers();
  });
});
