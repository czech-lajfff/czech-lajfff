import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import pc from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { iprDigest, loadBuildingIpr } from '../../src/data/ipr3d';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, encodeBase, encodeLod, encodeOverview, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { Buildings } from '../../src/world/Buildings';
import { sampleHeight } from '../../src/world/heightfield';
import * as iprRoof from '../../src/world/iprRoof';
import * as planting from '../../src/world/planting';
import { fitSharedRoof, sharedParts } from '../../src/world/iprSharedRoof';
import { buildingFootprint } from '../../tools/ipr-3d/pilot.mjs';
import { matchSharedBuilding } from '../../tools/ipr-3d/shared-building.mjs';
import { batchRidges } from '../lib/ipr-ridges.mjs';
import { preparedTest } from '../lib/preparedTest';
import { importWorldWorker, isolatedWorkerSelf } from '../offline/import-world-worker.mjs';

const fileCache = new Map();
const read = file => {
  let bytes = fileCache.get(file);
  if (!bytes) fileCache.set(file, bytes = readFileSync('public/data/' + file));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};
const manifest = JSON.parse(readFileSync('public/data/world/index.json'));
const tiles = decodeLod(read('world/lod.bin')).tiles.filter(t => t.tx === -3 && [0, 1].includes(t.tz));
// Pro ověření společné střechy na (-3,0) a (-3,1) stačí průchody bez rastrování celé Vltavy a lesů Prahy.
const slimBase = encodeBase({ ...decodeBase(read('world/base.bin')), water: [], bridges: [], bridgeRails: [], subwayEntrances: [] }, { compress: false });
const slimOverview = encodeOverview({ bbox: manifest.bbox, areas: [], roads: [], rails: [] }, { compress: false });
const slimLod = encodeLod({ tiles }, { compress: false });
const members = sharedParts.map(({ id, tx, tz }) => {
  const file = 't_' + tx + '_' + tz + '.bin';
  const rec = decodeTile(read('world/' + file)).buildings.find(b => b.id === id);
  const overview = tiles.find(t => t.tz === tz).buildings;
  return { file, rec, overview, base: 6.3, top: 6.3 + rec.h };
});
const faces = decodeIprTile(read('ipr-3d/t_-3_1.bin'), -3, 1).get(425);
const key = tz => '-3,' + tz;
const terrain = decodeTerrain(read('terrain.bin'));
// Node 18 nemá globální `crypto` a bez něj se otisk nespočítá.
vi.stubGlobal('crypto', webcrypto);
const terrainSha = await iprDigest(unpackTerrainSync(read('terrain.bin')));

// První načtení modulů workeru je na vytíženém stroji nejdražší, proto patří
// k načtení souboru, ne do limitu prvního testu.
vi.stubGlobal('self', {});
await importWorldWorker();

// Každý scénář spouští nový worker nad týmiž dvěma dlaždicemi. Osazení střechy je čistý
// výpočet, proto se pro stejný dům, plochy i patu spočítá jen jednou, jiný vstup vždy znovu.
const { fitIprRoof } = iprRoof;
const fitted = new Map();
function fitOnce(rec, faces, base) {
  let known = fitted.get(rec.id);
  if (!known || !isDeepStrictEqual(known.input, [rec, faces, base])) {
    known = { input: structuredClone([rec, faces, base]), roof: fitIprRoof(rec, faces, base) };
    fitted.set(rec.id, known);
  }
  return structuredClone(known.roof);
}
vi.stubGlobal('fetch', async file => new Response(read(file)));
for (const tz of [0, 1]) {
  const file = 'world/t_-3_' + tz + '.bin';
  const bound = await loadBuildingIpr('', -3, tz, terrain.waterLevelAsl, terrainSha, async () => read(file));
  for (const b of decodeTile(read(file)).buildings) if (bound.has(b.id)) {
    const rec = { ...b, holes: b.holes }; // stejná podoba záznamu jako ve workeru
    const ground = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
    fitOnce(rec, bound.get(rec.id), Math.min(...ground));
  }
}
vi.unstubAllGlobals();

