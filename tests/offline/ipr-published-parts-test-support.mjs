import { isDeepStrictEqual } from 'node:util';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { checkMeshValue } from '../lib/ipr-mesh';
import { publishedHeights, raise } from '../lib/roof-heights';
import { iprDigest } from '../../src/data/ipr3d';
import { loadHlavkuvIpr } from '../../src/data/ipr3dBridge';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, encodeOverview, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { BackSide, Box3, Frustum, Matrix4, OrthographicCamera, PerspectiveCamera, Ray, Vector3 } from 'three';
import { unpackArcades } from '../../src/world/arcades';
import { packBuildingStrips } from '../../src/world/buildingStrips';
import { hiddenCapEnd } from '../../src/world/roofCapRange';
import { solarPosition } from '../../src/city/sun';
import { toLocal } from '../../tools/lib/proj.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import * as iprRoofModule from '../../src/world/iprRoof';
import { Buildings } from '../../src/world/Buildings';
import { iprLodReserve } from '../../src/world/workerProtocol';
import { IPR_LOD_SLACK as SLACK } from './ipr-lod-growth.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';
import { parts } from '../lib/ipr-catalog.mjs';
import { stripViews } from './ipr-strip-views.mjs';
import { workerMessageSignal } from './worker-message-signal.mjs';
import { partitionRoundRobin } from './test-shards.mjs';
import { importWorldWorker } from './import-world-worker.mjs';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { pointInRing } from '../../src/core/util';
import { addShopRooms, roomShops, ROOM_STEP } from '../../src/world/shopRooms';
import { SHOP_PACK_MIN } from '../../src/world/shopFrontPlan';

const { fitIprRoof } = iprRoofModule;
const fitted = new Map();
function fitOnce(rec, faces, base) {
  let known = fitted.get(rec.id);
  if (!known || !isDeepStrictEqual(known.input, [rec, faces, base])) {
    known = { input: structuredClone([rec, faces, base]), roof: fitIprRoof(rec, faces, base) };
    fitted.set(rec.id, known);
  }
  return structuredClone(known.roof);
}
const inputCache = new Map();
const read = file => {
  let bytes = inputCache.get(file);
  if (!bytes) {
    bytes = Buffer.from(readFileSync('public/data/' + file));
    inputCache.set(file, bytes);
  }
  // Poškozený BIN je vždy samostatná kopie, nikoli změna sdíleného podkladu.
  return Uint8Array.from(bytes).buffer;
};
const manifest = JSON.parse(readFileSync('public/data/world/index.json'));
const shopHours = JSON.parse(readFileSync('src/data/shopHours.json', 'utf8'));
// Bez plátna se testuje geometrie LOD, nikoli textura přehledové mapy.
const overviewBytes = encodeOverview({ bbox: manifest.bbox, areas: [], roads: [], rails: [] });
const bridge = 'ipr-3d/t_2_-2.bin';
const overview = decodeLod(read('world/lod.bin')).tiles;
const terrainBytes = unpackTerrainSync(read('terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
// Kóty střech nejsou v dlaždicích ani v LOD, doplní je až worker (#1419). Pevné počty trojúhelníků níže vznikly s prvními 15 ručně
// ověřenými kótami, proto test bere jen ty. Rezervy se všemi kótami hlídají iprLodReserve a iprBatches, mez 2 000 na pohled
// ipr-all-heights-test-support.mjs. Dva absolutní stropy úspor v checkStrips (už od #1577) se všemi kótami nevycházejí:
// Tržiště 9 466 proti 9 412, Nerudova u Malostranského náměstí 5 633 proti 5 256.
/** ruční kóty přidané až po pevných počtech: U Zlatého rohu */
const ADDED_LATER = new Set([27859034]);
const surveyed = JSON.parse(readFileSync('tools/data/surveyed-building-roofs.json', 'utf8')).entries;
const roofHeights = new Map([...publishedHeights()].filter(([id]) => surveyed[id] && !ADDED_LATER.has(id)));
if (roofHeights.size !== 15) throw new Error('Chybí ručně ověřené kóty střech');
for (const t of overview) raise(t.buildings, terrain, roofHeights);
const baseBytes = read('world/base.bin');
let terrainSha;
const getTerrainSha = async () => terrainSha ??= await iprDigest(terrainBytes);
const slantedQuadrants = key => key === '-2,-1' ? [2] : key === '0,2' || key === '1,1' ? [1] : key === '-2,0' ? [3] : key === '1,0' ? [0, 1, 2] : [0, 2, 3];
// Moduly workeru se poprvé načtou už se souborem. V CI se o překlad dělí všechny oddíly naráz a čekání by šlo do limitu testu.
globalThis.self = {};
await importWorldWorker();
delete globalThis.self;
const cases = [
  { name: 'Truhlářská', tile: { tx: 1, tz: -1 }, part: 'p1-04', roof: 'ipr-3d/t_1_-1.bin' },
  { name: 'Mezibranská', tile: { tx: 1, tz: 2 }, part: 'p1-06', roof: 'ipr-3d/t_1_2.bin' },
  { name: 'Poříčí', tile: { tx: 2, tz: -1 }, part: 'p1-01', roof: 'ipr-3d/t_2_-1.bin' },
  { name: 'Slovanský ostrov', tile: { tx: -2, tz: 2 }, part: 'p1-01', roof: 'ipr-3d/t_-2_2.bin' },
  { name: 'Anežský klášter', tile: { tx: 0, tz: -2 }, part: 'p1-04', roof: 'ipr-3d/t_0_-2.bin' },
  { name: 'Hradčany', tile: { tx: -5, tz: -1 }, part: 'p1-02', roof: 'ipr-3d/t_-5_-1.bin' },
  { name: 'Josefov', tile: { tx: -1, tz: -1 }, part: 'p1-03', roof: 'ipr-3d/t_-1_-1.bin' },
  { name: 'Petřín', tile: { tx: -4, tz: 0 }, part: 'p1-03', roof: 'ipr-3d/t_-4_0.bin' },
  { name: 'Strahov', tile: { tx: -5, tz: 0 }, part: 'p1-06', roof: 'ipr-3d/t_-5_0.bin' },
  { name: 'Klárov', tile: { tx: -2, tz: -1 }, part: 'p1-05', roof: 'ipr-3d/t_-2_-1.bin' },
  { name: 'Nerudova u Malostranského náměstí', tile: { tx: -3, tz: -1 }, part: 'p1-02', roof: 'ipr-3d/t_-3_-1.bin' },
  { name: 'Žitná', tile: { tx: 0, tz: 2 }, part: 'p1-05', roof: 'ipr-3d/t_0_2.bin' },
  { name: 'Washingtonova', tile: { tx: 1, tz: 1 }, part: 'p1-07', roof: 'ipr-3d/t_1_1.bin' },
  { name: 'Klimentská', tile: { tx: 1, tz: -2 }, part: 'p1-05', roof: 'ipr-3d/t_1_-2.bin' },
  { name: 'Havelská', tile: { tx: 0, tz: 0 }, part: 'p1-02', roof: 'ipr-3d/t_0_0.bin' },
  { name: 'Tržiště', tile: { tx: -3, tz: 0 }, part: 'p1-06', roof: 'ipr-3d/t_-3_0.bin' },
  { name: 'Újezd', tile: { tx: -3, tz: 1 }, part: 'p1-07', roof: 'ipr-3d/t_-3_1.bin' },
  { name: 'Vojtěšská', tile: { tx: -1, tz: 2 }, part: 'p1-07', roof: 'ipr-3d/t_-1_2.bin' },
  { name: 'Senovážné náměstí', tile: { tx: 1, tz: 0 }, part: 'p1-01', roof: 'ipr-3d/t_1_0.bin' },
  { name: 'Malostranské nábřeží a ostrovy', tile: { tx: -2, tz: 1 }, part: 'p1-01', roof: 'ipr-3d/t_-2_1.bin' },
  { name: 'Těšnov', tile: { tx: 2, tz: -2 }, part: 'p1-01', roof: 'ipr-3d/t_2_-2.roofs.bin' },
  { name: 'Václavské náměstí', tile: { tx: 0, tz: 1 }, part: 'p1-01', roof: 'ipr-3d/t_0_1.bin' },
  { name: 'Týn', tile: { tx: 0, tz: -1 }, part: 'p1-03', roof: 'ipr-3d/t_0_-1.bin' },
  { name: 'Národní', tile: { tx: -1, tz: 1 }, part: 'p1-04', roof: 'ipr-3d/t_-1_1.bin' },
  { name: 'Nerudova', tile: { tx: -4, tz: -1 }, part: 'p1-05', roof: 'ipr-3d/t_-4_-1.bin' },
  { name: 'Kampa', tile: { tx: -2, tz: 0 }, part: 'p1-07', roof: 'ipr-3d/t_-2_0.bin' },
  { name: 'Rytířská', tile: { tx: -1, tz: 0 }, part: 'p1-06', roof: 'ipr-3d/t_-1_0.bin' },
];
// Kódování jedné dlaždice v produkčním komprimovaném v2 se dělá až pro případ, který oddíl testuje.
const lodByTile = new Map();
function lodFor(key) {
  let bytes = lodByTile.get(key);
  if (!bytes) {
    const [tx, tz] = key.split(',').map(Number);
    bytes = encodeLod({ tiles: overview.filter(t => t.tx === tx && t.tz === tz) });
    lodByTile.set(key, bytes);
  }
  return bytes;
}

// V detailu se vrcholy jedné dlaždice rozdělí do několika kvadrantů.
function measured(key, geometries) {
  // Procházej síť jen jednou. Hřeben u hranice metrových sloupců patří
  // do obou, o shodě vždy rozhoduje původní vodorovná a svislá vzdálenost.
  const radius = .18;
  const missing = new Set(iprRidges[key]);
  // Hřebeny zdrojových střech se nevyžadují tam, kde OSM nahradil vlastní model památky.
  const [tx, tz] = key.split(',').map(Number);
  const hidden = decodeTile(read(`world/${tileFile(tx, tz)}`)).buildings.filter(isHiddenBuilding);
  const onOrNear = (x, z, p) => {
    if (pointInRing(x, z, p)) return true;
    for (let i = 0; i < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[(i + 2) % p.length], bz = p[(i + 3) % p.length];
      const dx = bx - ax, dz = bz - az, d2 = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / d2));
      if (Math.hypot(x - (ax + dx * u), z - (az + dz * u)) < .25) return true;
    }
    return false;
  };
  for (const point of [...missing]) if (hidden.some(({ p }) => onOrNear(point[0], point[2], p))) missing.delete(point);
  // Scénář má jen jednu dlaždici. Společný hřeben musí zůstat
  // vypnutý až do příchodu protějšku (iprSharedRoof).
  if (key === '-3,1') {
    const rows = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'))['t_-3_1.bin'];
    const i = rows.findIndex(r => r.slot === 425 && r.secondOsmId === 581974956);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(iprRidges[key]).toHaveLength(rows.length);
    missing.delete(iprRidges[key][i]);
  }
  if (key === '-2,1') missing.add([-522.462, 32.1, 523.724]);
  const columns = new Map();
  for (const point of missing) {
    const [x] = point;
    for (let col = Math.floor(x - radius); col <= Math.floor(x + radius); col++) {
      if (!columns.has(col)) columns.set(col, []);
      columns.get(col).push(point);
    }
  }
  for (const g of geometries) {
    if (!g) continue;
    const p = g.position;
    for (let i = 0; i < p.length; i += 3) {
      const probes = columns.get(Math.floor(p[i]));
      if (!probes) continue;
      for (const point of probes) {
        const [x, y, z] = point;
        if (Math.abs(p[i + 1] - y) < .08 && Math.hypot(p[i] - x, p[i + 2] - z) < radius) missing.delete(point);
      }
      if (!missing.size) return true;
    }
  }
  // D141 v Q2 Havelské může odstranit vnitřní vrchol rovného okraje.
  // Původní bod musí ležet přímo na vodorovné hraně výsledného líce.
  if (key === '0,0' && missing.size === 1 && geometries[2]) {
    const { position: p, index } = geometries[2];
    const [[x, y, z]] = missing;
    for (let i = 0; i < index.length; i++) {
      const a = index[i] * 3, b = index[i % 3 === 2 ? i - 2 : i + 1] * 3;
      if (p[a + 1] !== Math.fround(y) || p[b + 1] !== Math.fround(y)) continue;
      const dx = p[b] - p[a], dz = p[b + 2] - p[a + 2];
      const t = ((x - p[a]) * dx + (z - p[a + 2]) * dz) / (dx * dx + dz * dz);
      if (t > 0 && t < 1 && Math.hypot(p[a] + t * dx - x, p[a + 2] + t * dz - z) < Math.hypot(2 ** -16, 2 ** -16)) return true;
    }
  }
  // Spojené úlomky střech (iprRoofFaces.ts) nemají vrchol uprostřed rovné hrany ani plochy. Takový bod hřebene musí ležet
  // na nakreslené krytině, výškově ve stejné mezi jako vrchol.
  for (const g of geometries) {
    if (!missing.size) break;
    if (!g) continue;
    const { position: p, index } = g;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
      const ux = p[b] - p[a], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vz = p[c + 2] - p[a + 2], det = ux * vz - uz * vx;
      if (Math.abs(det) < 1e-4) continue;
      for (const point of missing) {
        const [x, y, z] = point, s = ((x - p[a]) * vz - (z - p[a + 2]) * vx) / det, t = (ux * (z - p[a + 2]) - uz * (x - p[a])) / det;
        if (s < -.01 || t < -.01 || s + t > 1.01) continue;
        if (Math.abs(p[a + 1] + s * (p[b + 1] - p[a + 1]) + t * (p[c + 1] - p[a + 1]) - y) < .08) missing.delete(point);
      }
    }
  }
  return !missing.size;
}

