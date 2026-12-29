import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchFoodPlaces } from '../../src/auto/AutoWatch';
import { withModelDeadline } from '../../src/attractions/HelicopterTour';
import { FloodScenario } from '../../src/sim/FloodScenario';
import { SideFiles } from '../../src/world/gardens';
import { WorldStream } from '../../src/world/WorldStream';
import { UltraTrees } from '../../src/world/ultra/green/UltraTrees';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const never = () => new Promise<Response>(() => {});
const hangingBody = () => new Response(new ReadableStream({ start() {} }));

describe('odolnost proti visící síti a chybám workerů', () => {
  it('food-places: visící hlavička i tělo skončí null po lhůtě, další pokus projde', async () => {
    vi.useFakeTimers();
    const first = fetchFoodPlaces('http://localhost/food-places.json', 50, never);
    await vi.advanceTimersByTimeAsync(100);
    expect(await first).toBeNull();

    const body = fetchFoodPlaces('http://localhost/food-places.json', 50, async () => hangingBody());
    await vi.advanceTimersByTimeAsync(100);
    expect(await body).toBeNull();

    const valid = { version: 1, cafe: [], restaurant: [], pub: [], fast_food: [] };
    const ok = await fetchFoodPlaces('http://localhost/food-places.json', 50, async () =>
      new Response(JSON.stringify(valid), { status: 200 }));
    expect(ok).toEqual({ cafe: [], restaurant: [], pub: [], fast_food: [] });
  });

  it('muzeum Florenc (readTileData): visící přenos vyhodí chybu a smaže klíč z cache, další pokus projde', async () => {
    vi.useFakeTimers();
    const cache = new Map<string, Promise<unknown>>();
    const ctx = {
      tiles: new Map(),
      readTileCache: cache,
      dataBaseUrl: new URL('http://localhost/data/'),
      roofHeights: Promise.resolve(),
      withRoofHeights: (t: unknown) => t,
    };
    const rawTile = new Uint8Array(readFileSync('public/data/world/t_0_-1.bin'));
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce(never)
      .mockResolvedValueOnce(new Response(rawTile, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const p1 = (WorldStream.prototype as unknown as { readTileData(tx: number, tz: number): Promise<unknown> }).readTileData.call(ctx, 0, -1);
    const rejected1 = expect(p1).rejects.toThrow(/vypršel časový limit/);
    await vi.advanceTimersByTimeAsync(16_000);
    await rejected1;
    expect(cache.size).toBe(0);

    const tile = await (WorldStream.prototype as unknown as { readTileData(tx: number, tz: number): Promise<{ tx: number; tz: number }> }).readTileData.call(ctx, 0, -1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(tile.tx).toBe(0);
    expect(tile.tz).toBe(-1);
  });

  it('vrtulník (withModelDeadline): visící import vyprší, další pokus projde', async () => {
    vi.useFakeTimers();
    const p = withModelDeadline(() => new Promise<string>(() => {}), 50);
    const rejected = expect(p).rejects.toThrow(/vypršela lhůta/);
    await vi.advanceTimersByTimeAsync(100);
    await rejected;

    await expect(withModelDeadline(async () => 'ok', 50)).resolves.toBe('ok');
  });

  it('gardens SideFiles: chyba nebo visící index.json se neuloží natrvalo, po prodlevě se načte', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce(never)
      .mockResolvedValueOnce(new Response(JSON.stringify({ tiles: [[1, 2]] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([7]).buffer, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const files = new SideFiles('http://localhost/gardens/', (tx, tz) => `${tx}_${tz}.bin`, async (b) => b.byteLength, 50, 50);
    const first = files.read(1, 2);
    await vi.advanceTimersByTimeAsync(100);
    expect(await first).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2500);
    expect(await files.read(1, 2)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gardens SideFiles: platný prázdný index.json se uloží a znovu se nestahuje', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ tiles: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const files = new SideFiles('http://localhost/gardens/', (tx, tz) => `${tx}_${tz}.bin`, async (b) => b.byteLength, 50, 50);
    expect(await files.read(1, 2)).toBeUndefined();
    expect(await files.read(3, 4)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('FloodScenario: po chybě workeru ho ukončí, vynuluje a s prodlevou založí znovu s posledním požadavkem', async () => {
    vi.useFakeTimers();
    const workers: { terminated: boolean; posted: unknown[]; onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: { preventDefault(): void }) => void) | null; terminate(): void; postMessage(m: unknown): void }[] = [];
    vi.stubGlobal('Worker', class {
      terminated = false;
      posted: unknown[] = [];
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: { preventDefault(): void }) => void) | null = null;
      constructor() { workers.push(this); }
      postMessage(m: unknown) { this.posted.push(m); }
      terminate() { this.terminated = true; }
    });

    const host = Object.assign(Object.create(FloodScenario.prototype), {
      active: true,
      worker: null,
      workerBusy: false,
      workerFails: 0,
      retryTimer: null,
      pending: null,
      lastRequest: { id: 7, levels: [0, 1] },
      latestRequestId: 7,
      panelStatus: '',
      terrainData: { heights: new Float32Array(1) },
      river: { bbox: [0, 0, 1, 1], cell: 1, nx: 1, nz: 1, labels: new Uint8Array(1), levels: new Float32Array(2) },
      layer: { apply: vi.fn() },
      renderPanel: vi.fn(),
      updateReadout: vi.fn(),
    });
    host.installWorker();
    expect(workers).toHaveLength(1);
    workers[0].onerror?.({ preventDefault() {} });
    expect(workers[0].terminated).toBe(true);
    expect(host.worker).toBeNull();
    expect(host.workerBusy).toBe(false);

    await vi.advanceTimersByTimeAsync(2500);
    expect(workers).toHaveLength(2);
    expect(workers[1].posted.some((m) => (m as { t?: string; id?: number }).t === 'compute' && (m as { id?: number }).id === 7)).toBe(true);

    workers[1].onmessage?.({ data: { t: 'error', message: 'boom' } } as MessageEvent);
    expect(workers[1].terminated).toBe(true);
    expect(host.worker).toBeNull();
    await vi.advanceTimersByTimeAsync(4500);
    expect(workers).toHaveLength(3);
  });

  it('UltraTrees: chyba workeru vyprázdní wanted a další požadavek druh znovu odešle', () => {
    const workers: { terminated: boolean; posted: unknown[]; onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: { preventDefault(): void }) => void) | null; terminate(): void; postMessage(m: unknown): void }[] = [];
    vi.stubGlobal('Worker', class {
      terminated = false;
      posted: unknown[] = [];
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: { preventDefault(): void }) => void) | null = null;
      constructor() { workers.push(this); }
      postMessage(m: unknown) { this.posted.push(m); }
      terminate() { this.terminated = true; }
    });
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const trees = Object.assign(Object.create(UltraTrees.prototype), {
      worker: null,
      wanted: new Set<string>(),
      fails: 0,
      retry: 0,
    });
    trees.request('lipa');
    expect(trees.wanted.has('lipa')).toBe(true);
    workers[0].onerror?.({ preventDefault() {} });
    expect(workers[0].terminated).toBe(true);
    expect(trees.wanted.size).toBe(0);

    now += 5000;
    trees.request('lipa');
    expect(workers).toHaveLength(2);
    expect(trees.wanted.has('lipa')).toBe(true);
    expect(workers[1].posted).toEqual([{ t: 'kind', kind: 'lipa' }]);
  });
});
