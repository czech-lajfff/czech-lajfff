import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadStartupModules, STARTUP_MODULE_NAMES, type StartupModuleName } from '../../src/core/startupModules';
import { retryDelay } from '../../src/world/tileRetry';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function fakeValue(name: StartupModuleName, variant: string) {
  switch (name) {
    case 'AirportSystem': return { AirportSystem: variant };
    case 'Attractions': return { Attractions: variant };
    case 'Interiors': return { Interiors: variant };
    case 'InteriorCrowd': return { InteriorCrowd: variant };
    case 'Places': return { Places: variant };
    case 'Lodging': return { Lodging: variant };
    case 'MallVisit': return { MallVisit: variant };
    case 'transportMuseum': return { registerTransportMuseum: variant };
    case 'Climbing': return { Climbing: variant };
  }
}

function fakeLoaders(failName: StartupModuleName, failTimes: number) {
  const counts = new Map<StartupModuleName, number>();
  const overrides = {} as Record<StartupModuleName, () => Promise<unknown>>;
  for (const name of STARTUP_MODULE_NAMES) {
    overrides[name] = async () => {
      const count = (counts.get(name) ?? 0) + 1;
      counts.set(name, count);
      if (name === failName && count <= failTimes) throw new Error(`${name}: offline`);
      return fakeValue(name, name === failName ? 'retry' : 'ok');
    };
  }
  return { overrides, counts };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('startovní moduly', () => {
  it.each(STARTUP_MODULE_NAMES)('chunk %s: po dvou výpadcích se zopakuje s prodlevou, ostatní se načtou jednou', async (name) => {
    vi.useFakeTimers();
    const { overrides, counts } = fakeLoaders(name, 2);
    const pending = loadStartupModules(overrides);
    const result = pending.then((v) => v, (e: Error) => e);
    await flush();
    expect(counts.get(name)).toBe(1);
    expect(STARTUP_MODULE_NAMES.filter((other) => other !== name).every((other) => counts.get(other) === 1)).toBe(true);

    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    expect(counts.get(name)).toBe(2);
    await vi.advanceTimersByTimeAsync(retryDelay(2));
    await flush();
    expect(counts.get(name)).toBe(3);
    const modules = await result;
    expect(Object.values(modules)).toContain('retry');
    expect(Object.values(modules).filter((value) => value === 'ok')).toHaveLength(STARTUP_MODULE_NAMES.length - 1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('po třech selháních skončí start chybou a ostatní kusy se neopakují', async () => {
    vi.useFakeTimers();
    const name: StartupModuleName = 'Climbing';
    const { overrides, counts } = fakeLoaders(name, 3);
    const first = loadStartupModules(overrides);
    const firstResult = first.then(() => null, (e: Error) => e);
    await flush();
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    await vi.advanceTimersByTimeAsync(retryDelay(2));
    await flush();
    expect(await firstResult).toBeInstanceOf(Error);
    expect(counts.get(name)).toBe(3);
    for (const other of STARTUP_MODULE_NAMES) if (other !== name) expect(counts.get(other)).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