export function registerIprPublishedPartsShard(shard, shardCount) {
const partitions = partitionRoundRobin(cases, shardCount);
const selectedCases = partitions[shard];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Všechny pojmenované střechy si ponechají stav ok. Workerové chyby 404/hash
// jsou odděleně ověřeny na odloženém, společném a mostním zástupci; běžný,
// největší a osmHash workerový stav ověřují zástupci v iprBatches.
const sharedTiles = new Set(['-3,0', '-3,1']);
const fileOf = c => tileFile(c.tile.tx, c.tile.tz);
const deferredRepresentative = cases.find(c => parts[fileOf(c)] && !sharedTiles.has(`${c.tile.tx},${c.tile.tz}`));
const bridgeRepresentative = cases.find(c => c.tile.tx === 2 && c.tile.tz === -2);
const failureCases = new Set([
  deferredRepresentative, bridgeRepresentative,
  ...cases.filter(c => sharedTiles.has(`${c.tile.tx},${c.tile.tz}`)),
].filter(Boolean));
const scenarios = selectedCases.flatMap(c =>
  (failureCases.has(c) ? ['ok', '404', 'hash'] : ['ok']).map(state => ({ ...c, state })));
if (shard === 0) it('pevné oddíly pokrývají každou zveřejněnou dlaždici právě jednou', () => {
  const all = partitions.flat();
  expect(all).toHaveLength(cases.length);
  expect(new Set(all.map(c => `${c.tile.tx},${c.tile.tz}`)).size).toBe(cases.length);
  expect(all.every(c => cases.includes(c))).toBe(true);
});
// Celý scénář staví přehled, oba LOD a znovu detail po návratu. Každá
// jednotlivá zpráva má dál vlastní limit 3 s, i na nejhustších dlaždicích.
// Pojistka proti zaseknutí, ne měřítko výkonu: první (studený) scénář trvá lokálně 6–7 s,
// na runneru CI až 15,7 s (#854, Josefov). Podmínky scénářů se nemění.
const scenarioTimeout = 40_000;
const compared = (key, state) => state === 'ok' && ['-5,0', '-4,0', '-3,1', '-2,-1', '1,-2', '-2,1', '-2,0', '0,1', '0,2', '1,0', '1,-1', '1,1', '-3,0', '-4,-1', '-3,-1', '0,0', '-1,-1', '-1,0'].includes(key);
// Srovnání nad sítí a domy z předchozího testu téže dlaždice; zaregistruje je až jeho průchod workerem.
const comparisons = new Map();
for (const { name, tile, part, roof, state } of scenarios) {
it(`'${name}' – přiblížení, střecha '${state}', most zachován`, async () => {
  const key = [tile.tx, tile.tz].join(',');
  const catalog = 'ipr-3d/manifest.' + part + '.json', bindings = 'ipr-3d/osm-links.' + part + '.json';
  // Omezit jen rozsah přehledu. Podklady, katalogy a soubory mostu i střech jsou vydané.
  const lod = lodFor(key).slice(0);
  const requests = [], messages = [];
  vi.stubGlobal('crypto', webcrypto);
  const signal = workerMessageSignal();
  const worker = { postMessage(message) { messages.push(message); signal.notify(); } };
  vi.stubGlobal('self', worker);
  vi.stubGlobal('fetch', async file => {
    requests.push(file);
    if (file === 'roads.bin' || (file === roof && state === '404')) return new Response(null, { status: 404 });
    if (file === 'world/overview.bin') return new Response(overviewBytes);
    if (file === 'world/lod.bin') return new Response(lod);
    const bytes = read(file);
    if (file === roof && state === 'hash') new Uint8Array(bytes)[0] ^= 1;
    return new Response(bytes);
  });
  vi.spyOn(iprRoofModule, 'fitIprRoof').mockImplementation(fitOnce);
  await importWorldWorker();
  const send = data => {
    // Po vypršení testu neposílat další požadavky do následujícího scénáře.
    expect(globalThis.self).toBe(worker);
    worker.onmessage({ data });
  };
  const next = async type => {
    const message = await signal.waitFor(() => {
      const i = messages.findIndex(m => m.t === type || /error$/i.test(m.t));
      return i < 0 ? undefined : messages.splice(i, 1)[0];
    }, 3000, type);
    expect(message.t, message.message).toBe(type);
    if (type === 'tile' || type === 'iprUpgrade') expect(message).toMatchObject(tile);
    return message;
  };
  const terrainSha = await getTerrainSha();
  const base = baseBytes.slice(0);
  send({ t: 'init', dataUrl: '', manifest, terrain, terrainSha, base, roofHeights });
  send({ t: 'far', overviewPx: 16 });
  const { levels } = await next('lodInit');
  const { list: [block] } = await next('lodTiles');
  await next('farDone');
  // Odložený oddíl: slot dávky s rezervou pro pozdní LOD1 z IPR (revize 981, bod A).
  expect(block.reserveIpr).toEqual(iprLodReserve(tileFile(tile.tx, tile.tz)));
  expect(measured(key, [block.geo])).toBe(false);
  const scene = new Buildings(manifest);
  // Tabulka rezerv platí pro všechny vydané kóty, tady jich je jen 15 a přírůstek vyjde o zaokrouhlení jinak. Skutečnou rezervu
  // hlídají iprLodReserve a iprBatches, tady jde o výměnu.
  const { vertices, indices } = block.reserveIpr;
  scene.initLod(1, levels.map((l, i) => i ? l : { vertices: l.vertices + SLACK.vertices, indices: l.indices + SLACK.indices }));
  scene.addLodTile(tile.tx, tile.tz, block.geo, block.far, { vertices: vertices + SLACK.vertices, indices: indices + SLACK.indices });
  const lodObjects = scene.lodGroup.children.length;
  const survey = await loadHlavkuvIpr('', terrain.waterLevelAsl, terrainSha, base);
  expect(survey?.arms.map(arm => arm.piers.length)).toEqual([3, 8]);
  expect(requests).toContain(bridge);
  expect(requests.filter(f => [roof, catalog, bindings].includes(f))).toEqual([]);
  let activeBlock;
  const capture = compared(key, state)
    ? vi.spyOn(await import('../../src/world/buildingGeometry'), 'buildTileQuadrants') : null;
  send({ t: 'tile', ...tile });
  if (state === 'ok') {
    const { lod: replacement } = await next('iprUpgrade');
    activeBlock = replacement;
    expect(measured(key, [replacement])).toBe(true);
    expect(scene.upgradeIpr(key, undefined, replacement)).toBe(true);
    expect(scene.lodGroup.children).toHaveLength(lodObjects);
    send({ t: 'iprApplied', key, ok: true });
  }
  for (let i = 0; i < 2; i++) {
    if (i) {
      send({ t: 'drop', ...tile });
      send({ t: 'tile', ...tile });
    }
    const message = await next('tile');
    const { geo, bytes, ledges } = message;
    if (permanentLedges[key]) await checkPermanentLedges(message, terrain, key, state === 'ok');
    if (key === '0,0' && state === 'ok') await checkTempleCorniceJoints(geo, bytes, ledges);
    if (key === '-1,1') {
      // Trvalé pásy domu U Herzogů i při 404, poškození a návratu.
      const owner = decodeTile(bytes).buildings.findIndex(b => b.id === 37075829);
      expect(owner).toBeGreaterThanOrEqual(0);
      const heights = [];
      for (let j = 0; j < ledges.length; j += 10) if (ledges[j] === owner) heights.push(ledges[j + 1]);
      expect(heights).toEqual(Array(8).fill(Math.fround(17.18599963569665)));
    }
    if (!i && capture) {
      const [list, hidden, x, z] = capture.mock.lastCall;
      const additions = {
        '0,1': [[31516049, 11, []]],
        // Nerudova is part of the pedestrian Royal Route; mapped shops extend to the two adjoining street edges.
        '-3,-1': [[5651348, 21, [4, 6, 5]], [77397, 6, []], [29112562, 9, [33, 25, 53, 4, 1]]],
        '-2,0': [[36975861, 21, []]],
        '-2,-1': [[30872470, 13, []]],
        '-3,0': [[29169102, 5, [5]], [29169206, 1, [9]], [29169152, 10, [6]], [29169107, 3, []], [30790254, 2, [3]], [5651356, 0, []], [69196, 20, [3]]],
        '1,0': [[30751767, 13, [11]], [30094064, 7, []], [30751773, 12, [7]], [30774546, 0, [1]]],
        '1,-1': [[179172296, 17, [10]], [158484394, 0, []], [179172308, 0, []]],
        '-1,-1': [[30825681, 14, [3]], [141898348, 5, [9, 13]], [27820478, 8, [4, 21]], [27820691, 14, [0]]],
        '0,0': [[5117185, 29, [7, 0]], [173673094, 12, []], [173673013, 2, [8, 7]], [173673110, 1, [13, 11, 14]]],
      }[key] ?? [];
      for (const [id, count, shops] of additions) {
        const { iprRoof, shopEdges } = list.find(b => b.rec.id === id);
        expect([...(shopEdges ?? [])], `${key} ${id}: shop edges`).toEqual(shops);
        // V Truhlářské přiléhá ke stupni strmý líc. Polovina úhlopříčky
        // buňky Float32 v XZ odliší zásah stupně od zásahu tohoto líce.
        // Na Senovážném mají XZ kolem 700 a 150 m.
        const reach = id === 30751773 ? Math.hypot(2 ** -15, 2 ** -17)
          : id === 179172296 ? Math.hypot(2 ** -15, 2 ** -16) : .001;
        checkCompoundSteps(geo, iprRoof.risers, count, reach);
        checkCompoundSteps([activeBlock], iprRoof.farRisers, count, reach);
      }
      if (key === '0,0') {
        await checkTempleFront(list.find(b => b.rec.id === 173673110), hidden);
        await checkLambFront(list.find(b => b.rec.id === 34114710), hidden, geo[0], activeBlock);
      }
      if (key === '0,1') {
        const { iprRoof, rec, shopEdges } = list.find(b => b.rec.id === 88192);
        expect(rec.holes).toHaveLength(2);
        expect([...shopEdges]).toEqual([2, 44, 0]);
        for (const mesh of [iprRoof.near, iprRoof.far]) checkCompoundEdges(mesh, rec);
        // Dvě rozteče Float32 při z kolem 500 m oddělí stupeň od strmé výplně.
        checkCompoundSteps(geo, iprRoof.risers, 40, 2 ** -13);
        checkCompoundSteps([activeBlock], iprRoof.farRisers, 40, 2 ** -13);
      }
      if (key === '-3,-1' || key === '-3,0') {
        const [id, count] = key === '-3,-1' ? [74162, 14] : [30325783, 2];
        const { iprRoof } = list.find(b => b.rec.id === id);
        checkCompoundSteps(geo, iprRoof.risers, count);
        checkCompoundSteps([activeBlock], iprRoof.farRisers, count);
      }
      if (key === '-3,-1' || key === '1,-1') {
        const [id, count, shop] = key === '-3,-1' ? [26426952, 17, 13] : [36746187, 14, 1];
        const { iprRoof, shopEdges } = list.find(b => b.rec.id === id);
        expect([...shopEdges]).toEqual([shop]);
        // V Nerudově paprsek pokračuje do strmé krytiny už po 0,625 mm.
        // Pro samotný stupeň stačí dvě rozteče Float32 v největší ose.
        const reach = 2 ** (Math.floor(Math.log2(Math.max(...iprRoof.risers.flatMap(s =>
          [...s.a, ...s.b].map(Math.abs))))) - 22);
        expect(reach).toBeLessThan(.001);
        checkCompoundSteps(geo, iprRoof.risers, count, reach);
        checkCompoundSteps([activeBlock], iprRoof.farRisers, count, reach);
      }
      if (key === '1,-2' || key === '-2,-1') {
        const [id, count] = key === '1,-2' ? [179176517, 5] : [182783342, 2];
        const { iprRoof, rec, shopEdges } = list.find(b => b.rec.id === id);
        expect([...(shopEdges ?? [])]).toEqual(count === 2 ? [7, 1] : []);
        for (const triangles of [iprRoof.near, iprRoof.far]) checkCompoundEdges(triangles, rec);
        checkCompoundSteps(geo, iprRoof.risers, count);
        checkCompoundSteps([activeBlock], iprRoof.farRisers, count);
      }
      if (key === '-3,1') {
        const { iprRoof, shopEdges } = list.find(b => b.rec.id === 30286191);
        expect([...shopEdges]).toEqual([9]);
        checkCompoundSteps(geo, iprRoof.risers, 5);
        checkCompoundSteps([activeBlock], iprRoof.farRisers, 5);
      }
      capture.mockRestore();
      const { buildTileQuadrants: buildPlain } = await import('../../src/world/buildingGeometry');
      // Worker do hotových stěn s výlohou ještě zapíše otevírací doby (addShopRooms). Srovnávací stavby proto projdou týmž krokem.
      const shops = roomShops(decodeTile(read(`world/${tileFile(tile.tx, tile.tz)}`)).pois, shopHours[key]);
      const buildTileQuadrants = (...args) => {
        const quads = buildPlain(...args);
        for (const g of quads) if (g) addShopRooms(g, shops);
        return quads;
      };
      const bare = buildPlain(list, hidden, x, z, terrain);
      checkRoomCodes(bare, geo);
      const estimated = { '0,0': 173673094, '-3,0': 30325926, '1,-1': 179164010 }[key];
      if (estimated) await checkEstimatedRows(list.find(b => b.rec.id === estimated), hidden);
      const profiled = {
        '-5,0': [[34686709, []]],
        '-3,0': [[29169102, [5]]],
        '1,-1': [[179172310, []]],
        '-3,-1': [[77397, []]],
        '0,1': [[31516049, []], [68416, [11]], [4265915, [1]]],
        '-2,0': [[164073, []], [30872480, []], [36975860, [7]]],
        '1,1': [[27851390, [0]]],
      }[key] ?? [];
      for (const [id, shops] of profiled) await checkLocalFacade(list.find(b => b.rec.id === id), hidden, shops);
      const lower = {
        '0,1': [5912240, [0]],
        '1,-1': [31026728, []],
      }[key];
      if (lower) {
        const [id, shops] = lower;
        const house = list.find(b => b.rec.id === id);
        expect([...(house.shopEdges ?? [])]).toEqual(shops);
        const { buildTileGeometry, facadeRoofHeight } = await import('../../src/world/buildingGeometry');
        const { FLOOR_H, floorCount, snapFacade } = await import('../../src/world/facade');
        const prior = { ...house, iprRoof: undefined };
        const before = buildTileGeometry([prior], hidden), after = buildTileGeometry([house], hidden);
        expect(prior.flatTop).toBe(false);
        expect(house.flatTop).toBe(false);
        const height = snapFacade(house.top - facadeRoofHeight(house.rec) - house.base);
        expect(floorCount(height)).toBe(2);
        const split = (height + FLOOR_H) / 2;
        const eave = house.iprRoof.eave;
        expect(eave - house.base - split).toBeGreaterThan(2.4);
        expect(eave - house.base).toBeLessThan(height);
        // Každá stěna včetně dvorů má pod posledním patrem stejné
        // osy, kód výlohy a sklon chodníku. Počítáme jen pásy stěn,
        // původní štíty nad nimi u 31026728 začínají také na okapu.
        const oldHeight = house.top - facadeRoofHeight(house.rec);
        const oldY = Math.fround(oldHeight);
        const total = [house.rec.p, ...(house.rec.holes ?? [])].reduce((n, ring) => n + ring.length, 0);
        let tops = 0;
        for (let i = 0, p = 0; p < before.position.length / 3; p++, i++) {
          const y = before.position[3*p+1];
          if (y > oldY) break;
          const top = y === oldY && before.extra[4*p+1] > split;
          if (top) {
            expect(after.position[3*i+1]).toBe(Math.fround(house.base + split));
            expect(after.extra[4*i+1]).toBe(Math.fround(split));
            tops++;
          }
          const j = top ? i + 2 : i;
          expect([...after.position.slice(3*j, 3*j+3)]).toEqual([
            before.position[3*p], top ? Math.fround(eave) : y, before.position[3*p+2],
          ]);
          expect([...after.extra.slice(4*j, 4*j+4)]).toEqual([
            before.extra[4*p], top ? Math.fround(height) : before.extra[4*p+1],
            before.extra[4*p+2], before.extra[4*p+3],
          ]);
          if (top && tops % 2 === 0) i += 2;
          if (tops && tops === total) break;
        }
        expect(tops).toBe(total);
      }
      // D127 nad totožným osazením, bez průkazu zakrytí terénem.
      // D192: nový díl IPR na Kampě (−2/0) skryje ve 2. kvadrantu jednu společnou stěnu dříve než D127 (D127 −2).
      // P1B-01: nové střechy na `−5/0` upravují zakrytí party walls v prvním kvadrantu.
      // Výlohy přemístěné z hran zakrytých sousedem již nebrání odstranění společných stěn.
      // D127 a dodatečné skrytí IPR se měří zvlášť. Např. u 30751767 se skryje šest
      // trojúhelníků v IPR, u 394112278 dva už v D127 (oba v prvním kvadrantu 1/0).
      // Příčný průchod rozdělí stěnu, dvojice už není obdélník a D127 ji neskryje: Tržiště 54 → 44 a 162 → 152.
      const saved = { '0,0': [0, 0, 0, 0], '-3,-1': [0, 0, 0, 0], '-4,-1': [0, 0, 0, 0], '-2,0': [32, 12, 12, 20], '-5,0': [16, 0, 0, 0], '-3,0': [44, 152, 4, 60], '1,0': [58, 40, 46, 8], '-1,-1': [24, 118, 38, 54] }[key];
      if (saved) {
        const { PartyWalls } = await import('../../src/world/iprPartyWalls');
        // Do stěn, které soused úplně zakryl, worker otevírací doby nezapisuje (nekreslí se). Společné stěny se proto srovnávají
        // před zápisem, `bare` je podle checkRoomCodes přesně síť z workeru.
        const old = buildPlain(list, hidden, x, z);
        // Tržiště zahrnuje i celé kryté výplně včetně nového domu D132.
        // D183 a D184: díly objektů IPR skryjí další společné stěny (−3/−1 a −2/0).
        // D187: nové díly IPR na Strahově (−5/0) převezmou v 1. kvadrantu dvě stěny D127 (6 → 4) a skryjí dalších pět (45 → 50).
        // D188: nízké díly IPR na Tržišti (−3/0, garáže a dvorní křídlo) skryjí ve 4. kvadrantu ještě jednu společnou stěnu (95 → 97 trojúhelníků).
        // D189: nové díly IPR přesunou společné stěny mezi D127 a skrytím IPR (trojúhelníky po kvadrantech):
        // Kampa 1. a 2. (D127 +2, IPR −2) a 4. (IPR +1), Senovážné 3. (D127 −2, IPR +14).
        // D190: další díly IPR na Kampě skryjí v 1. kvadrantu další společné stěny (D127 +4, IPR +4 trojúhelníky)
        // a ve 2. kvadrantu přesunou jednu stěnu z IPR do D127 (D127 +2, IPR −2).
        // D191: nové díly IPR na Senovážném (1/0) přesunou ve 4. kvadrantu společné stěny z D127 do skrytí IPR (D127 −2, IPR +4 trojúhelníky).
        // Po P1B-01 je v `−5/0` ještě 48/5 trojúhelníků vyřazeno proti OSM základu.
        // Josefov nezahrnuje původní bloky nahrazených modelů Pinkasovy a Vysoké synagogy.
        // Svatý Tomáš (#1412): model nahradil obrysy kostela a kláštera a s nimi 4 trojúhelníky společných stěn (307 → 303).
        // Obě části Nerudovy (#1412): výplně zakryté průběžným štítem souseda (−3/−1: 69, 49 a 303 → 71, 52 a 320) a poprvé
        // i společné stěny západní části (−4/−1).
        // Pražský hrad (#1411): hmoty z castlePlan.ts nahradily obrys OSM a s ním 20 trojúhelníků společných stěn (−3/−1, 89 → 69).
        // Východ Hradu: Lobkowiczký palác (3367881), východní brána (1568419068) a Černá věž (422194037) mají vlastní hmotu a do párování
        // nevstupují. Ubylo 10 trojúhelníků ve třech dvojicích (−3/−1, 52 → 42): brána a palác 2, palác a věž 6, palác a dům 507336896 2.
        // Okap podle průčelí (holé zdi): zvednutá zeď převzala výplně nad starým okapem, výplní tak ubylo a dvojice se přeskupily.
        // Kryjící se stěny (coplanarWalls.ts, #1408): stěna ležící v rovině stěny vyššího souseda končí tam, kde ji zakryje, a do párování
        // společných stěn už nevstupuje. Část dvojic tím zanikla: Josefov (Klementinum 491287311, Salvátor 462522668) −2 v D127, −4 v IPR,
        // Kampa (1445358119, 34686458; 68821) −2 a −2 v IPR i D127, Malá Strana (73771, 518317640, 518331056) −4, Nerudova
        // (481427407, 507345084, 510783306) −2 a −2, Hradčany (28650, 559166321, 1568419100) −4 a −4 a Nové Město (559083008, 559083023, 27124725) −2 a −2.
        // Domy u vody (floodWalls.ts): stěna s kamenným soklem je po pásech, část dvojic na Kampě se proto nepotká: −2 a −4 v D127, −7 v IPR.
        // Příčný průchod: na Tržišti skryje IPR navíc 2 a 8 trojúhelníků výplní, které D127 po rozdělení stěny už nebere.
        // Na Nerudově u Malostranského náměstí zůstane ve 4. kvadrantu odkrytých 6 trojúhelníků společné stěny (327 → 321).
        // Sloup Nejsvětější Trojice vyřadil ve třetím kvadrantu 24 trojúhelníků společných stěn původního podstavce.
        const extra = { '0,0': [0, 0, 320, 0], '-1,-1': [24, 42, 56, 129], '-3,-1': [67, 46, 165, 321], '-4,-1': [55, 4, 121, 268], '-2,0': [52, 0, 6, 18], '-5,0': [47, 5, 0, 0], '-3,0': [88, 320, 4, 93], '1,0': [66, 64, 95, 60] }[key];
        const spy = vi.spyOn(PartyWalls.prototype, 'reduce').mockImplementation(() => {});
        try {
          const full = buildPlain(list, hidden, x, z);
          bare.forEach((g, q) => {
            checkPartyWalls(full[q], old[q], saved[q]);
            checkPartyWalls(old[q], g, extra?.[q] ?? 0);
          });
        } finally {
          spy.mockRestore();
        }
      }
      // Vlastní test s vlastním limitem: znovu staví celou dlaždici, Josefov asi dvacetkrát. Tělo je bez dalšího odsazení.
      comparisons.set(key, async () => {
      const plain = list.map(b => ({ ...b, iprRoof: undefined }));
      let prior, unsorted;
      if (key === '-4,0' || key === '-3,-1') {
        const pack = vi.spyOn(await import('../../src/world/iprTrzisteStrips'), 'packRange')
          .mockReturnValue(undefined);
        try {
          prior = buildTileQuadrants(list, hidden, x, z, terrain);
          unsorted = prior;
          expect(pack).toHaveBeenCalledTimes(1);
          for (const q of [0, 1, 3]) expect(isDeepStrictEqual(geo[q], prior[q])).toBe(true);
          const suffix = ({ detailStrips, index, ...g }) => ({
            ...g, prefix: index.slice(0, g.detail.start),
            triangles: Array.from({ length: (index.length - g.detail.start) / 3 }, (_, i) =>
              index.subarray(g.detail.start + 3*i, g.detail.start + 3*i + 3).join()).sort(),
          });
          expect(isDeepStrictEqual(suffix(geo[2]), suffix(prior[2]))).toBe(true);
        } finally {
          pack.mockRestore();
        }
      }
      if (['0,2', '1,0', '1,-1', '-2,0', '1,1', '-2,-1'].includes(key)) {
        const strips = vi.spyOn(await import('../../src/world/iprTrzisteStrips'), 'packSlantedStrips')
          .mockReturnValue(undefined);
        try {
          const unpacked = buildTileQuadrants(list, hidden, x, z, terrain);
          if (key === '-2,-1') {
            prior = unpacked;
            prior[2].strips = packBuildingStrips(prior[2]);
          }
          const changed = slantedQuadrants(key);
          expect(strips).toHaveBeenCalledTimes(changed.length);
          for (const q of [0, 1, 2, 3]) {
            if (changed.includes(q)) expect(isDeepStrictEqual(oriented(geo[q]), oriented(unpacked[q]))).toBe(true);
            else expect(isDeepStrictEqual(geo[q], unpacked[q])).toBe(true);
          }
        } finally {
          strips.mockRestore();
        }
      }
      // Stejné osazení s pásy z D110. Samotné přidání těchto domů
      // bez změny pořadí by v každé ze čtyř dlaždic překročilo limit.
      if (['-3,0', '-3,-1', '0,0', '1,0'].includes(key)) {
        const strips = await import('../../src/world/iprTrzisteStrips');
        const restore = previousBands(key, strips);
        const oldBands = key === '-3,0'
          ? vi.spyOn(await import('../../src/world/iprBackBands'), 'packBackBands').mockImplementation(() => {})
          : undefined;
        try {
          prior = buildTileQuadrants(list, hidden, x, z, terrain);
          for (let q = 0; q < 4; q++) {
            expect(isDeepStrictEqual(oriented(geo[q]), oriented(prior[q]))).toBe(true);
          }
          // Změřit starý rozpočet nad původní sadou, bez úspory D164.
          if (key === '0,0') prior = buildTileQuadrants(list.map(b =>
            b.rec.id === 585128463 ? { ...b, iprRoof: undefined } : b), hidden, x, z, terrain);
        } finally {
          oldBands?.mockRestore();
          restore.mockRestore();
        }
      }
      if (key === '0,0') {
        // V D111 byly nové pásy jen v Q2. Přehrajme beze změny i ten.
        const { packCentreStrips } = await import('../../src/world/iprCentreStrips');
        const strips = await import('../../src/world/iprTrzisteStrips');
        const pack = strips.packBoundary;
        const spy = vi.spyOn(strips, 'packBoundary').mockImplementation((g, q, ...args) =>
          q === 1 ? packCentreStrips(g, 'north')
            : q === 3 ? pack(g, q, [0, 375, 62.5, 125], 2, -1 / 4)
              : q === 2 ? pack(g, q, [-25, 337.5, 40, 75], 2, -1 / 4, 4, 4) : pack(g, q, ...args));
        try {
          const d111 = buildTileQuadrants(list, hidden, x, z, terrain);
          expect(isDeepStrictEqual(geo[0], d111[0])).toBe(true);
          for (const q of [1, 2, 3]) expect(isDeepStrictEqual(oriented(geo[q]), oriented(d111[q]))).toBe(true);
          const previous = list.map(b => b.rec.id === 585128463 ? { ...b, iprRoof: undefined } : b);
          checkStrips(key, geo, buildTileQuadrants(plain, hidden, x, z), terrain,
            buildTileQuadrants(previous, hidden, x, z, terrain));
        } finally {
          spy.mockRestore();
        }
      }
      // Plot Strakovy akademie je společný oběma scénám. Původní počty
      // samotných domů dál ověřujeme zvlášť, bez plotu a bez terénních úprav.
      const houses = buildTileQuadrants(plain, hidden, x, z);
      const withFence = key === '-2,-1' || key === '-2,-2';
      let reference = withFence ? houses : undefined;
      if (key === '-3,-1') {
        // Pevný počet patří původním domům bez ručního modelu paláce.
        // Úspory a mez 2 000 dál srovnáváme v obou sítích s modelem.
        const palace = vi.spyOn(await import('../../src/world/morzinPalace'), 'MORZIN', 'get').mockReturnValue(-1);
        try {
          reference = buildTileQuadrants(plain, hidden, x, z);
        } finally {
          palace.mockRestore();
        }
      }
      checkStrips(key, geo, withFence ? buildTileQuadrants(plain, hidden, x, z, undefined, terrain) : houses,
        terrain, prior, unsorted, reference);
      if (key === '-3,0') {
        // Svah u bývalého kostela sv. Prokopa. Zachovat výlohu a celé
        // první patro po původní okap včetně sklonu ulice a stěn ve dvoře.
        const house = list.find(b => b.rec.id === 73785);
        expect([...house.shopEdges]).toEqual([7]);
        const lower = b => {
          const g = buildTileQuadrants([b], hidden, x, z)[1];
          expect(b.flatTop).toBe(false);
          expect(b.ledges).toBeUndefined();
          const tris = [];
          for (let i = 0; i < g.index.length; i += 3) {
            const ids = [...g.index.subarray(i, i + 3)];
            if (!ids.some(v => g.position[3*v+1] === Math.fround(b.base - 3))) continue;
            tris.push(ids.map(v => [...[g.position, g.normal, g.color].flatMap(a =>
              [...a.slice(3*v, 3*v+3)]), ...g.extra.slice(4*v, 4*v+4)]));
          }
          return tris.sort();
        };
        const priorWalls = lower({ ...house, iprRoof: undefined });
        expect(priorWalls).toHaveLength(44);
        expect(lower({ ...house })).toEqual(priorWalls);
        const strips = await import('../../src/world/iprTrzisteStrips');
        const pack = vi.spyOn(strips, 'packTrzisteEast').mockImplementation(strips.packTrzisteStrips);
        try {
          const prior = buildTileQuadrants(list, hidden, x, z, terrain);
          expect(pack).toHaveBeenCalledTimes(3);
          expect(isDeepStrictEqual(geo[0], prior[0])).toBe(true);
          for (const q of [1, 2, 3]) expect(isDeepStrictEqual(oriented(geo[q]), oriented(prior[q]))).toBe(true);
        } finally {
          pack.mockRestore();
        }
      }
      if (key === '-3,-1') {
        // D121: místo jemných pásů obnovit na téže síti pořadí D120.
        const south = await import('../../src/world/iprTrzisteStrips');
        const bands = vi.spyOn(south, 'packNerudovaSouth').mockImplementation(g => south.packTrzisteStrips(g, 2));
        try {
          const prior = buildTileQuadrants(list, hidden, x, z, terrain);
          expect(bands).toHaveBeenCalledTimes(1);
          for (const q of [0, 1, 3]) expect(isDeepStrictEqual(geo[q], prior[q])).toBe(true);
          expect(isDeepStrictEqual(oriented(geo[2]), oriented(prior[2]))).toBe(true);
          expect(isDeepStrictEqual(geo[2].index, prior[2].index)).toBe(false);
        } finally {
          bands.mockRestore();
        }
        // Stejná síť s původním pořadím krytů a pásů z D95.
        const strips = await import('../../src/world/iprTrzisteStrips');
        const { packBuildingStrips } = await import('../../src/world/buildingStrips');
        const pack = vi.spyOn(strips, 'packNerudovaEast').mockImplementation(packBuildingStrips);
        try {
          const prior = buildTileQuadrants(list, hidden, x, z, terrain);
          expect(pack).toHaveBeenCalledTimes(2);
          for (const q of [0, 2]) expect(isDeepStrictEqual(geo[q], prior[q])).toBe(true);
          for (const q of [1, 3]) expect(isDeepStrictEqual(oriented(geo[q]), oriented(prior[q]))).toBe(true);
        } finally {
          pack.mockRestore();
        }
      }
      if (key === '-4,-1' || key === '-3,-1') {
        // D99: bez pásů Q0 zůstávají všechny orientované trojice i atributy.
        const pack = vi.spyOn(await import('../../src/world/iprTrzisteStrips'), 'packSlantedStrips')
          .mockReturnValue(undefined);
        try {
          const prior = buildTileQuadrants(list, hidden, x, z, terrain);
          expect(pack).toHaveBeenCalledTimes(1);
          expect(prior[0].strips).toBeUndefined();
          expect(isDeepStrictEqual(oriented(geo[0]), oriented(prior[0]))).toBe(true);
          for (const q of [1, 2, 3]) expect(isDeepStrictEqual(geo[q], prior[q])).toBe(true);
        } finally {
          pack.mockRestore();
        }
      }
      if (key === '-4,-1' || key === '0,0') {
        // Přestavme stejné domy bez řazení dotčených kvadrantů.
        const west = key === '-4,-1';
        const centre = await import('../../src/world/iprCentreStrips');
        const original = centre.packCentreStrips;
        const slanted = west ? null : vi.spyOn(await import('../../src/world/iprTrzisteStrips'), 'packBoundary')
          .mockReturnValue(undefined);
        const pack = west
          ? vi.spyOn(await import('../../src/world/iprTrzisteStrips'), 'packTrzisteStrips').mockReturnValue(undefined)
          : vi.spyOn(centre, 'packCentreStrips').mockImplementation((g, edge) => edge ? undefined : original(g));
        try {
          const unpacked = buildTileQuadrants(list, hidden, x, z, terrain);
          const targets = west ? [3] : [1, 2, 3];
          for (const q of targets) expect(unpacked[q].strips).toBeUndefined();
          for (const q of [0, 1, 2, 3]) {
            if (targets.includes(q)) expect(isDeepStrictEqual(oriented(geo[q]), oriented(unpacked[q]))).toBe(true);
            else expect(isDeepStrictEqual(geo[q], unpacked[q])).toBe(true);
          }
        } finally {
          slanted?.mockRestore();
          pack.mockRestore();
        }
      }
      if (key === '-1,0') {
        // Stejná síť s řazením od západu v celé dlaždici podle D73.
        const strips = await import('../../src/world/iprTrzisteStrips');
        const current = strips.packRytirskaStrips;
        const pack = vi.spyOn(strips, 'packRytirskaStrips').mockImplementation(g => strips.packTrzisteStrips(g, 0));
        try {
          const prior = buildTileQuadrants(list, hidden, x, z);
          expect(pack).toHaveBeenCalledTimes(4);
          expect(isDeepStrictEqual(geo[2], prior[2])).toBe(true);
          for (const q of [0, 1, 3]) expect(isDeepStrictEqual(oriented(geo[q]), oriented(prior[q]))).toBe(true);
          // D75 nad totožnými domy včetně 4343. Pouze Q1 smí změnit pořadí.
          pack.mockImplementation((g, q) => {
            if (q !== 1) return current(g, q);
            g.capLevels = g.capLevels?.filter(level => level.y >= 25);
            return strips.packSlantedStrips(g, 0, 5, -5 / 4);
          });
          const d75 = buildTileQuadrants(list, hidden, x, z);
          for (const q of [0, 2, 3]) expect(isDeepStrictEqual(geo[q], d75[q])).toBe(true);
          expect(isDeepStrictEqual(oriented(geo[1]), oriented(d75[1]))).toBe(true);
        } finally {
          pack.mockRestore();
        }
      }
      if (key === '-1,-1') {
        // Stejná těla s původním řazením D56. Porovnej i opakované trojice a jejich vinutí.
        const strips = await import('../../src/world/iprJosefovStrips');
        const current = strips.packJosefovStrips;
        const eaves = await import('../../src/world/iprFlatEaves');
        const reduce = eaves.flatEaves;
        const flat = vi.spyOn(eaves, 'flatEaves');
        const historical = fn => (g, walls, mx, mz, q) => q === 0 || q === 2
          ? walls.pack(g, mx, mz) : fn(g, walls, mx, mz, q);
        const pack = vi.spyOn(strips, 'packJosefovStrips')
          .mockImplementation((g, walls, mx, mz) => walls.pack(g, mx, mz));
        try {
          const prior = buildTileQuadrants(list, hidden, x, z, terrain);
          expect(pack).toHaveBeenCalledTimes(4);
          for (const q of [0, 1, 2, 3]) expect(isDeepStrictEqual(oriented(geo[q]), oriented(prior[q]))).toBe(true);
          pack.mockImplementation(historical((g, walls, mx, mz, q) => q === 1
            ? current(g, walls, mx, mz, q) : strips.packJosefovLevels(g, walls, mx, mz, q)));
          const d111 = buildTileQuadrants(list, hidden, x, z, terrain);
          checkStrips(key, geo, buildTileQuadrants(plain, hidden, x, z), terrain, d111);
          expect(isDeepStrictEqual(geo[1], d111[1])).toBe(true);
          for (const q of [0, 2, 3]) expect(isDeepStrictEqual(oriented(geo[q]), oriented(d111[q]))).toBe(true);
          // Původní vrstvy D57 a D85 měř na příslušné historické sadě.
          const d171 = list.map(b => b.rec.id === 27820693 ? { ...b, iprRoof: undefined } : b);
          const d164 = d171.map(b => b.rec.id === 30123528 ? { ...b, iprRoof: undefined } : b);
          const previousRows = d164.map(b => [30825681, 141898348, 27820567, 27859076, 640315982, 37086981, 37086982, 27820566, 37086978, 37086992, 30825233, 30825236, 37052860, 390952689, 27820478, 67242, 27820691, 37052876].includes(b.rec.id)
            ? { ...b, iprRoof: undefined } : b);
          pack.mockImplementation(historical((g, walls, mx, mz) => strips.packJosefovLevels(g, walls, mx, mz, 1)));
          const oldOrder = buildTileQuadrants(list, hidden, x, z, terrain);
          for (const q of [0, 2]) expect(isDeepStrictEqual(d111[q], oldOrder[q])).toBe(true);
          for (const q of [1, 3]) expect(isDeepStrictEqual(oriented(geo[q]), oriented(oldOrder[q]))).toBe(true);
          flat.mockImplementation(roof => roof);
          const d85 = previousRows.map(b => b.rec.id === 27859068 ? { ...b, iprRoof: undefined } : b);
          const layers = vi.spyOn(await import('../../src/world/iprBackBands'), 'packBackBands').mockImplementation(() => {});
          try {
            const old85 = buildTileQuadrants(d85, hidden, x, z);
            const withoutNew = d85.map(b => b.rec.id === 37086998 ? { ...b, iprRoof: undefined } : b);
            const previous = buildTileQuadrants(withoutNew, hidden, x, z);
            pack.mockImplementation(historical((g, walls, mx, mz, q) => strips.packJosefovLevels(g, walls, mx, mz, q, 112, 160)));
            const issued = buildTileQuadrants(d85, hidden, x, z);
            // OSM bloky Vysoké a Pinkasovy synagogy nahrazené modelem se nekreslí.
            // Po přesunu výlohy 1207831683 se v síti bez terénu rozdělí společná stěna (+2).
            // Společné zaměření těla UPM a jeho rizalitů ubralo 62 trojúhelníků v původních pohledech.
            expect([previous, old85, issued].map(g => cornerTriangles(g))).toEqual([19111, 19154, 19094]);
            const unadjusted = buildTileQuadrants(previousRows, hidden, x, z);
            pack.mockImplementation(historical(strips.packJosefovLevels));
            const d87 = buildTileQuadrants(previousRows, hidden, x, z);
            for (const q of [0, 1, 2]) expect(isDeepStrictEqual(d87[q], unadjusted[q])).toBe(true);
            expect(isDeepStrictEqual(oriented(d87[3]), oriented(unadjusted[3]))).toBe(true);
            expect([unadjusted, d87].map(g => cornerTriangles(g))).toEqual([19132, 19195]);
            pack.mockImplementation(current);
            // D137 na původní sadě bez spojování nad štíty. Potom stejné
            // rozšířené osazení s úsporou i bez ní v pohledu od Klárova.
            const priorRows = d164.map(b => [30825681, 141898348].includes(b.rec.id) ? { ...b, iprRoof: undefined } : b);
            // 981 B: základ rohu 18071 (dříve 18079), 8 mikroploch, které ve Float32 splynou, se vypouští.
            // Svatý Salvátor 462522668 bez štítu a říms obytného domu (#1345): o 52 méně ve všech pohledech od nároží.
            // Okap podle průčelí (holé zdi): výplně nad starým okapem převzaly zdi, o 135 méně.
            // Kryjící se stěny (#1408): 13 řezaných domů, hlavně Klementinum 491287311; zbytek stěny nad sousedem je samostatný obdélník (+10, bez terénu +12).
            // Střechy bez stěn (#1408): zastávka, stříška nad vchodem a přístřešek mají místo stěn desku a sloupky (+92).
            // Úlomky rovných střech IPR se kreslí jako jedna plocha (iprRoofFaces.ts): základ bez IPR stejný, se střechami o 145 až 448 méně.
            // Střechy členitých domů po křídlech (#1419): domy OSM bez vrstvy IPR jsou o 707 levnější, základ je teď přesně pohled bez IPR.
            // Portál bývalé pojišťovny 479284828 (insurancePortal.ts) má z dálky 244 trojúhelníků místo 61 (zblízka 2 116) a arkýř 497894034 78 místo 13:
            // v pohledu od nároží o 248 víc, s přesným ořezem střech IPR o 234 (portál 183, arkýř 51).
            // Portál Schierova domu 479284826 (schierPortal.ts) má z dálky o 210 víc než hladký hranol.
            // S terénem odpadnou po přesunu výloh další společné stěny (−14 v D142,
            // −21 od D164 včetně domu 30825681). Referenční základ D137 neměníme.
            const josefovBaseCorner = 17306 - 62; // zaměřený celek UPM ve stejných pohledech
            expect(cornerTriangles(buildTileQuadrants(priorRows, hidden, x, z), true)).toBe(19216);
            expect(cornerTriangles(buildTileQuadrants(priorRows, hidden, x, z, terrain), true)).toBe(19021);
            const d142 = d164.map(b => b.rec.id === 30825681 ? { ...b, iprRoof: undefined } : b);
            expect(cornerTriangles(buildTileQuadrants(d142, hidden, x, z, terrain), true)).toBe(19085);
            expect(cornerTriangles(buildTileQuadrants(d164, hidden, x, z, terrain), true)).toBe(19230);
            flat.mockImplementation(reduce);
            expect(cornerTriangles(buildTileQuadrants(d142, hidden, x, z, terrain), true)).toBe(josefovBaseCorner + 1724);
            expect(cornerTriangles(buildTileQuadrants(d164, hidden, x, z, terrain), true)).toBe(josefovBaseCorner + 1869);
            const issued165 = buildTileQuadrants(d171, hidden, x, z, terrain);
            expect(cornerTriangles(issued165.map(g => ({ ...g, trimEnds: false })), true)).toBe(josefovBaseCorner + 1922);
            expect(cornerTriangles(issued165, true)).toBe(josefovBaseCorner + 1874);
            expect(cornerTriangles(buildTileQuadrants(list, hidden, x, z, terrain), true)).toBe(josefovBaseCorner + 1982);
          } finally {
            layers.mockRestore();
          }
          pack.mockImplementation(historical(strips.packJosefovLevels));
          const before = buildTileQuadrants(list, hidden, x, z, terrain);
          // Při současné vrstvě IPR je úbytek po zaměření UPM 60 místo 62.
          expect(cornerTriangles(geo, true)).toBe(17256 + 1459); // arkýř přidá se střechami IPR 29 místo 65 (−36)
          expect(isDeepStrictEqual(oriented(geo[1]), oriented(before[1]))).toBe(true);
          for (const q of [0, 2, 3]) expect(isDeepStrictEqual(d111[q], before[q])).toBe(true);
        } finally {
          flat.mockRestore();
          pack.mockRestore();
        }
      }
      });
    }
    expect(geo.some(g => g?.index.length)).toBe(true);
    expect(measured(key, geo)).toBe(state === 'ok');
    expect(messages.some(m => m.t === 'iprUpgrade')).toBe(false);
  }
  for (const other of cases.filter(c => c.part !== part)) {
    expect(requests.some(f => f.includes('.' + other.part + '.') || f === other.roof)).toBe(false);
  }
  for (const file of [bridge, roof, catalog, bindings]) expect(requests.filter(f => f === file)).toHaveLength(1);
}, scenarioTimeout);
const key = [tile.tx, tile.tz].join(',');
if (compared(key, state)) it(`'${name}' – pásy a řazení proti dřívějším sadám`, async () => {
  const compare = comparisons.get(key);
  expect(compare, 'srovnání potřebuje předchozí test téže dlaždice').toBeTypeOf('function');
  comparisons.delete(key);
  await compare();
}, scenarioTimeout);
}

// Volat původní řazení pouze při druhém průchodu stejným workerem.
function previousBands(key, strips) {
  const { packSlantedStrips, packBoundary, packTrzisteEast } = strips;
  if (key === '0,0') {
    return vi.spyOn(strips, 'packBoundary').mockImplementation((g, q, ...args) =>
      q === 1 ? packSlantedStrips(g, 1, 64, 0)
        : q === 3 ? packBoundary(g, 3, [0, 375, 62.5, 125], 2, -1 / 4)
          : q === 2 ? packSlantedStrips(g, 2, 4, -1 / 4) : packBoundary(g, q, ...args));
  }
  if (key === '1,0') {
    return vi.spyOn(strips, 'packSlantedStrips').mockImplementation((g, q, width, skew) =>
      q === 0 ? packSlantedStrips(g, 0, 8, 1 / 16)
        : q === 2 ? packSlantedStrips(g, 2, 8, 9 / 8) : packSlantedStrips(g, q, width, skew));
  }
  if (key === '-3,-1') {
    return vi.spyOn(strips, 'packNerudovaEast').mockImplementation((g, q) => {
      if (q === 1) return packBuildingStrips(g);
      const levels = g.capLevels;
      if (levels?.length) {
        const limit = levels.at(-1).end * 5 / 6;
        while (levels.length && levels.at(-1).end > limit) levels.pop();
      }
      return packSlantedStrips(g, 1, 8, -3 / 8);
    });
  }
  return vi.spyOn(strips, 'packTrzisteEast').mockImplementation((g, q) => {
    if (q === 2) return packTrzisteEast(g, q);
    if (q === 3) return packBoundary(g, q, [-1375, 0, 125, 62.5], 3, -1 / 2);
    const bands = packBoundary(g, 1, [-1375, 0, 125, 125], 1, 1 / 8, 32);
    const end = g.detail?.start ?? g.index.length;
    const start = bands.find(b => b.start >= g.backFaceEnd + (end - g.backFaceEnd) / 4)?.start;
    if (!start) return bands;
    const tail = packSlantedStrips({ ...g, capLevels: [{ end: start }] }, 3, 8, -1 / 8);
    return [...bands.filter(b => b.start < start), ...tail];
  });
}

function oriented({ index, strips, backBands, capLevels, backFaceEnd, backFaceBox, far, ...attributes }) {
  const end = attributes.detail.start;
  const triangles = (from, count) => Array.from({ length: count / 3 }, (_, i) => index.subarray(from + 3*i, from + 3*i+3).join());
  // Portály do dálky leží v pásech domů a s řazením se posunou jen jejich úseky. Porovnávají se proto jejich trojice, ne místo v indexu.
  const portals = far?.map(({ runs, ...at }) => ({ ...at, body: runs.flatMap(([from, count]) => triangles(from, count)).sort() }));
  return { ...attributes, portals, body: triangles(0, end).sort(), details: index.slice(end) };
}

function cornerTriangles(quads, highp = false) {
  const scene = new Buildings(manifest);
  scene.addTile('-1,-1', -1, -1, [], quads.map(g => ({ ...g, index: g.index.slice() })));
  const camera = new PerspectiveCamera(62, 16 / 9, .3, 5000);
  camera.position.set(-530, 34, 14);
  camera.lookAt(-503, 14, -4);
  camera.updateMatrixWorld();
  scene.updateLod(camera.position);
  let count = 0;
  for (const mesh of scene.tiles.get('-1,-1').meshes) {
    mesh.onBeforeRender(highp ? { capabilities: { precision: 'highp' } } : null,
      null, camera, mesh.geometry, mesh.material);
    count += mesh.geometry.drawRange.count / 3;
    mesh.onAfterRender();
  }
  return count;
}

// Otevírací doby smějí proti holé stavbě změnit jen délku podél zdi u výloh, a to o celé násobky kódu.
function checkRoomCodes(plain, geo) {
  geo.forEach((g, q) => {
    for (const field of ['position', 'color', 'normal', 'sphere', 'index']) {
      expect(isDeepStrictEqual(plain[q][field], g[field]), `${field} před zápisem otevíracích dob`).toBe(true);
    }
    const before = plain[q].extra, after = g.extra;
    expect(after).toHaveLength(before.length);
    for (let i = 0; i < before.length; i++) {
      if (before[i] === after[i]) continue;
      const code = Math.round((after[i] - before[i]) / ROOM_STEP);
      if (i % 4 || before[i + 2] < SHOP_PACK_MIN || code < 1 || code > 0xfff || after[i] !== Math.fround(before[i] + code * ROOM_STEP)) {
        throw new Error(`Kvadrant ${q}, vrchol ${i >> 2}: ${before[i]} → ${after[i]} není kód otevírací doby`);
      }
    }
  });
}

// Rozsah po ořezu celé dlaždice, včetně říms a detailů vybraných podle vzdálenosti.
// Srovnávací síť vzniká ze stejných osazených domů workeru bez doplňku IPR.
function checkPartyWalls(full, g, saved) {
  for (const field of ['position', 'color', 'normal', 'extra', 'sphere']) {
    expect(isDeepStrictEqual(full[field], g[field]), field).toBe(true);
  }
  expect(full.index.length - g.index.length).toBe(3 * saved);
  const details = m => m.index.slice(m.detail?.start ?? m.index.length);
  expect(isDeepStrictEqual(details(full), details(g))).toBe(true);
  // Srovnání po orientovaných trojicích včetně násobnosti, nezávislé na pásu.
  const body = m => {
    const count = new Map();
    for (let i = 0; i < (m.detail?.start ?? m.index.length); i += 3) {
      const k = m.index.subarray(i, i + 3).join();
      count.set(k, (count.get(k) ?? 0) + 1);
    }
    return count;
  };
  const before = body(full);
  for (const [k, n] of body(g)) before.set(k, (before.get(k) ?? 0) - n);
  for (const [k, n] of before) {
    if (!n) continue;
    expect(n).toBe(1);
    for (const v of k.split(',')) checkMeshValue(g.normal[3 * v + 1], 0, 'normála Y vrcholu', Number(v));
  }
}

/** nejmenší počet trojúhelníků, který v pohledu ušetří starší úpravy proti stejné scéně bez nich: 'dlaždice;x kamery' */
const LEAST_SAVED = { '-4,0;-1628': 3500, '-3,0;-1453.6': 1700, '-3,-1;-1520': 1450, '0,0;8': 360, '-1,-1;-530': 600, '-1,-1;-62': 1150, '1,0;486': 300 };

function checkStrips(key, geo, fallback, terrain, oldStrips, unsorted, houses) {
  const [tx, tz] = key.split(',').map(Number);
  const [active, plain, prior, original, housesOnly] = [geo, fallback, oldStrips, unsorted, houses].map(quads => {
    if (!quads) return null;
    const scene = new Buildings(manifest);
    // Výběr blízkých detailů přepisuje konec indexu. Pro srovnání s workerem uchovej originál.
    scene.addTile(key, tx, tz, [], quads.map(g => ({ ...g, index: g.index.slice() })));
    return scene;
  });
  const meshes = scene => scene.tiles.get(key).meshes;
  const camera = new PerspectiveCamera(62, 16 / 9, .3, 5000);
  function draw(scene, frustum) {
    scene.updateLod(camera.position);
    expect(meshes(scene)).toHaveLength(4);
    let count = 0, calls = 0;
    for (const mesh of meshes(scene)) {
      if (frustum && !frustum.intersectsObject(mesh)) continue;
      calls++;
      const range = mesh.geometry.drawRange, saved = { ...range };
      mesh.onBeforeRender({ capabilities: { precision: 'highp' } }, null, camera, mesh.geometry, mesh.material);
      count += range.count / 3;
      mesh.onAfterRender();
      expect(range).toEqual(saved);
    }
    return { triangles: count, calls };
  }
  const views = stripViews(key, terrain);
  for (const [x, y, z, target, baseline, calls = 4] of views) {
    camera.position.set(x, y, z);
    camera.lookAt(...target);
    camera.updateMatrixWorld();
    const frustum = baseline && new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const on = draw(active, frustum), off = draw(plain, frustum);
    // Replaced Pinkas and High Synagogue source blocks are absent from this LOD view.
    // Svatý Salvátor 462522668 nemá štít měšťanského domu (−64, #1345).
    // Kryjící se stěny: +12 (#1408). Střechy členitých domů po křídlech: −707 (#1419).
    // Portál bývalé pojišťovny 479284828 z dálky (+183) a arkýř domu 497894034 (+65, #1408). Portál Schierova domu 479284826 z dálky (+210, #1408).
    // UPM se stejnou korunou celého průčelí: −62 trojúhelníků bez IPR.
    if (key === '-1,-1' && x === -530) expect(off.triangles).toBe(17256);
    // Starší úspory (řazení pásů, společné stěny) musí pořád ubírat. Dřív to hlídala podmínka, že bez nich pohled překročí
    // mez 2 000. Po spojení úlomků střech (iprRoofFaces.ts) se pod mez vejde i bez nich, proto má každý pohled vlastní nejmenší úsporu:
    // naměřenou hodnotu (24. 12. 2026) sníženou nejvýš o desetinu, u 486 i o budoucí střechy po křídlech.
    const saved = prior && (y === 67 ? 3600 : LEAST_SAVED[`${key};${x}`]);
    if (saved) expect(draw(prior, frustum).triangles - on.triangles, `${key} z [${x},${y},${z}]: starší úspory`).toBeGreaterThanOrEqual(saved);
    if (baseline) {
      const reference = housesOnly ? draw(housesOnly, frustum) : off;
      expect(reference.triangles).toBe(baseline);
      expect(reference.calls).toBe(calls);
    }
    expect(off.calls).toBe(calls);
    expect(on.calls).toBe(calls);
    expect.soft(on.triangles - off.triangles, `${key} z [${x},${y},${z}]`).toBeLessThanOrEqual(2000);
  }

  if (key === '0,0' || key === '-3,0') {
    const q = key === '0,0' ? 2 : 0, g = geo[q];
    const basic = new Buildings(manifest);
    basic.addTile(key, tx, tz, [], geo.map(m => ({ ...m, index: m.index.slice(), detailStrips: undefined })));
    const fixed = g.near?.[0]?.start ?? g.index.length;
    checkBounds({ ...g, strips: g.detailStrips, detail: { start: fixed } }, g.detail.start);
    const band = g.strips.reduce((a, b) => a.end - a.start > b.end - b.start ? a : b);
    checkDetailRanges(meshes(active)[q], meshes(basic)[q], g,
      (band.min[0] + band.max[0]) / 2, (band.min[2] + band.max[2]) / 2);
  }
  if (original) {
    const g = geo[2], levels = g.capLevels ?? [], end = levels.at(-1)?.end ?? 0;
    checkBounds(g, end);
    checkBounds({ ...g, strips: g.detailStrips, detail: { start: g.index.length } }, g.detail.start);
    const band = g.strips.reduce((a, b) => a.end - a.start > b.end - b.start ? a : b);
    const x = (band.min[0] + band.max[0]) / 2, z = (band.min[2] + band.max[2]) / 2;
    checkDirections(active, meshes(active)[2], g, camera, x, z, end, levels, true);
    checkDetailRanges(meshes(active)[2], meshes(original)[2], g, x, z);
    if (key === '-4,0') return;
  }
  if (key === '-5,0' || key === '-2,0') {
    for (const [q, g] of geo.entries()) {
      if (!g.strips || q === 3 && key === '-2,0') continue;
      const levels = g.capLevels ?? [], end = levels.at(-1)?.end ?? 0;
      checkBounds(g, end);
      checkDirections(active, meshes(active)[q], g, camera, g.sphere[0], g.sphere[2], end, levels, true);
    }
    if (key === '-5,0') return;
  }
  if (key === '-3,1' || key === '0,1' || key === '-2,1' || key === '1,-2') return;
  if (['0,2', '1,0', '1,-1', '-2,0', '1,1', '-2,-1'].includes(key)) {
    for (const q of slantedQuadrants(key)) {
      const levels = geo[q].capLevels ?? [], end = levels.at(-1)?.end ?? 0;
      checkBounds(geo[q], end);
      if (key === '-2,0') {
        // Střed jihovýchodního kvadrantu Kampy leží u řeky. Oba směry
        // stínu proto ověříme i nad nejpočetnějším pásem zástavby.
        const band = geo[q].strips.reduce((a, b) => a.end - a.start > b.end - b.start ? a : b);
        checkDirections(active, meshes(active)[q], geo[q], camera,
          (band.min[0] + band.max[0]) / 2, (band.min[2] + band.max[2]) / 2, end, levels);
      }
      checkDirections(active, meshes(active)[q], geo[q], camera, tx * 500 + (q % 2 ? 375 : 125),
        tz * 500 + (q <= 1 ? 125 : 375), end, levels, key === '-2,0');
    }
    return;
  }
  if (key === '-3,-1' || key === '-4,-1') {
    const levels = geo[0].capLevels ?? [];
    const caps = levels.at(-1)?.end ?? 0;
    checkBounds(geo[0], caps);
    checkDirections(active, meshes(active)[0], geo[0], camera, tx * 500 + 125, -375, caps, levels);
  }
  if (key === '-3,-1' || key === '-3,0') {
    // Jedenáctý směr center:lesser-town. D95 posílala 9 456 + 11 112
    // trojúhelníků. Hlídáme úsporu alespoň 5 900 nezávisle na davu.
    const north = key === '-3,-1';
    camera.position.set(-1221.266032, 13.022949, -91.670176);
    camera.rotation.set(-.2, -2 * Math.PI / 3, 0, 'YXZ');
    camera.far = 4200;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { triangles, calls } = draw(active, frustum);
    expect(calls).toBe(2);
    if (north) {
      // D117: táž síť bez pásů říms překračuje rezervu D96.
      expect(draw(original, frustum).triangles).toBeGreaterThan(9456 - 4200);
    }
    // Tržiště: v záběru jsou i domy u Čertovky, jejich stěny s kamenným soklem přidaly 30 trojúhelníků i bez pásů. Úspora 1 700 zůstává.
    // Příčné průchody v tomto záběru přidaly 250 trojúhelníků (9207 → 9457); strop se zvedá o stejný rozdíl.
    expect(triangles).toBeLessThanOrEqual(north ? 9456 - 4200 : 11112 + 30 + 250 - 1700);
    camera.far = 5000;
    camera.updateProjectionMatrix();
  }
  if (key === '-3,0') {
    for (const q of [1, 2, 3]) {
      const g = geo[q];
      checkBounds(g, 0);
      checkTrziste(active, meshes(active)[q], g, camera, q === 1 ? 125 : 375, q === 2 ? -1375 : -1125);
    }
    return;
  }
  if (key === '-1,0') {
    for (const q of [0, 1, 3]) {
      const g = geo[q];
      if (geo[q].backFaceBox) {
        checkBounds(geo[q], 0);
        checkTrziste(active, meshes(active)[q], geo[q], camera, 375, -125);
        continue;
      }
      let caps = 0, height = Infinity;
      for (const { y, end } of g.capLevels ?? []) {
        expect(y).toBeLessThanOrEqual(height);
        expect(end).toBeGreaterThan(caps);
        for (let i = caps; i < end; i += 3) {
          const [a, b, c] = [0, 1, 2].map(j => new Vector3().fromArray(g.position, 3 * g.index[i + j]));
          expect([a.y, b.y, c.y]).toEqual(Array(3).fill(Math.fround(y)));
          expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
        }
        caps = end;
        height = y;
      }
      checkBounds(g, caps);
      checkDirections(active, meshes(active)[q], g, camera, q === 0 ? -375 : -125, q === 3 ? 375 : 125, caps, g.capLevels);
    }
    return;
  }
  if (key === '-1,-1') {
    for (const q of [0, 1, 2, 3]) {
      const g = geo[q];
      if (geo[q].backFaceBox) {
        checkBounds(geo[q], 0);
        checkTrziste(active, meshes(active)[q], geo[q], camera, -375, -125);
        continue;
      }
      const caps = g.capLevels?.at(-1)?.end ?? 0;
      checkBounds(g, caps);
      checkDirections(active, meshes(active)[q], g, camera, q === 2 ? -375 : -125, -125, caps);
    }
    return;
  }
  if (key === '-4,-1') {
    expect(fallback[3].capLevels.length).toBeGreaterThan(0);
    checkBounds(geo[3], 0);
    checkDirections(active, meshes(active)[3], geo[3], camera, -1625, -125, 0);
    return;
  }
  expect(fallback[2].capLevels.length).toBeGreaterThan(0);
  if (key === '0,0') {
    // Zimní poledne na Staroměstském náměstí. Čtyři líce na severním
    // přesahu dříve držely v rozsahu stínu 5 774 trojúhelníků Q2.
    const [x, z] = toLocal(50.08745, 14.42095);
    const { elevation, azimuth } = solarPosition(2026, 11, 10, 12);
    const dir = new Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, Math.PI - azimuth);
    const light = new OrthographicCamera(-90, 90, 90, -90, 1, 600);
    const mesh = meshes(active)[2], range = mesh.geometry.drawRange, saved = { ...range };
    for (const dx of [-5, 0, 5]) {
      const centre = new Vector3(x + dx, sampleHeight(terrain, x + dx, z), z);
      light.position.copy(centre).addScaledVector(dir, 300);
      light.lookAt(centre);
      light.updateMatrixWorld();
      mesh.onBeforeShadow(null, null, camera, light, mesh.geometry, { side: BackSide });
      expect(range.count / 3).toBeLessThanOrEqual(1500);
      const frustum = new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse));
      const visible = geo[2].strips.filter(s => frustum.intersectsBox(
        new Box3(new Vector3(...s.min), new Vector3(...s.max))));
      expect(visible.length).toBeGreaterThan(0);
      expect(range.start).toBeLessThanOrEqual(visible[0].start);
      expect(range.start + range.count).toBeGreaterThanOrEqual(visible.at(-1).end);
      mesh.onAfterShadow();
      expect(range).toEqual(saved);
    }
    for (const q of [1, 2, 3]) {
      if (geo[q].backFaceBox) {
        checkBounds(geo[q], 0);
        checkTrziste(active, meshes(active)[q], geo[q], camera, 375, 375);
        continue;
      }
      const caps = geo[q].capLevels.at(-1).end;
      checkBounds(geo[q], caps);
      checkDirections(active, meshes(active)[q], geo[q], camera, q === 2 ? 125 : 375, q === 1 ? 125 : 375, caps, geo[q].capLevels);
    }
    return;
  }
  checkBounds(geo[2], 0);
  checkDirections(active, meshes(active)[2], geo[2], camera, -1380, -125, 0);
  for (const q of [1, 3]) {
    checkBounds(geo[q], 0);
    checkTrziste(active, meshes(active)[q], geo[q], camera, q === 1 ? -375 : -125, -1125);
  }
}

