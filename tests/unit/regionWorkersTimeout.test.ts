import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeRegionBuildings } from '../../src/data/regionBuildingsCodec.mjs';

const rect = { minX: 0, minZ: 0, maxX: 1, maxZ: 1 };
const terrain = { x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, heights: new Float32Array(4), waterLevelAsl: 0 };

/** odpověď posílající tělo v kusech; celková doba je `chunks * intervalMs`. */
function chunked(bytes: Uint8Array, chunks: number, intervalMs: number): Response {
  return new Response(new ReadableStream<Uint8Array>({
    start(stream) {
      for (let i = 0; i < chunks; i++) {
        setTimeout(() => {
          const from = Math.floor(i * bytes.length / chunks), to = Math.floor((i + 1) * bytes.length / chunks);
          stream.enqueue(bytes.slice(from, to));
          if (i === chunks - 1) stream.close();
        }, intervalMs * (i + 1));
      }
    },
  }));
}

let posts: unknown[];
let worker: { postMessage: (m: unknown, transfer?: Transferable[]) => void; onmessage?: (e: MessageEvent) => unknown };
let signals: AbortSignal[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  posts = [];
  signals = [];
  worker = { postMessage: (m) => { posts.push(m); } };
  vi.stubGlobal('self', worker);
  vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
    if (init?.signal) signals.push(init.signal);
    return new Promise<Response>(() => {});
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('časový limit fetch ve workeru okolí', () => {
  it('regionWorker přeruší visící stažení textury i linií a pošle chybu', async () => {
    await import('../../src/world/regionWorker');
    const pending = worker.onmessage!({ data: { pngUrl: '/region/landcover.png', linesUrl: '/region/lines.bin', rect, px: 1 } } as MessageEvent);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(posts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => s.aborted)).toBe(true);
    expect(posts).toEqual([expect.objectContaining({ t: 'error', message: expect.stringMatching(/Vypršel čas/) })]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('regionBuildingsWorker přeruší visící stažení buildings.bin a pošle chybu', async () => {
    await import('../../src/world/regionBuildingsWorker');
    const pending = worker.onmessage!({ data: { t: 'init', url: '/region/buildings.bin', city: terrain, region: terrain } } as MessageEvent);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(posts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(true);
    expect(posts).toEqual([expect.objectContaining({ t: 'error', message: expect.stringMatching(/Vypršel čas/) })]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('regionBuildingsWorker zvládne pomalé trvalé stahování 90 s s daty po 10 s', async () => {
    const bytes = encodeRegionBuildings({ tile: 1000, x0: 0, z0: 0, ntx: 1, ntz: 1, tiles: [] });
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return chunked(bytes, 9, 10_000);
    });
    await import('../../src/world/regionBuildingsWorker');
    const pending = worker.onmessage!({ data: { t: 'init', url: '/region/buildings.bin', city: terrain, region: terrain } } as MessageEvent);
    await vi.advanceTimersByTimeAsync(90_000);
    await pending;
    expect(posts.some(m => (m as { t: string }).t === 'progress')).toBe(true);
    expect(posts.at(-1)).toEqual(expect.objectContaining({ t: 'ready', buildings: 0 }));
    expect(posts.some(m => (m as { t: string }).t === 'error')).toBe(false);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('regionWorker počítá lhůtu od posledního kusu těla a po zastavení pošle chybu', async () => {
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return new Response(new ReadableStream<Uint8Array>({
        start(stream) { setTimeout(() => stream.enqueue(new Uint8Array([1])), 10_000); },
      }));
    });
    await import('../../src/world/regionWorker');
    const pending = worker.onmessage!({ data: { pngUrl: '/region/landcover.png', linesUrl: '/region/lines.bin', rect, px: 1 } } as MessageEvent);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(posts.some(m => (m as { t: string }).t === 'error')).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(posts.filter(m => (m as { t: string }).t === 'progress').length).toBeGreaterThanOrEqual(4);
    expect(posts.at(-1)).toEqual(expect.objectContaining({ t: 'error', message: expect.stringMatching(/Vypršel čas/) }));
    expect(signals.every(s => s.aborted)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
