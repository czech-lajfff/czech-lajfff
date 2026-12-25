// Pouze offline. Datový podklad © IPR Praha, terén © ČÚZK (CC BY 4.0),
// obrysy a vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync as read } from 'node:fs';
import { join } from 'node:path';
import { decodeIprTile, IprFetchError, isSelectedIprBuilding } from '../../src/data/ipr3d';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { buildingGrid, buildLodGeometry, buildTileGeometry, buildTileQuadrants,
  markArcades, markFreeEdges, markGableEdges, markShopEdges } from '../../src/world/buildingGeometry';
import { isCityWall } from '../../src/world/cityWalls';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { IprTileCache, waitForIpr } from '../../src/world/iprTileCache';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { LOD_BAND, lodSteps } from '../../src/world/viewLod';
import { geoTransfer, IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { lodPairs, roofFaces, RoofPair } from '../../tools/ipr-3d/bolzanova-fallback.mjs';
import { source } from '../../tools/ipr-3d/candidates/p1-vychod-2.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
assert.ok(arg('raw'), 'Zadejte --raw=… podle docs/IPR-BOLZANOVA-VYPADEK.md');
const archive = join(rawDirectory(arg('raw')), source.file);
assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
const inputs = { [source.file]: source.sha256 };
function checked(path, expected) {
  const bytes = read(path);
  assert.equal(sha(bytes), expected, path);
  return bytes;
}
function data(file, hash) {
  inputs[file] = hash;
  return checked('public/data/' + file, hash);
}
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(read('public/data/world/pipeline.json')));
const terrain = decodeTerrain(data('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const { passages } = decodeBase(data('world/base.bin', 'f29da871923175f3924bd48aec841a95b27e6ff27b6e9f2a7034ce3dd8097fc7'));
const tiles = [
  decodeTile(data('world/t_1_0.bin', '9703016abf6222e157c8733f83d40e243a204be35ad0307b64a350268a01007d')),
  decodeTile(data('world/t_2_0.bin', '34ce2d0a9ebbb9d17f21e9b4939bfbfa27c7116717fae1a4b7a7c1f7447b570c')),
];
const lod = decodeLod(data('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'));
const datum = terrain.waterLevelAsl;
const objects = prepareObjects(readShapeArchive(archive, source.stem, krovakBounds([900, 0, 1200, 300])), datum);
const ids = [274732141, 30761519];
const matches = matchBuildings(tiles.flatMap(t => t.buildings), objects, ids.map(id => ({ id })));
const models = matches.map(({ status, candidates: [best] }, i) => {
  assert.equal(status, 'accepted');
  assert.equal(best.id, [84013, 84400][i]);
  const model = objects.find(o => o.id === best.id);
  assert.deepEqual(model.invalid, []);
  return model;
});

// A a B jsou dva díly 1615, C soused 1679. Vedle izolovaných výpadků
// jako v #682 i jeden skutečně společný soubor BC. Čísla jen v paměti.
const left = encodeTiles([{ ...models[0], slot: 1 }]);
assert.equal(left.length, 2);
const [A, B] = left;
const right = encodeTiles([{ ...models[1], slot: 1 }]);
assert.equal(right.length, 1);
const [C] = right;
const [sameA, BC] = encodeTiles(models.map((m, i) => ({ ...m, slot: i + 1 })));
assert.deepEqual(sameA.bytes, A.bytes);
const files = { A, B, C, BC };
const manifest = Object.fromEntries(Object.entries(files).map(([key, { tx, tz, bytes, slots, triangles }]) =>
  [key, { tx, tz, slots, triangles, bytes: bytes.length, sha256: sha(bytes) }]));
assert.deepEqual(Object.values(manifest).map(m => [m.tx, m.tz]), [[1, 0], [2, 0], [2, 0], [2, 0]]);
function decode(key, bytes) {
  const m = manifest[key];
  if (bytes.length !== m.bytes || sha(bytes) !== m.sha256) return null;
  const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, m.tx, m.tz);
  assert.deepEqual([...decoded.keys()], m.slots);
  return decoded;
}
const parts = ['A', 'B', 'C'].map(k => decode(k, files[k].bytes).get(1));
assert.deepEqual([...decode('BC', BC.bytes).values()], parts.slice(1));
const faces = roofFaces(...parts);

// Náklady výměny: celé kvadranty a blok jako ve worldWorker, nikoli
// jen dva domy. Pro intervalový řez se navíc staví každý dům zvlášť.
const height = (x, z) => sampleHeight(terrain, x, z);
const plan = passagePlanner(passages.filter(isBuildingPassage), height);
const wall = { height, passages: passages.filter(r => !r.arc).map(r => r.p) };
function levels({ p }) {
  const h = Array.from({ length: p.length / 2 }, (_, i) => height(p[2 * i], p[2 * i + 1]));
  return { base: Math.min(...h), max: Math.max(...h) };
}
function build(tile, side) {
  const { tx, tz, buildings } = tile, id = ids[side];
  const far = lod.tiles.find(t => t.tx === tx && t.tz === tz).buildings;
  for (const list of [buildings, far]) assert.deepEqual(list.filter(b => ids.includes(b.id)).map(b => b.id), [id]);
  assert.ok(!isSelectedIprBuilding(tileFile(tx, tz), id));
  const placed = buildings.map(rec => {
    const { base, max } = levels(rec);
    return { rec, base, top: max + rec.h, streetHeight: height, wall: isCityWall(rec) ? wall : undefined };
  });
  markShopEdges(placed, tile.pois);
  const grid = buildingGrid(placed);
  markGableEdges(placed, tile.roads, grid);
  markFreeEdges(placed, grid);
  markArcades(placed, tile.roads);
  for (const b of placed) {
    if (!b.wall && !b.arcades && !b.rec.minH && b.rec.h >= 4.2 && !isChurchBuilding(b.rec) && !isHiddenBuilding(b.rec))
      b.passage = plan([b.rec.p, ...(b.rec.holes ?? [])]);
  }
  const blocks = far.filter(b => !isHiddenBuilding(b)).map(b => {
    if (isCityWall(b)) return { b, base: 0, tx, tz };
    const { base, max } = levels(b);
    return { b: { ...b, h: b.h + (max - base) }, base, tx, tz };
  });
  const owner = placed.find(p => p.rec.id === id);
  const { rec, base } = owner;
  if (!side) for (const piece of parts.slice(0, 2)) assert.equal(fitIprRoof(rec, piece, base), null);
  const iprRoof = fitIprRoof(rec, faces[side], base);
  assert.ok(iprRoof);
  const neighbours = collectIprLodNeighbours(buildings, [rec]);
  function variant(ipr) {
    const info = ipr ? { ...owner, iprRoof } : owner;
    const roofs = ipr ? new Map([[id, info]]) : undefined;
    const near = buildTileQuadrants(placed.map(p => p === owner ? info : p), isHiddenBuilding,
      (tx + .5) * TILE_SIZE, (tz + .5) * TILE_SIZE);
    const block = buildLodGeometry(blocks, height, true, roofs, neighbours);
    const single = [buildTileGeometry([info], isHiddenBuilding),
      buildLodGeometry(blocks.filter(p => p.b.id === id), height, true, roofs)];
    assert.ok(near.some(Boolean) && block && single.every(Boolean));
    return { near, far: block, single, rec };
  }
  return { base: variant(false), ipr: variant(true) };
}
const owners = tiles.map(build);
function stats(geo) {
  const list = [geo].flat().filter(Boolean);
  return {
    vertices: list.reduce((n, g) => n + g.position.length / 3, 0),
    triangles: list.reduce((n, g) => n + g.index.length / 3, 0),
    bytes: geoTransfer(geo).reduce((n, b) => n + b.byteLength, 0),
  };
}
const cost = owners.map(owner => Object.fromEntries(Object.entries(owner).map(([variant, g]) =>
  [variant, { near: stats(g.near), far: stats(g.far) }])));

const profiles = {};
for (const pair of ['NN', 'NI', 'IN', 'II']) {
  profiles[pair] = {};
  for (const lod of ['00', '01', '10', '11']) {
    const walls = partyWalls(owners.map((owner, i) => {
      const { rec, single } = pair[i] === 'I' ? owner.ipr : owner.base;
      return { rec, lod0: single[lod[i]] };
    }), datum);
    assert.equal(walls.length, 1);
    const [{ exact, lod0: sections }] = walls;
    assert.ok(exact && sections.length && sections.every(p => p.state !== 'neznámý'));
    const max = sections.flatMap(p => [p.from, p.to]).sort((a, b) => b.step - a.step)[0];
    const open = sections.reduce((n, s) => n + (s.state === 'otevřený' ? s.length : 0), 0);
    profiles[pair][lod] = { max, open };
  }
}
assert.equal(profiles.IN['00'].max.step.toFixed(3), '12.300');
assert.equal(profiles.NI['00'].max.step.toFixed(3), '11.619');
assert.equal(profiles.II['00'].max.step.toFixed(3), '3.130');
if (arg('reference')) {
  inputs.reference = 'e15b48292f2e02967dbe1131d31bfa50d8b5ea0339a4e62068691fc9ef03a1d3';
  const ref = JSON.parse(checked(arg('reference'), inputs.reference));
  for (const [pair, trial] of Object.entries({ NN: 'baseline', NI: 'eastOnly', IN: 'westOnly', II: 'both' })) {
    for (const { lod, max, open } of ref.trials[trial]) assert.deepEqual(profiles[pair][lod], { max, open });
  }
}

// Každá maska určuje podmnožinu již změřených řezů. Neprůměrovat
// výšky: i jeden rank s nesprávnou náhradou je protipříklad.
// Ještě horší postup: přepnout společně oba domy, ale jen v jednom
// LOD. Řádky se vybírají zvlášť pro každý přítomný pár úrovní.
function sample(view, steps, farView = view) {
  if (view.includes('-')) return { view, max: null };
  const mask = [...view].map((c, i) => c === 'F' ? 16 : steps[i]);
  const active = Object.entries(lodPairs(...mask)).filter(([, n]) => n);
  const max = Math.max(...active.map(([lod]) => {
    const pair = [...lod].map((level, i) => (level === '0' ? view : farView)[i]).join('');
    return profiles[pair.replaceAll('F', 'N')][lod].max.step;
  }));
  return { view, pixels: Object.fromEntries(active), max };
}
const sweep = {};
for (const key of [...Object.keys(profiles), 'NN/II', 'II/NN']) {
  const [view, far] = key.split('/');
  const values = [];
  for (let a = 0; a <= 16; a++) for (let b = 0; b <= 16; b++) {
    const { pixels, max } = sample(view, [a, b], far);
    assert.equal(Object.values(pixels).reduce((s, n) => s + n), 16);
    values.push(max);
  }
  sweep[key] = { masks: values.length, worst: Math.max(...values), overTen: values.filter(v => v > 10).length };
}
assert.equal(sweep.NN.overTen + sweep.II.overTen, 0);
assert.equal(sweep['NN/II'].worst, sweep.IN.worst);
assert.equal(sweep['II/NN'].worst, profiles.IN['01'].max.step);

// Místní transport: dokončení řídí sonda. Pokusy, sdílení a časovač
// opakování po 503 řídí IprTileCache. C má při odděleném pokusu vlastní
// prostor klíčů, aby dva různé soubory 2/0 nesplynuly v jeden požadavek.
function transport(packed) {
  const keys = packed ? ['A', 'BC'] : ['A', 'B', 'C'];
  const pending = new Map(), finished = new Map(), retrying = new Map();
  let requests = 0, bytes = 0;
  function channel(names) {
    const name = tx => names.find(key => files[key].tx === tx);
    const done = tx => finished.get(name(tx))();
    return new IprTileCache(async tx => {
      const key = name(tx);
      requests++;
      retrying.get(key)?.();
      const status = await new Promise(resolve => pending.set(key, resolve));
      if (typeof status === 'number' && status !== 200) throw new IprFetchError(files[key].file, status);
      const body = Uint8Array.from(files[key].bytes);
      bytes += body.length;
      if (status === 'hash') body[body.length - 1] ^= 1;
      return decode(key, body);
    }, done, done);
  }
  const main = channel(packed ? keys : ['A', 'B']), neighbour = packed ? main : channel(['C']);
  const cache = k => k === 'C' ? neighbour : main;
  const get = k => cache(k).get(files[k].tx, 0);
  const entry = k => cache(k).inspect()[files[k].tx + ',0'];
  const first = {};
  return {
    request(side) {
      for (const k of keys.filter(k => files[k].tx === side + 1)) {
        const request = () => cache(k).request(side + 1, 0);
        first[k] ??= request();
        assert.equal(request(), first[k]); // LOD1 i opakované načtení
      }
    },
    deadline: () => waitForIpr(Promise.all(Object.values(first))),
    async answer(k, status) {
      assert.ok(pending.has(k));
      const settled = new Promise(resolve => finished.set(k, resolve));
      pending.get(k)(status);
      pending.delete(k);
      await first[k];
      if (status !== 503) await settled;
      assert.equal(entry(k).state, status === 503 ? 'retry' : status === 200 ? 'ready' : 'fallback');
      assert.equal(cache(k).canRecover(files[k].tx, 0), status === 503);
    },
    async retry(k) {
      // Nevyvolávat nový požadavek ručně. Počkat na časovač produkční cache.
      if (!pending.has(k)) await new Promise(resolve => retrying.set(k, resolve));
      assert.equal(entry(k).attempts, 2);
    },
    read() {
      const east = get(packed ? 'BC' : 'B');
      return roofFaces(get('A')?.get(1), east?.get(1), packed ? east?.get(2) : get('C')?.get(1));
    },
    stats: () => ({ requests, bytes, cache: Object.fromEntries(keys.map(k =>
      [k, entry(k) ? entry(k).state + ':' + entry(k).attempts : '—'])) }),
  };
}

const band = LOD_BAND.buildings;
const transition = [[0, 0], [8, 0], [16, 0], [16, 8], [16, 16], [8, 16], [0, 16], [0, 8], [4, 12], [8, 8], [12, 4], [0, 0]];
async function run(order, packed, fault, status, late) {
  let net = transport(packed);
  const pair = new RoofPair(IPR_LOD_RESERVE);
  const trace = [];
  let steps = [0, 0];
  const label = geometry => geometry.map((g, i) => {
    if (!g) return '-';
    if (!g.near) {
      assert.equal(g.far, owners[i].base.far);
      return 'F';
    }
    if (g === owners[i].ipr) return 'I';
    assert.equal(g, owners[i].base);
    return 'N';
  }).join('');
  function record(event, separate = pair.view(true)) {
    const common = sample(label(pair.view()), steps);
    const independent = sample(label(separate), steps);
    assert.ok(!common.view.includes('I') || common.view === 'II');
    assert.ok(common.max === null || common.max <= Math.max(sweep.NN.worst, sweep.II.worst));
    trace.push({ event, generation: pair.generation, ...net.stats(), steps, common, independent });
    return common.view;
  }
  function load(side) {
    pair.world(side, owners[side].base);
    record('obrys ' + (side + 1));
    net.request(side);
    record('žádost ' + (side + 1));
  }
  function drop(side) {
    pair.world(side, { far: owners[side].base.far });
    record('vyložit ' + (side + 1));
  }
  function stage(generation) {
    const received = net.read();
    for (const side of order) {
      if (!received[side]) continue;
      // Opětovné použití hotových polí jen při přesné shodě desek
      // (včetně pořadí) s těmi, ze kterých byla obě LOD sestavena.
      assert.deepEqual(received[side], faces[side]);
      const result = pair.offer(generation, side, owners[side].ipr);
      if (generation !== pair.generation) assert.equal(result, 'zastaralé');
      record('nabídka ' + (side + 1) + ' pro ' + generation + ': ' + result);
    }
  }
  function move() {
    for (const target of transition) {
      steps = target.map(n => lodSteps(700 - band + band * n / 16, 700, band));
      assert.deepEqual(steps, target);
      record('prolnutí');
    }
  }
  const [first, last] = order;
  load(first);
  assert.equal(record('bez souseda')[last], '-');
  load(last);
  assert.equal(record('bez doplňků'), 'NN');
  const keys = packed ? ['A', 'BC'] : ['A', 'B', 'C'];
  if (first === 1) keys.reverse();
  if (fault) {
    // Aktivní cache už úspěšný soubor znovu nečte. Vynutit novou
    // relaci, základ ponechat; proti ní postupný návrat po domech.
    for (const k of keys) {
      await net.answer(k, 200);
      record(k + ': 200');
      stage(pair.generation);
    }
    steps = [4, 12];
    assert.equal(record('před zneplatněním'), 'II');
    const separate = pair.view();
    pair.reset();
    separate[first] = owners[first].base;
    assert.equal(record('návrat, nezávisle jen první', separate), 'NN');
    record('návrat dokončen');
    net = transport(packed);
    for (const side of order) net.request(side);
    record('nová cache');
    steps = [0, 0];
  }
  const ticket = pair.generation;
  for (const k of keys) {
    const code = k === fault ? status : 200;
    if (late && k === keys.at(-1)) {
      await net.deadline();
      assert.equal(record('po lhůtě waitForIpr'), 'NN');
      drop(last);
      if (late === 'po návratu') load(last);
    }
    await net.answer(k, code);
    record(k + ': ' + code);
    stage(ticket);
  }
  if (late) {
    assert.ok(!label(pair.view(true)).includes('I'));
    if (late === 'bez obrysu') load(last);
    stage(pair.generation);
  }
  if (fault) {
    assert.equal(record('jediný výpadek'), 'NN');
    const expected = fault === 'BC' ? 'NN' : fault === 'C' ? 'IN' : 'NI';
    assert.equal(label(pair.view(true)), expected);
    move();
    if (status === 503) {
      steps = [12, 4];
      await net.retry(fault);
      record('opakování ' + fault);
      await net.answer(fault, 200);
      record(fault + ': 200');
      stage(ticket);
    } else {
      drop(last);
      load(last);
      stage(pair.generation);
      assert.equal(record('trvalá chyba i po návratu'), 'NN');
      return trace;
    }
  }
  assert.equal(record('oba úplné'), 'II');
  move();
  // Ztráta vlastníka po zveřejnění, zpožděná zpráva pro oba domy.
  const old = pair.generation;
  drop(first);
  assert.equal(label(pair.view())[last], 'N');
  stage(pair.generation);
  assert.equal(label(pair.view())[first], 'F');
  load(first);
  stage(old);
  assert.equal(record('odmítnutá stará generace'), 'NN');
  stage(pair.generation);
  assert.equal(record('teplá cache'), 'II');
  drop(last);
  drop(first);
  assert.equal(record('jen vzdálené bloky'), 'FF');
  load(last);
  load(first);
  stage(pair.generation);
  assert.equal(record('obnovení v opačném pořadí'), 'II');
  return trace;
}

const jobs = {};
for (const order of [[0, 1], [1, 0]]) for (const packed of [false, true]) {
  const name = order.map(i => i + 1).join('→') + (packed ? ' A+BC' : ' A+B+C');
  for (const late of [null, 'bez obrysu', 'po návratu'])
    jobs[name + ' ' + (late ?? '200')] = run(order, packed, null, 200, late);
  for (const key of packed ? ['A', 'BC'] : ['A', 'B', 'C']) for (const status of [404, 'hash', 503])
    jobs[name + ' ' + key + ' ' + status] = run(order, packed, key, status);
}
const traces = Object.fromEntries(await Promise.all(Object.entries(jobs).map(async ([name, job]) => [name, await job])));
const all = Object.values(traces).flat();
const summary = { runs: Object.keys(traces).length, events: all.length,
  mixed: all.filter(r => ['IN', 'NI'].includes(r.independent.view)).length,
  overTen: all.filter(r => r.independent.max > 10).length };
console.log(JSON.stringify({ inputs, pipeline, manifest, reserve: IPR_LOD_RESERVE, cost, profiles, sweep, summary, traces }, null, 2));
