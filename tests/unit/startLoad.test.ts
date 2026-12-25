import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadStart, startModule, START_ATTEMPTS, START_MODULE_TIMEOUT_MS,
} from '../../src/core/startLoad';
import { retryDelay } from '../../src/world/tileRetry';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('startovní stahování s pokusy', () => {
  it('úspěšný soubor se stáhne hned napoprvé a nezůstane časovač', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValue('ok');
    await expect(loadStart('soubor', load)).resolves.toBe('ok');
    expect(load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('po chybě opakuje s rostoucí prodlevou, až třetí pokus uspěje', async () => {
    vi.useFakeTimers();
    const load = vi.fn()
      .mockRejectedValueOnce(new Error('výpadek 1'))
      .mockRejectedValueOnce(new Error('výpadek 2'))
      .mockResolvedValue('ok');
    const pending = loadStart('soubor', load);
    const result = pending.then((v) => v, (e) => e);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);

    expect(retryDelay(2)).toBeGreaterThan(retryDelay(1));
    await vi.advanceTimersByTimeAsync(retryDelay(1) - 1);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(load).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(retryDelay(2) - 1);
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(load).toHaveBeenCalledTimes(3);
    await expect(result).resolves.toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('po vyčerpání omezeného počtu pokusů předá poslední chybu', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockRejectedValue(new Error('stále offline'));
    const pending = loadStart('soubor', load);
    const result = pending.catch((e: Error) => e);
    await flush();
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    await vi.advanceTimersByTimeAsync(retryDelay(2));
    await flush();
    const error = await result;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('stále offline');
    expect(load).toHaveBeenCalledTimes(START_ATTEMPTS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pomalá odpověď doběhne v limitu bez dalšího pokusu', async () => {
    vi.useFakeTimers();
    const load = vi.fn(() => new Promise<string>((resolve) => setTimeout(() => resolve('pomalu'), 150)));
    const pending = loadStart('soubor', load, { timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(149);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBe('pomalu');
    expect(load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('zaseknutý přenos ukončí časový limit, zruší signál a další pokus uspěje', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const load = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      if (signals.length === 1) return new Promise<string>(() => {});
      return Promise.resolve('ok');
    });
    const pending = loadStart('soubor', load, { timeoutMs: 1000 });
    const result = pending.then((v) => v, (e) => e);
    await flush();
    expect(signals[0].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(999);
    await flush();
    expect(signals[0].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    await expect(result).resolves.toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dynamický import bez průběhu smí trvat nejméně 60 s a uspěje bez opakování', async () => {
    vi.useFakeTimers();
    expect(START_MODULE_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);
    let release!: (value: string) => void;
    const load = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));
    const pending = startModule('pomaly', 'modul', load, '/src/modul.ts');
    const result = pending.then((v) => v, (e: Error) => e);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    release('hotovo');
    await expect(result).resolves.toBe('hotovo');
    expect(load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('po vypršení limitu modulu se rozepsaný import neopakuje souběžně a čeká se na stejný slib', async () => {
    vi.useFakeTimers();
    let release!: (value: string) => void;
    const load = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));
    const pending = startModule('zaseknuty', 'modul', load, '/src/modul.ts');
    const result = pending.then((v) => v, (e: Error) => e);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(START_MODULE_TIMEOUT_MS);
    await flush();
    // První pokus vypršel; další pokus dostane tentýž rozepsaný import, ne nový požadavek.
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    release('hotovo');
    await expect(result).resolves.toBe('hotovo');
    expect(load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
