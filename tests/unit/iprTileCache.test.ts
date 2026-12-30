import parts from '../../src/data/iprCatalogParts.json';
import { iprCatalogFiles } from '../../src/data/iprCatalogParts.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildingIprLoader, IprFetchError, readIprFile } from '../../src/data/ipr3d';
import { IprTileCache, loadIprSurvey, retryIprNow, waitForIpr } from '../../src/world/iprTileCache';
import { IPR_HEADERS_MS, IPR_IDLE_MS } from '../../src/data/ipr3d';
import { IPR_ATTEMPT_MS } from '../../src/data/iprRetry.mjs';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Načítání střech IPR ve workeru', () => {
  it('odhad pokusu pro test smoke vychází z lhůt čtení', () => {
    expect(IPR_ATTEMPT_MS).toBe(IPR_HEADERS_MS + IPR_IDLE_MS);
  });

  it('sdílí první požadavek a po náhradě obnoví geometrii jen jednou', async () => {
    vi.useFakeTimers();
    const load = vi.fn<() => Promise<string | null>>().mockRejectedValueOnce(new IprFetchError('tile.bin', 503))
      .mockResolvedValue('střecha');
    const recovered = vi.fn(), failed = vi.fn();
    const cache = new IprTileCache(load, recovered, failed);
    const first = cache.request(-4, -1);
    expect(cache.request(-4, -1)).toBe(first);
    await first;
    expect(cache.get(-4, -1)).toBeUndefined();
    expect(cache.canRecover(-4, -1)).toBe(true);
    expect(cache.inspect()['-4,-1']).toMatchObject({ state: 'retry', attempts: 1 });
    await vi.runAllTimersAsync();
    expect(cache.get(-4, -1)).toBe('střecha');
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
    expect(recovered).toHaveBeenCalledWith(-4, -1, 'střecha');
    await cache.request(-4, -1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each(['chyba 404', 'neshoda katalogu'])('trvalou chybu neopakuje – %s', async kind => {
    vi.useFakeTimers();
    const load = vi.fn(async (): Promise<string | null> => {
      if (kind === 'chyba 404') throw new IprFetchError('tile.bin', 404);
      return null;
    });
    const recovered = vi.fn(), failed = vi.fn();
    const cache = new IprTileCache(load, recovered, failed);
    await cache.request(-4, -1);
    expect(vi.getTimerCount()).toBe(0);
    retryIprNow();
    await vi.runAllTimersAsync();
    expect(cache.inspect()['-4,-1']).toMatchObject({ state: 'fallback', attempts: 1 });
    expect(cache.canRecover(-4, -1)).toBe(false);
    await cache.request(-4, -1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(recovered).not.toHaveBeenCalled();
    expect(failed.mock.calls).toEqual([[-4, -1]]);
  });

  it.each([503, null])('po dočasné chybě %s zkouší dál s rostoucím odstupem a „online“ ho ukončí', async status => {
    vi.useFakeTimers();
    let online = false;
    const at: number[] = [], started = Date.now();
    const load = vi.fn(async () => {
      at.push(Date.now() - started);
      if (!online) throw new IprFetchError('tile.bin', status);
      return 'střecha';
    });
    const recovered = vi.fn(), failed = vi.fn();
    const cache = new IprTileCache(load, recovered, failed);
    await cache.request(-4, -1);
    await vi.advanceTimersByTimeAsync(1500 + 3500 + 8000 + 20000 + 45000 + 60000 + 60000);
    expect(at).toEqual([0, 1500, 5000, 13000, 33000, 78000, 138000, 198000]);
    expect(cache.canRecover(-4, -1)).toBe(true);
    online = true;
    retryIprNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(cache.get(-4, -1)).toBe('střecha');
    expect(recovered.mock.calls).toEqual([[-4, -1, 'střecha']]);
    expect(failed).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('obnova sítě během běžícího pokusu ho po chybě hned zopakuje', async () => {
    vi.useFakeTimers();
    let reject!: (error: Error) => void;
    const load = vi.fn<() => Promise<string>>().mockImplementationOnce(() => new Promise((_, r) => { reject = r; }))
      .mockResolvedValue('střecha');
    const cache = new IprTileCache(load, vi.fn(), vi.fn());
    const first = cache.request(-4, -1);
    retryIprNow();
    reject(new IprFetchError('tile.bin', null));
    await first;
    await vi.advanceTimersByTimeAsync(0);
    expect(cache.get(-4, -1)).toBe('střecha');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('zaměření bez usazení opakuje po dlouhém výpadku nejvýš dvěma čteními naráz', async () => {
    vi.useFakeTimers();
    let online = false, active = 0, most = 0;
    const load = vi.fn(async () => {
      most = Math.max(most, ++active);
      await new Promise<void>(resolve => setTimeout(resolve, 10));
      active--;
      if (!online) throw new IprFetchError('tile.bin', null);
      return 'plochy';
    });
    const all = [1, 2, 3, 4].map(() => loadIprSurvey(load));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(load.mock.calls.length).toBeGreaterThan(12);
    online = true;
    most = 0;
    retryIprNow();
    await vi.advanceTimersByTimeAsync(20);
    expect(await Promise.all(all)).toEqual(['plochy', 'plochy', 'plochy', 'plochy']);
    expect(most).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('zaměření skončí s uvolněnou dlaždicí a po návratu se stáhne zrušený katalog znovu', async () => {
    vi.useFakeTimers();
    const [catalog, links] = iprCatalogFiles(parts['t_-4_-1.bin']);
    let online = false;
    const fetch = vi.fn(async (url: string) => {
      if (!online) throw new DOMException('Load request cancelled', 'AbortError');
      return Response.json(url.endsWith(catalog) ? {
        version: 1, horizontalEpsg: 5514, verticalEpsg: 5705, unitsPerMeter: 10,
        waterLevelAsl: 185.1, terrainSha256: 'dmr', tiles: [],
      } : { version: 1, sources: {}, buildings: [] });
    });
    vi.stubGlobal('fetch', fetch);
    const read = buildingIprLoader('/data/', 185.1, 'dmr');
    const load = () => read(-4, -1, async () => 'osm');
    let stays = true;
    const left = loadIprSurvey(load, () => stays);
    await vi.advanceTimersByTimeAsync(5000);
    stays = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await left).toBeNull();
    const before = fetch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetch).toHaveBeenCalledTimes(before);
    online = true;
    await load();
    expect(fetch.mock.calls.slice(before).map(([url]) => url)).toEqual([catalog, links].map(file => '/data/ipr-3d/' + file));
  });

  it('zpracuje nejvýš dva různé požadavky IPR souběžně', async () => {
    const release: (() => void)[] = [];
    const load = vi.fn(() => new Promise<null>(r => release.push(() => r(null))));
    const cache = new IprTileCache(load, vi.fn(), vi.fn());
    const work = [-4, -3, -2, -1].map(tx => cache.request(tx, 0));
    expect(load).toHaveBeenCalledTimes(2);
    release.shift()!();
    await work[0];
    expect(load).toHaveBeenCalledTimes(3);
    release.shift()!();
    await work[1];
    expect(load).toHaveBeenCalledTimes(4);
    release.forEach(done => done());
    await Promise.all(work);
  });

  it('uvolní místní dlaždici i za dvěma pomalými požadavky a později doplní střechu', async () => {
    vi.useFakeTimers();
    const release: (() => void)[] = [];
    const recovered = vi.fn();
    const cache = new IprTileCache(async (x) => {
      if (x !== -2) await new Promise<void>(resolve => release.push(resolve));
      return x;
    }, recovered, vi.fn());
    const remote = [cache.request(-4, -1), cache.request(-3, -1)];
    const local = cache.request(-2, 0);
    const shown = vi.fn();
    const ready = waitForIpr(local).then(shown);
    await vi.advanceTimersByTimeAsync(3199);
    expect(shown).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await ready;
    expect(cache.get(-2, 0)).toBeUndefined();
    expect(cache.canRecover(-2, 0)).toBe(true);
    release.forEach(done => done());
    await Promise.all([...remote, local]);
    expect(recovered).toHaveBeenCalledWith(-2, 0, -2);
    expect(cache.get(-2, 0)).toBe(-2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ponechá náhradu, když pozdní geometrie překročí rezervu dávky', async () => {
    vi.useFakeTimers();
    const load = vi.fn<() => Promise<string | null>>().mockRejectedValueOnce(new IprFetchError('tile.bin', 503))
      .mockResolvedValue('střecha');
    const failed = vi.fn();
    const cache = new IprTileCache(load, () => { throw new Error('rezerva LOD1'); }, failed);
    await cache.request(-4, -1);
    await vi.runAllTimersAsync();
    expect(cache.get(-4, -1)).toBeUndefined();
    expect(cache.inspect()['-4,-1']).toMatchObject({ state: 'fallback', attempts: 2, failure: 'rezerva LOD1' });
    expect(failed.mock.calls).toEqual([[-4, -1]]);
  });

  it('sdílí katalog i při souběhu a znovu čte jen dočasně nedostupný soubor', async () => {
    const [catalog, links] = iprCatalogFiles(parts['t_-4_-1.bin']);
    expect(parts['t_-2_-1.bin']).toBe(parts['t_-4_-1.bin']);
    let attempts = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith(catalog) && ++attempts === 1) return new Response(null, { status: 503 });
      return Response.json(url.endsWith(catalog) ? {
        version: 1, horizontalEpsg: 5514, verticalEpsg: 5705, unitsPerMeter: 10,
        waterLevelAsl: 185.1, terrainSha256: 'dmr', tiles: [],
      } : { version: 1, sources: {}, buildings: [] });
    });
    vi.stubGlobal('fetch', fetch);
    const load = buildingIprLoader('/data/', 185.1, 'dmr');
    const worldSha = vi.fn(async () => 'osm');
    const first = await Promise.allSettled([load(-4, -1, worldSha), load(-2, -1, worldSha)]);
    expect(first.map(r => r.status)).toEqual(['rejected', 'rejected']);
    expect(await Promise.all([load(-4, -1, worldSha), load(-2, -1, worldSha)])).toEqual([null, null]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([catalog, links, catalog].map(file => '/data/ipr-3d/' + file));
    expect(worldSha).not.toHaveBeenCalled();
  });

  it.each(['hlavičky', 'tělo', 'dokončení'])('měří lhůty sdíleného katalogu odděleně – %s', async mode => {
    vi.useFakeTimers();
    const [, links] = iprCatalogFiles(parts['t_-3_-1.bin']);
    const fetch = vi.fn(async (url: string, { signal }: RequestInit) => {
      if (!url.endsWith(links)) return Response.json({});
      return new Promise<Response>((resolve, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason));
        if (mode === 'hlavičky') return;
        setTimeout(() => resolve(new Response(new ReadableStream({
          start(stream) {
            signal!.addEventListener('abort', () => stream.error(signal!.reason));
            if (mode === 'dokončení') setTimeout(() => {
              stream.enqueue(new TextEncoder().encode('{}'));
              stream.close();
            }, 1500);
          },
        }))), 2000);
      });
    });
    vi.stubGlobal('fetch', fetch);
    const load = buildingIprLoader('/data/', 185.1, 'dmr');
    const request = load(-3, -1, async () => null);
    const settled = vi.fn();
    void request.then(settled, settled);
    const deadline = mode === 'hlavičky' ? 3000 : mode === 'tělo' ? 5000 : 3500;
    await vi.advanceTimersByTimeAsync(deadline - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    if (mode !== 'dokončení') await vi.runOnlyPendingTimersAsync();
    expect(settled).toHaveBeenCalledTimes(1);
    if (mode === 'dokončení') {
      // Prázdný katalog je trvalá náhrada, po úspěšném přečtení se nestahuje znovu.
      await expect(request).resolves.toBeNull();
      await load(-3, -1, async () => null);
      expect(fetch).toHaveBeenCalledTimes(2);
    } else {
      await expect(request).rejects.toMatchObject({ message: `IPR3: ${links}, TimeoutError.`, temporary: true });
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pro vypršelou lhůtu hlásí TimeoutError i při obecném AbortError z fetch', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, { signal }: RequestInit) => new Promise((_, reject) => {
      signal!.addEventListener('abort', () => reject(new DOMException('přerušení', 'AbortError')));
    })));
    const request = readIprFile('/data/', 'tile.bin');
    const settled = expect(request).rejects.toMatchObject({ message: 'IPR3: tile.bin, TimeoutError.', temporary: true });
    await vi.advanceTimersByTimeAsync(3000);
    await vi.runOnlyPendingTimersAsync();
    await settled;
  });
});