it('dva konkrétní otisky tvoří jediný nárok, cizí obrys ani soupeř nezmizí', () => {
  const input = members.map(({ rec, file }) => ({ ...rec, osmId: rec.id, file }));
  const footprint = pc.union(...faces.map(f => [f.points.map(([x, , z]) => [x, z])]));
  const union = pc.union(...input.map(buildingFootprint));
  const obj = { id: 85507, footprint, invalid: [] };
  const match = (parts, rivals = []) => matchSharedBuilding({ slot: 425, iprId: 85507 }, parts, [obj, ...rivals]);
  expect(match(input)).toEqual(match([...input].reverse()));
  expect(() => match(input.slice(1))).toThrow();
  expect(() => match([...input, input[0]])).toThrow();
  expect(() => match([...input, { ...input[1], osmId: input[1].osmId + 2 ** 32 }])).toThrow();
  expect(() => match([input[0], { ...input[1], p: input[0].p }])).toThrow();
  expect(() => match(input, [{ ...obj, id: 85653, invalid: ['výluka'] }])).toThrow();
  expect(() => match([...input, { osmId: 1, p: union[0][0].slice(0, -1).flat() }])).toThrow();
});

it('osazení vyžaduje oba díly, úplný přehled a přesně opačný styk', () => {
  const [a, b] = members;
  const pair = fitSharedRoof(members, faces);
  expect(pair.map(p => p.iprRoof.internalEdge)).toEqual([0, 1]);
  expect(fitSharedRoof([b, a], faces)).toEqual(pair);
  expect(fitSharedRoof([a, a], faces)).toBeUndefined();
  expect(fitSharedRoof([a, { ...b, overview: [] }], faces)).toBeUndefined();
  expect(fitSharedRoof([a, { ...b, overview: b.overview.concat(b.overview) }], faces)).toBeUndefined();
  const p = b.rec.p.slice();
  p[2] += .1; // vrchol, který v přehledu není
  expect(fitSharedRoof([a, { ...b, rec: { ...b.rec, p } }], faces)).toBeUndefined();
  expect(fitSharedRoof(members, [])).toBeUndefined();
});

function section(geos) {
  const triangles = [];
  for (const g of geos.filter(Boolean)) {
    const pos = g.position, idx = g.index;
    for (let i = 0; i < idx.length; i += 3) {
      const a = 3 * idx[i], b = 3 * idx[i + 1], c = 3 * idx[i + 2];
      const ax = pos[a], bx = pos[b], cx = pos[c];
      if ((ax < -1143 && bx < -1143 && cx < -1143) || (ax > -1135 && bx > -1135 && cx > -1135)) continue;
      const az = pos[a + 2], bz = pos[b + 2], cz = pos[c + 2];
      if ((az < 500 && bz < 500 && cz < 500) || (az > 503 && bz > 503 && cz > 503)) continue;
      triangles.push([
        new Vector3(ax, pos[a + 1], az),
        new Vector3(bx, pos[b + 1], bz),
        new Vector3(cx, pos[c + 1], cz),
      ]);
    }
  }
  return triangles;
}

