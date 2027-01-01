import { preparedTest } from '../lib/preparedTest';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { workerMessageSignal } from '../offline/worker-message-signal.mjs';
import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { encodeBase, encodeLod, encodeOverview, encodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import type { WorldManifest } from '../../src/data/types';
import type { GeoArrays } from '../../src/world/buildingGeometry';
import { iprLodReserve, type FromWorker, type ToWorker } from '../../src/world/workerProtocol';
// @ts-expect-error Offline kodér bez deklarací
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

vi.mock('../../src/data/iprBuildingTiles.json', () => ({ default: {
  't_1_-2.bin': [{ slot: 1, id: 101 }], 't_2_-2.bin': [{ slot: 2, id: 102 }],
} }));
vi.mock('../../src/data/iprCatalogParts.json', () => ({ default: { 't_2_-2.bin': 'extra' } }));
vi.mock('../../src/data/iprBridgeTiles.json', () => ({ default: [{ tx: 2, tz: -2, slots: [21] }] }));

const tile = { t: 'tile', tx: 2, tz: -2 } as const;
const far = { t: 'far', overviewPx: 16 } as const;
const roof = 'ipr-3d/t_2_-2.roofs.bin', catalog = 'ipr-3d/manifest.extra.json';
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const measured = (g: GeoArrays | null) => !!g?.position.some((v, i) => i % 3 === 1 && v === 17);

// Dva syntetické domy. Výchozí oddíl a samostatná střecha na dlaždici s mostem.
async function worker(fault?: 404 | 503 | 'lod' | 'survey-timeout' | 'outage', roofHeights?: 'wait') {
  const bbox = { minX: 500, minZ: -1000, maxX: 1500, maxZ: -500 };
  const files = new Map<string, Uint8Array | string>();
  const tiles = [1, 2].map(tx => {
    const x = tx * 500 + 50, id = 100 + tx;
    const buildings = [{ id, h: 10, p: [x, -950, x + 10, -950, x + 10, -940, x, -940] }];
    const world = encodeTile({ tx, tz: -2, buildings, roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [] });
    const a = [x, 17, -950], b = [x + 10, 17, -950], c = [x + 10, 17, -940], d = [x, 17, -940];
    const [{ bytes }] = encodeTiles([{ slot: tx, faces: [[a, b, c], [c, d, a]].map(points => ({ kind: 1, points })) }]);
    const part = tx === 1 ? '' : '.extra', file = tx === 1 ? 't_1_-2.bin' : 't_2_-2.roofs.bin';
    const source = `world/t_${tx}_-2.bin`;
    files.set(source, world);
    files.set('ipr-3d/' + file, bytes);
    files.set(`ipr-3d/manifest${part}.json`, JSON.stringify({
      version: 1, terrainSha256: 'dmr', waterLevelAsl: 185.1, horizontalEpsg: 5514, verticalEpsg: 5705, unitsPerMeter: 10,
      tiles: [{ file, slots: [tx], bytes: bytes.length, sha256: digest(bytes) }],
    }));
    files.set(`ipr-3d/osm-links${part}.json`, JSON.stringify({
      version: 1, sources: { [source]: digest(unpackWorldSync(world)) }, buildings: [{ slot: tx, id }],
    }));
    return { tx, tz: -2, buildings };
  });
  files.set('world/lod.bin', encodeLod({ tiles }));
  files.set('world/overview.bin', encodeOverview({ bbox, areas: [], roads: [], rails: [] }));
  const requests: string[] = [], messages: FromWorker[] = [];
  const network = { online: false };
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', async (file: string, init?: RequestInit) => {
    requests.push(file);
    if (fault === 'outage' && !network.online && file === catalog) throw new DOMException('Load request cancelled', 'AbortError');
    if (fault === 'lod' && file === 'world/lod.bin' && requests.indexOf(file) === requests.length - 1) return new Response(new Uint8Array(4));
    if (fault === 503 && file === catalog && requests.indexOf(file) === requests.length - 1) return new Response(null, { status: 503 });
    if (fault === 'survey-timeout' && file === catalog && requests.indexOf(file) === requests.length - 1) {
      return new Promise<Response>((_, reject) => {
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason));
      });
    }
    const data = files.get(file);
    if (!data || (fault === 404 && file === roof)) return new Response(null, { status: 404 });
    return new Response(typeof data === 'string' ? data : Uint8Array.from(data));
  });
  const signal = workerMessageSignal();
  vi.stubGlobal('self', { postMessage: (m: FromWorker, transfer?: Transferable[]) => {
    messages.push(fault === 'survey-timeout' ? structuredClone(m, { transfer }) : m);
    signal.notify();
  } });
  await import('../../src/world/worldWorker');
  const send = (data: ToWorker) => self.onmessage!({ data } as MessageEvent);
  const next = async <T extends FromWorker['t']>(type: T, timeout = 2000) => {
    const m = await signal.waitFor(() => {
      const index = messages.findIndex(m => m.t === type || m.t.endsWith('Error') || m.t === 'error');
      return index < 0 ? undefined : messages.splice(index, 1)[0];
    }, timeout, type);
    expect(m.t).toBe(type);
    return m as Extract<FromWorker, { t: T }>;
  };
  send({ t: 'init', dataUrl: '', manifest: { bbox, tileSize: 500 } as WorldManifest, terrainSha: 'dmr', roofHeights,
    terrain: { x0: 500, z0: -1000, nx: 2, nz: 2, cell: 1000, heights: new Float32Array(4), waterLevelAsl: 185.1 },
    base: encodeBase({ bbox, water: [], bridges: [], bridgeRails: [], passages: [], subwayEntrances: [] }).buffer as ArrayBuffer });
  return { send, next, requests, messages, network };
}