// Nezávisle na rozdělení do pásů kontrolujeme každý vynechaný líc plné sítě.
// Pro stín ani jiný materiál neplatí výjimka pro odvrácené strany.
function checkTrziste(scene, mesh, { index, position, detail, backFaceEnd, backFaceBox, backBands = [], trimEnds }, camera, z, targetX) {
  const [cx, cz, rx, rz] = backFaceBox;
  const renderer = { capabilities: { precision: 'highp' } };
  const range = mesh.geometry.drawRange, box = new Box3();
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), eye = new Vector3();
  const light = new OrthographicCamera(-120, 120, 120, -120, .1, 1500);
  expect(backFaceEnd).toBeGreaterThan(0);
  function verify(view, end, allowBack, ends = false) {
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    expect(range.start % 3).toBe(0);
    expect(range.count % 3).toBe(0);
    expect(range.start + range.count).toBeLessThanOrEqual(end);
    if (end > detail.start) expect(range.start + range.count).toBe(end);
    const prefix = backBands.filter(b => b.y >= view.position.y).at(-1)?.end ?? backFaceEnd;
    for (let i = 0; i < end; i += 3) {
      if (i >= range.start && i < range.start + range.count) continue;
      a.fromArray(position, 3 * index[i]);
      b.fromArray(position, 3 * index[i + 1]);
      c.fromArray(position, 3 * index[i + 2]);
      if (!frustum.intersectsBox(box.setFromPoints([a, b, c]))) continue;
      // Obálka může vyčnívat přes šikmou rovinu, i když všechny
      // tři vrcholy včetně okolí 10 cm leží před ní.
      if (ends && frustum.planes.some(plane => {
        const n = plane.normal;
        const margin = .1 * (Math.abs(n.x) + Math.abs(n.y) + Math.abs(n.z));
        return [a, b, c].every(p => plane.distanceToPoint(p) < -margin);
      })) continue;
      if (allowBack && i < prefix && b.sub(a).cross(c.sub(a)).dot(eye.subVectors(view.position, a)) < 0) continue;
      throw new Error('Vynechaný líc Tržiště na indexu ' + i);
    }
  }
  // Afinní funkce oka nabývá maxima v jednom z osmi rohů. Zkoušíme
  // i líce mimo záběr, aby chybu nemohl zakrýt ořez prostorového pásu.
  const corners = [];
  for (const x of [cx - rx, cx + rx]) for (const y of [0, 64]) for (const depth of [cz - rz, cz + rz]) {
    corners.push([x, y, depth]);
    for (let i = 0; i < backFaceEnd; i += 3) {
      a.fromArray(position, 3 * index[i]);
      b.fromArray(position, 3 * index[i + 1]);
      c.fromArray(position, 3 * index[i + 2]);
      if (!(b.sub(a).cross(c.sub(a)).dot(eye.set(x, y, depth).sub(a)) < 0)) throw new Error('Neplatné vinutí ' + i);
    }
  }
  for (const { y, end } of backBands) {
    for (const delta of [-.0001, 0, .0001]) corners.push([cx, y + delta, cz]);
    for (const x of [cx - rx, cx + rx]) for (const depth of [cz - rz, cz + rz]) {
      for (let i = backFaceEnd; i < end; i += 3) {
        a.fromArray(position, 3 * index[i]);
        b.fromArray(position, 3 * index[i + 1]);
        c.fromArray(position, 3 * index[i + 2]);
        if (!(b.sub(a).cross(c.sub(a)).dot(eye.set(x, y, depth).sub(a)) < 0))
          throw new Error('Neplatná úroveň ' + y + ' u ' + i);
      }
    }
  }
  const outside = [[cx + rx + .001, 32, cz], [cx, 32, cz + rz + .001], [cx - rx - .001, 32, cz], [targetX, 300, z], [targetX, -150, z]];
  for (const pos of [...corners, [cx, 32, cz], ...outside]) {
    camera.position.set(...pos);
    camera.lookAt(targetX, 25, z);
    camera.updateMatrixWorld();
    for (const material of [scene.material, scene.fadingMaterial]) {
      for (const end of [detail.start, index.length]) {
        mesh.geometry.setDrawRange(0, end);
        mesh.onBeforeRender(renderer, null, camera, mesh.geometry, material);
        verify(camera, end, !outside.includes(pos), trimEnds);
        mesh.onAfterRender();
        expect(range).toEqual({ start: 0, count: end });
      }
    }
    for (const [material, precision] of [[scene.material, 'mediump'], [scene.lodMaterial, 'highp']]) {
      mesh.onBeforeRender({ capabilities: { precision } }, null, camera, mesh.geometry, material);
      verify(camera, index.length, false);
      mesh.onAfterRender();
    }
    light.position.copy(camera.position);
    light.lookAt(targetX, 25, z);
    light.updateMatrixWorld();
    mesh.onBeforeShadow(renderer, null, camera, light, mesh.geometry, { side: BackSide });
    verify(light, detail.start, false);
    mesh.onAfterShadow();
    expect(range).toEqual({ start: 0, count: index.length });
  }
}

