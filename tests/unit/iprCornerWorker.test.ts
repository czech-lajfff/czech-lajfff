import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
// @ts-expect-error Testovací pomocník bez deklarací
import { beforeD182 } from '../lib/ipr-before-d182.mjs';
// @ts-expect-error Testovací pomocník bez deklarací
import { publishedIpr } from '../lib/ipr-published.mjs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { preparedTest } from '../lib/preparedTest';
// @ts-expect-error Testovací pomocník bez deklarací
import { isolatedWorkerSelf } from '../offline/import-world-worker.mjs';
import parts from '../../src/data/iprCatalogParts.json';
import { iprCatalogFiles } from '../../src/data/iprCatalogParts.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, encodeLod, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import type { GeoArrays } from '../../src/world/buildingGeometry';
import type { FromWorker, ToWorker } from '../../src/world/workerProtocol';
import { buildings } from '../../tools/ipr-3d/batches/t_1_-2.json';

const read = (file: string) => readFileSync('public/data/' + file);
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const tile = { tx: 1, tz: -2 }, file = 't_1_-2.bin';
const world = 'world/' + file, roof = 'ipr-3d/' + file;
const [manifest, links] = iprCatalogFiles(parts[file]).map(name => 'ipr-3d/' + name);
const lod = encodeLod({ tiles: decodeLod(read('world/lod.bin')).tiles.filter(t => t.tx === 1 && t.tz === -2) });
const terrainBytes = unpackTerrainSync(read('terrain.bin')), terrainSha = sha(terrainBytes);

// Odstranit celý úhlopříčný díl i z počtu. Délka a SHA v místním katalogu
// budou odpovídat zkrácenému BIN, odmítnout jej musí až kontrola řezů.
function withoutDiagonal(bin: Buffer) {
  const group = 16 + bin.readUInt32LE(12);
  expect(bin.readUInt16LE(group)).toBe(1940);
  expect(bin.readUInt16LE(group + 2)).toBe(4);
  let at = group + 4;
  for (let i = 0; i < 3; i++) at += 8 + 10 * bin.readUInt16LE(at + 4) + 7 * bin.readUInt16LE(at + 6);
  expect([bin.readInt16LE(at), bin.readInt16LE(at + 2)]).toEqual([2, -1]);
  const short = Buffer.from(bin.subarray(0, at));
  short.writeUInt16LE(3, group + 2);
  return short;
}

// V každém dílu jeden bod krytiny ze zkoušky 730, společný oběma LOD.
const probes = [[996.731, 25.1, -501.094], [997.205, 25.1, -498.8],
  [1005.5164, 25.1, -515.1365], [1004.2123, 21.6, -499.5184]];
function geometry(meshes: (GeoArrays | null)[], upgraded: boolean) {
  expect(meshes.some(g => g?.index.length)).toBe(true);
  const found = new Set<number>();
  const hash = createHash('sha256');
  for (const mesh of meshes) {
    if (!mesh) continue;
    const { position: p, index } = mesh;
    hash.update(p).update(index);
    for (const i of index) {
      for (const [j, [x, y, z]] of probes.entries()) {
        if (Math.hypot(p[3 * i] - x, p[3 * i + 1] - y, p[3 * i + 2] - z) < .01) found.add(j);
      }
    }
  }
  expect(found.size).toBe(upgraded ? 4 : 0);
  return hash.digest('hex');
}