// Zespodu začínáme nad původní pochozí římsou v 19,287 m.
// Na společném úseku a 1 mm na obě strany musí svislice zvenčí i zevnitř
// trefit stejnou střechu. Vodorovná sonda pod ní nesmí trefit vnitřní štít.
function checkSection(a, b) {
  const [x, z, u, v] = members[0].rec.p;
  const dx = u - x, dz = v - z, len = Math.hypot(dx, dz), nx = dz / len, nz = -dx / len;
  const hit = new Vector3(), best = new Vector3(), ray = new Ray(), origin = new Vector3(), dir = new Vector3();
  const tris = [...a, ...b].map(t => ({
    t,
    minX: Math.min(t[0].x, t[1].x, t[2].x), maxX: Math.max(t[0].x, t[1].x, t[2].x),
    minY: Math.min(t[0].y, t[1].y, t[2].y), maxY: Math.max(t[0].y, t[1].y, t[2].y),
    minZ: Math.min(t[0].z, t[1].z, t[2].z), maxZ: Math.max(t[0].z, t[1].z, t[2].z),
  }));
  const cast = (ox, oy, oz, dx, dy, dz, limit) => {
    origin.set(ox, oy, oz);
    dir.set(dx, dy, dz);
    ray.set(origin, dir);
    const vertical = dx === 0 && dz === 0;
    let found = false;
    for (const item of tris) {
      if (vertical) {
        if (ox < item.minX || ox > item.maxX || oz < item.minZ || oz > item.maxZ) continue;
      } else if (oy < item.minY || oy > item.maxY) continue;
      if (!ray.intersectTriangle(item.t[0], item.t[1], item.t[2], false, hit)) continue;
      const d = origin.distanceTo(hit);
      if (d < limit) { best.copy(hit); limit = d; found = true; }
    }
    return found ? best : undefined;
  };
  let worst = 0;
  for (let i = 1; i < 100; i++) {
    const px = x + dx * i / 100, pz = z + dz * i / 100;
    let yMin = Infinity, yMax = -Infinity;
    for (const s of [-1, 0, 1]) for (const d of [-1, 1]) {
      const p = cast(px + s * .001 * nx, d < 0 ? 80 : 21, pz + s * .001 * nz, 0, d, 0, 70);
      if (!p) throw Error('Průhled na styku ' + i);
      if (p.y < yMin) yMin = p.y;
      if (p.y > yMax) yMax = p.y;
    }
    worst = Math.max(worst, yMax - yMin);
    for (const s of [-1, 1]) {
      expect(cast(px + s * .005 * nx, 21, pz + s * .005 * nz, -s * nx, 0, -s * nz, .01)).toBeUndefined();
    }
  }
  expect(worst).toBeLessThan(.002);
}

const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const activeTimers = new Set();

afterEach(() => {
  for (const timer of activeTimers) realClearTimeout(timer);
  activeTimers.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function start(failed, delay, onDelay) {
  const messages = [], waiters = [];
  const { worker, send } = isolatedWorkerSelf(messages);
  const rawPost = worker.postMessage;
  worker.postMessage = m => {
    const before = messages.length;
    rawPost(m);
    if (messages.length === before) return;
    for (let i = waiters.length - 1; i >= 0; i--) {
      const idx = messages.findIndex(x => x.t === waiters[i].t || /error$/i.test(x.t));
      if (idx >= 0) {
        const w = waiters.splice(i, 1)[0];
        realClearTimeout(w.timer);
        activeTimers.delete(w.timer);
        w.resolve(messages.splice(idx, 1)[0]);
      }
    }
  };
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('self', worker);
  vi.stubGlobal('fetch', async file => {
    if (file === 'roads.bin' || file === failed) return new Response(null, { status: 404 });
    if (/^(?:gardens|fences|garden-trees)\/index\.json$/.test(file)) return new Response('{"tiles":[]}');
    if (file === 'ipr-3d/t_-3_0.bin' && delay) { onDelay?.(); await delay; }
    if (file === 'world/lod.bin') return new Response(slimLod.slice());
    if (file === 'world/overview.bin') return new Response(slimOverview.slice());
    return new Response(read(file));
  });
  vi.spyOn(planting, 'plantTile').mockReturnValue(null);
  vi.spyOn(iprRoof, 'fitIprRoof').mockImplementation(fitOnce);
  await importWorldWorker();
  const next = async (t, timeout = 3_000) => {
    const i = messages.findIndex(m => m.t === t || /error$/i.test(m.t));
    const m = i >= 0 ? messages.splice(i, 1)[0] : await new Promise((resolve, reject) => {
      const waiter = { t, resolve, timer: null };
      waiter.timer = realSetTimeout(() => {
        activeTimers.delete(waiter.timer);
        const wi = waiters.indexOf(waiter);
        if (wi >= 0) waiters.splice(wi, 1);
        reject(new Error(`Vypršel limit ${timeout} ms při čekání na zprávu ${t}`));
      }, timeout);
      activeTimers.add(waiter.timer);
      waiters.push(waiter);
    });
    expect(m.t, m.message).toBe(t);
    return m;
  };
  send({ t: 'init', dataUrl: '', manifest: { ...manifest, list: [] }, terrain, terrainSha, base: slimBase.slice() });
  send({ t: 'far', overviewPx: 16 });
  const { levels } = await next('lodInit');
  const scene = new Buildings(manifest);
  scene.initLod(2, levels);
  const { list } = await next('lodTiles');
  for (const b of list) scene.addLodTile(b.tx, b.tz, b.geo, b.far, b.reserveIpr);
  await next('farDone');
  const ack = (tz, ok = true) => send({ t: 'iprApplied', key: key(tz), ok });
  const request = async tz => {
    send({ t: 'tile', tx: -3, tz });
    const m = await next('iprUpgrade');
    expect(m.mate).toBeUndefined();
    expect(scene.upgradeIpr(key(tz), m.near, m.lod)).toBe(true);
  };
  const load = async tz => { await request(tz); ack(tz); };
  return { scene, send, next, ack, request, load, messages };
}

// První dlaždice v prvním workeru běží na studeném kódu a stojí trojnásobek dalších,
// proto i zahřátí patří k načtení souboru.
{
  const warm = await start();
  await warm.load(0);
  await warm.next('tile');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

const hasJoint = gs => {
  for (const g of gs) if (g) {
    const p = g.position;
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i] + 1135.8) < .001 && Math.abs(p[i + 1] - 23.497) < .001 && p[i + 2] === 501) return true;
    }
  }
  return false;
};