// Výřez je postupně mimo celý blok a přes jeho jednotlivé pásy.
// Bez přípony musí oba konce přesně odpovídat původnímu výběru.
function checkDetailRanges(active, prior, g, x, z) {
  const view = new OrthographicCamera(-32, 32, 32, -32, .1, 600);
  const end = g.detail.start;
  const drawRange = (mesh, count, shadow) => {
    const range = mesh.geometry.drawRange;
    range.count = count;
    if (shadow) mesh.onBeforeShadow(null, null, view, view, mesh.geometry, { side: BackSide });
    else mesh.onBeforeRender(null, null, view);
    const result = [range.start, range.count];
    if (shadow) mesh.onAfterShadow();
    else mesh.onAfterRender();
    expect(range).toEqual({ start: 0, count });
    return result;
  };
  let partial = false;
  for (const dx of [500, -48, 0, 48]) {
    view.position.set(x + dx, 320, z);
    view.lookAt(x + dx, 0, z);
    view.updateMatrixWorld();
    for (const shadow of [false, true]) {
      const current = drawRange(active, end, shadow);
      expect(current).toEqual(drawRange(prior, end, shadow));
      if (shadow) expect(drawRange(active, Infinity, true)).toEqual(current);
      const [start, count] = current;
      expect(count).toBeGreaterThanOrEqual(0);
      if (dx === 500) expect(count).toBe(shadow ? 0 : (g.capLevels?.at(-1)?.end ?? 0));
      if (count && start + count < end) partial = true;
    }
    const fixed = g.near?.[0]?.start ?? g.index.length;
    if (fixed < g.index.length) expect(drawRange(active, Infinity, false)).toEqual(drawRange(prior, Infinity, false));
    const [start, count] = drawRange(active, fixed, false);
    expect(count).toBeGreaterThanOrEqual(0);
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    for (const span of [...g.strips, ...g.detailStrips]) {
      if (span.start >= start && span.end <= start + count) continue;
      const box = new Box3(new Vector3(...span.min), new Vector3(...span.max));
      checkMeshValue(frustum.intersectsBox(box), false, 'vynechaný pás v záběru', span.start);
    }
  }
  expect(partial).toBe(true);
}