// První import přeloží worker se všemi závislostmi, v CI déle než celá mez testu. Největší skupiny modulů se proto přeloží
// předem, každá ve svém kroku; další importy (po `vi.resetModules`) už berou přeložené moduly.
for (const load of [
  () => import('../../src/city/furniturePlacer'), () => import('../../src/roads/workerRoads'), () => import('../../src/world/shopRooms'),
  () => import('../../src/world/planting'), () => import('../../src/world/iprRoof'), () => import('../../src/world/worldWorker'),
]) beforeAll(async () => {
  vi.stubGlobal('self', { postMessage() {} });
  await load();
  vi.unstubAllGlobals();
  vi.resetModules();
}, 5000);

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('po vadném lod.bin načte worker při dalším pokusu nový přehled', async () => {
  const { send, next, requests } = await worker('lod');
  send(far);
  await next('farError');
  send(far);
  await next('farDone');
  expect(requests.filter(f => f === 'world/lod.bin')).toHaveLength(2);
});

it('přehled neotevře vedlejší oddíl, první přiblížení vymění hotovou LOD1 před doručením LOD0', async () => {
  const { send, next, requests, messages } = await worker();
  send(far);
  const { levels } = await next('lodInit');
  const { list } = await next('lodTiles');
  // Dosud nenavštívený oddíl dostane rezervu pro pozdní LOD1 podle tabulky dlaždic.
  const reserve = iprLodReserve('t_2_-2.bin');
  expect(levels[0]).toEqual({
    vertices: list.reduce((n, t) => n + t.geo.position.length / 3, 0) + reserve.vertices,
    indices: list.reduce((n, t) => n + t.geo.index.length, 0) + reserve.indices,
  });
  expect(measured(list[0].geo)).toBe(true);
  expect(measured(list[1].geo)).toBe(false);
  expect(list[0].reserveIpr).toBeUndefined();
  expect(list[1].reserveIpr).toEqual(reserve);
  expect(requests.filter(f => f.includes('extra') || f.includes('t_2_-2'))).toEqual([]);
  send(tile);
  const upgrade = await next('iprUpgrade');
  expect(measured(upgrade.lod!)).toBe(true);
  expect(upgrade.near).toBeUndefined();
  // Po postMessage musí worker dojít až k čekání na iprApplied.
  await nextTurn();
  expect(messages.some(m => m.t === 'tile')).toBe(false);
  send({ t: 'iprApplied', key: '2,-2', ok: true });
  expect((await next('tile')).geo?.some(measured)).toBe(true);
  send({ ...tile, t: 'drop' });
  send(tile);
  expect((await next('tile')).geo?.some(measured)).toBe(true);
  expect(requests.filter(f => f.startsWith('ipr-3d/') && (f.includes('extra') || f.includes('t_2_-2'))))
    .toEqual([catalog, 'ipr-3d/osm-links.extra.json', roof]);
  expect(messages.some(m => m.t === 'iprUpgrade')).toBe(false);
});

