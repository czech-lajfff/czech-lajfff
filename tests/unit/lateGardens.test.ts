// Zahrady, které nestihly lhůtu dlaždice: worker je pošle dodatečně a hlavní vlákno je doplní, i když dlaždice ještě čeká.
import { workerMessageSignal } from '../offline/worker-message-signal.mjs';
import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { encodeGardens, type GardenRec } from '../../src/data/gardenCodec.mjs';
import type { BaseData, TerrainData, TileData, WorldManifest } from '../../src/data/types';
import { encodeBase, encodeTile } from '../../src/data/worldCodec.mjs';
import { WorldStream } from '../../src/world/WorldStream';

const bbox = { minX: 0, minZ: -500, maxX: 500, maxZ: 0 };
const manifest = { bbox, tileSize: 500, list: [[0, -1, 0, 0]] } as unknown as WorldManifest;
const terrain = { x0: 0, z0: -500, nx: 2, nz: 2, cell: 500, heights: new Float32Array(4).fill(10), waterLevelAsl: 185 } as TerrainData;
const base = encodeBase({ bbox, water: [], bridges: [], bridgeRails: [], passages: [], subwayEntrances: [] }).buffer as ArrayBuffer;
const tile = { tx: 0, tz: -1, buildings: [], roads: [], rails: [], areas: [], pois: [], trees: new Float32Array(), treeInfo: new Float32Array(), hedges: new Float32Array() } as unknown as TileData;
const tileBytes = encodeTile(tile, { compress: false }).buffer as ArrayBuffer;
const gardenBytes = encodeGardens([{ kind: 0, seed: 9, rings: [[0, 0, 5000, 0, 5000, 4999]], edges: [[1, 2, 0]] }]);

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetModules(); });

it('worker pošle dlaždici bez zahrad a pomalý soubor doplní, odnačtené dlaždici už ne', async () => {
  vi.resetModules();
  vi.stubGlobal('crypto', webcrypto);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), arrive: (() => void)[] = [];
  const finished: Promise<void>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === 'gardens/index.json') return new Response(JSON.stringify({ tiles: [[0, -1]] }));
    if (url === 'gardens/g_0_-1.bin') return new Promise<Response>((resolve) => {
      finished.push(new Promise(done => init!.signal!.addEventListener('abort', () => done(), { once: true })));
      arrive.push(() => resolve(new Response(gardenBytes.slice())));
    });
    return /t_0_-1/.test(url) ? new Response(tileBytes.slice(0)) : new Response(null, { status: 404 });
  }));
  const posted: { t: string; [k: string]: any }[] = [], of = (t: string) => posted.filter((m) => m.t === t);
  const signal = workerMessageSignal();
  vi.stubGlobal('self', { postMessage: (m: { t: string }) => { posted.push(m); signal.notify(); } });
  await import('../../src/world/worldWorker');
  const send = (data: unknown) => (globalThis.self as unknown as { onmessage(e: unknown): void }).onmessage({ data });
  send({ t: 'init', dataUrl: '', manifest, terrain, terrainSha: null, base: base.slice(0) });
  vi.useFakeTimers();
  send({ t: 'tile', tx: 0, tz: -1 });
  await vi.advanceTimersByTimeAsync(2001);
  vi.useRealTimers();
  await signal.waitFor(() => of('tile')[0], 15_000, 'tile');
  expect(of('tile')).toHaveLength(1);
  expect(of('tile')[0].gardens).toBeUndefined();
  arrive[0]();
  await signal.waitFor(() => of('tileExtras')[0], 5000, 'tileExtras');
  expect(of('tileExtras')).toHaveLength(1);
  expect(of('tileExtras')[0]).toMatchObject({ tx: 0, tz: -1, extras: { gardens: [{ k: 'garden', seed: 9 }] } });

  send({ t: 'drop', tx: 0, tz: -1 });
  vi.useFakeTimers();
  send({ t: 'tile', tx: 0, tz: -1 });
  await vi.advanceTimersByTimeAsync(2001);
  vi.useRealTimers();
  await signal.waitFor(() => of('tile')[1], 15_000, 'tile');
  expect(of('tile')).toHaveLength(2);
  send({ t: 'drop', tx: 0, tz: -1 });
  arrive[1]();
  await finished[1]; // SideFiles ukončí čtení před předáním výsledku
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(of('tileExtras')).toHaveLength(1);
  expect(warn.mock.calls.filter(([text]) => String(text).includes('g_0_-1'))).toEqual([]);
}, 30_000); // první import workeru

it('hlavní vlákno doplní zahrady čekající i už vložené dlaždici a ohlásí je', () => {
  let worker!: { onmessage(e: unknown): void };
  vi.stubGlobal('Worker', class { onmessage() {} constructor() { worker = this; } postMessage() {} terminate() {} });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: () => 1, setTimeout, clearTimeout }));
  vi.stubGlobal('location', { href: 'http://localhost/' });
  const w = new WorldStream(manifest, {} as BaseData, base, terrain, 'data/'), changed = vi.fn();
  w.onTileExtras.push(changed);
  const extras = (seed: number) => worker.onmessage({ data: { t: 'tileExtras', tx: 0, tz: -1, extras: { gardens: [{ k: 'garden', seed } as GardenRec] } } });
  const seed = () => w.tiles.get('0,-1')?.data.gardens?.[0].seed;
  extras(1); // neznámá dlaždice
  w.update(120, -110);
  worker.onmessage({ data: { t: 'tile', tx: 0, tz: -1, bytes: tileBytes.slice(0), infos: new Float32Array(), signs: [], geo: null, trees: null, ms: 1 } });
  extras(2);
  expect(changed).not.toHaveBeenCalled();
  w.update(120, -110);
  expect(seed()).toBe(2);
  extras(3);
  expect(seed()).toBe(3);
  expect(changed.mock.calls).toEqual([[w.tiles.get('0,-1')]]);
});

it('pozdní výšku IPR předá jen téže relaci dlaždice', () => {
  let worker!: { onmessage(e: unknown): void };
  const sent: { t: string; loadId?: number }[] = [];
  vi.stubGlobal('Worker', class {
    onmessage() {}
    constructor() { worker = this; }
    postMessage(m: { t: string; loadId?: number }) { sent.push(m); }
    terminate() {}
  });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval: () => 1, setTimeout, clearTimeout }));
  vi.stubGlobal('location', { href: 'http://localhost/' });
  const w = new WorldStream(manifest, {} as BaseData, base, terrain, 'data/');
  const updated = w.onTileIprTops = vi.fn();
  const load = () => {
    w.update(120, -110);
    const loadId = sent.filter(m => m.t === 'tile').at(-1)!.loadId!;
    worker.onmessage({ data: { t: 'tile', tx: 0, tz: -1, loadId, bytes: tileBytes.slice(0), infos: new Float32Array(), signs: [], geo: null, trees: null, ms: 1 } });
    w.update(120, -110);
    return loadId;
  };
  const tops = new Float32Array([0, 17]);
  const extra = (loadId: number) => worker.onmessage({ data: { t: 'tileExtras', tx: 0, tz: -1, extras: {}, ipr: { loadId, tops } } });
  const old = load();
  w.update(5000, 5000);
  extra(old);
  const current = load();
  expect(current).not.toBe(old);
  extra(old);
  expect(updated).not.toHaveBeenCalled();
  extra(current);
  expect(updated.mock.calls).toEqual([[w.tiles.get('0,-1'), tops]]);
});