function checkBounds({ position, index, detail, strips }, start) {
  for (const span of strips) {
    checkMeshValue(span.start, start, 'začátek pásu', start);
    checkMeshValue(span.end % 3, 0, 'zarovnání konce pásu', span.end);
    for (let i = span.start; i < span.end; i++) for (let axis = 0; axis < 3; axis++) {
      const v = position[3 * index[i] + axis];
      if (!(v >= span.min[axis] && v <= span.max[axis])) throw new Error('Vrchol mimo pás na indexu ' + i);
    }
    start = span.end;
  }
  expect(start).toBe(detail.start);
}

// Z obou stran ověř i dlouhé plochy přesahující hranice pásů.
function checkDirections(active, mesh, { position, index, detail }, camera, x, z, caps, highCaps = [], allowEmpty = false) {
  const range = mesh.geometry.drawRange;
  function checkTrim(view, start = 0) {
    const transform = new Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
    const frustum = new Frustum().setFromProjectionMatrix(transform);
    const box = new Box3(), point = new Vector3();
    expect(range.start % 3).toBe(0);
    expect(range.count % 3).toBe(0);
    for (let i = start; i < detail.start; i += 3) {
      if (i >= range.start && i < range.start + range.count) continue;
      box.makeEmpty();
      for (let j = 0; j < 3; j++) box.expandByPoint(point.fromArray(position, 3 * index[i + j]));
      if (frustum.intersectsBox(box)) throw new Error('Vynechaný trojúhelník v záběru na indexu ' + i);
    }
  }
  const light = new OrthographicCamera(-55, 55, 55, -55, .1, 500);
  for (const sign of [-1, 1]) {
    camera.position.set(x, 40, z + sign * 65);
    camera.lookAt(x, 32, z);
    camera.updateMatrixWorld();
    active.updateLod(camera.position);
    const saved = { ...range };
    mesh.onBeforeRender(null, null, camera);
    // V Havelské jsou některé jednostranné kryty i nad touto kamerou.
    // Samostatně ověříme každý jejich líc přímo podle vrcholů.
    const hidden = hiddenCapEnd(highCaps, camera.position.y);
    for (let i = 0; i < hidden; i += 3) {
      const [a, b, c] = [0, 1, 2].map(j => new Vector3().fromArray(position, 3 * index[i + j]));
      expect(a.y).toBeGreaterThan(camera.position.y);
      expect(b.y).toBe(a.y);
      expect(c.y).toBe(a.y);
      expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
    }
    checkTrim(camera, hidden);
    mesh.onAfterRender();
    expect(range).toEqual(saved);
    light.position.set(x, 180, z + sign * 80);
    light.lookAt(x, 40, z + sign * 60);
    light.updateMatrixWorld();
    mesh.onBeforeShadow(null, null, camera, light, mesh.geometry, { side: BackSide });
    if (!allowEmpty) expect(range.count).toBeGreaterThan(0);
    expect(range.count).toBeLessThan(detail.start);
    // BackSide vynechává vodorovné horní kryty samostatně.
    checkTrim(light, caps);
    mesh.onAfterShadow();
    expect(range).toEqual(saved);
  }
}

