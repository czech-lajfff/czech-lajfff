// Rezerva LOD1 pro pozdní výměnu IPR (revize 981, bod A). Skutečný worker
// postaví přehled před prvním přiblížením, pak dlaždici načte zblízka.
// Náhrada LOD1 se musí vejít do slotu dávky: jinak by ji Buildings odmítl.
// Velikosti všech dlaždic proti tabulce hlídají testy iprBatches nad stejnou geometrií;
// workerem tu procházejí zástupci, všech 517 dlaždic projde s IPR_LOD_RESERVE_ALL=1.
// Tabulku přegeneruje IPR_LOD_RESERVE_WRITE=1 npx vitest run tests/unit/iprLodReserve.test.mjs
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { iprDigest } from '../../src/data/ipr3d';
import { publishedHeights, raise } from '../lib/roof-heights';
import { decodeLod, decodeTerrain, encodeLod, encodeOverview, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { sharedParts } from '../../src/world/iprSharedRoof';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { isCityWall } from '../../src/world/cityWalls';
import { sampleHeight } from '../../src/world/heightfield';
import { iprLodReserve } from '../../src/world/workerProtocol';
import { IPR_LOD_SLACK as SLACK } from './ipr-lod-growth.mjs';
import { parts, roofFile } from '../lib/ipr-catalog.mjs';
import { partitionRoundRobin } from './test-shards.mjs';
import { workerMessageSignal } from './worker-message-signal.mjs';
import { importWorldWorker } from './import-world-worker.mjs';

// Tyto oddíly měří velikost LOD1. Skutečné LOD2/3 ponecháváme testům
// iprBatches, které porovnávají geometrii všech úrovní a jejich stabilitu po návratu.
vi.mock('../../src/world/buildingGeometry', async importOriginal => ({
  ...await importOriginal(),
  buildLodQuadrants: () => [null, null, null, null],
}));


const table = 'src/data/iprLodReserve.json';
const write = !!process.env.IPR_LOD_RESERVE_WRITE;
const reserves = write ? null : JSON.parse(readFileSync(table, 'utf8'));
const inputCache = new Map();
const read = file => {
  let bytes = inputCache.get(file);
  if (!bytes) {
    bytes = Buffer.from(readFileSync('public/data/' + file));
    inputCache.set(file, bytes);
  }
  // Nevracej referenci na sdílený vstup: falešné odpovědi mohou měnit kopii.
  return Uint8Array.from(bytes).buffer;
};
const terrainBytes = unpackTerrainSync(read('terrain.bin'));
const blocks = decodeLod(read('world/lod.bin')).tiles, released = decodeLod(read('world/lod.bin')).tiles;
const files = Object.keys(JSON.parse(readFileSync('src/data/iprBuildingTiles.json', 'utf8'))).sort();
const manifest = JSON.parse(readFileSync('public/data/world/index.json', 'utf8'));
// Bez plátna se testuje geometrie LOD, nikoli textura přehledové mapy.
const overviewBytes = encodeOverview({ bbox: manifest.bbox, areas: [], roads: [], rails: [] });
const terrain = decodeTerrain(terrainBytes);
// Kóty střech nejsou v dlaždicích ani v LOD, doplní je až worker (#1419): test má počítat se stejnými domy jako hra.
const roofHeights = publishedHeights();
for (const t of blocks) raise(t.buildings, terrain, roofHeights);
const height = (x, z) => sampleHeight(terrain, x, z);
const baseBytes = read('world/base.bin');
let terrainSha;
const getTerrainSha = async () => terrainSha ??= await iprDigest(terrainBytes);
const blockByFile = new Map(blocks.map(tile => [tileFile(tile.tx, tile.tz), tile]));
const lodBytesCache = new Map();
function lodBytes(coords) {
  const key = coords.map(([tx, tz]) => `${tx},${tz}`).join(';');
  let bytes = lodBytesCache.get(key);
  if (!bytes) {
    // Worker dostane přehled bez kót, jak je vydaný, a doplní je sám.
    bytes = encodeLod({ tiles: released.filter(t => coords.some(([tx, tz]) => t.tx === tx && t.tz === tz)) });
    lodBytesCache.set(key, bytes);
  }
  return bytes;
}
const size = g => ({ vertices: g.position.length / 3, indices: g.index.length });
const geometryDigest = g => createHash('sha256').update(g.position).update(g.index).digest('hex');
function lodBuildings(tile) {
  return tile.buildings.filter(b => !isHiddenBuilding(b)).map(b => {
    if (isCityWall(b)) return { b, base: 0, tx: tile.tx, tz: tile.tz };
    let base = Infinity, max = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) {
      const y = height(b.p[i], b.p[i + 1]);
      base = Math.min(base, y);
      max = Math.max(max, y);
    }
    return { b: { ...b, h: b.h + (max - base) }, base, tx: tile.tx, tz: tile.tz };
  });
}
// Okraj nad změřeným přírůstkem: zaokrouhlení nahoru, malé změny dat se vejdou.
const margin = g => ({
  vertices: Math.ceil((Math.max(g.vertices, 0) + 128) / 256) * 256,
  indices: Math.ceil((Math.max(g.indices, 0) + 192) / 384) * 384,
});

