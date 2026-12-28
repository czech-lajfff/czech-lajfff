import { Buildings } from '../../src/world/Buildings';
import { parts, roofFile } from '../lib/ipr-catalog.mjs';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { iprCatalogFiles } from '../../src/data/iprCatalogParts.mjs';
import { iprDigest, loadBuildingIpr } from '../../src/data/ipr3d';
import { publishedHeights, raise } from '../lib/roof-heights';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { iprLodAdditions, lodBuildingIds } from '../../src/world/iprLodAdditions';
import { collectIprLodNeighbours } from '../../src/world/iprLodSeams';
import { fitIprRoof, fitRidgeRoofs } from '../../src/world/iprRoof';
import { sampleHeight } from '../../src/world/heightfield';
import { iprLodReserve } from '../../src/world/workerProtocol';
import { sharedParts } from '../../src/world/iprSharedRoof';
import { batchCatalog, parseBatch } from '../../tools/ipr-3d/batches.mjs';
import { batchRidges } from '../lib/ipr-ridges.mjs';
import { isCastle } from '../../src/world/castle/castleMesh';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { checkLodGrowth } from './ipr-lod-growth.mjs';
import { tileScope } from './ipr-scope.mjs';
import { partitionRoundRobin } from './test-shards.mjs';
import { workerMessageSignal } from './worker-message-signal.mjs';
import { importWorldWorker, isolatedWorkerSelf } from './import-world-worker.mjs';

// Pozice bloků LOD jsou v Int16 po 1/32 m od středu zakódovaného v `w` (packLodPositions); dekóduje je
// shader bloků. Srovnávají se v metrech, nejvýš o půl kroku.
const LOD_TOLERANCE = 1 / 64 + 1e-6;
const lodMetres = (a, i) => {
  const vertex = Math.floor(i / 3), axis = i % 3;
  if (axis === 1) return a.getY(vertex) / 32;
  const code = a.getW(vertex) + 32768, cx = Math.floor(code / 256);
  return ((axis ? code - cx * 256 : cx) - 128) * 256 + a.getComponent(vertex, axis) / 32;
};

const checked = tileScope('tests/offline/ipr-batches-test-support.mjs');
const inputCache = new Map();
const read = file => {
  let bytes = inputCache.get(file);
  if (!bytes) {
    bytes = Buffer.from(readFileSync('public/data/' + file));
    inputCache.set(file, bytes);
  }
  // Volající mock smí záměrně poškodit kopii; podklad mezipaměti zůstává neměnný.
  return Uint8Array.from(bytes).buffer;
};
const tileRecordsCache = new Map();
const tileRecords = file => {
  let records = tileRecordsCache.get(file);
  if (!records) {
    records = raise(decodeTile(read('world/' + file)).buildings, terrain, roofHeights);
    tileRecordsCache.set(file, records);
  }
  return records;
};
const { batches } = batchCatalog();
const terrainBytes = unpackTerrainSync(read('terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
// Kóty střech nejsou v dlaždicích ani v LOD, doplní je až worker (#1419): test má počítat se stejnými domy jako hra.
const roofHeights = publishedHeights();
const baseBytes = read('world/base.bin');
const manifest = JSON.parse(readFileSync('public/data/world/index.json'));
// Node 18 nemá globální `crypto`. Otisk terénu a první načtení modulů workeru patří
// k načtení souboru: na vytíženém stroji jsou nejdražší a zkracovaly by mez prvního testu.
vi.stubGlobal('crypto', webcrypto);
const terrainSha = await iprDigest(terrainBytes);
vi.stubGlobal('self', {});
await importWorldWorker();
vi.unstubAllGlobals();
const height = (x, z) => sampleHeight(terrain, x, z);
const lodData = decodeLod(read('world/lod.bin'));
const blocks = lodData.tiles;
for (const t of blocks) raise(t.buildings, terrain, roofHeights);
const blockByFile = new Map(blocks.map(tile => [tileFile(tile.tx, tile.tz), tile]));
const lodIds = lodBuildingIds(lodData);
const rawCounts = new Map();
for (const tile of blocks) for (const { id } of tile.buildings) rawCounts.set(id, (rawCounts.get(id) ?? 0) + 1);
// Vázané budovy, které v celém lod.bin chybějí: LOD1 jim doplní společné pravidlo.
const lodAdditions = Object.fromEntries(batches.map(({ tile, buildings }) => [tileFile(...tile),
  buildings.map(b => b.id).filter(id => !rawCounts.has(id)).sort((a, b) => a - b)]).filter(([, ids]) => ids.length));

function levels(p) {
  const values = Array.from({ length: p.length / 2 }, (_, i) => height(p[2 * i], p[2 * i + 1]));
  return { base: Math.min(...values), max: Math.max(...values) };
}

// Spojené úlomky střech (iprRoofFaces.ts) nemají vrchol uprostřed rovné hrany ani plochy.
// Takový bod hřebene musí ležet na nakreslené ploše, výškově ve stejné mezi jako vrchol.
function lies({ position: p, index }, [x, y, z]) {
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const ux = p[b] - p[a], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vz = p[c + 2] - p[a + 2], det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-4) continue;
    const s = ((x - p[a]) * vz - (z - p[a + 2]) * vx) / det, t = (ux * (z - p[a + 2]) - uz * (x - p[a])) / det;
    if (s < -.01 || t < -.01 || s + t > 1.01) continue;
    if (Math.abs(p[a + 1] + s * (p[b + 1] - p[a + 1]) + t * (p[c + 1] - p[a + 1]) - y) < .08) return true;
  }
  return false;
}