// D115. Ověření po zabalení atributů do Float32, včetně obou stran
// podmínky step(v, vFac.w + PARTER_H) ve fragmentovém shaderu.
async function checkEstimatedRows(house, hidden) {
  const { buildTileGeometry, facadeRoofHeight } = await import('../../src/world/buildingGeometry');
  const { facadeLevels, UPPER_START } = await import('../../src/world/iprFacadeLevels');
  const { FLOOR_H, PARTER_H, facadeStreetRise, plainFacadeCode, STYLE_FLAG, floorCount, wallRuns } = await import('../../src/world/facade');
  const { iprRoof: roof, rec, base, streetHeight } = house;
  expect(house.orielEdge).toBeUndefined();
  expect(house.shopEdges?.size ?? 0).toBe(0);
  expect(house.ledges?.length ?? 0).toBe(0);
  expect(rec.holes ?? []).toEqual([]);
  const old = house.top - facadeRoofHeight(rec);
  const plan = (r, street) => facadeLevels(r, [rec.p], base, old, street, true);
  expect(plan(roof, undefined)).toBeUndefined();
  expect(plan(roof, () => old)).toBeUndefined();
  expect(plan({ ...roof, joins: roof.joins.slice(1) }, streetHeight)).toBeUndefined();
  expect(plan({ ...roof, farJoins: roof.farJoins.slice(1) }, streetHeight)).toBeUndefined();
  const { walls: [walls], levels } = plan(roof, streetHeight);
  for (const join of [...roof.joins, ...roof.farJoins]) {
    expect(levels.get(join)).toBeLessThanOrEqual(Math.min(join.a[1], join.b[1]));
  }

  const before = buildTileGeometry([{ ...house, iprRoof: undefined }], hidden);
  const after = buildTileGeometry([{ ...house }], hidden);
  const first = wallRuns(rec.p).start;
  const counts = new Set();
  for (const [i, { top, split }] of walls.entries()) {
    if (first[i]) expect(walls[i]).toEqual(walls[(i + walls.length - 1) % walls.length]);
    const a = i * 4, b = i * 8;
    for (const k of [0, 1]) {
      const lower = b + k, edge = b + 3 - k, upper = b + 4 + k, last = b + 7 - k;
      const coords = j => [...after.position.slice(3*j, 3*j+3)];
      expect(coords(lower)).toEqual([...before.position.slice(3*(a+k), 3*(a+k+1))]);
      expect(coords(edge)).toEqual(coords(upper));
      expect(coords(edge)[1]).toBe(Math.fround(base + split));
      expect(coords(last)[1]).toBe(Math.fround(top));
      const threshold = PARTER_H + facadeStreetRise(before.extra[4*(a+k)+3]);
      for (const j of [lower, edge, upper, last]) {
        expect(after.extra[4*j]).toBe(before.extra[4*(a+k)]);
        expect(after.extra[4*j+2]).toBe(before.extra[4*(a+k)+2]);
      }
      const code = after.extra[4*lower+3];
      expect(facadeStreetRise(code) + PARTER_H).toBe(threshold);
      const H = plainFacadeCode(code);
      expect(H % STYLE_FLAG - FLOOR_H).toBeLessThan(1.4);
      expect(after.extra[4*edge+1]).toBeGreaterThan(threshold);
      expect(after.extra[4*upper+1]).toBe(Math.fround(UPPER_START));
      expect(after.extra[4*upper+3]).toBeGreaterThan(0);
      const height = after.extra[4*upper+3] % STYLE_FLAG;
      const n = floorCount(height), pitch = (height - FLOOR_H) / n;
      counts.add(n);
      expect(pitch).toBeGreaterThanOrEqual(1.4);
      expect(FLOOR_H + .70 * Math.min(pitch, 3.9) / FLOOR_H).toBeGreaterThan(UPPER_START);
      expect(FLOOR_H + (n-1)*pitch + 2.9*Math.min(pitch, 3.9)/FLOOR_H).toBeLessThan(after.extra[4*last+1]);
    }
  }
  expect([floorCount(old - base), Math.min(...counts), Math.max(...counts)])
    .toEqual(rec.id === 30325926 ? [2, 1, 1] : rec.id === 173673094 ? [3, 1, 3] : [4, 1, 4]);
}

// Stejný pokus na každém původním pásu při prvním načtení i návratu,
// s vydaným souborem, 404 i chybným otiskem. Kolize bere data workeru.
async function checkTempleCorniceJoints(geo, bytes, ledges) {
  const { CORNICE_D } = await import('../../src/world/iprFacadeLevels');
  const buildings = decodeTile(bytes).buildings;
  const owner = buildings.findIndex(b => b.id === 173673110), { p } = buildings[owner];
  const start = [];
  for (let i = 0; i < ledges.length; i += 10) {
    if (ledges[i] !== owner) continue;
    const edge = [12, 13, 14].find(j => ledges[i + 2] === p[2 * j] && ledges[i + 3] === p[2 * j + 1]);
    if (edge !== undefined) start[edge] = i;
  }
  for (const edge of [13, 14]) {
    const a = start[edge - 1], b = start[edge];
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    const [x, z] = ledges.subarray(a + 6, a + 8);
    expect([x, z]).toEqual([...ledges.subarray(b + 8, b + 10)]);
    // Oba odsazené líce musí být 40 cm od vlastních zdí, včetně
    // vnitřního rohu. Tím je průsečík určený nezávisle na geometrii římsy.
    for (const i of [a, b]) {
      const [ax, az, bx, bz] = ledges.subarray(i + 2, i + 6);
      expect(Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) /
        Math.hypot(bx - ax, bz - az)).toBeCloseTo(CORNICE_D, 4);
    }
    const y = ledges[a + 1], geometry = geo[1];
    let faces = 0;
    for (let i = 0; i < geometry.position.length; i += 3) {
      if (geometry.position[i] === x && geometry.position[i + 1] === y && geometry.position[i + 2] === z &&
          geometry.normal[i + 1] === 0) faces++;
    }
    expect(faces).toBe(2);
  }
}

