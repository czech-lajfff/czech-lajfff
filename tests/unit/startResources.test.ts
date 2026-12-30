import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  START_IDLE_MS, SUPPLEMENT_GRACE_MS, SUPPLEMENT_IDLE_MS, startFetchBuffer, startFetchJson, startFetchSupplement, startManifest, startSupplements,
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
  it('doplněk, na který server neodpoví, po třech pokusech vrátí null', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(() => new Promise<Response>(() => {}));
    const result = startFetchSupplement('/data/transit-osm.json', fetchImpl as unknown as typeof fetch);
    await vi.advanceTimersByTimeAsync(SUPPLEMENT_IDLE_MS + 2 * START_IDLE_MS + retryDelay(1) + retryDelay(2) + 3);
    await expect(result).resolves.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('doplňky vedle povinných dat startu', () => {
  const urls = ['/data/transit-osm.json', '/data/transit-ferries.json', '/data/unlit-paths.json'];
  /** Odpověď po `ms` (bez `ms` nikdy); zrušení se chová jako u skutečného fetch. */
  const server = (ms?: number) => {
    const signals: AbortSignal[] = [];
    const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      const signal = init!.signal!;
      signals.push(signal);
      const timer = ms === undefined ? undefined : setTimeout(() => resolve(new Response('{"ok":true}')), ms);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); });
    }));
    return { fetchImpl: fetchImpl as unknown as typeof fetch & typeof fetchImpl, signals };
  };
  const after = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

  it('rychlá síť: jeden požadavek na soubor a žádné čekání navíc', async () => {
    vi.useFakeTimers();
    const { fetchImpl } = server(10);
    const done = vi.fn();
    void startSupplements(urls, after(20), fetchImpl).then(done);
    await vi.advanceTimersByTimeAsync(20);
    expect(done).toHaveBeenCalledWith([{ ok: true }, { ok: true }, { ok: true }]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('doplněk pomalý 6 s projde druhým pokusem, když povinná data trvají aspoň 8 s', async () => {
    vi.useFakeTimers();
    const { fetchImpl } = server(6000);
    const result = startSupplements(urls, after(9000), fetchImpl);
    await vi.advanceTimersByTimeAsync(SUPPLEMENT_IDLE_MS + 1 + retryDelay(1) + 6000);
    expect(await result).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(fetchImpl).toHaveBeenCalledTimes(6);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('zaseknutý první požadavek při povinných datech za 1 s zachrání druhý pokus', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn()
      .mockImplementationOnce((_url: unknown, init: RequestInit) => new Promise<Response>((_, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
      }))
      .mockImplementation(async () => new Response('{"ok":true}'));
    const result = startSupplements(urls.slice(0, 1), after(1000), fetchImpl as unknown as typeof fetch);
    await vi.advanceTimersByTimeAsync(SUPPLEMENT_IDLE_MS + 1 + retryDelay(1));
    expect(await result).toEqual([{ ok: true }]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([408, 429, 500, 503, 524])('po HTTP %i se čte znovu', async status => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status })).mockResolvedValueOnce(new Response('{"ok":true}'));
    const result = startFetchSupplement(urls[0], fetchImpl as unknown as typeof fetch);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    expect(await result).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([404, 501])('HTTP %i je trvalá chyba', async status => {
    const fetchImpl = vi.fn(async () => new Response(null, { status }));
    expect(await startFetchSupplement(urls[0], fetchImpl as unknown as typeof fetch)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  // povinná data za 1 s: platí 10 s od začátku; za 12 s: 4 s po nich
  it.each([[1000, START_IDLE_MS], [8000, 8000 + SUPPLEMENT_GRACE_MS], [12_000, 12_000 + SUPPLEMENT_GRACE_MS]])(
    'mrtvý doplněk při povinných datech za %i ms skončí v čase %i ms', async (required, end) => {
      vi.useFakeTimers();
      const { fetchImpl, signals } = server();
      const done = vi.fn();
      void startSupplements(urls, after(required), fetchImpl).then(done);
      await vi.advanceTimersByTimeAsync(end - 1);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toHaveBeenCalledWith([null, null, null]);
      expect(signals.every(signal => signal.aborted)).toBe(true);
      const calls = fetchImpl.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchImpl).toHaveBeenCalledTimes(calls);
      expect(vi.getTimerCount()).toBe(0);
    });

  it('po selhání povinných dat doplňky hned skončí', async () => {
    vi.useFakeTimers();
    const { fetchImpl, signals } = server();
    const required = Promise.reject(new Error('mapa'));
    required.catch(() => {});
    expect(await startSupplements(urls, required, fetchImpl)).toEqual([null, null, null]);
    expect(signals.every(signal => signal.aborted)).toBe(true);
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
