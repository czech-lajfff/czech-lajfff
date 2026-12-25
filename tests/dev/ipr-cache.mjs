// IPR v běžícím světě. --install-probe=cesta přidá měřicí sondu do dočasného checkoutu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { parts, roofFile } from '../lib/ipr-catalog.mjs';
import { batchSizes, iprRidges } from '../lib/ipr-ridges.mjs';
import { installRidgeProbe } from './lib/ipr-ridge.mjs';

const opt = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const install = opt('install-probe');
if (install) {
  const marker = '// IPR410: měřicí sonda';
  if (!readFileSync(install, 'utf8').includes(marker)) appendFileSync(install, `
${marker}
performance.setResourceTimingBufferSize(2048);
const iprProbeTimers = [];
const iprProbeSetTimeout = self.setTimeout.bind(self);
let iprProbeHold = false;
self.setTimeout = (fn, delay, ...args) => {
  if (!iprProbeHold || ![1500, 3500].includes(delay)) return iprProbeSetTimeout(fn, delay, ...args);
  iprProbeTimers.push([fn, delay, args]);
  return 0;
};
self.addEventListener('message', async ({ data: m }) => {
  if (m.t !== 'iprProbe') return;
  if (m.action === 'hold') { iprProbeHold = true; return; }
  if (m.action === 'release') {
    iprProbeHold = false;
    for (const [fn, delay, args] of iprProbeTimers.splice(0)) iprProbeSetTimeout(fn, delay, ...args);
    return;
  }
  const base = typeof iprBytes !== 'undefined';
  const raw = base
    ? await Promise.all([...iprBytes].map(async ([file, promise]) => [file, (await promise).byteLength]))
    : [...iprReads].map(([file, entry]) => [file, entry.bytes]);
  const roofs = base ? await Promise.all([...iprRoofs].map(async ([file, promise]) => [file, await promise])) : null;
  const states = base
    ? Object.fromEntries(roofs.map(([file, entries]) => [file, { state: entries.size ? 'ready' : 'fallback' }]))
    : ipr.inspect();
  const buildings = base
    ? roofs.flatMap(([, entries]) => [...entries.values()].map(({ rec }) => rec))
    : [...iprSources.values()].flatMap(({ buildings }) => buildings);
  const coords = new Set(buildings.flatMap(b => [b.p, ...(b.holes ?? [])]).map(ring => ring.buffer));
  const coordBytes = [...coords].reduce((sum, buffer) => sum + buffer.byteLength, 0);
  const usedCoordBytes = buildings.flatMap(b => [b.p, ...(b.holes ?? [])]).reduce((sum, ring) => sum + ring.byteLength, 0);
  const neighbours = base ? [] : [...iprSources.values()].flatMap(({ neighbours }) => [...(neighbours?.values() ?? [])]);
  const seamBytes = [...new Set(neighbours.map(p => p.buffer))].reduce((sum, buffer) => sum + buffer.byteLength, 0);
  const usedSeamBytes = neighbours.reduce((sum, p) => sum + p.byteLength, 0);
  const seamsByFile = base ? {} : Object.fromEntries([...iprSources].map(([file, { neighbours }]) =>
    [file, [...neighbours.values()].reduce((sum, p) => sum + p.byteLength, 0)]));
  const resources = performance.getEntriesByType('resource').map(e => ({
    path: new URL(e.name).pathname, bytes: e.decodedBodySize, transfer: e.transferSize,
  }));
  const pendingLod = base ? null : [...farIpr.keys()];
  self.postMessage({ t: 'iprProbe', id: m.id, raw, states, seamsByFile, records: buildings.length, coordBytes, usedCoordBytes, seamBytes, usedSeamBytes, resources, pendingLod, loaded: [...tiles.keys()] });
});
`);
  process.exit(0);
}