// V Templu: přes šířku obou uličních hran musí být vidět osm
// různých buněk po třech oknech, až pod společnou korunní římsu.
async function checkTempleFront(house, hidden) {
  const { buildTileGeometry, ownEaves } = await import('../../src/world/buildingGeometry');
  const { BAY_W, FLOOR_H, floorCount } = await import('../../src/world/facade');
  const { UPPER_START } = await import('../../src/world/iprFacadeLevels');
  const g = buildTileGeometry([house], hidden);
  const p = house.rec.p;
  const [eaves] = ownEaves(house, 250, 250);
  expect(eaves[13]).toBe(eaves[14]);
  expect(eaves[13]).toBeCloseTo(22.010776278990626, 5);
  for (const [edge, first, count] of [[13, 0, 3], [14, 3, 5]]) {
    const j = 2 * edge, ax = p[j], az = p[j + 1], dx = p[j + 2] - ax, dz = p[j + 3] - az;
    const length = Math.hypot(dx, dz);
    const spans = [];
    for (let i = 0; i < g.position.length / 3 - 3; i++) {
      const [u0, v0, w, pack] = g.extra.subarray(4 * i, 4 * i + 4);
      if (w !== Math.fround(8 * BAY_W) || v0 !== Math.fround(UPPER_START)) continue;
      if (g.extra[4 * (i + 1) + 1] !== v0 || g.extra[4 * (i + 2) + 1] !== Math.fround(4 * FLOOR_H)) continue;
      const [x0, y0, z0, x1, y1, z1] = g.position.subarray(3 * i, 3 * i + 6);
      if ([x0, x1].some((x, k) => Math.abs((x - ax) * dz - ((k ? z1 : z0) - az) * dx) / length > 0.001)) continue;
      const u1 = g.extra[4 * (i + 1)];
      expect(floorCount(pack)).toBe(3);
      expect(y0).toBe(y1);
      expect(g.position[3 * (i + 2) + 1]).toBe(Math.fround(eaves[edge]));
      spans.push([u0, u1, x0, z0, x1, z1, y0]);
    }
    expect(spans[0].slice(2, 4)).toEqual([p[j], p[j + 1]]);
    expect(spans.at(-1).slice(4, 6)).toEqual([p[j + 2], p[j + 3]]);
    for (const [k, span] of spans.entries()) {
      if (!k) continue;
      expect(span.slice(2, 4)).toEqual(spans[k - 1].slice(4, 6));
      expect(span[6]).toBe(spans[0][6]);
    }
    for (let k = 0; k < count; k++) {
      const center = (first + k + 0.5) * BAY_W;
      const around = spans.filter(([a, b]) => a < center + 0.59 && b > center - 0.59);
      expect(around[0][0]).toBeLessThan(center - 0.59);
      expect(around.at(-1)[1]).toBeGreaterThan(center + 0.59);
    }
  }
}

async function checkLambFront(house, hidden, detail, overview) {
  const { buildTileGeometry, ownEaves, facadeRoofHeight } = await import('../../src/world/buildingGeometry');
  const { BAY_W, FLOOR_H, floorCount, snapFacade } = await import('../../src/world/facade');
  const { UPPER_START } = await import('../../src/world/iprFacadeLevels');
  const { MODEL_PANE } = await import('../../src/world/shopRooms');
  expect([...(house.shopEdges ?? [])]).toEqual([5, 18, 1]);
  expect(ownEaves({ ...house, iprRoof: undefined }, 250, 250)).toBeUndefined();
  const [eaves] = ownEaves(house, 250, 250);
  const front = [18, 19, 20, 0, 1, 2, 3, 4, 5];
  const crown = Math.fround(eaves[18]);
  expect(crown).toBeGreaterThan(house.iprRoof.eave + 8);
  expect(eaves.filter(y => y !== undefined)).toEqual(front.map(() => eaves[18]));
  const g = buildTileGeometry([house], hidden);
  const before = buildTileGeometry([{ ...house, iprRoof: undefined }], hidden);
  const oldHeight = snapFacade(house.top - facadeRoofHeight(house.rec) - house.base);
  const lastFloor = oldHeight - (oldHeight - FLOOR_H) / floorCount(oldHeight);
  const at = (x, y, z, nx, nz) => {
    const matches = [];
    for (let j = 0; j < g.position.length / 3; j++) {
      if (g.position[3*j] === x && g.position[3*j+1] === Math.fround(y) && g.position[3*j+2] === z &&
          g.normal[3*j] === nx && g.normal[3*j+2] === nz) matches.push([...g.extra.subarray(4*j, 4*j+4)]);
    }
    return matches;
  };
  for (let edge = 0; edge < house.rec.p.length / 2; edge++) {
    for (let k = 0; k < 4; k++) {
      const v = 4 * edge + k;
      const [x, y, z] = before.position.subarray(3*v, 3*v+3);
      const [nx, , nz] = before.normal.subarray(3*v, 3*v+3);
      const expected = [...before.extra.subarray(4*v, 4*v+4)];
      // Kód výloh, souřadnice jejich os i sklon chodníku zůstávají
      // po celém parteru, včetně kratších návratů vedle arkýře.
      if (k < 2) expect(at(x, y, z, nx, nz), `parter na hraně ${edge}`).toContainEqual(expected);
      else if (!front.includes(edge)) {
        const [u, , w, pack] = expected;
        expect(at(x, house.base + lastFloor, z, nx, nz), `začátek horní řady na hraně ${edge}`)
          .toContainEqual([u, Math.fround(lastFloor), w, pack]);
        expect(at(x, house.iprRoof.eave, z, nx, nz), `okap na hraně ${edge}`)
          .toContainEqual([u, Math.fround(oldHeight), w, pack]);
      }
    }
  }
  const axes = Array.from({ length: 12 }, () => new Set()), foot = new Set(), loft = [];
  for (let i = 0; i < g.position.length / 3; i++) {
    const [u, v, w, pack] = g.extra.subarray(4 * i, 4 * i + 4);
    const y = g.position[3 * i + 1];
    if (w === Math.fround(4 * BAY_W) && pack === Math.fround(4 * FLOOR_H)) {
      expect(floorCount(pack)).toBe(3);
      if (v === Math.fround(UPPER_START)) foot.add(y);
      const row = Math.round((v - 0.43) / FLOOR_H) - 1;
      if (row < 0 || row > 2 || Math.abs(v - ((row + 1) * FLOOR_H + 0.43)) > 1e-4 ||
          g.extra[4 * (i + 1) + 1] !== v) continue;
      const end = g.extra[4 * (i + 1)];
      for (let k = 0; k < 4; k++) {
        const axis = (k + 0.5) * BAY_W;
        if (axis + 0.95 > Math.min(u, end) && axis - 0.95 < Math.max(u, end)) {
          axes[4 * row + k].add(g.normal.subarray(3 * i, 3 * i + 3).join(','));
        }
      }
    }
    if (v === Math.fround(UPPER_START) && w === Math.fround(BAY_W) && pack === Math.fround(2 * FLOOR_H) &&
        Math.abs(y - (crown + 0.38)) < 0.001) loft.push(g.position[3 * i]);
  }
  expect(foot.size).toBe(1);
  expect(axes.map(walls => walls.size)).toEqual(Array(12).fill(1));
  expect(loft).toHaveLength(4);
  expect(loft[2] - loft[1]).toBeGreaterThan(0.1);
  // Paprsek přes střed každého skla musí v obou LOD potkat nejdřív
  // výplň a potom svislou stěnu. Stejná vzdálenost by znamenala blikání.
  const p = house.rec.p, dx = p[4] - p[2], dz = p[5] - p[3];
  const normal = new Vector3(dz, 0, -dx).normalize();
  const v = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3();
  const glassAt = row => Array.from({ length: g.position.length / 3 }, (_, i) => i)
    .filter(i => g.extra[4 * i] === 2 && g.extra[4 * i + 1] === -row && g.extra[4 * i + 2] === MODEL_PANE);
  const window = glassAt(2), balcony = glassAt(3);
  expect(window.length).toBeGreaterThanOrEqual(12);
  expect(balcony).toHaveLength(4);
  const roofBelow = Math.min(...balcony.map(i => g.position[3 * i + 1]));
  const door = new Vector3(p[2] + 0.77 * dx, roofBelow + 0.02, p[3] + 0.77 * dz).addScaledVector(normal, 0.55);
  const toDeck = new Ray(door, new Vector3(0, -1, 0));
  const support = [];
  for (let i = 0; i < g.index.length; i += 3) {
    a.fromArray(g.position, 3 * g.index[i]);
    b.fromArray(g.position, 3 * g.index[i + 1]);
    c.fromArray(g.position, 3 * g.index[i + 2]);
    if (toDeck.intersectTriangle(a, b, c, true, v)) support.push(door.y - v.y);
  }
  const step = Math.min(...support);
  expect(step).toBeCloseTo(0.045, 4);
  expect(support.filter(distance => Math.abs(distance - step) < 0.0001)).toHaveLength(1);
  expect(g.index.length / 3).toBeLessThanOrEqual(1500);
  const gableRoot = new Vector3(p[36], 0, p[37]);
  const gableAxis = new Vector3(p[12] - p[36], 0, p[13] - p[37]).normalize();
  const gableNormal = new Vector3(gableAxis.z, 0, -gableAxis.x);
  for (const [mesh, reach, backing, axisNormal] of [[detail, 0.9, 0.66, gableNormal], [overview, 0.4, 0, normal]]) {
    for (const center of [0.37, 0.72]) {
      const origin = new Vector3(p[2] + center * dx, 0, p[3] + center * dz);
      if (mesh === detail) {
        const along = origin.sub(gableRoot).dot(gableAxis);
        origin.copy(gableRoot).addScaledVector(gableAxis, along);
      }
      origin.y = crown + 0.9;
      origin.addScaledVector(axisNormal, reach);
      const ray = new Ray(origin, axisNormal.clone().negate()), hits = [];
      for (let i = 0; i < mesh.index.length; i += 3) {
        a.fromArray(mesh.position, 3 * mesh.index[i]);
        b.fromArray(mesh.position, 3 * mesh.index[i + 1]);
        c.fromArray(mesh.position, 3 * mesh.index[i + 2]);
        if (ray.intersectTriangle(a, b, c, true, v)) hits.push(v.distanceTo(origin));
      }
      const separation = mesh === detail ? 0.014 : 0.18;
      expect(Math.min(...hits)).toBeCloseTo(reach - backing - separation, 4);
      expect(hits.some(d => Math.abs(d - (reach - backing)) < 0.001)).toBe(true);
    }
  }
  // Z místa snímku zblízka mají ze směru k sousednímu oknu zůstat volná
  // i obě krajní místa skla u arkýře.
  const first = [...foot][0];
  const point = new Vector3(p[2] + 0.35 * dx, first + (crown - first) * 0.17, p[3] + 0.35 * dz);
  for (const height of [-0.48, 0.48]) {
    const origin = new Vector3(41, house.base + 1.65, 18);
    const target = point.clone().add(new Vector3(0, height, 0));
    const ray = new Ray(origin, target.clone().sub(origin).normalize());
    let firstHit = Infinity;
    for (let i = 0; i < g.index.length; i += 3) {
      a.fromArray(g.position, 3 * g.index[i]);
      b.fromArray(g.position, 3 * g.index[i + 1]);
      c.fromArray(g.position, 3 * g.index[i + 2]);
      if (ray.intersectTriangle(a, b, c, true, v)) firstHit = Math.min(firstHit, v.distanceTo(origin));
    }
    expect(firstHit).toBeCloseTo(target.distanceTo(origin), 3);
  }
  // Čelo arkýře v prvním patře a římsy štítu leží před původní omítkou.
  for (const mesh of [detail, overview]) for (const [x, y, z, n] of [
    [p[2] + 0.77 * dx, house.base + 6.5, p[3] + 0.77 * dz, normal],
    [(p[36] + p[12]) / 2, crown + 3.2, (p[37] + p[13]) / 2, gableNormal],
  ]) {
    const origin = new Vector3(x, y, z).addScaledVector(n, 1.2);
    const ray = new Ray(origin, n.clone().negate());
    let nearest = Infinity;
    for (let i = 0; i < mesh.index.length; i += 3) {
      a.fromArray(mesh.position, 3 * mesh.index[i]);
      b.fromArray(mesh.position, 3 * mesh.index[i + 1]);
      c.fromArray(mesh.position, 3 * mesh.index[i + 2]);
      if (ray.intersectTriangle(a, b, c, true, v)) nearest = Math.min(nearest, v.distanceTo(origin));
    }
    expect(nearest).toBeLessThan(0.67);
  }
  // Šikmý pohled v LOD1 musí vidět boky obou vysazených říms.
  const along = new Vector3(p[36] - p[12], 0, p[37] - p[13]).normalize();
  const hitOverview = (ray, maxDistance) => {
    let nearest = Infinity;
    let vertices;
    for (let i = 0; i < overview.index.length; i += 3) {
      const ia = overview.index[i], ib = overview.index[i + 1], ic = overview.index[i + 2];
      a.fromArray(overview.position, 3 * ia);
      b.fromArray(overview.position, 3 * ib);
      c.fromArray(overview.position, 3 * ic);
      if (!ray.intersectTriangle(a, b, c, true, v)) continue;
      const distance = v.distanceTo(ray.origin);
      if (distance >= nearest || distance > maxDistance) continue;
      nearest = distance;
      vertices = [ia, ib, ic];
    }
    return { nearest, vertices };
  };
  for (const [height, top, half] of [[2.62, 2.68, 3.68], [4.62, 4.66, 2.83]]) for (const side of [-1, 1]) {
    const origin = new Vector3((p[36] + p[12]) / 2, crown + height, (p[37] + p[13]) / 2)
      .addScaledVector(gableNormal, 0.74).addScaledVector(along, side * (half + 0.03));
    const edge = hitOverview(new Ray(origin, along.clone().multiplyScalar(-side)), 0.05);
    expect(edge.nearest).toBeCloseTo(0.03, 4);
    origin.addScaledVector(along, -side * (half / 2 + 0.03));
    origin.y = crown + top + 0.05;
    const upper = hitOverview(new Ray(origin, new Vector3(0, -1, 0)), 0.06);
    expect(upper.nearest).toBeCloseTo(0.05, 4);
    expect(upper.vertices.map(i => overview.normal[3 * i + 1])).toEqual([1, 1, 1]);
  }
}

