import { preparedTest } from '../lib/preparedTest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { EDGE, ROAD_CLASSES, encodeRoads } from '../../src/data/roadCodec.mjs';
import { encodeBase, encodeTile } from '../../src/data/worldCodec.mjs';
import type { BaseData, TerrainData, WorldManifest } from '../../src/data/types';
import type { FromWorker } from '../../src/world/workerProtocol';
import type { RoadGeo } from '../../src/roads/roadGeometry';
import { WorldStream } from '../../src/world/WorldStream';
import type { TileData } from '../../src/data/types';

const bbox = { minX: 0, minZ: -500, maxX: 500, maxZ: 0 };
const manifest = { bbox, tileSize: 500, list: [[0, -1, 0, 0]] } as WorldManifest;
const terrain = { x0: 0, z0: -500, nx: 2, nz: 2, cell: 500, heights: new Float32Array([185, 185, 185, 185]), waterLevelAsl: 185.1 } as TerrainData;
const base = encodeBase({ bbox, water: [], bridges: [], bridgeRails: [], passages: [], subwayEntrances: [] }).buffer as ArrayBuffer;

const graphBytes = encodeRoads({
  names: ['Testovací'],
  ways: [{ id: 1, cls: ROAD_CLASSES.indexOf('residential'), lanes: 2, speed: 30, limit: 50, w: 6, flags: 0, surf: 0, name: 0 }],
  nodes: [{ x: 100, z: -100, flags: 0 }, { x: 400, z: -100, flags: 0 }],
  edges: [{ a: 0, b: 1, way: 0, flags: EDGE.CAR_F | EDGE.CAR_B | EDGE.FOOT, shape: [] }],
});

const tile: TileData = {
  tx: 0, tz: -1, buildings: [], roads: [{ id: 1, p: Float32Array.from([100, -100, 400, -100]), w: 6, t: 'residential' }],
  rails: [], areas: [], pois: [], trees: new Float32Array(), treeInfo: new Float32Array(), hedges: new Float32Array(),
};
const tileBytes = encodeTile(tile, { compress: false }).buffer as ArrayBuffer;

interface WorkerStub {
  onmessage?: (e: { data: FromWorker }) => void;
  onerror?: (e: { message: string; preventDefault(): void }) => void;
  onmessageerror?: () => void;
  postMessage: ReturnType<typeof vi.fn>;
  terminate: ReturnType<typeof vi.fn>;
}

const realTimeout = globalThis.setTimeout;

async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

async function postedMessage<T extends FromWorker['t']>(
  posted: { message: FromWorker }[], type: T,
): Promise<Extract<FromWorker, { t: T }>> {
  // Rozbalení dat běží mimo hlavní vlákno: mezi pokusy je potřeba skutečný čas, ne jen posun falešných časovačů.
  for (let i = 0; i < 1000; i++) {
    const found = posted.find((p) => p.message.t === type);
    if (found) return found.message as Extract<FromWorker, { t: T }>;
    await vi.advanceTimersByTimeAsync(0);
    if (i >= 50) await new Promise<void>((resolve) => { realTimeout(resolve, 5); });
  }
  throw new Error(`Nepřišla zpráva ${type}`);
}