const branch = opt('mode') !== 'base';
const scenario = opt('scenario') ?? 'measure';
const flight = process.argv.includes('--flight');
assert.ok(!flight || scenario === 'measure', '--flight je pouze pro měření.');
const queued = scenario === 'queued';
const farFirst = queued || (scenario === 'measure' && process.argv.includes('--far-first'));
const legacyD3 = !branch || process.argv.includes('--d3');
const visits = new Map([
  ['-4,-1', [-1643, -107]],
  ['-3,-1', [-1643, -107]],
  ['-3,0', [-1275, 65]],
  ['-2,0', [-912, 130]],
  ['-1,0', [-26, 393]],
  ['-2,-1', [-765, -409]],
]);
if (iprRidges['-5,0'] && !legacyD3 && !process.argv.includes('--d4')) visits.set('-5,0', [-2170.6, 160.7]);
if (legacyD3) visits.delete('-1,0');
if (!Object.hasOwn(iprRidges, '-2,-1') || legacyD3 || process.argv.includes('--d4')) visits.delete('-2,-1');
const additions = !legacyD3 && !process.argv.includes('--d4') && !process.argv.includes('--d6') ? Object.keys(batchSizes).filter(k => !visits.has(k)) : [];
for (const key of additions) visits.set(key, key.split(',').map(n => (+n + .5) * 500));
const keys = [...visits.keys()];
const worldFiles = keys.map(k => 't_' + k.replace(',', '_') + '.bin');
const files = worldFiles.map(roofFile);
const deferred = worldFiles.map(file => Object.hasOwn(parts, file));
const ridges = keys.map(key => iprRidges[key]);
const d5Failure = process.argv.includes('--d5-503');
const d6Failure = process.argv.includes('--d6-503');
const d6 = keys.indexOf('-5,0');
if (d6Failure) assert.ok(branch && !d5Failure && scenario === 'transient' && d6 >= 0);
const d5 = keys.indexOf('-2,-1');
if (d5Failure) assert.ok(branch && scenario === 'transient' && d5 >= 0);
const first = d6Failure ? d6 : d5Failure ? d5 : 0;
const startKey = keys[first];
const transient = d6Failure || d5Failure ? [first] : [0, 1];
const nearAtStart = d6Failure || d5Failure ? [first] : [0, 1, 2, 3];
const away = [2600, 700];
const errors = [], requests = new Map(), expectedFailures = new Set();
const browser = await launchBrowser();
console.log(describe(browser), scenario, branch ? 'větev' : 'základ D3');
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !expectedFailures.has(m.location().url)) errors.push(m.text());
  });
  await installRidgeProbe(page);
  await page.addInitScript(({ start, hold }) => {
    window.iprFarSamples = [];
    window.iprWorkerStarts = 0;
    const observed = new WeakSet();
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...args) {
      // Při letu startuje i samostatný worker zástavby okolí.
      if (message.t === 'init' && message.manifest && !observed.has(this)) {
        observed.add(this);
        window.iprWorker ??= this;
        window.iprWorkerStarts++;
        if (hold) send.call(this, { t: 'iprProbe', action: 'hold' });
        this.addEventListener('message', ({ data }) => {
          if (data.t === 'farDone') window.iprFarSamples.push({ workerMs: data.ms, wallMs: performance.now() - window.iprFarStart });
        });
      } else if (message.t === 'far' && observed.has(this)) window.iprFarStart = performance.now();
      return send.call(this, message, ...args);
    };
    Object.defineProperty(window, 'game', { configurable: true, set(game) {
      Object.defineProperty(window, 'game', { value: game, writable: true, configurable: true });
      const preload = game.preload.bind(game);
      game.preload = (_x, _z, progress) => preload(...start, progress);
      const startGame = game.start.bind(game);
      game.start = save => {
        startGame(save);
        game.player.spawn(...start, 0);
        game.rig.target.copy(game.player.pos);
        game.rig.snap();
      };
    } });
  }, { start: farFirst ? away : visits.get(startKey), hold: scenario === 'transient' });
  if (scenario !== 'measure') await page.route('**/ipr-3d/*.bin', async route => {
    const url = route.request().url(), file = new URL(url).pathname.split('/').pop();
    if (!files.includes(file)) return route.continue();
    const count = (requests.get(file) ?? 0) + 1;
    requests.set(file, count);
    if (scenario === 'transient' && count === 1 && transient.some(i => file === files[i])) {
      expectedFailures.add(url);
      if (file === files[first]) return route.fulfill({ status: 503 });
      await new Promise(resolve => setTimeout(resolve, 3500));
      return route.continue().catch(() => undefined); // worker mezitím ukončil vlastní třísekundový požadavek
    }
    if (scenario === 'permanent' && file === files[0]) {
      expectedFailures.add(url);
      return route.fulfill({ status: 404 });
    }
    if (scenario === 'permanent' && file === files[1]) {
      const response = await route.fetch();
      const bytes = await response.body();
      bytes[bytes.length - 1] ^= 1;
      return route.fulfill({ response, body: bytes });
    }
    if (scenario === 'exhausted' && file === files[0]) {
      expectedFailures.add(url);
      return route.fulfill({ status: 503 });
    }
    return route.continue();
  });

  // Obě přípravy vzdálených střech čekají na své OSM. Kampa má vlastní podklad dostupný.
  const heldRequests = new Map();
  if (queued) {
    const initial = new Set(worldFiles.filter((_, i) => !deferred[i]));
    await page.route('**/world/*.bin', route => {
      const file = new URL(route.request().url()).pathname.split('/').pop();
      if (!initial.has(file) || heldRequests.size >= 2 || heldRequests.has(file)) return route.continue();
      heldRequests.set(file, route);
    });
  }
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 55_000 * T, polling: 100 });
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 55_000 * T });
  await until(() => window.game.world.lodDone);
  const shape = () => page.evaluate(({ keys, ridges }) => {
    const b = window.game.buildings;
    const hasRidge = window.iprHasRidge;
    return keys.map((k, i) => {
      const m = b.lod[0], entry = b.lodTiles.find(l => l.key === k);
      const far = entry && m.getGeometryRangeAt(m.getGeometryIdAt(entry.ids[0]));
      const near = b.tiles.get(k)?.meshes ?? [];
      return {
        near: ridges[i].every(point => near.some(g => hasRidge(g.geometry, null, point))),
        lod: !!far && ridges[i].every(point => hasRidge(m.geometry, far, point)),
        nearIndices: near.reduce((sum, g) => sum + g.geometry.index.count, 0),
        lodIndices: far?.indexCount ?? 0,
      };
    });
  }, { keys, ridges });
  const probe = () => page.evaluate(() => new Promise((resolve, reject) => {
    const worker = window.game.world.worker;
    const id = Math.random();
    const timeout = setTimeout(() => { worker.removeEventListener('message', receive); reject(new Error('Chybí měřicí sonda IPR.')); }, 10_000);
    function receive({ data }) {
      if (data.t !== 'iprProbe' || data.id !== id) return;
      clearTimeout(timeout);
      worker.removeEventListener('message', receive);
      resolve(data);
    }
    worker.addEventListener('message', receive);
    worker.postMessage({ t: 'iprProbe', id });
  }));
  const stuck = scenario === 'transient' ? transient : scenario === 'permanent' ? [0, 1] : scenario === 'exhausted' ? [0] : [];
  const verify = (s, absent, requiredNear) => s.forEach((g, i) => {
    assert.ok((!requiredNear.includes(i) || g.nearIndices) && g.lodIndices, `${keys[i]}: chybí geometrie dlaždice`);
    const fitted = !absent.includes(i) && (!deferred[i] || !!g.nearIndices);
    assert.deepEqual([g.near, g.lod], [fitted && !!g.nearIndices, fitted], keys[i]);
  });
  const coldShape = await shape();
  if (queued) {
    assert.equal(heldRequests.size, 2);
    assert.ok(coldShape.every(g => g.lodIndices > 0 && !g.lod && !g.nearIndices));
  } else if (farFirst) {
    assert.ok(coldShape.every((g, i) => g.lod === !deferred[i] && g.lodIndices > 0 && g.nearIndices === 0), 'Nejprve jsou připravené pouze vzdálené bloky.');
  } else verify(coldShape, stuck, nearAtStart);
  const cold = await probe();
  console.log('První LOD0/LOD1', JSON.stringify(coldShape));
  if (scenario === 'transient') {
    for (const i of transient) {
      assert.equal(requests.get(files[i]), 1);
      const state = cold.states[branch ? keys[i] : files[i]];
      assert.equal(state.state, branch ? 'retry' : 'fallback');
      if (branch) assert.match(state.failure, i === first ? /HTTP 503/ : /TimeoutError/);
    }
  }
  async function visit(point, outskirts = false) {
    await page.evaluate(({ point: [x, z], flight, outskirts }) => {
      const g = window.game;
      if (flight) {
        const plane = g.vehicles.current ?? g.vehicles.vehicles.find(v => v.kind === 'plane');
        if (!g.vehicles.current) {
          g.player.spawn(plane.pos.x + 3, plane.pos.z);
          g.vehicles.enter(plane);
          const hold = () => {
            plane.pos.copy(window.iprFlightPosition);
            plane.vel.set(0, 0, 0);
          };
          setInterval(hold, 0);
        }
        const height = outskirts ? g.terrain.heightAt(x, z) + 500 : 250;
        const heading = outskirts ? Math.PI * .75 : 0;
        plane.pos.set(x, height, z);
        window.iprFlightPosition = plane.pos.clone();
        plane.heading = heading;
        plane.quat.setFromAxisAngle({ x: 0, y: 1, z: 0 }, heading);
        plane.vel.set(0, 0, 0);
        plane.airborne = true;
        plane.throttle = 0;
        g.player.pos.copy(plane.pos);
        g.rig.target.copy(plane.pos);
      } else {
        g.player.spawn(x, z, 0);
        g.rig.target.copy(g.player.pos);
      }
      g.rig.snap();
    }, { point, flight, outskirts });
    if (outskirts) await until(() => window.game.airport.buildings?.state === 'ready');
    await until(([x, z]) => window.game.world.isAreaLoaded(x, z, 500) && window.game.world.pendingApply === 0, point);
    assert.equal(await page.evaluate(() => window.game.world.placeholders.size), 0);
    if (flight) assert.ok(await page.evaluate(() => {
      const { current } = window.game.vehicles;
      return current?.kind === 'plane' && current.airborne && current.pos.y > 200;
    }), 'Měřicí bod musí být v letu.');
  }
  if (scenario === 'transient' && branch) {
    await page.evaluate(() => window.iprWorker.postMessage({ t: 'iprProbe', action: 'release' }));
    try { await expect.poll(async () => {
      const { states } = await probe();
      return keys.map((k, i) => deferred[i] && !coldShape[i].nearIndices ? states[k]?.state ?? 'deferred' : states[k]?.state);
    }, { timeout: 22_000 * T }).toEqual(keys.map((_, i) => deferred[i] && !coldShape[i].nearIndices ? 'deferred' : 'ready')); }
    catch (error) {
      console.error('Stav obnovy IPR', JSON.stringify((await probe()).states));
      throw error;
    }
    await until(() => window.game.world.iprQueue.size === 0);
    const recovered = await shape();
    verify(recovered, [], nearAtStart);
    if (d5Failure) assert.equal(recovered[d5].lodIndices, 11586, 'Společný styk D5 se musí obnovit i v LOD1.');
    for (const i of transient) assert.equal(requests.get(files[i]), 2);
    assert.deepEqual((await probe()).pendingLod.sort(), keys.filter((_, i) => deferred[i] && !recovered[i].nearIndices).sort());
  }
  await startGame(page);
  await until(() => window.game?.started);
  if (flight) {
    await page.evaluate(() => window.game.airport.region.ensure());
    await until(() => window.game.airport.airport && window.game.vehicles.vehicles.some(v => v.kind === 'plane'));
  }
  const flightAway = flight ? await page.evaluate(() => {
    const { x, z } = window.game.airport.airport.arrival;
    return [x + 2000, z + 5500];
  }) : away;
  if (queued) {
    await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), visits.get('-2,0'));
    await page.waitForFunction(key => window.game.buildings.tiles.has(key), keys[3], { timeout: 12_000 });
    const kampa = (await shape())[3];
    assert.ok(kampa.nearIndices > 0 && !kampa.near && !kampa.lod, 'Kampa musí mít obě výchozí geometrie i při plné frontě IPR.');
    assert.ok(!requests.has(files[3]), 'Žádost o střechy Kampy musí stále čekat ve frontě.');
    await Promise.all([...heldRequests.values()].map(route => route.continue()));
    await expect.poll(async () => {
      const { near, lod } = (await shape())[3];
      return near && lod;
    }, { timeout: 15_000 * T }).toBe(true);
    console.log('Kampa se načetla před uvolněním fronty a poté obnovila oba LOD.');
  }
  async function scanRoute(absent) {
    const seen = [];
    let last;
    for (const [i, key] of keys.entries()) {
      const point = visits.get(key);
      if (point[0] !== last?.[0] || point[1] !== last?.[1]) await visit(point);
      await until(k => window.game.buildings.tiles.has(k), key);
      const shouldFit = !absent.includes(i);
      await expect.poll(async () => {
        const { near, lod, nearIndices, lodIndices } = (await shape())[i];
        return [nearIndices > 0, lodIndices > 0, near, lod];
      }, { timeout: 15_000 * T, message: key }).toEqual([true, true, shouldFit, shouldFit]);
      seen.push((await shape())[i]);
      last = point;
    }
    return seen;
  }
  const absentOnTrip = scenario === 'transient' && branch ? [] : stuck;
  const firstShape = await scanRoute(absentOnTrip);
  if (flight) await visit(flightAway, true);
  const firstTrip = await probe();
  if (branch && additions.length) assert.deepEqual(firstTrip.pendingLod, []);
  if (!flight) await visit(away);
  await until(keys => keys.every(k => !window.game.world.tiles.has(k)), keys);
  const released = await probe();
  assert.ok(keys.every(k => !released.loaded.includes(k)), 'Uvolnění všech podkladových dlaždic IPR.');
  if (branch) {
    assert.equal(released.raw.reduce((sum, [, size]) => sum + size, 0), 0);
    assert.equal(released.coordBytes, released.usedCoordBytes, 'Obrysy sdílejí jen vlastní souřadnice.');
    assert.equal(released.seamBytes, released.usedSeamBytes, 'Kopie sousedů nedrží celý soubor dlaždice.');
    if (d5Failure || d6Failure) {
      const addedBytes = additions.reduce((sum, k) => sum + released.seamsByFile[worldFiles[keys.indexOf(k)]], 0);
      assert.equal(released.seamBytes - addedBytes, 25520, 'Obrysy sousedů v sedmi rozšířených dlaždicích pilotu a D1–D6.');
    }
    if (d6Failure) assert.equal(released.records, keys.reduce((sum, k) => sum + batchSizes[k], 0),
      'Po odjezdu zůstávají jen schválené obrysy.');
  }
  const warmShape = await scanRoute(absentOnTrip);
  if (flight) await visit(flightAway, true);
  if (scenario === 'exhausted') {
    await expect.poll(async () => (await probe()).states[keys[0]]?.state, { timeout: 22_000 * T }).toBe('fallback');
    assert.equal(requests.get(files[0]), 3);
    assert.deepEqual((await probe()).pendingLod, []);
  }
  assert.deepEqual(warmShape, firstShape);
  if (scenario === 'permanent' || (scenario === 'transient' && !branch)) {
    assert.equal(requests.get(files[0]), 1);
    assert.equal(requests.get(files[1]), 1);
  }
  if (scenario === 'measure') {
    // V testu vyžádáme stejný výpočet vzdálených bloků ještě jednou. Hra ho normálně spouští pouze jednou.
    await page.evaluate(() => window.iprWorker.postMessage({ t: 'far', overviewPx: 4096 }));
    await until(() => window.iprFarSamples.length === 2);
  }
  const warm = await probe(), far = await page.evaluate(() => window.iprFarSamples);
  assert.equal(await page.evaluate(() => window.game.world.worker === window.iprWorker && window.iprWorkerStarts === 1), true);
  function traffic(snapshot, previous = { resources: [] }) {
    const byPath = {};
    function sum({ path, bytes, transfer }, sign) {
      if (!path.includes('/ipr-3d/') && !worldFiles.some(file => path.endsWith('/world/' + file))) return;
      const row = byPath[path] ??= { requests: 0, bytes: 0, transfer: 0 };
      row.requests += sign;
      row.bytes += sign * bytes;
      row.transfer += sign * transfer;
    }
    for (const entry of snapshot.resources) sum(entry, 1);
    for (const entry of previous.resources) sum(entry, -1);
    return Object.fromEntries(Object.entries(byPath).filter(([, row]) => row.requests));
  }
  const held = s => ({ rawBytes: s.raw.reduce((sum, [, size]) => sum + size, 0), records: s.records, coordBytes: s.coordBytes, seamBytes: s.seamBytes, states: s.states });
  const coldTraffic = traffic(firstTrip);
  const warmTraffic = traffic(warm, firstTrip);
  const iprRequests = Object.keys(warmTraffic).filter(path => path.includes('/ipr-3d/'));
  // Odjezd může poprvé načíst další čtvrť. Zákaz opakování se týká souborů z první cesty.
  const repeatedIpr = scenario === 'measure'
    ? iprRequests.filter(path => Object.hasOwn(coldTraffic, path))
    : iprRequests;
  const result = {
    scenario, farFirst, flight, beforeTrip: { traffic: traffic(cold), held: held(cold) },
    cold: { traffic: coldTraffic, held: held(firstTrip), shape: firstShape },
    released: held(released), awayTraffic: traffic(released, firstTrip),
    warm: { traffic: warmTraffic, held: held(warm), shape: warmShape },
    far, attempts: Object.fromEntries(requests),
  };
  console.log(JSON.stringify(result));
  if (opt('out')) writeFileSync(opt('out'), JSON.stringify(result, null, 2));
  if (branch) assert.deepEqual(repeatedIpr, [], 'Opakované požadavky IPR po první cestě.');
  assert.deepEqual(errors, [], 'Chyby prohlížeče mimo vynucené výpadky.');
} finally {
  await browser.close();
}