function contains(mesh, [x, y, z]) {
  const p = mesh.position;
  for (let i = 0; i < p.length; i += 3) {
    if (Math.abs(p[i] - x) < .18 && Math.abs(p[i + 1] - y) < .08 &&
      Math.hypot(p[i] - x, p[i + 2] - z) < .18) return true;
  }
  return false;
}

/** Mřížka vrcholů pro rychlé hledání bodu ve velké vzdálené dávce. */
function vertexGrid(mesh) {
  const p = mesh.position, grid = new Map();
  for (let i = 0; i < p.length; i += 3) {
    const key = `${Math.floor(p[i] / .2)},${Math.floor(p[i + 1] / .1)},${Math.floor(p[i + 2] / .2)}`;
    let bucket = grid.get(key);
    if (!bucket) grid.set(key, bucket = []);
    bucket.push(p[i], p[i + 1], p[i + 2]);
  }
  return grid;
}

/** bod leží uvnitř hmoty: paprsek vzhůru i do čtyř stran (kousek od bodu na obrysu) narazí na plochu */
function buried(mesh, [px, py, pz]) {
  const { position: p, index } = mesh, hit = (o, d) => {
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => index[i + k] * 3);
      const e = [0, 1, 2].map(k => p[b + k] - p[a + k]), f = [0, 1, 2].map(k => p[c + k] - p[a + k]), t = o.map((v, k) => v - p[a + k]);
      const cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
      const h = cr(d, f), det = dot(e, h);
      if (Math.abs(det) < 1e-9) continue;
      const u = dot(t, h) / det, q = cr(t, e), v = dot(d, q) / det, k = dot(f, q) / det;
      if (u >= 0 && v >= 0 && u + v <= 1 && k > 0 && k < 100) return true;
    }
    return false;
  };
  // hřeben na obrysu splývá se stěnou vyššího domu, proto stačí jeden ze čtyř bodů těsně vedle něj
  return [[.2, .2], [.2, -.2], [-.2, .2], [-.2, -.2]].some(([dx, dz]) => [[0, 1, 0], [1, 0, .01], [-1, 0, .01], [.01, 0, 1], [.01, 0, -1]].every(d => hit([px + dx, py, pz + dz], d)));
}