for (const first of [0, 1]) preparedTest(`worker aktivuje oba díly najednou, nejdřív z = ${first}`, 7, async function* () {
  const { scene, load, request, send, next, ack, messages } = await start();
  yield;
  // Worker druhý díl osadí až při potvrzení, proto jsou žádost, potvrzení a odpověď zvlášť.
  await load(first);
  yield;
  const old = await next('tile');
  expect(hasJoint(old.geo)).toBe(false);
  yield;
  await request(1 - first);
  yield;
  ack(1 - first);
  const together = await next('iprUpgrade');
  const { tx, tz, lod, near, mate } = together;
  expect([tx, tz, mate.tx, mate.tz]).toEqual([-3, 1, -3, 0]);
  expect(messages.some(m => m.t === 'tile')).toBe(false);
  const install = vi.spyOn(scene, 'showBlock');
  expect(() => scene.upgradeIpr(key(1), near, lod, { ...mate, tz: 2 })).toThrow();
  expect(install).not.toHaveBeenCalled();
  expect(scene.upgradeIpr(key(1), near, lod, mate)).toBe(true);
  expect(install).toHaveBeenCalledTimes(2);
  ack(tz);
  yield;
  const last = await next('tile');
  const chunks = [mate, together];
  const geos = chunks.map(c => [c.near ?? last.geo, [c.lod]]);
  for (const levels of geos) for (const gs of levels) expect(hasJoint(gs)).toBe(true);
  const [x, y, z] = batchRidges['-3,1'][37];
  for (const gs of geos[1]) {
    let found = false;
    for (const g of gs) if (g && !found) {
      const p = g.position;
      for (let j = 0; j < p.length; j += 3) {
        if (Math.hypot(p[j] - x, p[j + 2] - z) < .18 && Math.abs(p[j + 1] - y) < .08) { found = true; break; }
      }
    }
    expect(found).toBe(true);
  }
  yield;
  const [a, b] = geos.map(levels => levels.map(section));
  for (const left of a) for (const right of b) checkSection(left, right);
  yield;
  send({ t: 'drop', tx: -3, tz: first });
  send({ t: 'tile', tx: -3, tz: first });
  const back = await next('tile');
  expect(hasJoint(back.geo)).toBe(true);
  for (const field of ['flats', 'ledges', 'shops', 'passages', 'arcades', 'infos']) {
    expect(isDeepStrictEqual(back[field], old[field]), field).toBe(true);
  }
});

