import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadUltraBody, loadUltraTexture } from '../../src/people/ultra/ultraAssets';
import { ultraTexture } from '../../src/city/ultra/ultraTextures';
import { ULTRA_ASSET_IDLE_MS } from '../../src/render/idleAssets';
import { WorldStream } from '../../src/world/WorldStream';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const never = () => new Promise<Response>(() => {});

describe('sit-odolnost-3', () => {
  it('loadUltraBody: zaseknuté stahování skončí, nezůstane v mezipaměti a další pokus uspěje jednou', async () => {
    vi.useFakeTimers();
    const manGlb = new Uint8Array(readFileSync('public/people-ultra/man.glb')).buffer;
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce(never)
      .mockResolvedValueOnce(new Response(manGlb.slice(0), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const first = expect(loadUltraBody('man')).rejects.toThrow(/vypršel časový limit/);
    await vi.advanceTimersByTimeAsync(ULTRA_ASSET_IDLE_MS + 100);
    await first;

    // Skutečné parsování GLB běží mimo falešné časovače (`paced` používá setTimeout).
    vi.useRealTimers();
    const [a, b] = await Promise.all([loadUltraBody('man'), loadUltraBody('man')]);
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('loadUltraBody: pomalé postupující stahování GLB delší než idleMs doběhne', async () => {
    vi.useFakeTimers();
    const manGlb = new Uint8Array(readFileSync('public/people-ultra/man.glb'));
    const mid = Math.floor(manGlb.byteLength / 2);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        setTimeout(() => controller.enqueue(manGlb.subarray(0, mid)), 10_000);
        setTimeout(() => { controller.enqueue(manGlb.subarray(mid)); controller.close(); }, 20_000);
      },
    });
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const pending = loadUltraBody('woman');
    await vi.advanceTimersByTimeAsync(21_000);
    vi.useRealTimers();
    const body = await pending;
    expect(body.parts.size).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('loadUltraTexture i ultraTexture: zaseknuté skončí, pomalé doběhne, vrací obrázek z TextureLoaderu se správným flipY a uvolní blob URL', async () => {
    vi.useFakeTimers();
    const created: string[] = [];
    const revoked: string[] = [];
    const fakeImages: object[] = [];
    let failNextDecode = false;

    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:test-${created.length + 1}`;
      created.push(url);
      return url;
    });
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      revoked.push(url);
    });
    vi.stubGlobal('document', {
      createElementNS: (_ns: string, _tag: string) => {
        const listeners = new Map<string, Array<(e?: unknown) => void>>();
        const img = {
          tagName: 'IMG',
          width: 4,
          height: 4,
          addEventListener(type: string, fn: (e?: unknown) => void) {
            const list = listeners.get(type) ?? [];
            list.push(fn);
            listeners.set(type, list);
          },
          removeEventListener(type: string, fn: (e?: unknown) => void) {
            const list = listeners.get(type);
            if (!list) return;
            const idx = list.indexOf(fn);
            if (idx >= 0) list.splice(idx, 1);
          },
          set src(_value: string) {
            fakeImages.push(img);
            const event = failNextDecode ? 'error' : 'load';
            failNextDecode = false;
            queueMicrotask(() => {
              for (const fn of [...(listeners.get(event) ?? [])]) fn.call(img, event === 'error' ? new Event('error') : undefined);
            });
          },
        };
        return img;
      },
    });

    const slowStream = () => {
      let count = 0;
      return new ReadableStream<Uint8Array>({
        start(controller) {
          const send = () => {
            controller.enqueue(new Uint8Array([++count]));
            if (count === 3) controller.close();
            else setTimeout(send, 10_000);
          };
          setTimeout(send, 10_000);
        },
      });
    };

    const fetchMock = vi.fn<typeof fetch>()
      // 1. loadUltraTexture: visí
      .mockImplementationOnce(never)
      // 2. loadUltraTexture: pomalu postupuje (30 s > idleMs 15 s)
      .mockImplementationOnce(async () => new Response(slowStream(), { status: 200 }))
      // 3. ultraTexture: visí
      .mockImplementationOnce(never)
      // 4. ultraTexture: chyba dekódování -> blob URL se musí uvolnit i tak
      .mockImplementationOnce(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
      // 5. ultraTexture: pomalu postupuje (30 s > idleMs 15 s)
      .mockImplementationOnce(async () => new Response(slowStream(), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const p1 = expect(loadUltraTexture('idle-test-person', true, false)).rejects.toThrow(/vypršel časový limit/);
    await vi.advanceTimersByTimeAsync(ULTRA_ASSET_IDLE_MS + 100);
    await p1;

    const slow1a = loadUltraTexture('idle-test-person', true, false);
    const slow1b = loadUltraTexture('idle-test-person', true, false);
    await vi.advanceTimersByTimeAsync(31_000);
    const [t1a, t1b] = await Promise.all([slow1a, slow1b]);
    expect(t1a).toBe(t1b);
    expect(t1a.flipY).toBe(false);
    expect(t1a.image).toBe(fakeImages[0]);

    const p2 = expect(ultraTexture('idle-test-street', true, true)).rejects.toThrow(/vypršel časový limit/);
    await vi.advanceTimersByTimeAsync(ULTRA_ASSET_IDLE_MS + 100);
    await p2;

    failNextDecode = true;
    await expect(ultraTexture('idle-test-street', true, true)).rejects.toBeTruthy();
    expect(revoked).toEqual(['blob:test-1', 'blob:test-2']);

    const slow2a = ultraTexture('idle-test-street', true, true);
    const slow2b = ultraTexture('idle-test-street', true, true);
    await vi.advanceTimersByTimeAsync(31_000);
    const [t2a, t2b] = await Promise.all([slow2a, slow2b]);
    expect(t2a).toBe(t2b);
    expect(t2a.flipY).toBe(true);
    expect(t2a.image).toBe(fakeImages[2]);
    expect(createObjectURL).toHaveBeenCalledTimes(3);
    expect(revokeObjectURL).toHaveBeenCalledTimes(3);
    expect(revoked).toEqual(created);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('WorldStream.loadFarLamps nesmí zůstat viset po vyčerpání restartů workeru', async () => {
    const onFatal = vi.fn();
    const terminate = vi.fn();
    const ws = Object.assign(Object.create(WorldStream.prototype), {
      worker: { onerror: null, onmessage: null, onmessageerror: null, terminate, postMessage: vi.fn() },
      heartbeat: 0,
      farTimer: 0,
      stats: { errors: 0 },
      gardensSent: false,
      gardenCrashes: 0,
      detailWait: new Map(),
      ready: [],
      pendingRoads: new Map(),
      iprQueue: new Map(),
      fetching: new Set(),
      tiles: new Map(),
      requested: new Set(),
      farLampsWait: [],
      restarts: { allow: () => false },
      onFatal,
    }) as unknown as { loadFarLamps: () => Promise<Float32Array>; restart: (m: string) => void };

    const pending = ws.loadFarLamps();
    ws.restart('pád workeru');
    await expect(pending).rejects.toThrow('přehled města se nestáhl');
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(onFatal).toHaveBeenCalledWith('pád workeru');
  });
});