const pair = sharedParts.map(p => [p.tx, p.tz]);
const isMember = (tx, tz) => pair.some(([x, z]) => x === tx && z === tz);

// Zástupci, na kterých se přímá OSM geometrie porovná s workerem: největší dlaždice,
// společná střecha, dlaždice s budovou nahrazenou modelem památky a s hradební zdí.
const osmRepresentatives = new Set([
  't_9_0.bin', ...pair.map(([tx, tz]) => tileFile(tx, tz)),
  files.find(file => blockByFile.get(file).buildings.some(isHiddenBuilding)),
  files.find(file => blockByFile.get(file).buildings.some(isCityWall)),
].filter(file => files.includes(file)));
if (process.env.IPR_OSM_ALL) for (const file of files) osmRepresentatives.add(file);

// Workerem jde navíc první dlaždice každého osmého odloženého oddílu katalogu a každá šestnáctá v pořadí.
const workerRepresentatives = new Set([
  ...osmRepresentatives,
  ...[...new Set(Object.values(parts))].sort().filter((_, i) => i % 8 === 0)
    .map(part => files.find(file => parts[file] === part)),
  ...files.filter((_, i) => i % 16 === 0),
]);

export function registerIprLodReserveShard(shard, shardCount) {
const tested = write || process.env.IPR_LOD_RESERVE_ALL ? files : files.filter(file => workerRepresentatives.has(file));
const partitions = partitionRoundRobin(tested, shardCount);
const measured = {};

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(() => {
  if (!write || shard !== 0) return;
  const out = Object.fromEntries(Object.keys(measured).sort().map(f => {
    const m = margin(measured[f]);
    return [f, [m.vertices, m.indices]];
  }));
  writeFileSync(table, JSON.stringify(out, null, 2).replace(/\[\s+(\d+),\s+(\d+)\s+\]/g, '[$1, $2]') + '\n');
});

/** Přehled s danými dlaždicemi, pak detail `visit`. Vrací LOD1 z přehledu a všechny náhrady. */
async function survey(coords, visit, missing = false, heights = roofHeights) {
  // Každý simulovaný worker musí navázat handler na svůj vlastní `self`.
  const posted = [];
  const signal = workerMessageSignal();
  const worker = { postMessage(message) { posted.push(message); signal.notify(); } };
  vi.stubGlobal('self', worker);
  vi.stubGlobal('crypto', webcrypto);
  const absent = new Set(coords.map(([tx, tz]) => 'ipr-3d/' + roofFile(tileFile(tx, tz))));
  const lod = lodBytes(coords);
  vi.stubGlobal('fetch', async path => {
    if (path === 'world/overview.bin') return new Response(overviewBytes);
    if (path === 'world/lod.bin') return new Response(lod.slice());
    if (path === 'roads.bin' || (missing && absent.has(path))) return new Response(null, { status: 404 });
    return new Response(read(path));
  });
  await importWorldWorker();
  const send = data => worker.onmessage({ data });
  // Náhrady potvrzujeme jako WorldStream po úspěšné výměně.
  const upgrades = [];
  const next = type => {
    for (;;) {
      const i = posted.findIndex(m => m.t === type || m.t === 'iprUpgrade' || /error$/i.test(m.t));
      if (i < 0) return undefined;
      const [m] = posted.splice(i, 1);
      if (m.t !== 'iprUpgrade') return m;
      upgrades.push(m);
      send({ t: 'iprApplied', key: `${m.tx},${m.tz}`, ok: true });
    }
  };
  const take = async type => {
    const found = await signal.waitFor(() => next(type), 20_000, type);
    expect(found.t, found.message).toBe(type);
    return found;
  };
  send({ t: 'init', dataUrl: '', manifest, terrain, terrainSha: await getTerrainSha(), base: baseBytes.slice(0), roofHeights: heights });
  send({ t: 'far', overviewPx: 16 });
  const init = await take('lodInit');
  const list = [];
  while (list.length < init.tiles) list.push(...(await take('lodTiles')).list);
  await take('farDone');
  for (const [tx, tz] of visit) {
    send({ t: 'tile', tx, tz });
    await take('tile');
  }
  // Čekáme jen na skutečně očekávané výměny: pozdní oddíly i společnou
  // střechu. Běžné dlaždice po odpovědi `tile` nemají důvod čekat.
  const expected = new Set();
  for (const [tx, tz] of visit) if (parts[tileFile(tx, tz)]) expected.add(`${tx},${tz}`);
  // Dvojice dostane vlastní oddíly a až po jejich potvrzení společnou výměnu s `mate`.
  const shared = pair.every(([tx, tz]) => visit.some(([x, z]) => x === tx && z === tz));
  const observed = () => new Set(upgrades.flatMap(({ tx, tz, mate }) => [
    `${tx},${tz}`,
    ...(mate ? [`${mate.tx},${mate.tz}`] : []),
  ]));
  if (expected.size || shared) {
    await signal.waitFor(() => {
      let message;
      while ((message = next('-'))) expect(message.t).not.toMatch(/error$/i);
      const completed = observed();
      return (!shared || upgrades.some(u => u.mate)) && [...expected].every(key => completed.has(key)) ? completed : undefined;
    }, 3000, 'výměny IPR');
  }
  return { init, list, upgrades };
}

const selectedFiles = write ? (shard === 0 ? files : []) : partitions[shard];
if (write && shard !== 0) {
  it('tabulku rezerv měří jen první oddíl', () => {});
} else {
it.each(selectedFiles)('%s – pozdní LOD1 z IPR se vejde do rezervy dávky', async file => {
  const { tx, tz } = blockByFile.get(file);
  const coords = isMember(tx, tz) ? pair : [[tx, tz]];
  // Stejný OSM LOD1 vstup a builder jako ve workeru; 404 workerovou náhradu
  // ověřují zástupci (všechny dlaždice: IPR_OSM_ALL=1), místo druhého plného průchodu na každé dlaždici.
  const original = buildLodGeometry(lodBuildings(blockByFile.get(file)), height, true, undefined, undefined, true);
  expect(original, 'LOD1 OSM').not.toBeNull();
  const originalSize = size(original);
  if (osmRepresentatives.has(file)) {
    const fallback = await survey(coords, [], true);
    const osm = fallback.list.find(t => t.tx === tx && t.tz === tz);
    expect(osm, 'OSM tile z workeru').toBeDefined();
    expect(geometryDigest(osm.geo), 'OSM LOD1 z workeru').toBe(geometryDigest(original));
  }
  const { init, list, upgrades } = await survey(coords, coords);
  const block = list.find(t => t.tx === tx && t.tz === tz);
  // Zbytek na dlaždici: odložený oddíl dostal rezervu, ostatní už mají IPR v přehledu.
  const late = !!parts[file];
  expect(!!block.reserveIpr, 'rezerva').toBe(late || isMember(tx, tz));
  if (block.reserveIpr) expect(block.reserveIpr).toEqual(iprLodReserve(file));
  const reserved = list.reduce((n, t) => n + (t.reserveIpr?.vertices ?? 0), 0);
  expect(init.levels[0].vertices).toBe(list.reduce((n, t) => n + t.geo.position.length / 3, 0) + reserved);
  const replacements = upgrades.flatMap(u => [u, ...(u.mate ? [u.mate] : [])])
    .filter(u => u.tx === tx && u.tz === tz && u.lod).map(u => size(u.lod));
  if (late) expect(replacements.length, 'náhrada LOD1').toBeGreaterThan(0);
  // Přírůstek proti OSM: největší LOD1 z IPR (přehled nebo pozdější náhrada).
  const full = [size(block.geo), ...replacements];
  const growth = {
    vertices: Math.max(...full.map(s => s.vertices)) - originalSize.vertices,
    indices: Math.max(...full.map(s => s.indices)) - originalSize.indices,
  };
  measured[file] = growth;
  console.log(`LOD1 ${file} OSM ${originalSize.vertices}/${originalSize.indices} přírůstek ${growth.vertices}/${growth.indices}`);
  if (write) return;
  // Pozdní náhrada se vejde do slotu dávky (původní LOD1 + rezerva).
  const slot = size(block.geo);
  if (block.reserveIpr) {
    slot.vertices += block.reserveIpr.vertices;
    slot.indices += block.reserveIpr.indices;
  }
  for (const r of replacements) {
    expect(r.vertices, 'vrcholy').toBeLessThanOrEqual(slot.vertices);
    expect(r.indices, 'indexy').toBeLessThanOrEqual(slot.indices);
  }
  const entry = reserves[file];
  expect(entry, 'položka tabulky').toBeDefined();
  const [vertices, indices] = entry;
  expect(growth.vertices).toBeLessThanOrEqual(vertices);
  expect(growth.indices).toBeLessThanOrEqual(indices);
  // Tabulka nesmí zbytečně držet paměť po zmenšení dávky.
  expect(vertices - growth.vertices).toBeLessThanOrEqual(SLACK.vertices);
  expect(indices - growth.indices).toBeLessThanOrEqual(SLACK.indices);
}, 60_000);

// Když se kóty nestáhnou, má OSM nižší domy a méně trojúhelníků, střechy IPR ale zůstanou stejné: přírůstek je větší.
if (shard === 0 && !write) it('t_0_0.bin se vejde do rezervy i při výpadku kót střech', async () => {
  const file = 't_0_0.bin', [vertices, indices] = reserves[file];
  const plain = size(buildLodGeometry(lodBuildings(released.find(t => t.tx === 0 && t.tz === 0)), height, true, undefined, undefined, true));
  const { list, upgrades } = await survey([[0, 0]], [[0, 0]], false, null);
  const full = [list[0].geo, ...upgrades.filter(u => u.lod).map(u => u.lod)].map(size);
  const growth = { vertices: Math.max(...full.map(g => g.vertices)) - plain.vertices, indices: Math.max(...full.map(g => g.indices)) - plain.indices };
  expect(growth.indices).toBeGreaterThan(0);
  expect(growth.vertices).toBeLessThanOrEqual(vertices);
  expect(growth.indices).toBeLessThanOrEqual(indices);
}, 60_000);

if (shard === 0) it('tabulka obsahuje právě dlaždice registru IPR', () => {
  if (write) return;
  expect(Object.keys(reserves).sort()).toEqual(files);
});
if (shard === 0 && !write) it('pevné oddíly pokrývají každý list právě jednou', () => {
  const all = partitions.flat();
  expect(all).toHaveLength(tested.length);
  expect(new Set(all).size).toBe(tested.length);
  expect(all.every(file => files.includes(file))).toBe(true);
});
}
}