async function checkLocalFacade(placed, hidden, shops) {
  const house = { ...placed, waterAt: undefined }; // členění pater bez řezů u vody, ty hlídá floodWalls.test.ts
  const { buildTileGeometry, facadeRoofHeight } = await import('../../src/world/buildingGeometry');
  const { snapFacade, FLOOR_H, floorCount, PARTER_H, facadeStreetRise, streetFacadeCode } = await import('../../src/world/facade');
  const { facadeLevels } = await import('../../src/world/iprFacadeLevels');
  const { rec, base, iprRoof: roof } = house;
  expect([...(house.shopEdges ?? [])]).toEqual(shops);
  const old = house.top - facadeRoofHeight(rec);
  const datum = snapFacade(old - base);
  const rings = [rec.p, ...(rec.holes ?? [])];
  const profile = r => facadeLevels(r, rings, base, old, house.streetHeight);
  // Ani úplný detail nesmí zakrýt chybějící výplň v přehledu a naopak.
  expect(profile({ ...roof, joins: roof.joins.slice(1) })).toBeUndefined();
  expect(profile({ ...roof, farJoins: roof.farJoins.slice(1) })).toBeUndefined();
  const { walls, levels } = profile(roof);
  for (const j of [...roof.joins, ...roof.farJoins]) {
    expect(levels.get(j)).toBeLessThanOrEqual(Math.min(j.a[1], j.b[1]));
  }

  const before = buildTileGeometry([{ ...house, iprRoof: undefined }], hidden);
  const after = buildTileGeometry([{ ...house }], hidden);
  let i = 0, j = 0, short = 0;
  // Všechny hrany včetně dvorů. Pod patrem ověřit polohu, sklon
  // chodníku, plán výloh a kód fasády. Nahoře stále celá poslední řada.
  for (const { top, split } of walls.flat()) {
    const cut = top < old;
    if (cut) {
      short++;
      const step = (datum - FLOOR_H) / floorCount(datum);
      expect(step * (top - base - split) / (datum - split)).toBeGreaterThan(1.4);
      for (const k of [0, 1]) {
        const rise = facadeStreetRise(before.extra[4*(i+k)+3]);
        expect(split).toBeGreaterThanOrEqual(PARTER_H + rise);
        expect(after.position[3*(j+2+k)+1]).toBe(Math.fround(base + split));
        expect(after.extra[4*(j+2+k)+1]).toBe(Math.fround(split));
      }
    }
    for (let k = 0; k < 4; k++) {
      const a = i+k, b = j+k+(cut && k >= 2 ? 2 : 0);
      const upper = k >= 2;
      expect([...after.position.slice(3*b, 3*b+3)]).toEqual([
        before.position[3*a], upper ? Math.fround(top) : before.position[3*a+1], before.position[3*a+2],
      ]);
      const uv = [...before.extra.slice(4*a, 4*a+4)];
      if (upper && cut) uv[1] = Math.fround(datum);
      const actual = [...after.extra.slice(4*b, 4*b+4)];
      actual[3] = Math.fround(streetFacadeCode(actual[3]));
      uv[3] = Math.fround(streetFacadeCode(uv[3]));
      expect(actual).toEqual(uv);
    }
    i += 4;
    j += cut ? 6 : 4;
  }
  expect(short).toBeGreaterThan(0);
  if (rec.id === 34686709) expect(short).toBe(4);
  else expect(short).toBeLessThan(walls.flat().length);
}

// [OSM, počet pásů, výška] pro každou zprávu včetně návratu i chyb.
const permanentLedges = {
  '-3,0': [[69196, 1, 21.382493564114984], [30286744, 6, 24.285079722285765]],
  '-5,0': [[34686709, 2, 105.25859051628206]],
  '-2,0': [[30872480, 2, 12.14306869104065], [36975860, 4, 20.903523637595487]],
  '-3,-1': [
    [5651348, 3, 18.02200212287949],
    [77397, 1, 38.51667805537223],
    [26426952, 6, 19.124713394014854],
    [74162, 20, 18.48234203607628],
  ],
  '0,1': [
    [31516049, 6, 26.725040787048496],
    [68416, 2, 28.497],
    [4265915, 1, 19.941],
    [5912240, 5, 22.951000513077002],
    [30249560, 4, 28.733583486580837],
  ],
  '1,-1': [
    [36746187, 15, 22.609844873664628],
    [158484394, 3, 17.79140513624453],
    [179172308, 6, 12.741067183705542],
  ],
  '-1,-1': [
    [27820478, 14, 20.889625071199994],
    [27820694, 6, 18.00981828075745],
    [141898351, 16, 17.576626095228253],
  ],
  '-1,0': [
    [2850988, 3, 21.37593006329818],
    [30279219, 3, 20.371320273013005],
    [27859062, 6, 17.352642461319622],
    [27859077, 13, 13.666454748962142],
    [30824387, 3, 16.842898616074123],
  ],
  '-4,0': [[31616658, 3, 32.014850269824514]],
  '-3,1': [[30286191, 15, 13.84800288391068]],
  '0,0': [
    [173673110, 13, 18.01381447973559],
    [5117185, 2, 17.17700036811759],
    [173673188, 2, 26.673993525890094],
  ],
  '1,0': [[30774546, 2, 28.908458678512407], [30751767, 5, 23.75317288384716]],
  '-2,1': [[32122022, 12, 14.973546981811523]],
  '-2,-1': [[30867772, 4, 14.076847833296215]],
};

// Kolize patří jediné odpovědi workeru. Po návratu se staví znovu.
// Každá římsa dostane vlastního hráče, sdílí se jen geometrie avatarů
// přes běžné počítání referencí do konce této kontroly.
async function checkPermanentLedges({ bytes, infos, flats, ledges, passages, arcades }, terrain, key, withIpr) {
  const { Collision } = await import('../../src/world/Collision');
  const { Player } = await import('../../src/player/Player');
  const data = decodeTile(bytes);
  const houses = data.buildings.map((rec, i) => ({
    rec, base: infos[2*i], top: infos[2*i+1], flatTop: flats.includes(i), ledges: [], arcades: [],
  }));
  for (let i = 0; i < ledges.length; i += 10) {
    houses[ledges[i]].ledges.push({ y: ledges[i+1], p: ledges.subarray(i+2, i+10) });
  }
  unpackArcades(houses, arcades);
  for (const [i, passage] of passages ?? []) houses[i].passage = passage;
  const c = new Collision({ bbox: manifest.bbox, heightAt: (x, z) => sampleHeight(terrain, x, z),
    water: { pool: () => 0 } }, { walls: [], deckAt: () => null });
  c.addTile(key, houses, data.roads);
  let avatar;
  const newPlayer = input => {
    const player = new Player(input, c);
    // Uvolni předchozího až po převzetí reference na společnou síť.
    avatar?.dispose();
    avatar = player.avatar;
    return player;
  };
  try {
    for (const [id, count, level] of permanentLedges[key]) {
      const house = houses.find(b => b.rec.id === id);
      expect(house, String(id)).toBeDefined();
      checkHouseLedges(house, count, level, c, newPlayer, withIpr);
    }
  } finally {
    avatar?.dispose();
  }
}

function checkHouseLedges(house, count, level, c, newPlayer, withIpr) {
  const id = house.rec.id;
  expect(house.flatTop).toBe(false);
  expect(house.ledges).toHaveLength(count);
  for (const [k, { p, y }] of house.ledges.entries()) {
    const streetCrown = id === 173673110 && withIpr && [12, 13, 14].some(edge =>
      p[0] === house.rec.p[2 * edge] && p[1] === house.rec.p[2 * edge + 1]);
    expect(y, `OSM ${id}, římsa ${k}`).toBe(Math.fround(streetCrown ? 22.030776278990626 : level));
    expect(c.groundAt((p[0]+p[2]+p[4]+p[6])/4, (p[1]+p[3]+p[5]+p[7])/4, y).y).toBe(y);
    // Začínáme vždy vně fasády, i na opačně vinutém obvodu.
    const reverse = (p[6]-p[0])*(p[3]-p[1]) - (p[7]-p[1])*(p[2]-p[0]) < 0;
    const a = Math.atan2(p[7] - p[5], p[4] - p[6]) + (reverse ? Math.PI : 0);
    let side = 0, forward = 0;
    const player = newPlayer({
      pressed: () => false, isDown: key => key === 'Space', axis: key => key === 'KeyA' ? -side : key === 'KeyS' ? forward : 0,
    });
    // Na krátkých stranách výklenku na Tržišti brání pohybu sousední zeď.
    // Stejný dosažitelný úsek jako bez registrace, na každém pásu tam i zpět.
    const recess = id === 30286744 && (k === 1 || k === 2);
    const u = recess ? (k === 1 ? .10 : .45) : .5;
    const frames = recess ? 10 : 30;
    player.spawn(p[6]+u*(p[4]-p[6]) - .4*Math.sin(a), p[7]+u*(p[5]-p[7]) - .4*Math.cos(a), a);
    player.pos.y = y - 1.7;
    player.onGround = false;
    player.update(1 / 60, a);
    expect(player.moveState).toBe('hang');
    const start = player.pos.clone();
    for (side of [1, -1]) {
      for (let frame = 0; frame < frames; frame++) player.update(1 / 60, a);
      // Na krátkých pásech dojde ruka dříve na konec, stejně jako bez IPR.
      // Krátký návrat římsy V Templu končí nad průchodem po 26 krocích.
      const stop = streetCrown && k === 10 ? 26 : id === 74162 ? ({ 6: 20, 10: 23, 14: 20, 18: 26 }[k] ?? frames) :
        id === 26426952 && k === 1 ? 20 : id === 36746187 && k === 11 ? 24 :
        id === 30286191 && k === 7 ? 19 : id === 32122022 && k === 10 ? 29 : id === 27859062 && k === 4 ? 12 : id === 27859077 && k === 3 ? 20 : id === 27820694 && k === 1 ? 22 :
        id === 141898351 && k === 1 ? 19 : id === 141898351 && k === 5 ? 27 : frames;
      expect(player.moveState, `OSM ${id}, římsa ${k}, směr ${side}`).toBe(stop < frames && side === 1 ? 'hang' : 'shimmy');
      const travel = stop / 60;
      expect(player.pos.distanceTo(start)).toBeCloseTo(side === 1 ? travel : frames / 60 - travel, 5);
    }
    // U rohu má hráč původní prostor k výstupu, na středu téže
    // římsy ho omezuje zeď. Zkusíme i návrat rukou těsně ke kraji.
    if (id === 31516049 && k === 5) {
      side = 0;
      forward = 1;
      player.update(1 / 60, a);
      expect(player.moveState).toBe('hang');
      forward = 0;
      player.spawn(p[6]+.01*(p[4]-p[6]) - .4*Math.sin(a), p[7]+.01*(p[5]-p[7]) - .4*Math.cos(a), a);
      player.pos.y = y - 1.7;
      player.onGround = false;
      player.update(1 / 60, a);
      expect(player.moveState).toBe('hang');
      for (side of [1, -1]) {
        for (let frame = 0; frame < 12; frame++) player.update(1 / 60, a);
        expect(player.moveState).toBe('shimmy');
      }
      side = 0;
      forward = 1;
      player.update(1 / 60, a);
      expect(player.moveState).toBe('climb');
      forward = 0;
      for (let frame = 0; frame < 22; frame++) player.update(1 / 60, a);
      expect(player.onGround).toBe(true);
      expect(player.pos.y).toBeCloseTo(y, 5);
    }
  }
}

// Oba směry přes střed svislé výplně. Zkoušíme skutečný výstup
// workeru, včetně posledního zaokrouhlení do Float32. Paprsek
// začíná 1 cm od roviny a nesmí zasáhnout duplicitní stěnu.
function checkCompoundSteps(geometries, steps, count, reach = .001) {
  expect(steps).toHaveLength(count);
  if (!count) return;
  // Středy sond leží na úsečkách stupňů v XZ. Zásah blíž než reach
  // proto musí ležet v jejich společné obálce rozšířené o reach.
  // Ponecháme i dotyk a dlouhé líce se všemi vrcholy mimo obálku.
  const bounds = new Box3();
  for (const { a, b } of steps) {
    bounds.expandByPoint(new Vector3(...a));
    bounds.expandByPoint(new Vector3(...b));
  }
  const { min, max } = bounds.expandByScalar(reach);
  const candidates = [];
  for (const g of geometries) if (g) {
    const { position: p, index } = g;
    const offsets = [];
    for (let j = 0; j < index.length; j += 3) {
      const a = 3 * index[j], b = 3 * index[j+1], c = 3 * index[j+2];
      if (Math.max(p[a], p[b], p[c]) < min.x || Math.min(p[a], p[b], p[c]) > max.x ||
          Math.max(p[a+2], p[b+2], p[c+2]) < min.z || Math.min(p[a+2], p[b+2], p[c+2]) > max.z) continue;
      offsets.push(j);
    }
    candidates.push({ position: p, index, offsets });
  }
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), point = new Vector3();
  for (const { a: start, b: end, lowA, lowB, nx, nz } of steps) {
    for (const t of [.21, .53, .78]) {
      const centre = new Vector3(...start).lerp(new Vector3(...end), t);
      centre.y = centre.y * .37 + .63 * (lowA + (lowB - lowA) * t);
      for (const sign of [-1, 1]) {
        const direction = new Vector3(nx, 0, nz).multiplyScalar(sign);
        const ray = new Ray(centre.clone().addScaledVector(direction, -.01), direction);
        let hits = 0;
        for (const { position, index, offsets } of candidates) {
          for (const j of offsets) {
            a.fromArray(position, 3 * index[j]);
            b.fromArray(position, 3 * index[j + 1]);
            c.fromArray(position, 3 * index[j + 2]);
            if (ray.intersectTriangle(a, b, c, false, point) && point.distanceTo(centre) < reach) {
              hits++;
              expect(b.sub(a).cross(c.sub(a)).dot(direction) * sign).toBeGreaterThan(0);
            }
          }
        }
        expect(hits, `Stupeň ${start} → ${end}, t=${t}, směr ${sign}`).toBe(1);
      }
    }
  }
}

// Každá vnitřní hrana musí mít i na GPU právě jeden protějšek.
// V obou dlaždicích jsou absolutní souřadnice pod 1024 m. Jeden
// krok Float32 je nejvýše 2^-14 m, tedy víc než chyba zaokrouhlení
// v XZ dohromady. Mez platí pouze pro vzdálenost od obvodu.
function checkCompoundEdges(triangles, rec) {
  const key = ([x, , z]) => Math.fround(x) + ',' + Math.fround(z);
  const edges = new Map();
  for (const tri of triangles) {
    const [a, b, c] = tri.map(p => new Vector3(...p.map(Math.fround)));
    expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) {
      const u = tri[i], v = tri[(i + 1) % 3], k = key(u) + '/' + key(v);
      expect(edges.has(k)).toBe(false);
      edges.set(k, [u, v]);
    }
  }
  for (const [a, b] of edges.values()) {
    if (edges.has(key(b) + '/' + key(a))) continue;
    const onRim = [rec.p, ...(rec.holes ?? [])].some(r => {
      for (let i = 0; i < r.length; i += 2) {
        const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1];
        const distance = ([x, , z]) => {
          const u = Math.fround(x) - r[i], v = Math.fround(z) - r[i + 1];
          const t = Math.min(1, Math.max(0, (u * dx + v * dz) / (dx * dx + dz * dz)));
          return Math.hypot(u - t * dx, v - t * dz);
        };
        if (Math.max(distance(a), distance(b)) <= 2 ** -14) return true;
      }
      return false;
    });
    expect(onRim).toBe(true);
  }
}

}
