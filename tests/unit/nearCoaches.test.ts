import { afterEach, describe, expect, it, vi } from 'vitest';
import { coachGroup, NEAR_KEEP_MS, NEAR_LOAD_M, NearCoaches } from '../../src/transit/nearCoaches';
import { COACHES } from '../../src/vehicles/ultra/coachTypes';
import type { UltraCars } from '../../src/vehicles/ultra/UltraCars';

const fake = () => {
  const source = { begin: vi.fn(), end: vi.fn() };
  return { source: () => source, frame: vi.fn(), dispose: vi.fn() };
};
const flush = () => new Promise<void>((done) => queueMicrotask(() => queueMicrotask(done)));
afterEach(() => vi.useRealTimers());

describe('podrobné vozy MHD jen v okolí', () => {
  it('články jednoho druhu sdílejí dávku', () => {
    expect(['modern-0', 'modern-1', 'train-head-0', 'train-tail-0', 'trolleyUp-1'].map(coachGroup)).toEqual(['modern', 'modern', 'train', 'train', 'trolleyUp']);
    expect(new Set(Object.keys(COACHES).map(coachGroup)).size).toBeGreaterThan(8);
  });

  it('staví až zblízka, jen jednou, a dlouho nepotřebnou dávku zahodí', async () => {
    const built = fake(), build = vi.fn(async (_group: string, _keys: string[]) => built as unknown as UltraCars);
    const near = new NearCoaches(Object.keys(COACHES), build);
    expect(near.source('modern-0', (NEAR_LOAD_M + 1) ** 2, 0)).toBeUndefined();
    expect(build).not.toHaveBeenCalled();
    expect(near.source('modern-0', 100, 0)).toBeUndefined();
    expect(near.source('modern-1', 100, 0)).toBeUndefined();
    expect(build).toHaveBeenCalledTimes(1);
    expect(build.mock.calls[0][1].every((k) => coachGroup(k) === 'modern')).toBe(true);
    await flush();
    expect(near.pending).toBe(0);
    expect(near.source('modern-1', 100, 10)).toBe(built.source());
    near.begin(10 + NEAR_KEEP_MS);
    expect(built.dispose).not.toHaveBeenCalled();
    near.begin(11 + NEAR_KEEP_MS);
    expect(built.dispose).toHaveBeenCalledTimes(1);
  });

  it('dávku dostavěnou po clear hned uvolní', async () => {
    const built = fake(), near = new NearCoaches(Object.keys(COACHES), async () => built as unknown as UltraCars);
    near.source('bus-0', 1, 0);
    near.clear();
    await flush();
    expect(built.dispose).toHaveBeenCalledTimes(1);
  });
});
