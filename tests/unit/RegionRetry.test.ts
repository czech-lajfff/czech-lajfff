import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeTerrain } from '../../src/data/worldCodec.mjs';
import { Region } from '../../src/world/Region';
import type { Terrain } from '../../src/world/Terrain';

const heights = encodeTerrain({ x0: 0, z0: 0, cell: 50, nx: 1, nz: 1, heights: [10], waterLevelAsl: 187 });
const data = (url: string) => url.endsWith('terrain.bin')
  ? new Response(heights.slice()) : Response.json({ plane: { y0: 20 } });

class TextureWorker {
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage!: (event: { data: unknown }) => void;
  onerror!: (event: { message: string }) => void;
  onmessageerror!: () => void;

  send() {
    const tex = { map: { close: vi.fn() }, px: 1, rgba: new ArrayBuffer(4) };
    this.onmessage({ data: { t: 'ok', tex, ms: 1 } });
    return tex;
  }
}

function setup(windowTarget?: EventTarget, texturePx?: number) {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  if (windowTarget) vi.stubGlobal('window', windowTarget);
  vi.stubGlobal('location', { href: 'https://example.test/' });
  const workers: TextureWorker[] = [];
  vi.stubGlobal('Worker', class extends TextureWorker {
    constructor() { super(); workers.push(this); }
  });
  const fetch = vi.fn(async (url: string, _init: RequestInit) => data(url));
  vi.stubGlobal('fetch', fetch);
  const terrain = { waterLevelAsl: 185, setRegion: vi.fn(), setRegionTexture: vi.fn() };
  const region = new Region(terrain as unknown as Terrain, '/data/', undefined, texturePx);
  const ready = vi.fn();
  region.onReady.push(ready);
  return { region, terrain, fetch, workers, ready };
}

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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Region.ensure', () => {
  it('start s uložením mimo město: texturu už první worker dostane v rozměru z konstruktoru', async () => {
    const { region, workers } = setup(undefined, 2048);
    const done = region.ensure();
    expect(workers[0].postMessage).toHaveBeenCalledWith(expect.objectContaining({ px: 2048 }));
    workers[0].send();
    await done;
  });


  it('sdílí každý pokus, po dvou HTTP 503 načte třetí pokus jen jednou a srovná výšky', async () => {
    const { region, terrain, fetch, workers, ready } = setup();
    for (let i = 0; i < 2; i++) {
      fetch.mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(new Response(null, { status: 503 }));
      const attempt = region.ensure();
      expect(region.ensure()).toBe(attempt);
      expect(region.state).toBe('loading');
      await expect(attempt).resolves.toBeUndefined();
      expect(region.state).toBe('error');
      expect(workers[i].terminate).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(1);
    }
    expect(ready).not.toHaveBeenCalled();
    expect(terrain.setRegion).not.toHaveBeenCalled();
    const success = region.ensure();
    expect(region.ensure()).toBe(success);
    const tex = workers[2].send();
    expect(terrain.setRegionTexture).not.toHaveBeenCalled();
    await success;
    expect(region.state).toBe('ready');
    expect(region.ensure()).toBe(success);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(
      Array(3).fill(['/data/region/terrain.bin', '/data/region/airport.json']).flat());
    expect(workers).toHaveLength(3);
    expect(workers[2].terminate).toHaveBeenCalledTimes(1);
    expect(region.heights?.heights[0]).toBe(12);
    expect(region.airport?.plane.y0).toBe(22);
    expect(region.stats.bytes).toBe(heights.byteLength);
    expect(terrain.setRegion).toHaveBeenCalledWith(region.heights);
    expect(terrain.setRegionTexture).toHaveBeenCalledWith(tex, region.rect);
    expect(region.textureReady).toBe(true);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['terrain.bin', 'hlavičky'], ['airport.json', 'hlavičky'],
    ['terrain.bin', 'tělo'], ['airport.json', 'tělo'],
  ])('omezí čekání na %s (%s), pozdní přenos ani textura nepřepíšou nový pokus', async (file, phase) => {
    const { region, terrain, fetch, workers, ready } = setup();
    // Přenos schválně ignoruje AbortSignal.
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    fetch.mockImplementation(async url => {
      if (!url.endsWith(file)) return data(url);
      if (phase === 'hlavičky') { await wait; return data(url); }
      const res = data(url);
      if (file === 'terrain.bin') res.arrayBuffer = async () => { await wait; return heights.slice().buffer; };
      else res.json = async () => { await wait; return { plane: { y0: -100 } }; };
      return res;
    });
    const first = region.ensure();
    const early = phase === 'tělo' ? workers[0].send() : null;
    await vi.advanceTimersByTimeAsync(15_000);
    await first;
    expect(region.state).toBe('error');
    expect(fetch.mock.calls.every(([, init]) => init.signal?.aborted)).toBe(true);
    expect(region.heights).toBeNull();
    expect(region.airport).toBeNull();
    expect(region.stats).toEqual({ bytes: 0, fetchMs: 0, textureMs: 0 });
    expect(region.textureReady).toBe(false);
    expect(terrain.setRegionTexture).not.toHaveBeenCalled();
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    if (early) expect(early.map.close).toHaveBeenCalledTimes(1);

    fetch.mockImplementation(async url => data(url));
    await region.ensure();
    expect(region.textureReady).toBe(false);
    const tex = workers[1].send();
    await vi.advanceTimersByTimeAsync(1);
    const { heights: grid, airport, stats } = region;
    const snapshot = { ...stats };
    release();
    const late = workers[0].send();
    await vi.advanceTimersByTimeAsync(1);
    expect(late.map.close).toHaveBeenCalledTimes(1);
    expect(region.state).toBe('ready');
    expect(region.heights).toBe(grid);
    expect(region.airport).toBe(airport);
    expect(region.stats).toEqual(snapshot);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(terrain.setRegion).toHaveBeenCalledTimes(1);
    expect(terrain.setRegionTexture).toHaveBeenCalledTimes(1);
    expect(terrain.setRegionTexture).toHaveBeenCalledWith(tex, region.rect);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['terrain.bin', 'airport.json'])('po chybě dekódování %s nezveřejní ani druhý soubor', async file => {
    const { region, terrain, fetch, workers, ready } = setup();
    fetch.mockImplementation(async url => url.endsWith(file) ? new Response('{') : data(url));
    await region.ensure();
    expect(region.state).toBe('error');
    expect(region.heights).toBeNull();
    expect(region.airport).toBeNull();
    expect(terrain.setRegion).not.toHaveBeenCalled();
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    fetch.mockImplementation(async url => data(url));
    await region.ensure();
    expect(region.state).toBe('ready');
    expect(ready).toHaveBeenCalledOnce();
    workers[1].send();
  });

  it('po chybě dat zkouší znovu po retryDelay(1) a retryDelay(2), úspěch prodlevu vynuluje', async () => {
    const { region, fetch, workers, terrain } = setup();
    let failing = 4; // dva pokusy × dva soubory
    fetch.mockImplementation(async url => failing-- > 0 ? new Response(null, { status: 503 }) : data(url));
    await region.ensure();
    expect(region.state).toBe('error');
    const afterFirst = fetch.mock.calls.length;
    expect(afterFirst).toBe(2);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetch).toHaveBeenCalledTimes(afterFirst);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(region.state).toBe('error');
    await vi.advanceTimersByTimeAsync(3_999);
    expect(fetch).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(region.state).toBe('ready');
    expect(terrain.setRegion).toHaveBeenCalledOnce();
    const tex = workers.at(-1)!.send();
    await vi.advanceTimersByTimeAsync(0);
    expect(terrain.setRegionTexture).toHaveBeenCalledWith(tex, region.rect);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('po události online zkusí data hned a úspěch zruší plánované opakování', async () => {
    const events = new EventTarget();
    const { region, fetch, workers, terrain } = setup(events);
    let failing = 2;
    fetch.mockImplementation(async url => failing-- > 0 ? new Response(null, { status: 503 }) : data(url));
    await region.ensure();
    expect(region.state).toBe('error');
    expect(vi.getTimerCount()).toBe(1);
    events.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(region.state).toBe('ready');
    expect(fetch).toHaveBeenCalledTimes(4);
    const tex = workers.at(-1)!.send();
    await vi.advanceTimersByTimeAsync(0);
    expect(terrain.setRegionTexture).toHaveBeenCalledWith(tex, region.rect);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['chyba', 'pád', 'nečitelná zpráva', 'bez odpovědi'])('volitelná textura: %s se po retryDelay zopakuje a pak uspěje', async cause => {
    const { region, terrain, workers, ready } = setup();
    await region.ensure();
    const worker = workers[0];
    if (cause === 'chyba') worker.onmessage({ data: { t: 'error', message: 'HTTP 503' } });
    if (cause === 'pád') worker.onerror({ message: 'chyba skriptu' });
    if (cause === 'nečitelná zpráva') worker.onmessageerror();
    if (cause === 'bez odpovědi') await vi.advanceTimersByTimeAsync(30_000);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    const late = worker.send();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(workers).toHaveLength(1);
    expect(region.textureReady).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(workers).toHaveLength(2);
    const tex = workers[1].send();
    await vi.advanceTimersByTimeAsync(0);
    expect(late.map.close).toHaveBeenCalledOnce();
    expect(region.state).toBe('ready');
    expect(ready).toHaveBeenCalledOnce();
    expect(region.textureReady).toBe(true);
    expect(terrain.setRegionTexture).toHaveBeenCalledWith(tex, region.rect);
    expect(vi.getTimerCount()).toBe(0);
    await region.ensure();
    expect(workers).toHaveLength(2);
  });

  it('po události online zkusí texturu hned bez čekání na prodlevu', async () => {
    const events = new EventTarget();
    const { region, terrain, workers } = setup(events);
    await region.ensure();
    workers[0].onmessage({ data: { t: 'error', message: 'HTTP 503' } });
    expect(vi.getTimerCount()).toBe(1);
    events.dispatchEvent(new Event('online'));
    expect(workers).toHaveLength(2);
    const tex = workers[1].send();
    await vi.advanceTimersByTimeAsync(0);
    expect(region.textureReady).toBe(true);
    expect(terrain.setRegionTexture).toHaveBeenCalledWith(tex, region.rect);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pomalé trvalé stahování dat i textury 90 s s daty po 10 s uspěje bez opakování', async () => {
    const { region, fetch, workers, ready } = setup();
    const slowHeights = encodeTerrain({ x0: 0, z0: 0, cell: 50, nx: 4, nz: 4, heights: new Array(16).fill(10), waterLevelAsl: 187 });
    const slowAirport = new TextEncoder().encode(JSON.stringify({ plane: { y0: 20 } }));
    fetch.mockImplementation(async url => chunked(url.endsWith('terrain.bin') ? slowHeights : slowAirport, 9, 10_000));
    const attempt = region.ensure();
    // Textura workeru posílá průběžně data po 10 s, stejně jako skutečný regionWorker.
    for (let i = 1; i <= 9; i++) setTimeout(() => workers[0]?.onmessage({ data: { t: 'progress' } }), i * 10_000);
    await vi.advanceTimersByTimeAsync(90_000);
    await attempt;
    expect(region.state).toBe('ready');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.every(([, init]) => !!init.signal && !init.signal.aborted)).toBe(true);
    expect(workers).toHaveLength(1);
    expect(workers[0].terminate).not.toHaveBeenCalled();
    expect(ready).toHaveBeenCalledOnce();
    const tex = workers[0].send();
    await vi.advanceTimersByTimeAsync(0);
    expect(region.textureReady).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tělo dat okolí, které se po kusech zastaví, se po 15 s přeruší a úspěšně opakuje', async () => {
    const { region, fetch, workers } = setup();
    let firstTry = true;
    fetch.mockImplementation(async url => {
      if (!url.endsWith('terrain.bin') || !firstTry) return data(url);
      const res = new Response(new ReadableStream<Uint8Array>({
        start(stream) { setTimeout(() => stream.enqueue(heights.slice(0, 1)), 10_000); },
      }));
      return res;
    });
    const first = region.ensure();
    await vi.advanceTimersByTimeAsync(10_000); // první kus obnoví lhůtu
    await vi.advanceTimersByTimeAsync(14_999);
    expect(region.state).toBe('loading');
    await vi.advanceTimersByTimeAsync(1);
    await first;
    expect(region.state).toBe('error');
    expect(fetch.mock.calls.every(([, init]) => init.signal?.aborted)).toBe(true);
    expect(workers[0].terminate).toHaveBeenCalledOnce();

    firstTry = false;
    await vi.advanceTimersByTimeAsync(2_000);
    await region.ensure();
    expect(region.state).toBe('ready');
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(workers).toHaveLength(2);
    const tex = workers[1].send();
    await vi.advanceTimersByTimeAsync(0);
    expect(region.textureReady).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('průběžné zprávy o textuře udrží její načítání 90 s bez opakování', async () => {
    const { region, terrain, workers } = setup();
    await region.ensure();
    const worker = workers[0];
    for (let i = 1; i <= 9; i++) setTimeout(() => worker.onmessage({ data: { t: 'progress' } }), i * 10_000);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(worker.terminate).not.toHaveBeenCalled();
    expect(workers).toHaveLength(1);
    const tex = worker.send();
    await vi.advanceTimersByTimeAsync(0);
    expect(region.textureReady).toBe(true);
    expect(terrain.setRegionTexture).toHaveBeenCalledWith(tex, region.rect);
    expect(vi.getTimerCount()).toBe(0);
  });
});
