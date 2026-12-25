import parts from '../../src/data/iprCatalogParts.json';
import { iprCatalogFiles } from '../../src/data/iprCatalogParts.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildingIprLoader, IprFetchError, readIprFile } from '../../src/data/ipr3d';
import { IprTileCache, waitForIpr } from '../../src/world/iprTileCache';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Načítání střech IPR ve workeru', () => {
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

  it.each([404, 503, null])('omezuje počet pokusů při chybě %s', async status => {
    vi.useFakeTimers();
    const load = vi.fn<() => Promise<string | null>>().mockRejectedValue(new IprFetchError('tile.bin', status));
    const recovered = vi.fn(), failed = vi.fn();
    const cache = new IprTileCache(load, recovered, failed);
    await cache.request(-4, -1);
    await vi.runAllTimersAsync();
    const attempts = status === 404 ? 1 : 3;
    expect(cache.inspect()['-4,-1']).toMatchObject({ state: 'fallback', attempts });
    expect(cache.canRecover(-4, -1)).toBe(false);
    expect(cache.get(-4, -1)).toBeUndefined();
    await cache.request(-4, -1);
    expect(load).toHaveBeenCalledTimes(attempts);
    expect(recovered).not.toHaveBeenCalled();
    expect(failed.mock.calls).toEqual([[-4, -1]]);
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
