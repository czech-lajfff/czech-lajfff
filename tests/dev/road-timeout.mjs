// GAME_URL=http://localhost:5174/ node tests/dev/road-timeout.mjs [--scenario=...]
// Místní HTTP server mění jen odpovědi na roads.bin. Na rozdíl od route.fulfill umí
// poslat část těla a současně ověřit, že prohlížeč opravdu přenos ukončil.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { expect } from '@playwright/test';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const roads = readFileSync(new URL('../../public/data/roads.bin', import.meta.url));
const scenarios = {
  ok: ['ok'],
  transient: ['503', 'ok'],
  unavailable: ['503', '503'],
  headers: ['headers', 'ok'],
  exhausted: ['body', 'headers'],
  main: ['body', 'ok'],
  offline: ['headers', 'body'],
  silent: ['ok'],
};
const only = process.argv.find(arg => arg.startsWith('--scenario='))?.split('=')[1];
if (only) assert.ok(Object.hasOwn(scenarios, only), only);

async function run(browser, name, sequence) {
  const page = await browser.newPage({ viewport: { width: 800, height: 480 }, locale: 'cs-CZ' });
  const errors = [], requests = { world: [], graph: [] }, held = [];
  const fallback = ['main', 'offline'].includes(name);
  const success = sequence.at(-1) === 'ok';
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', url.origin);
    if (!req.url.endsWith('/roads.bin')) {
      // Ostatní podklady workeru světa vydává jako obvykle vývojový server.
      const path = req.url.replace(/^\/graph\//, '/data/'); // výšky tunelů vedle grafu
      if (!path.startsWith('/data/')) return res.writeHead(404).end();
      return get(url.origin + path, response => {
        res.writeHead(response.statusCode);
        response.pipe(res);
      }).on('error', () => res.writeHead(502).end());
    }
    const target = req.url === '/graph/roads.bin' ? 'graph' : 'world';
    const attempts = requests[target];
    const kind = sequence[attempts.length] ?? 'další';
    attempts.push(kind);
    res.setHeader('Cache-Control', 'no-store');
    if (kind === '503' || kind === 'další') return res.writeHead(503).end();
    res.setHeader('Content-Length', roads.length);
    if (kind === 'ok') return res.end(roads);
    if (kind === 'body') res.write(roads.subarray(0, 256));
    const start = Date.now();
    const item = { target, kind, start, closed: null, stalled: 0, finish: () => res.end(kind === 'body' ? roads.subarray(256) : roads) };
    res.on('close', () => { item.closed = Date.now() - start; });
    held.push(item);
  });
  // Graf po vyčerpání pokusů končí. Worker světa po dočasné chybě záměrně zkouší dál (#1304), po úspěchu už ne.
  const checkRequests = () => {
    const later = requests.world.slice(sequence.length);
    assert.deepEqual({ ...requests, world: requests.world.slice(0, sequence.length) }, { world: sequence, graph: sequence });
    assert.ok(later.every(kind => kind === 'další') && (!success || !later.length), `Nečekané další pokusy: ${later}`);
  };
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  try {
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() !== 'error') return;
      if ((sequence.includes('503') || !success) && m.location().url.startsWith(endpoint) && /503/.test(m.text())) return;
      errors.push(m.text());
    });
    // page.route ve Firefoxu drží i zrušená spojení workeru. Předáme přímo
    // adresu testovacího serveru a necháme přenos i jeho zrušení na prohlížeči.
    await page.addInitScript(({ endpoint, fallback, silent }) => {
      // Zatížené vlákno neobslouží ani časovač, proto hra lhůtu záměrně neukončí dřív, než se vlákno uvolní
      // (networkDeadline). Každé vlákno proto hlásí, kdy stálo, a test tu dobu od trvání přenosu odečte.
      const monitor = name => `{ let last = Date.now(); const channel = new BroadcastChannel('road-stalls');
        setInterval(() => { const now = Date.now();
          if (now - last > 200) channel.postMessage({ name: '${name}', from: last, to: now }); last = now; }, 50); }`;
      const module = code => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      const watched = (url, options, name) => options?.type !== 'module' ? url
        : module(`import '${module(monitor(name))}'; import '${new URL(url, location.href)}';`);
      window.roadStalls = [];
      new BroadcastChannel('road-stalls').onmessage = e => window.roadStalls.push(e.data);
      new Function(monitor('main'))();
      const graphUrl = endpoint + '/graph/roads.bin';
      const original = window.fetch;
      window.fetch = (url, init) => original(String(url).endsWith('/roads.bin') ? graphUrl : url, init);
      window.Worker = class extends Worker {
        postMessage(message, ...args) {
          if (message.t === 'init' && message.dataUrl) {
            message = { ...message, dataUrl: endpoint + new URL(message.dataUrl).pathname };
          } else if (message.url?.endsWith('/roads.bin')) message = { ...message, url: graphUrl };
          super.postMessage(message, ...args);
        }
        constructor(url, options) {
          const graph = String(url).includes('roadsWorker');
          if (graph && fallback) throw new Error('Zkouška bez workeru silnic');
          super(watched(url, options, graph ? 'graph' : String(url).includes('worldWorker') ? 'world' : 'jiný'), options);
          if (!graph) return;
          let late;
          if (silent) this.postMessage = () => { late = this.onmessage; };
          this.terminate = () => {
            super.terminate();
            window.roadTerminated = true;
            // Po uplynutí pojistky ještě doručit starému příjemci zprávu o chybě.
            late?.({ data: { ok: false, fallback: true, error: 'Pozdní odpověď' } });
          };
        }
      };
    }, { endpoint, fallback, silent: name === 'silent' });
    await fixClock(page);
    await page.goto(url.href);
    if (name === 'ok' || only) await checkRenderer(page);
    await page.waitForFunction(() => !!window.game?.roads, null, { timeout: 60_000 });
    await page.evaluate(() => {
      const roads = window.game.roads;
      roads.ready.then(graph => { window.roadReady = graph === roads.graph; });
    });
    await page.waitForFunction(() => window.roadReady && window.game.world.tiles.size > 0, null, { timeout: 22_000 });
    checkRequests();
    assert.equal(held.length, sequence.filter(x => ['headers', 'body'].includes(x)).length * 2);
    await expect.poll(() => held.every(i => i.closed !== null), { timeout: 2500 }).toBe(true);
    await page.waitForTimeout(500); // poslední hlášení vláken
    const stalls = await page.evaluate(() => window.roadStalls);
    for (const item of held) {
      const thread = item.target === 'graph' && fallback ? 'main' : item.target, end = item.start + item.closed;
      item.stalled = stalls.filter(s => s.name === thread)
        .reduce((ms, s) => ms + Math.max(0, Math.min(s.to, end) - Math.max(s.from, item.start)), 0);
      assert.ok(item.closed - item.stalled < 6500,
        `Přenos ${item.target} ${item.kind} nebyl včas ukončen (${item.closed} ms, z toho vlákno stálo ${item.stalled} ms)`);
      item.finish(); // pokus o opožděné dokončení po náhradě či obnově
    }
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 90_000 });
    await page.waitForFunction(() => window.game.world.lodDone, null, { timeout: 60_000 });
    await startGame(page);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.started && g.canTravel && g.terrain.overview && !g.world.pendingApply
        && !g.world.missingAround(p.x, p.z).missing;
    }, null, { timeout: 90_000 });
    await page.keyboard.press('m');
    await page.waitForSelector('#bigmap-canvas:visible');
    await page.waitForFunction(() => !window.game.input.locked);
    await page.keyboard.press('m');
    await page.waitForSelector('#bigmap-canvas', { state: 'hidden' });
    await page.evaluate(([x, z]) => {
      const g = window.game, r = g.roads;
      r.nav.voice = false;
      g.setWaypoint({ x, z, label: 'Václavské náměstí' });
    }, toLocal(50.0810, 14.4280));
    await page.waitForFunction(() => window.game.waitSim(0.25).then(() => true), null, { timeout: 30_000 });
    const result = await page.evaluate(() => {
      const g = window.game, r = g.roads;
      return {
        tiles: [...g.world.tiles.keys()].sort(), placeholders: g.world.placeholders.size,
        errors: g.world.stats.errors, tilesMs: Math.round(g.loadStats.tilesMs),
        via: r.loadPerf.via, graph: !!r.graph, meshes: r.meshes.stats.meshes,
        mode: r.nav.mode, length: Math.round(r.nav.route?.length ?? 0), plans: r.nav.stats.plans,
        terminated: !!window.roadTerminated,
      };
    });
    console.log(name, JSON.stringify({ ...result, requests, abortMs: held.map(i => `${i.target} ${i.closed} (stálo ${i.stalled})`) }));
    assert.ok(result.tiles.includes('0,0'));
    assert.equal(result.errors + result.placeholders, 0);
    assert.equal(result.terminated, !fallback);
    assert.equal(result.graph, success);
    assert.equal(result.meshes > 0, success);
    assert.equal(result.via, success ? (fallback || name === 'silent' ? 'main' : 'worker') : null);
    assert.equal(result.mode, 'foot');
    if (success) assert.ok(result.length > 800 && result.length < 2500 && result.plans > 0);
    else assert.equal(result.length + result.plans, 0);
    checkRequests();
    if (!success) await expect.poll(() => requests.world.length, { timeout: 65_000 }).toBeGreaterThan(sequence.length);
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(name, requests, errors, held);
    throw error;
  } finally {
    await page.close();
    server.close();
    server.closeAllConnections();
  }
}

const browser = await launchBrowser({ longRun: true });
console.log(describe(browser));
try {
  for (const [name, sequence] of Object.entries(scenarios)) {
    if (!only || only === name) await run(browser, name, sequence);
  }
} finally {
  await browser.close();
}