it.each([{ ok: true, away: false }, { ok: false, away: false }, { ok: true, away: true }])(
  'po 503 rychlý návrat respektuje potvrzení $ok (během obnovy mimo dlaždici: $away)', async ({ ok, away }) => {
    const { send, next, requests, messages } = await worker(503);
    send(far);
    await next('farDone');
    vi.useFakeTimers();
    send(tile);
    expect((await next('tile')).geo?.some(measured)).toBe(false);
    if (away) send({ ...tile, t: 'drop' });
    await vi.advanceTimersByTimeAsync(1500);
    const upgrade = await next('iprUpgrade');
    expect(upgrade.near?.some(measured)).toBe(away ? undefined : true);
    expect(measured(upgrade.lod!)).toBe(true);
    const { IprTileCache } = await import('../../src/world/iprTileCache');
    const returned = vi.spyOn(IprTileCache.prototype, 'request');
    if (!away) send({ ...tile, t: 'drop' });
    send(tile);
    await vi.waitFor(() => expect(returned).toHaveBeenCalledWith(2, -2));
    await nextTurn();
    expect(messages.some(m => m.t === 'tile')).toBe(false);
    send({ t: 'iprApplied', key: '2,-2', ok });
    expect((await next('tile')).geo?.some(measured)).toBe(ok);
    expect(requests.filter(f => f.includes('extra') || f === roof)).toEqual([catalog, 'ipr-3d/osm-links.extra.json', catalog, roof]);
  });

it.each([undefined, 404] as const)('přiblížení před přehledem: oba LOD zachovají první výsledek (%s)', async fault => {
  const { send, next, requests, messages } = await worker(fault);
  send(tile);
  expect((await next('tile')).geo?.some(measured)).toBe(!fault);
  send(far);
  expect(measured((await next('lodTiles')).list[1].geo)).toBe(!fault);
  send({ ...tile, t: 'drop' });
  send(tile);
  expect((await next('tile')).geo?.some(measured)).toBe(!fault);
  expect(requests.filter(f => f === roof)).toHaveLength(1);
  expect(messages.some(m => m.t === 'iprUpgrade')).toBe(false);
});

it('kóta střechy i střecha IPR dorazí pozdě: dům má nejdřív výšku z kóty, potom ho vymění střecha IPR v obou úrovních (#1419)', async () => {
  const { send, next, messages } = await worker(503, 'wait');
  const top = (g: GeoArrays | null | undefined) => Math.max(...(g?.position.filter((_, i) => i % 3 === 1) ?? []));
  vi.useFakeTimers();
  send(far);
  send(tile);
  await vi.advanceTimersByTimeAsync(100);
  vi.useRealTimers();
  expect(messages.filter(m => m.t === 'tile' || m.t === 'lodTiles')).toEqual([]);
  // 199,1 m n. m. − 185,1 = 14 m; samotné OSM dává 10 m, střecha IPR 17 m
  send({ t: 'roofHeights', heights: new Map([[102, [199.1, null]]]) });
  const { list } = await next('lodTiles');
  expect(top(list.find(t => t.tx === 2)!.geo)).toBeCloseTo(14, 3);
  const { geo } = await next('tile');
  expect(Math.max(...geo!.map(top))).toBeCloseTo(14, 3);
  const upgrade = await next('iprUpgrade');
  expect(measured(upgrade.lod!)).toBe(true);
  expect(upgrade.near!.some(measured)).toBe(true);
}, 15000);

preparedTest('dlaždice přepnutá za běhu na nízký detail střech má v dálce stejnou výšku, okap i barvu jako postavená rovnou (#1419)', 1, async function* () {
  // Formát uložené dlaždice nese jen zaokrouhlenou výšku a obrys, okap i barva se musí doplnit z kót.
  const heights = new Map([[101, [199.1, 3, 'green']]]) as unknown as Extract<ToWorker, { t: 'roofHeights' }>['heights'];
  const low = { t: 'roofView', level: 'low', x: 1e5, z: 1e5 } as const;
  const direct = await worker(undefined, 'wait');
  direct.send({ t: 'roofHeights', heights });
  direct.send(low);
  direct.send(far);
  const { geo } = (await direct.next('lodTiles')).list.find(t => t.tx === 1)!;
  expect(measured(geo)).toBe(false);
  yield;
  vi.resetModules();
  const swapped = await worker(undefined, 'wait');
  swapped.send({ t: 'roofHeights', heights });
  swapped.send(far);
  expect(measured((await swapped.next('lodTiles')).list.find(t => t.tx === 1)!.geo)).toBe(true);
  swapped.send(low);
  const { lod } = await swapped.next('iprUpgrade');
  expect(lod!.position).toEqual(geo.position);
  expect(lod!.color).toEqual(geo.color);
});

it('nízký detail vynechá usazení v dálce, po zvýšení ho vyžádá, vedlejší oddíl ne', async () => {
  const { send, next, requests } = await worker();
  send({ t: 'roofView', level: 'low', x: 0, z: 0 });
  send(far);
  await next('farDone');
  const measuredFiles = () => requests.filter(f => f === 'ipr-3d/t_1_-2.bin' || f === roof);
  expect(measuredFiles()).toEqual([]);
  send({ t: 'roofView', level: 'medium', x: 0, z: 0 });
  expect((await next('iprUpgrade')).lod).toBeDefined();
  expect(measuredFiles()).toEqual(['ipr-3d/t_1_-2.bin']);
  expect(requests).not.toContain(catalog);
});