/** mez jednoho kroku, dřív platila pro celou návštěvu */
const LIMIT = 15_000;
// Přerušený worker ještě dobíhá a `self` i `fetch` čte až při použití. Mezi návštěvami a po poslední proto
// zůstává klidové prostředí: zprávy nikam nejdou a stahování se nedokončí. vi.unstubAllGlobals vrací právě je.
const idle = { postMessage: (_message: FromWorker) => { /* nikdo neposlouchá */ } };
const quiet = { self: idle, crypto: webcrypto, fetch: () => new Promise<Response>(() => { /* nikdy */ }) };
for (const [name, value] of Object.entries(quiet)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
/** zdržená odpověď na vlastní dlaždici, jen pro zkoušku opožděného workeru */
let heldTile: (() => Promise<Response>) | null = null;

// První překlad workeru se všemi závislostmi je nejdelší část, proto běží předem po částech.
for (const load of [
  () => import('../../src/city/furniturePlacer'), () => import('../../src/roads/workerRoads'), () => import('../../src/world/shopRooms'),
  () => import('../../src/world/planting'), () => import('../../src/world/iprRoof'), () => import('../../src/world/worldWorker'),
]) beforeAll(async () => {
  await load();
  vi.resetModules();
}, LIMIT);

// Po vypršení kroku by návštěva dál čekala na svůj worker a zasáhla do dalšího testu. Proto se přeruší
// a další začne až po jejím úklidu, i kdyby se rozdělaný import protáhl.
let abort = () => {};
let last = Promise.resolve();
afterEach(() => abort());

type State = 'ok' | 'off' | '404' | 'hash' | 'incomplete';
/** počet yield ve `visit` */
const steps = (state: State) => state === 'ok' ? 6 : 5;

async function* visit(state: State): AsyncGenerator<void, { near: string; far: string }> {
  let ended = false;
  const aborted = new Promise<never>((_, reject) => {
    abort = () => { ended = true; reject(new Error('Návštěva skončila předčasně')); };
  });
  aborted.catch(() => { /* čeká na ni jen next */ });
  const previous = last;
  let closed = () => {};
  last = new Promise<void>(resolve => { closed = resolve; });
  await previous;
  try {
    if (ended) throw new Error('Návštěva skončila předčasně');
    // Skutečný worker a místní podklady. Registrace a oba JSON jen pro tento test.
    // D193: roh leží ve zmrazeném souboru pod vrstvou IPRA s novými díly. Neúplný roh se proto zkouší
    // na zmrazeném souboru s registrací jen jeho slotů, odmítnout ho musí opět až kontrola řezů.
    const full = publishedIpr(read(roof)), prior = beforeD182(full);
    const bin = state === 'incomplete' ? withoutDiagonal(prior) : full;
    const priorSlots = new Set(decodeIprTile(Uint8Array.from(prior).buffer, tile.tx, tile.tz).keys());
    const listed = state === 'incomplete' ? buildings.filter(b => priorSlots.has(b.slot)) : buildings;
    vi.resetModules();
    vi.doMock('../../src/data/iprBuildingTiles.json', () => ({ default: state === 'off' ? {} : { [file]: listed } }));
    const terrain = decodeTerrain(terrainBytes);
    const record = { file, slots: listed.map(b => b.slot), bytes: bin.length,
      sha256: state === 'hash' ? '0'.repeat(64) : sha(bin) };
    const requests: string[] = [], messages: FromWorker[] = [];
    const { worker, send: run, isCurrent } = isolatedWorkerSelf(messages);
    vi.stubGlobal('crypto', webcrypto);
    // Nedostupné sousedy worker zkouší třikrát s prodlevami 400, 800 a 1200 ms. Pokusy zůstanou, čekání (skoro 5 s) ne.
    const wait = setTimeout;
    vi.stubGlobal('setTimeout', (run: () => void, ms?: number) => wait(run, ms === 400 || ms === 800 || ms === 1200 ? 1 : ms));
    vi.stubGlobal('fetch', async (url: string) => {
      if (ended || !isCurrent()) return new Promise<Response>(() => { /* opožděný worker z přerušeného testu */ });
      requests.push(url);
      if (url === world && heldTile) return heldTile();
      if (url === manifest) return Response.json({ version: 1, tiles: [record], terrainSha256: terrainSha,
        objects: JSON.parse(read(manifest).toString()).objects,
        waterLevelAsl: terrain.waterLevelAsl, unitsPerMeter: 10, horizontalEpsg: 5514, verticalEpsg: 5705 });
      if (url === links) return Response.json({ version: 1, sources: { [world]: sha(unpackWorldSync(read(world))) }, buildings: listed });
      if (url === roof && state !== '404') return new Response(Uint8Array.from(bin));
      if (url === 'world/lod.bin') return new Response(Uint8Array.from(lod));
      if (url === world || url === 'world/overview.bin' || (state !== 'ok' && url.startsWith('world/t_')))
        return new Response(Uint8Array.from(read(url)));
      return new Response(null, { status: 404 });
    });
    const events = new EventTarget();
    const post = worker.postMessage;
    worker.postMessage = (m: FromWorker) => { post(m); events.dispatchEvent(new Event('message')); };
    vi.stubGlobal('self', worker);
    yield;
    await import('../../src/world/worldWorker');
    yield;
    const send = (data: ToWorker) => {
      expect(self).toBe(worker);
      run(data);
    };
    // Čekáme na zprávu workeru bez vlastní časové meze; platí limit kroku.
    const next = async <T extends FromWorker['t']>(type: T) => {
      const m = messages.shift() ?? await Promise.race([aborted, new Promise<FromWorker>(resolve => {
        let done = false;
        const onMessage = () => queueMicrotask(() => {
          if (done) return;
          const value = messages.shift();
          if (!value) return;
          done = true;
          events.removeEventListener('message', onMessage);
          resolve(value);
        });
        events.addEventListener('message', onMessage);
      })]);
      expect(m.t, 'message' in m ? m.message : undefined).toBe(type);
      return m as Extract<FromWorker, { t: T }>;
    };
    send({ t: 'init', dataUrl: '', terrain, terrainSha,
      manifest: JSON.parse(read('world/index.json').toString()), base: Uint8Array.from(read('world/base.bin')).buffer });
    send({ t: 'far', overviewPx: 16 });
    await next('overview');
    await next('lodInit');
    yield;
    const { list: [block] } = await next('lodTiles');
    await next('farDone');
    await next('farWoods');
    const far = geometry([block.geo], false);
    expect(requests.some(r => r.startsWith('ipr-3d/'))).toBe(false);
    yield;

    send({ t: 'tile', ...tile });
    if (state === 'ok') {
      const upgrade = await next('iprUpgrade');
      expect(upgrade).toMatchObject(tile);
      geometry([upgrade.lod!], true);
      send({ t: 'iprApplied', key: '1,-2', ok: true });
      yield;
    }
    const near = geometry((await next('tile')).geo!, state === 'ok');
    const neighbourRequests = () => requests.filter(r => r === 'world/t_1_-1.bin').length;
    const firstAttempts = neighbourRequests();
    expect(firstAttempts).toBeGreaterThan(0);
    yield;
    send({ t: 'drop', ...tile });
    send({ t: 'tile', ...tile });
    expect(geometry((await next('tile')).geo!, state === 'ok')).toBe(near);
    expect(messages).toEqual([]);
    expect(requests.filter(r => r.startsWith('ipr-3d/')).sort()).toEqual(state === 'off' ? [] : [manifest, links, roof].sort());
    expect(requests.filter(r => r === world)).toEqual([world, world]);
    // Sousední stromy nejsou dostupné (404): dlaždice přesto doběhla a při návratu se zkusí znovu.
    if (state === 'ok') expect(neighbourRequests()).toBeGreaterThan(firstAttempts);
    return { near, far };
  } finally {
    ended = true;
    vi.unstubAllGlobals();
    vi.doUnmock('../../src/data/iprBuildingTiles.json');
    vi.resetModules();
    closed();
  }
}

preparedTest('Klimentská: worker osadí všechny čtyři díly u vlastníka a zachová je po návratu', steps('ok'), async function* () {
  yield* visit('ok');
}, LIMIT);

// Podobu bez registrace srovnávají všechny vady, postaví se jen jednou. Když se to nepovede, žádná se nesrovnává.
describe('Klimentská proti podobě bez registrace', () => {
  let expected: { near: string; far: string } | undefined;
  const run = visit('off');
  for (let i = 0; i <= steps('off'); i++) beforeAll(async () => {
    const step = await run.next();
    if (step.done) expected = step.value;
  }, LIMIT);
  afterAll(async () => { abort(); await run.return({ near: '', far: '' }); }, LIMIT);

  it('Klimentská: bez registrace se nestahují střechy a obě LOD zůstanou z OSM', () => {
    expect(expected).toBeDefined();
  });

  for (const [name, fault] of [['404', '404'], ['jiný otisk', 'hash'], ['neúplný roh', 'incomplete']] as const) preparedTest(`Klimentská: ${name} ponechá obě LOD jako bez registrace`, steps(fault), async function* () {
    expect(yield* visit(fault)).toEqual(expected);
  }, LIMIT);
});

preparedTest('Klimentská: worker přerušené návštěvy doběhne naprázdno, i když další návštěva nezačne', 5, async function* () {
  const run = visit('404');
  let requested = () => {}, fail = () => {};
  const waiting = new Promise<void>(resolve => { requested = resolve; });
  // Po vypršení musí skončit i čekání této zkoušky, jinak by se nespustil její úklid.
  let stop = () => {};
  const stopped = new Promise<never>((_, reject) => { stop = () => reject(new Error('Zkouška skončila předčasně')); });
  stopped.catch(() => { /* čeká se na ni jen v race */ });
  let endVisit = () => {};
  try {
    const first = run.next(); // návštěva si hned nastaví abort
    endVisit = abort;
    abort = () => { endVisit(); stop(); };
    await first;
    yield;
    for (let i = 1; i < 4; i++) { await run.next(); yield; }
    heldTile = () => { requested(); return new Promise(resolve => { fail = () => resolve(new Response(new Uint8Array(8))); }); }; // poškozená dlaždice
    const late = new Promise<FromWorker>(resolve => { vi.spyOn(idle, 'postMessage').mockImplementation(resolve); });
    const interrupted = run.next();
    await Promise.race([waiting, stopped, interrupted.then(() => { throw new Error('Návštěva doběhla bez vyžádání dlaždice'); })]);
    endVisit();
    await expect(interrupted).rejects.toThrow('Návštěva skončila předčasně');
    expect(self).toBe(idle);
    yield;
    fail();
    expect(await Promise.race([late, stopped])).toMatchObject({ t: 'tileError', ...tile });
  } finally {
    // Návštěva se posouvá ručně, vnější generátor ji tedy sám nezavře.
    endVisit();
    await run.return({ near: '', far: '' });
    heldTile = null;
    vi.restoreAllMocks();
  }
}, LIMIT);
