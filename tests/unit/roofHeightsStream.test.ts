// Kóty střech mezi hlavním vláknem a workerem světa (#1419): čekání, restart workeru, výpadek a stejná výška na obou stranách.
import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BaseData, BuildingRec, TerrainData, TileData, WorldManifest } from '../../src/data/types';
import { encodeBase, encodeLod, encodeTile } from '../../src/data/worldCodec.mjs';
import type { RoofHeights } from '../../src/world/roofHeights';
import { WorldStream } from '../../src/world/WorldStream';

const bbox = { minX: 0, minZ: -500, maxX: 500, maxZ: 0 };
const manifest = { bbox, tileSize: 500, list: [[0, -1, 0, 0]] } as unknown as WorldManifest;
const terrain = { x0: 0, z0: -500, nx: 2, nz: 2, cell: 500, heights: new Float32Array(4).fill(10), waterLevelAsl: 185 } as TerrainData;
const base = encodeBase({ bbox, water: [], bridges: [], bridgeRails: [], passages: [], subwayEntrances: [] }).buffer as ArrayBuffer;
const p = Float32Array.of(100, -120, 130, -120, 130, -100, 100, -100);
const tile = {
  tx: 0, tz: -1, buildings: [{ id: 5, h: 4.3, p }, { id: 6, h: 4.3, p: p.map((v, i) => (i % 2 ? v : v + 60)) }] as BuildingRec[],
  roads: [], rails: [], areas: [], pois: [], trees: new Float32Array(), treeInfo: new Float32Array(), hedges: new Float32Array(),
} as unknown as TileData;
const tileBytes = encodeTile(tile, { compress: false }).buffer as ArrayBuffer;
const lodBytes = encodeLod({ tiles: [{ tx: 0, tz: -1, buildings: tile.buildings }] }).buffer as ArrayBuffer;
const heights: RoofHeights = new Map([[5, [215, null]]]);
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetModules(); });

describe('worker', () => {
  async function worker(roofHeights: unknown) {
    vi.resetModules();
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => /t_0_-1/.test(url) ? new Response(tileBytes.slice(0)) : /lod/.test(url) ? new Response(lodBytes.slice(0)) : new Response(null, { status: 404 })));
    const posted: { t: string; [k: string]: any }[] = [];
    const events = new EventTarget();
    vi.stubGlobal('self', { postMessage: (m: { t: string }) => { posted.push(m); events.dispatchEvent(new Event('message')); } });
    await import('../../src/world/worldWorker');
    const send = (data: unknown) => (globalThis.self as unknown as { onmessage(e: unknown): void }).onmessage({ data });
    send({ t: 'init', dataUrl: '', manifest, terrain, terrainSha: null, base: base.slice(0), roofHeights });
    // Čekáme na zprávu tile bez vlastní časové meze; platí limit celého testu.
    const tileReady = () => {
      const found = posted.find(x => x.t === 'tile');
      if (found) return Promise.resolve(found);
      return new Promise<{ t: string; [k: string]: any }>(resolve => {
        const onMessage = () => queueMicrotask(() => {
          const hit = posted.find(x => x.t === 'tile');
          if (!hit) return;
          events.removeEventListener('message', onMessage);
          resolve(hit);
        });
        events.addEventListener('message', onMessage);
      });
    };
    return { posted, send, tileReady };
  }

  it('dlaždice počká na kóty a střecha skončí ve známé výšce', async () => {
    const { posted, send, tileReady } = await worker('wait');
    // Otisk podkladu se počítá mimo časovače. Až po něm dojde worker k čekání na kóty.
    const digest = webcrypto.subtle.digest.bind(webcrypto.subtle);
    let ready!: () => void;
    const hashed = new Promise<void>(resolve => { ready = resolve; });
    vi.spyOn(webcrypto.subtle, 'digest').mockImplementationOnce(async (algorithm, bytes) => {
      const result = await digest(algorithm, bytes);
      ready();
      return result;
    });
    vi.useFakeTimers();
    send({ t: 'tile', tx: 0, tz: -1 });
    await hashed;
    await vi.advanceTimersByTimeAsync(900);
    vi.useRealTimers();
    expect(posted.some(m => m.t === 'tile')).toBe(false);
    send({ t: 'roofHeights', heights });
    const m = await tileReady();
    // [pata, vršek] v metrech nad hladinou: 215 − 185 = 30; druhý dům zůstal podle OSM
    expect([...m.infos].map(v => Math.round(v * 10) / 10)).toEqual([10, 30, 10, 14.3]);
  }, 30000); // první import workeru

  it('po výpadku kót (null) platí OSM', async () => {
    const { send, tileReady } = await worker('wait');
    send({ t: 'roofHeights', heights: null });
    send({ t: 'tile', tx: 0, tz: -1 });
    const m = await tileReady();
    expect(m.infos[1]).toBeCloseTo(14.3, 3);
  }, 30000);
});

describe('WorldStream', () => {
  function stream(settled: Promise<RoofHeights | null>) {
    const workers: { sent: { t: string; [k: string]: any }[]; onerror(e: unknown): void; onmessage(e: unknown): void }[] = [];
    vi.stubGlobal('Worker', class {
      sent: { t: string }[] = [];
      onmessage() {}
      onerror() {}
      constructor() { workers.push(this as never); }
      // kopie jako při strukturovaném klonování: pozdější změna zprávy init se do odeslané nepromítne
      postMessage(m: { t: string }) { this.sent.push({ ...m }); }
      terminate() {}
    });
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: () => 1, setTimeout, clearTimeout }));
    vi.stubGlobal('location', { href: 'http://localhost/' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const within = vi.fn(() => settled);
    const w = new WorldStream(manifest, {} as BaseData, base, terrain, 'data/', null, null, undefined, { within });
    return { w, workers, within };
  }
  const crash = (w: { onerror(e: unknown): void }) => w.onerror({ message: 'pád', preventDefault() {} });

  it('stáhne kóty jednou a předá je i workeru po restartu, před i po jejich příchodu', async () => {
    let give!: (h: RoofHeights) => void;
    const { workers, within } = stream(new Promise(r => { give = r; }));
    expect(workers[0].sent[0]).toMatchObject({ t: 'init', roofHeights: 'wait' });
    crash(workers[0]);
    expect(workers[1].sent[0].roofHeights).toBe('wait');
    give(heights);
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(workers[1].sent.filter(m => m.t === 'roofHeights')).toEqual([{ t: 'roofHeights', heights }]);
    crash(workers[1]);
    expect(workers[2].sent[0].roofHeights).toBe(heights);
    expect(within).toHaveBeenCalledTimes(1);
  });

  it('kolize i data mimo načtený svět mají stejnou výšku jako worker', async () => {
    const { w, workers } = stream(Promise.resolve(heights));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(tileBytes.slice(0))));
    const [museum] = await w.loadTileDataAround(120, -110, 10);
    expect(museum.buildings.map(b => b.h)).toEqual([20, 4.3]);
    w.update(120, -110);
    workers[0].onmessage({ data: { t: 'tile', tx: 0, tz: -1, bytes: tileBytes.slice(0), infos: Float32Array.of(10, 30, 10, 14.3), signs: [], geo: null, trees: null, ms: 1 } });
    w.update(120, -110);
    const infos = w.tiles.get('0,-1')!.infos;
    expect(infos.map(i => i.rec.h)).toEqual([20, 4.3]);
    expect(infos[0].top).toBeCloseTo(10 + infos[0].rec.h, 3);
  });
});