for (const tz of [0, 1]) preparedTest(`při výpadku z = ${tz} se žádná polovina neaktivuje`, 2, async function* () {
  const { send, load, next, messages } = await start('ipr-3d/t_-3_' + tz + '.bin');
  yield;
  await load(1 - tz);
  expect(hasJoint((await next('tile')).geo)).toBe(false);
  yield;
  send({ t: 'tile', tx: -3, tz });
  expect(hasJoint((await next('tile')).geo)).toBe(false);
  expect(messages.some(m => m.t === 'iprUpgrade')).toBe(false);
});

it('neúplná nebo zaměněná vazba nesmí povolit první díl samostatně', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const load = () => loadBuildingIpr('', -3, 1, terrain.waterLevelAsl, terrainSha, async () => read('world/t_-3_1.bin'));
  for (const mode of ['ok', 'missing', 'changed', 'duplicate', 'incomplete']) {
    vi.stubGlobal('fetch', async file => {
      if (!file.endsWith('.json')) return new Response(read(file));
      const data = JSON.parse(new TextDecoder().decode(read(file)));
      const row = data.buildings?.find(r => r.slot === 425);
      if (row && mode === 'missing') delete row.secondOsmId;
      if (row && mode === 'changed') row.secondOsmId = 30475395;
      if (row && mode === 'duplicate') data.buildings.push({ ...row });
      if (data.objects && mode === 'incomplete') data.objects.find(o => o.slot === 425).members.pop();
      return new Response(JSON.stringify(data));
    });
    const result = await load();
    if (mode === 'ok') expect(result.get(30475393)).toEqual(faces);
    else expect(result, mode).toBeNull();
  }
});

preparedTest('zamítnutá společná výměna nepropíše půl střechy do cache při návratu', 3, async function* () {
  const { load, send, next, ack } = await start();
  yield;
  await load(1);
  const before = await next('tile');
  yield;
  await load(0);
  const both = await next('iprUpgrade');
  expect(both.mate).toBeDefined();
  ack(both.tz, false);
  expect(hasJoint((await next('tile')).geo)).toBe(false);
  yield;
  send({ t: 'drop', tx: -3, tz: 1 });
  send({ t: 'tile', tx: -3, tz: 1 });
  const back = await next('tile');
  expect(isDeepStrictEqual(before.geo, back.geo)).toBe(true);
});

preparedTest('po vypršení lhůty zůstanou původní obrysy až do jediné pozdní výměny', 3, async function* () {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let release, onDelayed;
  const delay = new Promise(resolve => { release = resolve; });
  const delayed = new Promise(resolve => { onDelayed = resolve; });
  const { load, send, next, ack } = await start(undefined, delay, onDelayed);
  try {
    yield;
    await load(1);
    expect(hasJoint((await next('tile')).geo)).toBe(false);
    yield;
    send({ t: 'tile', tx: -3, tz: 0 });
    // Skutečná lhůta workeru pro volitelný doplněk je 3,2 s; pojistka 6 s běží hned od send a kryje i čekání na delayed.
    const firstTile = next('tile', 6_000);
    await Promise.race([delayed, firstTile]);
    await vi.advanceTimersByTimeAsync(3200);
    expect(hasJoint((await firstTile).geo)).toBe(false);
    yield;
    release();
    const first = await next('iprUpgrade');
    expect(first.mate).toBeUndefined();
    expect(hasJoint(first.near)).toBe(false);
    ack(first.tz);
    const pair = await next('iprUpgrade');
    expect(hasJoint(pair.near) && hasJoint(pair.mate.near)).toBe(true);
    ack(pair.tz);
  } finally {
    release();
  }
});
