import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  START_IDLE_MS, SUPPLEMENT_IDLE_MS, startFetchBuffer, startFetchJson, startFetchSupplement, startManifest,
} from '../../src/core/startResources';
import { FORMAT_VERSION } from '../../src/data/worldCodec.mjs';
import { retryDelay } from '../../src/world/tileRetry';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const bytes = new Uint8Array([1, 2, 3, 4]);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const cases = [
  {
    name: 'index.json',
    call: (fetchImpl: typeof fetch) => startManifest('/data/', 'index dlaždic', () => {}, fetchImpl),
    body: () => new Response(JSON.stringify({ version: FORMAT_VERSION })),
    expect: (value: unknown) => expect(value).toMatchObject({ version: FORMAT_VERSION }),
  },
  {
    name: 'terrain.bin',
    call: (fetchImpl: typeof fetch) => startFetchBuffer('/data/terrain.bin', 'terén', fetchImpl),
    body: () => new Response(bytes.slice()),
    expect: (value: unknown) => expect(new Uint8Array(value as ArrayBuffer)).toEqual(bytes),
  },
  {
    name: 'world/base.bin',
    call: (fetchImpl: typeof fetch) => startFetchBuffer('/data/world/base.bin', 'mapa Prahy', fetchImpl),
    body: () => new Response(bytes.slice()),
    expect: (value: unknown) => expect(new Uint8Array(value as ArrayBuffer)).toEqual(bytes),
  },
  {
    name: 'transit.json',
    call: (fetchImpl: typeof fetch) => startFetchJson<{ version: number }>('/data/transit.json', 'jízdní řády PID', 'default', fetchImpl),
    body: () => new Response(JSON.stringify({ version: 7 })),
    expect: (value: unknown) => expect(value).toEqual({ version: 7 }),
  },
] as const;