async function setupWorker(roads: (call: number) => Response | Promise<Response> | Promise<never>) {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal('crypto', webcrypto);
  const posted: { message: FromWorker; transfer?: Transferable[] }[] = [];
  let roadsCalls = 0;
  const fetchMock = vi.fn(async (url: string) => {
    if (url === 'roads.bin') return roads(++roadsCalls);
    if (url === 'world/t_0_-1.bin') return new Response(tileBytes.slice(0));
    if (url === 'world/lod.bin' || url === 'world/overview.bin') return new Response(null, { status: 404 });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const scope = {
    postMessage(message: FromWorker, transfer?: Transferable[]) { posted.push({ message, transfer }); },
  };
  vi.stubGlobal('self', scope);
  await import('../../src/world/worldWorker');
  const send = (data: unknown) => (scope as unknown as WorkerStub).onmessage?.({ data: data as FromWorker });
  // modul nastaví self.onmessage až při importu
  const handle = (data: unknown) => (globalThis.self as unknown as { onmessage: (e: { data: unknown }) => void }).onmessage({ data });
  send;
  handle({ t: 'init', dataUrl: '', manifest, terrain: { ...terrain, heights: terrain.heights.slice() }, terrainSha: null, base: base.slice(0) });
  return { posted, fetchMock, handle, roadsCalls: () => roadsCalls };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('worldWorker a silnice po výpadku', () => {
  // První import přeloží worker se všemi závislostmi: na volném stroji asi 2,4 s, ve vytíženém CI přes 5 s. Do lhůty testu
  // nepatří; další importy (po `vi.resetModules`) už berou přeložené moduly a modul workeru se v nich spustí znovu.
  beforeAll(async () => {
    vi.stubGlobal('self', { postMessage() {} });
    await import('../../src/world/worldWorker');
    vi.unstubAllGlobals();
    vi.resetModules();
  }, 30_000);

  preparedTest('po dočasné chybě roads.bin zkouší znovu a doplní pásy už načtené dlaždice', 2, async function* () {
    const { posted, handle, roadsCalls } = await setupWorker(() => new Response(null, { status: 503 }));
    yield;
    await flush();
    // První pokus fetchRoads zkusí dvakrát; druhý po 400 ms skončí dočasnou chybou.
    handle({ t: 'tile', tx: 0, tz: -1 });
    await flush();
    expect(roadsCalls()).toBe(1);
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(roadsCalls()).toBe(2);
    const firstTile = await postedMessage(posted, 'tile');
    expect(firstTile.roads).toBeNull();
    expect(vi.getTimerCount()).toBe(1); // čeká retryDelay(1) = 2 s

    yield;
    // Po obnovení sítě (zde další pokus po retryDelay) se pásy pošlou pro už načtenou dlaždici.
    // Přepneme mock na úspěch: další pokus přečte skutečný graf.
    const realFetch = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    realFetch.mockImplementation(async (url: string) => {
      if (url === 'roads.bin') return new Response(graphBytes.slice(0));
      if (url === 'world/t_0_-1.bin') return new Response(tileBytes.slice(0));
      return new Response(null, { status: 404 });
    });
    await vi.advanceTimersByTimeAsync(1_999);
    await flush();
    const before = posted.filter((p) => p.message.t === 'roads').length;
    expect(before).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    const recovered = await postedMessage(posted, 'roads');
    expect(recovered).toMatchObject({ tx: 0, tz: -1 });
    expect(recovered.roads?.some(Boolean)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  preparedTest('zpráva online okamžitě spustí nový pokus a úspěch zruší prodlevu', 2, async function* () {
    const { posted, handle, fetchMock } = await setupWorker(() => new Response(null, { status: 503 }));
    yield;
    await flush();
    handle({ t: 'tile', tx: 0, tz: -1 });
    await flush();
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect((fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(([u]) => u === 'roads.bin')).toHaveLength(2);
    // Dlaždice musí být načtená dřív než silnice, jinak by pásy dostala rovnou a zpráva roads by nepřišla.
    expect((await postedMessage(posted, 'tile')).roads).toBeNull();
    expect(vi.getTimerCount()).toBe(1);
    yield;
    // Síť je zpět: online zkusí hned znovu, bez čekání na naplánovanou 2s prodlevu.
    (fetchMock as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => {
      if (url === 'roads.bin') return new Response(graphBytes.slice(0));
      if (url === 'world/t_0_-1.bin') return new Response(tileBytes.slice(0));
      return new Response(null, { status: 404 });
    });
    handle({ t: 'online' });
    await flush();
    const count = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(([u]) => u === 'roads.bin').length;
    expect(count).toBe(3);
    expect(vi.getTimerCount()).toBe(0);
    const recovered = await postedMessage(posted, 'roads');
    expect(recovered.roads?.some(Boolean)).toBe(true);
  });
});

describe('WorldStream po výpadku', () => {
  function stream() {
    let reply!: (data: FromWorker) => void;
    const sent: { t: string; [k: string]: unknown }[] = [];
    vi.stubGlobal('Worker', class {
      onmessage!: (e: { data: FromWorker }) => void;
      onerror!: (e: unknown) => void;
      onmessageerror!: () => void;
      constructor() { reply = (data) => this.onmessage({ data }); }
      postMessage(message: { t: string }) { sent.push(message); }
      terminate(): void {}
    });
    const events = new EventTarget();
    vi.stubGlobal('window', Object.assign(events, {
      setInterval: () => 1,
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    }));
    vi.stubGlobal('location', { href: 'http://localhost/' });
    const w = new WorldStream(manifest, {} as BaseData, new ArrayBuffer(0), terrain, 'data/');
    return { w, reply, sent, events };
  }

  it('farFails se po farDone vynuluje a online zkusí vzdálené město hned', () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { w, reply, sent, events } = stream();
    w.loadFar(16);
    const farCount = () => sent.filter((m) => m.t === 'far').length;
    expect(farCount()).toBe(1);
    reply({ t: 'farError', message: 'HTTP 503' });
    vi.advanceTimersByTime(1_999);
    expect(farCount()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(farCount()).toBe(2);
    reply({ t: 'farError', message: 'HTTP 503' });
    vi.advanceTimersByTime(3_999);
    expect(farCount()).toBe(2);
    vi.advanceTimersByTime(1);
    expect(farCount()).toBe(3);
    reply({ t: 'farDone', ms: 5 });
    expect(w.stats.farMs).toBe(5);
    // Po úspěchu začíná další chyba znovu od 2 s, ne od 16 s.
    reply({ t: 'farError', message: 'HTTP 503' });
    vi.advanceTimersByTime(1_999);
    expect(farCount()).toBe(3);
    vi.advanceTimersByTime(1);
    expect(farCount()).toBe(4);
    reply({ t: 'farError', message: 'HTTP 503' });
    events.dispatchEvent(new Event('online'));
    expect(farCount()).toBe(5);
    expect(sent.filter((m) => m.t === 'online')).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  const tileMessage = () => ({
    t: 'tile' as const, tx: 0, tz: -1, bytes: tileBytes.slice(0), infos: new Float32Array(), signs: [] as never[],
    geo: null, trees: null, roads: null, ms: 1,
  });
  const roadsOf = () => [{ position: new Float32Array(3), color: new Uint8Array(3), road: new Float32Array(4),
    mask: new Uint8Array(1), lane: new Uint16Array(1), index: new Uint32Array(3) }] as RoadGeo[];

  it('trvalá chyba výzdoby neodstraní dlaždici ani nevyžádá další načtení', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, reply, sent } = stream();
    const collision = vi.fn(), unload = vi.fn();
    const failure = new Error('stromy');
    w.onTileLoaded.push(() => { throw failure; });
    w.onRequiredTileLoaded(collision);
    w.onTileUnloaded.push(unload);
    w.update(100, -100);
    reply(tileMessage());
    w.update(100, -100, Infinity);
    expect(error).toHaveBeenCalledWith('onTileLoaded', failure);
    expect(collision).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(16000);
    w.update(100, -100, Infinity);
    expect(w.travelReady(100, -100, 0)).toBe(true);
    expect(unload).not.toHaveBeenCalled();
    expect(sent.filter(m => m.t === 'tile')).toHaveLength(1);
  });

  it.each(['příprava', 'posluchač'])('chyba při načítání (%s) nepovolí přesun bez kolizí a další pokus uspěje', stage => {
    vi.useFakeTimers({ toFake: ['performance'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, reply, sent } = stream();
    const collision = vi.fn(), unload = vi.fn();
    w.onTileUnloaded.push(unload);
    if (stage === 'příprava') {
      vi.spyOn(w as unknown as { withRoofHeights(t: TileData): TileData }, 'withRoofHeights')
        .mockImplementationOnce(() => { throw new Error('střecha'); });
    }
    const buildings = vi.fn();
    if (stage === 'posluchač') buildings.mockImplementationOnce(() => { throw new Error('budova'); });
    w.onRequiredTileLoaded(() => { buildings(); collision(); });
    w.onTileLoaded.push(() => {});
    w.update(100, -100);
    reply(tileMessage());
    w.update(100, -100, Infinity);
    expect(w.travelReady(100, -100, 0)).toBe(false);
    expect(collision).not.toHaveBeenCalled();
    expect(unload).toHaveBeenCalledTimes(stage === 'posluchač' ? 1 : 0);
    expect(w.pendingApply).toBe(0);
    vi.advanceTimersByTime(2000);
    w.update(100, -100);
    expect(sent.filter(m => m.t === 'tile')).toHaveLength(2);
    reply(tileMessage());
    w.update(100, -100, Infinity);
    expect(collision).toHaveBeenCalledOnce();
    expect(w.travelReady(100, -100, 0)).toBe(true);
  });

  it('potvrdí čekající výměnu střechy i po chybě přípravy původní dlaždice', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { w, reply, sent } = stream();
    vi.spyOn(w as unknown as { withRoofHeights(t: TileData): TileData }, 'withRoofHeights')
      .mockImplementationOnce(() => { throw new Error('střecha'); });
    w.update(100, -100);
    reply(tileMessage());
    reply({ t: 'iprUpgrade', tx: 0, tz: -1, near: [] });
    const applied = () => sent.filter(m => m.t === 'iprApplied');
    expect(applied()).toHaveLength(0);
    w.update(100, -100, Infinity);
    expect(applied()).toEqual([{ t: 'iprApplied', key: '0,-1', ok: true }]);
    vi.advanceTimersByTime(2000);
    w.update(100, -100);
    expect(sent.filter(m => m.t === 'tile')).toHaveLength(2);
    reply(tileMessage());
    w.update(100, -100, Infinity);
    expect(applied()).toHaveLength(1);
    expect(w.travelReady(100, -100, 0)).toBe(true);
  });

  it('opakované chyby instalace vedou k náhradě, kterou úspěšný pokus opět odstraní', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, reply } = stream();
    let broken = true;
    w.onRequiredTileLoaded(() => { if (broken) throw new Error('budova'); });
    for (const delay of [2000, 4000, 8000]) {
      w.update(100, -100);
      reply(tileMessage());
      w.update(100, -100, Infinity);
      expect(w.travelReady(100, -100, 0)).toBe(false);
      vi.advanceTimersByTime(delay);
    }
    expect(w.travelFailed(100, -100, 0)).toBe(true);
    broken = false;
    w.update(100, -100);
    reply(tileMessage());
    w.update(100, -100, Infinity);
    expect(w.travelReady(100, -100, 0)).toBe(true);
    expect(w.travelFailed(100, -100, 0)).toBe(false);
  });

  it('použije pásy, které dorazily před zprávou tile', () => {
    const { w, reply } = stream();
    const seen: ((RoadGeo | null)[] | null | undefined)[] = [];
    const late = vi.fn();
    w.onTileLoaded.push((t) => { seen.push(t.render?.roads); });
    w.onTileRoads.push(late);
    w.update(0, 0);
    const roads = roadsOf();
    reply({ t: 'roads', tx: 0, tz: -1, roads });
    reply(tileMessage());
    w.update(0, 0, Infinity);
    expect(seen).toEqual([roads]);
    expect(late).not.toHaveBeenCalled();
  });

  it('uloží pásy k dlaždici, která čeká ve frontě ready, a použije je při vložení', () => {
    const { w, reply } = stream();
    const seen: ((RoadGeo | null)[] | null | undefined)[] = [];
    w.onTileLoaded.push((t) => { seen.push(t.render?.roads); });
    w.update(0, 0);
    reply(tileMessage());
    // Zpráva tile už dorazila do ready, ale ještě nebyla zpracovaná.
    const roads = roadsOf();
    reply({ t: 'roads', tx: 0, tz: -1, roads });
    w.update(0, 0, Infinity);
    expect(seen).toEqual([roads]);
  });

  it('po vložení předá pozdní pásy posluchačům onTileRoads', () => {
    const { w, reply } = stream();
    const loaded = vi.fn();
    const roads = vi.fn();
    w.onTileLoaded.push(loaded);
    w.onTileRoads.push(roads);
    w.update(0, 0);
    reply(tileMessage());
    w.update(0, 0, Infinity);
    expect(loaded).toHaveBeenCalledOnce();
    const roadsList: (RoadGeo | null)[] = [];
    reply({ t: 'roads', tx: 0, tz: -1, roads: roadsList });
    expect(roads).toHaveBeenCalledOnce();
    expect(roads.mock.calls[0][0].key).toBe('0,-1');
    expect(roads.mock.calls[0][1]).toBe(roadsList);
    reply({ t: 'roads', tx: 99, tz: 99, roads: [] });
    expect(roads).toHaveBeenCalledOnce();
  });

  it('pásy po uvolnění dlaždice zahodí a při novém vložení je nepoužije', () => {
    const { w, reply } = stream();
    const seen: ((RoadGeo | null)[] | null | undefined)[] = [];
    const late = vi.fn();
    w.onTileLoaded.push((t) => { seen.push(t.render?.roads); });
    w.onTileRoads.push(late);
    w.update(0, 0);
    reply(tileMessage());
    w.update(0, 0, Infinity);
    expect(seen).toHaveLength(1);
    w.update(10_000, 0);
    expect(w.tiles.size).toBe(0);
    // Zpožděná zpráva pro už odnačtenou dlaždici se nesmí uložit.
    reply({ t: 'roads', tx: 0, tz: -1, roads: roadsOf() });
    w.update(0, 0);
    reply(tileMessage());
    w.update(0, 0, Infinity);
    expect(seen).toEqual([null, null]);
    expect(late).not.toHaveBeenCalled();
  });

  it('po nouzové prázdné náhradě si nechá koleje skutečné dlaždice', () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { w, reply, events } = stream();
    const rails = new Map<string, unknown>();
    w.tramClear = { addTile: (key: string, r: unknown) => { rails.set(key, r); }, removeTile: (key: string) => { rails.delete(key); } } as unknown as NonNullable<typeof w.tramClear>;
    w.update(0, 0);
    for (let i = 0; i < 3; i++) {
      reply({ t: 'tileError', tx: 0, tz: -1, message: 'HTTP 503' });
      w.update(0, 0, Infinity);
    }
    expect(w.tiles.get('0,-1')?.data.roads).toEqual([]);
    // síť je zpět: dlaždice se vyžádá znovu bez čekání na prodlevu
    events.dispatchEvent(new Event('online'));
    w.update(0, 0, Infinity);
    reply(tileMessage());
    w.update(0, 0, Infinity);
    expect(w.tiles.get('0,-1')?.data.roads).toHaveLength(1);
    expect(rails.has('0,-1')).toBe(true);
    w.update(10_000, 0);
    expect(rails.size).toBe(0);
  });
});