it('po vypršení hlaviček dodá výšky kolize už odeslané dlaždici bez výměny meshů', async () => {
  const { send, next, requests, messages } = await worker('survey-timeout');
  send({ t: 'roofView', level: 'low', x: 0, z: 0 });
  send({ ...tile, loadId: 7 });
  const first = await next('tile', 5500);
  expect(first).toMatchObject({ loadId: 7, awaitsIprTops: true });
  expect(first.iprTops).toBeUndefined();
  expect(requests.filter(file => file === catalog)).toHaveLength(1);
  const extra = await next('tileExtras', 5500);
  expect(extra.ipr).toEqual({ loadId: 7, tops: new Float32Array([0, 17]) });
  expect(requests.filter(file => file === catalog)).toHaveLength(2);
  expect(messages.some(m => m.t === 'iprUpgrade')).toBe(false);
}, 12_000);

/**
 * Krokuje falešný čas po malých dílech, dokud worker nepošle čekanou zprávu. Mezi kroky dostane skutečné otáčky
 * smyčky (digest, čtení těla), takže jeho lhůty mohou vzniknout i později než hned po odeslání zprávy. Počet kroků
 * proto nemá mez: na vytíženém stroji se otáčky vyčerpaly dřív, než worker lhůtu založil, a ta pak už neuplynula.
 * Zaseknutý test ukončí jeho vlastní limit (`signal`).
 */
async function stepUntil<T extends FromWorker['t']>(w: Awaited<ReturnType<typeof worker>>, type: T, signal: AbortSignal) {
  while (!signal.aborted && !w.messages.some(m => m.t === type || m.t.endsWith('rror'))) {
    await nextTurn();
    // po vypršení testu už nesahat na hodiny ani na zprávy dalšího testu
    signal.throwIfAborted();
    await vi.advanceTimersByTimeAsync(10);
  }
  signal.throwIfAborted();
  return w.next(type);
}

it('po výpadku delším než tři pokusy vymění „online“ střechy v obou úrovních', async ({ signal }) => {
  const w = await worker('outage');
  const { send, next, requests, messages, network } = w;
  send(far);
  await next('farDone');
  vi.useFakeTimers();
  send(tile);
  expect((await stepUntil(w, 'tile', signal)).geo?.some(measured)).toBe(false);
  await vi.advanceTimersByTimeAsync(40_000);
  expect(requests.filter(f => f === catalog).length).toBeGreaterThan(3);
  expect(messages.some(m => m.t === 'iprUpgrade')).toBe(false);
  network.online = true;
  send({ t: 'online' });
  const upgrade = await stepUntil(w, 'iprUpgrade', signal);
  expect(upgrade.near?.some(measured)).toBe(true);
  expect(measured(upgrade.lod!)).toBe(true);
  send({ t: 'iprApplied', key: '2,-2', ok: true });
});

it('bez usazení doplní výšky kolize i po výpadku delším než tři pokusy', async ({ signal }) => {
  const w = await worker('outage');
  const { send, requests, network } = w;
  send({ t: 'roofView', level: 'low', x: 0, z: 0 });
  vi.useFakeTimers();
  send({ ...tile, loadId: 7 });
  expect(await stepUntil(w, 'tile', signal)).toMatchObject({ loadId: 7, awaitsIprTops: true });
  await vi.advanceTimersByTimeAsync(40_000);
  expect(requests.filter(f => f === catalog).length).toBeGreaterThan(3);
  network.online = true;
  send({ t: 'online' });
  expect((await stepUntil(w, 'tileExtras', signal)).ipr).toEqual({ loadId: 7, tops: new Float32Array([0, 17]) });
});

it('uvolněná dlaždice znovu nenačte staré zaměření, ani když se před koncem odstupu vrátí s usazením', async ({ signal }) => {
  const w = await worker('outage');
  const { send, requests } = w;
  send({ t: 'roofView', level: 'low', x: 0, z: 0 });
  vi.useFakeTimers();
  send({ ...tile, loadId: 7 });
  expect((await stepUntil(w, 'tile', signal)).loadId).toBe(7);
  send({ ...tile, t: 'drop' });
  const before = requests.filter(f => f === catalog).length;
  send({ t: 'roofView', level: 'medium', x: 0, z: 0 });
  send({ ...tile, loadId: 8 });
  expect((await stepUntil(w, 'tile', signal)).loadId).toBe(8);
  await vi.advanceTimersByTimeAsync(40_000);
  // Jen sdílená mezipaměť: pokusy po 0, 1,5, 5, 13 a 33 s.
  expect(requests.filter(f => f === catalog).length - before).toBe(5);
});