describe('soubory při startu hry', () => {
  it.each(cases)('$name: po dvou výpadcích se zopakuje s prodlevou a potřetí se načte', async ({ call, body, expect: check }) => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(body());
    const pending = Promise.resolve(call(fetchImpl as unknown as typeof fetch)) as Promise<unknown>;
    const result = pending.then((v) => v, (e) => e);
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(retryDelay(2));
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    check(await result);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(cases)('$name: po třech výpadcích skončí chybou', async ({ call }) => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('stále offline'));
    const pending = Promise.resolve(call(fetchImpl as unknown as typeof fetch)) as Promise<unknown>;
    const result = pending.catch((e: Error) => e);
    await flush();
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    await vi.advanceTimersByTimeAsync(retryDelay(2));
    await flush();
    expect(await result).toBeInstanceOf(Error);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('nečinné hlavičky vyprší, přeruší se a druhý pokus uspěje', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => {
      signals.push(init!.signal!);
      if (signals.length === 1) return new Promise<Response>(() => {});
      return Promise.resolve(new Response(bytes.slice()));
    });
    const pending = startFetchBuffer('/data/terrain.bin', 'terén', fetchImpl as unknown as typeof fetch);
    const result = pending.then((v) => v, (e) => e);
    await flush();
    expect(signals[0].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(START_IDLE_MS);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(new Uint8Array((await result) as ArrayBuffer)).toEqual(bytes);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pomalé, ale trvalé stahování 60 s uspěje bez opakování', async () => {
    vi.useFakeTimers();
    const chunks = 60;
    const stream = new ReadableStream<Uint8Array>({
      start(stream) {
        let i = 0;
        const next = () => {
          stream.enqueue(new Uint8Array([i % 256]));
          i++;
          if (i >= chunks) stream.close();
          else setTimeout(next, 1000);
        };
        setTimeout(next, 1000);
      },
    });
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(stream));
    const pending = startFetchBuffer('/data/terrain.bin', 'terén', fetchImpl as unknown as typeof fetch);
    const result = pending.then((v) => v, (e) => e);
    await flush();
    for (let elapsed = 1000; elapsed <= 60_000; elapsed += 1000) {
      await vi.advanceTimersByTimeAsync(1000);
      await flush();
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
    const value = await result;
    expect(value).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(value as ArrayBuffer)).toHaveLength(chunks);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('hlavičky i další kus těla obnoví lhůtu, takže pomalejší přenos přes 10 s projde napoprvé', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(() => new Promise<Response>((resolve) => {
      setTimeout(() => {
        const stream = new ReadableStream<Uint8Array>({
          start(stream) {
            setTimeout(() => { stream.enqueue(new Uint8Array([1, 2])); stream.close(); }, 8000);
          },
        });
        resolve(new Response(stream));
      }, 8000);
    }));
    const pending = startFetchBuffer('/data/terrain.bin', 'terén', fetchImpl as unknown as typeof fetch);
    const result = pending.then((v) => v, (e) => e);
    await flush();
    await vi.advanceTimersByTimeAsync(7999);
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    await vi.advanceTimersByTimeAsync(7999);
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(new Uint8Array((await result) as ArrayBuffer)).toEqual(new Uint8Array([1, 2]));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('zastavené tělo se po limitu nečinnosti zruší, zopakuje a druhý pokus uspěje', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => {
      signals.push(init!.signal!);
      if (signals.length === 1) {
        const stream = new ReadableStream<Uint8Array>({
          start(stream) {
            setTimeout(() => stream.enqueue(new Uint8Array([1])), 2000);
          },
        });
        return Promise.resolve(new Response(stream));
      }
      return Promise.resolve(new Response(bytes.slice()));
    });
    const pending = startFetchBuffer('/data/terrain.bin', 'terén', fetchImpl as unknown as typeof fetch);
    const result = pending.then((v) => v, (e) => e);
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(signals[0].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(START_IDLE_MS - 1);
    await flush();
    expect(signals[0].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(new Uint8Array((await result) as ArrayBuffer)).toEqual(bytes);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('doplněk s pomalým průběžným tělem delším než limit se načte bez opakování', async () => {
    vi.useFakeTimers();
    const payload = new TextEncoder().encode('{"a":1}');
    const stream = new ReadableStream<Uint8Array>({
      start(stream) {
        let at = 0;
        const next = () => {
          stream.enqueue(payload.slice(at, at + 1));
          at++;
          if (at >= payload.length) stream.close();
          else setTimeout(next, 2000);
        };
        setTimeout(next, 2000);
      },
    });
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(stream));
    const pending = startFetchSupplement('/data/transit-osm.json', fetchImpl as unknown as typeof fetch);
    const result = pending.then((v) => v, (e) => e);
    for (let i = 0; i < payload.length; i++) {
      await vi.advanceTimersByTimeAsync(2000);
      await flush();
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
    expect(await result).toEqual({ a: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('doplněk se zastaveným tělem se zopakuje a druhý pokus vrátí data', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => {
      signals.push(init!.signal!);
      if (signals.length === 1) {
        const stream = new ReadableStream<Uint8Array>({ start() {} });
        return Promise.resolve(new Response(stream));
      }
      return Promise.resolve(new Response('{"ok":true}'));
    });
    const pending = startFetchSupplement('/data/transit-osm.json', fetchImpl as unknown as typeof fetch);
    const result = pending.then((v) => v, (e) => e);
    await flush();
    await vi.advanceTimersByTimeAsync(SUPPLEMENT_IDLE_MS);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(await result).toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });
  it('doplněk, na který server neodpoví, start zdrží jen dvěma krátkými pokusy a vrátí null', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(() => new Promise<Response>(() => {}));
    const result = startFetchSupplement('/data/transit-osm.json', fetchImpl as unknown as typeof fetch);
    await vi.advanceTimersByTimeAsync(2 * SUPPLEMENT_IDLE_MS + retryDelay(1) + 100);
    await expect(result).resolves.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it('přeloží název nedostupného souboru i po vyčerpání pokusů', async () => {
  vi.useFakeTimers();
  try {
    let name = 'terén';
    const result = startFetchBuffer('terrain.bin', () => name, async () => new Response(null, { status: 503 }))
      .catch((e: Error) => e);
    await vi.runAllTimersAsync();
    const error = await result;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('terén: HTTP 503');
    name = 'terrain';
    const { startErrorText } = await import('../../src/core/startError');
    expect(startErrorText(error)).toContain('terrain: HTTP 503');
  } finally { vi.useRealTimers(); }
});