function gridContains(grid, [x, y, z]) {
  const cx = Math.floor(x / .2), cy = Math.floor(y / .1), cz = Math.floor(z / .2);
  for (let ix = cx - 1; ix <= cx + 1; ix++)
    for (let iy = cy - 1; iy <= cy + 1; iy++)
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const bucket = grid.get(`${ix},${iy},${iz}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 3) {
          if (Math.abs(bucket[i] - x) < .18 && Math.abs(bucket[i + 1] - y) < .08 &&
            Math.hypot(bucket[i] - x, bucket[i + 2] - z) < .18) return true;
        }
      }
  return false;
}

export function registerIprBatchesShard(shard, shardCount) {
const batchPartitions = partitionRoundRobin(batches, shardCount);
const additionFiles = Object.keys(lodAdditions);
const additionPartitions = partitionRoundRobin(additionFiles, shardCount);
const sharedFiles = new Set(sharedParts.map(p => tileFile(p.tx, p.tz)));
const batchesByFile = new Map(batches.map(b => [tileFile(...b.tile), b]));
const normalRepresentative = additionFiles.find(file => !parts[file] && !sharedFiles.has(file));
const deferredRepresentative = additionFiles.find(file => parts[file] && !sharedFiles.has(file));
const largestRepresentative = additionFiles.reduce((largest, file) =>
  !largest || batchesByFile.get(file).buildings.length > batchesByFile.get(largest).buildings.length ? file : largest, '');
const stateRepresentatives = new Set([
  normalRepresentative, deferredRepresentative, ...sharedFiles, largestRepresentative, 't_9_0.bin',
].filter(file => additionFiles.includes(file)));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

if (shard === 0) it('odmítne záměnu dlaždice, prázdnou dávku i neseřazené nebo dvojí sloty', () => {
  const b = batches[0], file = tileFile(...b.tile).replace('.bin', '.json');
  expect(() => parseBatch('t_99_99.json', b)).toThrow();
  for (const buildings of [[], [b.buildings[0], b.buildings[0]], [{ slot: 2, id: 2, iprId: 2 }, { slot: 1, id: 1, iprId: 1 }]]) {
    expect(() => parseBatch(file, { ...b, buildings })).toThrow();
  }
});

for (const [index, { tile: [tx, tz], buildings }] of batchPartitions[shard].entries()) {
  if (!checked(index) && !stateRepresentatives.has(tileFile(tx, tz))) continue;
  const file = tileFile(tx, tz);
  const binary = roofFile(file);
  describe(file, () => {
    const lod = blockByFile.get(file);
    const approved = lodAdditions[file] ?? [];
    const placed = new Map();
    let records, recordsById, list, listById, ridgeRoofs, load, bound, status;

    beforeEach(async () => {
      status = 'ok';
      vi.stubGlobal('crypto', webcrypto);
      const bytes = read('world/' + file);
      records = tileRecords(file);
      recordsById = new Map();
      for (const record of records) {
        const matches = recordsById.get(record.id) ?? [];
        matches.push(record);
        recordsById.set(record.id, matches);
      }
      load = () => loadBuildingIpr('/', tx, tz, terrain.waterLevelAsl, terrainSha, async () => bytes);
      vi.stubGlobal('fetch', async url => {
        const path = url.slice(1);
        if (path === 'ipr-3d/' + binary && status === '404') return new Response(null, { status: 404 });
        const body = read(path);
        if (path === 'ipr-3d/' + binary && status === 'hash') new Uint8Array(body)[0] ^= 1;
        return new Response(body);
      });
      bound = await load();
      expect([...bound.keys()]).toEqual(buildings.map(b => b.id));
      // Hřebeny jsou vlastností celé dlaždice. Počítej je jednou, ne znovu
      // pro každý dům v každém z oddílů po 12 domech.
      ridgeRoofs = fitRidgeRoofs(records, bound, r => levels(r.p).base);
      list = lod.buildings.map(b => {
        const { base, max } = levels(b.p);
        return { b: { ...b, h: b.h + (max - base) }, base, tx, tz };
      });
      listById = new Map();
      for (const entry of list) {
        const matches = listById.get(entry.b.id) ?? [];
        matches.push(entry);
        listById.set(entry.b.id, matches);
      }
    }, 5000);
    afterEach(() => placed.clear());

    // Osazení hustých dlaždic dominuje času testu. Každá skupina má
    // vlastní limit 5 s, obě geometrie se dál ověřují nad celou dlaždicí.
    const size = 12;
    for (let start = 0; start < buildings.length; start += size) {
      beforeEach(() => {
        for (const { id } of buildings.slice(start, start + size)) {
          const matches = recordsById.get(id) ?? [];
          expect(matches, String(id)).toHaveLength(1);
          // Ručně modelované památky a hmoty Hradu nezobrazují střechy své původní budovy OSM.
          if (isHiddenBuilding(matches[0]) || isCastle(id)) continue;
          // Doplnění vyžaduje absenci v celém lod.bin, nestačí chybějící místní záznam.
          // Přítomná budova musí být v lod.bin právě jednou.
          const expected = approved.includes(id) ? 0 : 1;
          expect(rawCounts.get(id) ?? 0, String(id)).toBe(expected);
          expect(listById.get(id) ?? [], String(id)).toHaveLength(expected);
          const [rec] = matches, { base, max } = levels(rec.p);
          const iprRoof = ridgeRoofs?.get(id) ?? fitIprRoof(rec, bound.get(id), base);
          expect(iprRoof, String(id)).not.toBeNull();
          placed.set(id, { rec, base, top: max + rec.h, iprRoof });
        }
      }, 5000);
    }

    function checkLod() {
      const original = buildLodGeometry(list, height, true, undefined, undefined, true);
      const neighbours = collectIprLodNeighbours(records, [...placed.values()].map(v => v.rec));
      const added = iprLodAdditions(lod, records, placed, lodIds);
      // Budovu nahrazenou vlastním modelem památky (např. Loreta) už LOD1 nedoplňuje.
      const shown = approved.filter((id) => !isHiddenBuilding(recordsById.get(id)?.[0]));
      expect(added.map(({ b }) => b.id)).toEqual(shown);
      const active = [...list, ...added];
      const activeById = new Map();
      for (const entry of active) {
        const matches = activeById.get(entry.b.id) ?? [];
        matches.push(entry);
        activeById.set(entry.b.id, matches);
      }
      for (const id of shown) {
        const entries = activeById.get(id) ?? [];
        expect(entries, String(id)).toHaveLength(1);
        expect(entries[0].b).toBe(placed.get(id).rec);
      }
      const far = buildLodGeometry(active, height, true, placed, neighbours, true);
      // Pozdní výměna i obnova po výpadku musí zůstat ve slotu dávky (rezerva podle dlaždice).
      const reserve = iprLodReserve(file);
      checkLodGrowth(file, original, far);
      const key = [tx, tz].join(',');
      const scene = new Buildings({ tileSize: 500, list: [[tx, tz, 0, 0]] });
      scene.initLod(1, [{ vertices: original.position.length / 3 + reserve.vertices, indices: original.index.length + reserve.indices }]);
      scene.addLodTile(tx, tz, original, [], reserve);
      expect(scene.upgradeIpr(key, undefined, far)).toBe(true);
      expect(scene.lodGroup.children).toHaveLength(1);
      const batch = scene.lodGroup.children[0], geometry = batch.geometry;
      expect(far.position.every((v, i) => Math.abs(lodMetres(geometry.attributes.position, i) - v) <= LOD_TOLERANCE)).toBe(true);
      expect(geometry.index.array.subarray(0, far.index.length).every((v, i) => v === far.index[i])).toBe(true);
      expect(scene.upgradeIpr(key, undefined, original)).toBe(true);
      expect(scene.lodGroup.children).toHaveLength(1);
      return { far, farGrid: vertexGrid(far) };
    }

    // Sestavení a výměna LOD1 i hřebeny po skupinách domů mají každé vlastní mez 5 s.
    // Hřebeny se dál ověřují proti téže geometrii celé dlaždice.
    let prepared;
    beforeEach(() => {
      prepared = checkLod();
      return () => { prepared = undefined; };
    }, 5000);
    for (let start = 0; start < buildings.length; start += size) beforeEach(() => {
      const { far, farGrid } = prepared;
      for (const [i, { id }] of buildings.slice(start, start + size).entries()) {
        if (isHiddenBuilding(recordsById.get(id)?.[0]) || isCastle(id)) continue;
        const point = batchRidges[[tx, tz].join(',')][start + i];
        const near = buildTileGeometry([placed.get(id)], () => false);
        expect(contains(near, point) || lies(near, point), String(id)).toBe(true);
        // Dům celý uvnitř vyššího domu se v dálce nekreslí (#1408): jeho hřeben musí být uvnitř toho druhého, zakrytý shora i ze stran.
        expect(gridContains(farGrid, point) || buried(far, point), String(id)).toBe(true);
      }
    }, 5000);

    it('vazby, obě úrovně, návrat k OSM a obnova celé dlaždice', async () => {
      for (status of ['404', 'hash']) expect(await load()).toBeNull();
      status = 'ok';
      expect([...(await load()).keys()]).toEqual([...bound.keys()]);
    });
  });
}

// Sonda na vstupu skutečného sestavení workeru. Omezujeme pouze rozsah přehledu.
// Čtyři stavy po dvou průchodech detailem a přehledem. Každá odpověď má dál limit 3 s.
const scenarioTimeout = 15_000;
if (shard === 0) it('pravidlo doplní LOD1 jen vázaným budovám mimo lod.bin, každé jednou', () => {
  const all = Object.values(lodAdditions).flat();
  expect(all.length).toBeGreaterThan(0);
  expect(new Set(all).size).toBe(all.length);
  for (const id of all) expect(lodIds.has(id), String(id)).toBe(false);
});
if (shard === 0) it('pevné oddíly pokrývají každou dávku právě jednou', () => {
  const allBatches = batchPartitions.flat(), allFiles = additionPartitions.flat();
  expect(allBatches).toHaveLength(batches.length);
  expect(new Set(allBatches.map(b => tileFile(...b.tile))).size).toBe(batches.length);
  expect(allBatches.every(b => batches.includes(b))).toBe(true);
  expect(allFiles).toHaveLength(additionFiles.length);
  expect(new Set(allFiles).size).toBe(additionFiles.length);
  expect(allFiles.every(file => additionFiles.includes(file))).toBe(true);
  expect(stateRepresentatives.has(normalRepresentative)).toBe(true);
  expect(stateRepresentatives.has(deferredRepresentative)).toBe(true);
  expect([...sharedFiles].some(file => stateRepresentatives.has(file))).toBe(true);
  expect(stateRepresentatives.has(largestRepresentative)).toBe(true);
});

const workerStates = ['404', 'hash', 'osmHash', 'ok'];
for (const [index, file] of additionPartitions[shard].entries()) {
  if (!checked(index) && !stateRepresentatives.has(file)) continue;
  const ids = lodAdditions[file];
  const binary = roofFile(file);
  const [catalogFile, linksFile] = iprCatalogFiles(parts[file]);
  const { tx, tz } = blockByFile.get(file);
  const records = tileRecords(file);
  const recordsById = new Map();
  for (const record of records) if (!recordsById.has(record.id)) recordsById.set(record.id, record);
  const lod = encodeLod({ tiles: [blockByFile.get(file)] });
  // Všichni zástupci stavů se dělí po stavech, aby žádný scénář nepřekračoval ani se neblížil limitu 15 s na slabším stroji.
  // Nejrychlejší zástupce t_-9_-6.bin navíc projde všechny čtyři stavy po sobě opakovaným init ve stejném workeru.
  const scenarios = stateRepresentatives.has(file) || ['t_9_0.bin', 't_-3_0.bin', 't_-3_1.bin'].includes(file)
    ? [
        ...workerStates.map(state => ({ label: state, states: [state] })),
        ...(file === 't_-9_-6.bin' ? [{ label: '404, hash, osmHash, ok', states: workerStates }] : []),
      ]
    : [{ label: 'ok', states: ['ok'] }];
  describe(file, () => {
    // Otisky náhradní podoby jsou jen data. Samostatné stavy je sdílejí, aby ji každý nepočítal znovu.
    let fallback;
    it.each(scenarios)('$label – worker doplňuje jen platnou LOD1, i po návratu', async ({ states }) => {
      let ended = false;
      vi.stubGlobal('crypto', webcrypto);
      const signal = workerMessageSignal();
      const messages = [];
      const { worker, send: runInWorker, isCurrent } = isolatedWorkerSelf(messages);
      const rawPost = worker.postMessage;
      worker.postMessage = m => {
        if (ended || !isCurrent()) return;
        const before = messages.length;
        rawPost(m);
        if (messages.length > before) signal.notify();
      };
      vi.stubGlobal('self', worker);
      await importWorldWorker();
      const geometry = await import('../../src/world/buildingGeometry');
      const origBuild = geometry.buildLodGeometry;
      const origBuildQuadrants = geometry.buildLodQuadrants;
      const buildCalls = [];
      const buildQuadrantsCalls = [];
      const build = vi.spyOn(geometry, 'buildLodGeometry').mockImplementation((...args) => {
        if (!ended && isCurrent()) buildCalls.push(args);
        return origBuild(...args);
      });
      const buildQuadrants = vi.spyOn(geometry, 'buildLodQuadrants').mockImplementation((...args) => {
        if (!ended && isCurrent()) buildQuadrantsCalls.push(args);
        return origBuildQuadrants(...args);
      });
      onTestFinished(() => {
        ended = true;
        build.mockRestore();
        buildQuadrants.mockRestore();
      });
      const digest = g => g && createHash('sha256').update(g.position).update(g.index).digest('hex');
      const send = data => {
        expect(ended).toBe(false);
        expect(globalThis.self).toBe(worker);
        runInWorker(data);
      };
      const reply = async type => {
        expect(ended).toBe(false);
        expect(globalThis.self).toBe(worker);
        const message = await signal.waitFor(() => messages.find(
          m => m.t === type || /error$/i.test(m.t)), 3000, type);
        expect(ended).toBe(false);
        expect(globalThis.self).toBe(worker);
        expect(message.t, message.message).toBe(type);
        return message;
      };
      async function survey(status) {
        expect(ended).toBe(false);
        expect(globalThis.self).toBe(worker);
        const fetch = vi.fn(async path => {
          if (path === 'world/lod.bin') return new Response(lod.slice(0));
          const roof = path === 'ipr-3d/' + binary;
          if (path === 'roads.bin' || (roof && status === '404')) return new Response(null, { status: 404 });
          // Ponechat oba BIN dekódovatelné: jedinou příčinou odmítnutí musí být otisk.
          if (status === 'hash' && path === 'ipr-3d/' + catalogFile) {
            const catalog = JSON.parse(readFileSync('public/data/' + path));
            catalog.tiles.find(t => t.file === binary).sha256 = '0'.repeat(64);
            return Response.json(catalog);
          }
          if (status === 'osmHash' && path === 'ipr-3d/' + linksFile) {
            const links = JSON.parse(readFileSync('public/data/' + path));
            links.sources['world/' + file] = '0'.repeat(64);
            return Response.json(links);
          }
          return new Response(read(path));
        });
        vi.stubGlobal('fetch', path => {
          if (ended || !isCurrent()) return new Promise(() => {});
          return fetch(path);
        });
        send({ t: 'init', dataUrl: '', manifest, terrain, terrainSha, base: baseBytes.slice(0), roofHeights });
        async function detail() {
          messages.length = 0;
          send({ t: 'tile', tx, tz });
          const tile = await reply('tile');
          expect(tile).toMatchObject({ tx, tz });
          return tile.geo.map(digest);
        }
        const results = [];
        // Stabilitu po návratu ověřují zástupci všech stavů; ostatním dlaždicím stačí jeden průchod.
        const passes = stateRepresentatives.has(file) ? 2 : 1;
        for (let i = 0; i < passes; i++) {
          // U odložených oddílů vyvolá načtení střech až první detail.
          const near = parts[file] && await detail();
          buildCalls.length = 0;
          buildQuadrantsCalls.length = 0;
          messages.length = 0;
          send({ t: 'far', overviewPx: 16 });
          await reply('farDone');
          const [[list, , , placed]] = buildCalls;
          expect(buildQuadrantsCalls).toHaveLength(2);
          const coarserIds = buildQuadrantsCalls.map(([entries]) => new Set(entries.map(({ b }) => b.id)));
          const listById = new Map();
          for (const entry of list) {
            const matches = listById.get(entry.b.id) ?? [];
            matches.push(entry);
            listById.set(entry.b.id, matches);
          }
          for (const id of ids) {
            const entries = listById.get(id) ?? [];
            const added = status === 'ok' && !isHiddenBuilding(recordsById.get(id));
            expect(entries, String(id)).toHaveLength(added ? 1 : 0);
            if (added) {
              expect(entries[0].b).toBe(placed.get(id).rec);
              expect(entries[0].b.p).toEqual(recordsById.get(id).p);
            }
            for (const otherIds of coarserIds) expect(otherIds.has(id)).toBe(false);
          }
          const [block] = messages.find(m => m.t === 'lodTiles').list;
          expect(block).toMatchObject({ tx, tz });
          expect(block.far).toHaveLength(2);
          expect(block.far.every(level => level.length === 4)).toBe(true);
          results.push({ near: near || await detail(), lod: digest(block.geo), far: block.far.map(level => level.map(digest)) });
          send({ t: 'drop', tx, tz });
        }
        expect(fetch.mock.calls.some(([path]) => path === 'ipr-3d/' + binary)).toBe(true);
        expect(results.at(-1)).toEqual(results[0]);
        return results[0];
      }
      try {
        let activeFallback = states.length > 1 ? undefined : fallback;
        for (const status of states) {
          const result = await survey(status);
          if (status === '404') {
            activeFallback = result;
            if (states.length === 1) fallback = result;
          } else if (status !== 'ok' || stateRepresentatives.has(file)) {
            activeFallback ??= await survey('404');
            expect(activeFallback, 'výsledek 404').toBeDefined();
            if (status === 'ok') {
              expect(result.near).not.toEqual(activeFallback.near);
              expect(result.lod).not.toBe(activeFallback.lod);
              expect(result.far).toEqual(activeFallback.far);
            } else expect(result).toEqual(activeFallback);
          }
        }
      } finally {
        build.mockRestore();
        buildQuadrants.mockRestore();
      }
    }, scenarioTimeout);
  });
}
}
