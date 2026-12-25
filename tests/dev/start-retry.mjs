// Start hry po výpadku sítě (#220): zablokované soubory a chunk, tlačítko Zkusit znovu
// s obnovením stránky, zachování uložené hry, omezené pokusy a pomalá odpověď.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/start-retry.mjs
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, engine, T } from '../lib/browser.mjs';

const browser = await launchBrowser();
const SENTINEL = '{"sentinel":"ulozena-hra-se-nesmi-zmenit"}';
const context = await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
await context.addInitScript((save) => { if (!localStorage.getItem('prague-life-save')) localStorage.setItem('prague-life-save', save); }, SENTINEL);

const baseUrl = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
const urlFor = (search = '?quality=low') => {
  const url = new URL(baseUrl.href);
  url.search = search;
  return url.href;
};
let checkedRenderer = false;
const checks = [];

function watch(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/Failed to fetch|dynamically imported module|NetworkError|Load failed|offline|ERR_FAILED|Failed to load resource/i.test(m.text())) return;
    errors.push(m.text());
  });
  return errors;
}

async function openPage() {
  const page = await context.newPage();
  const errors = watch(page);
  const counts = new Map();
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    counts.set(path, (counts.get(path) ?? 0) + 1);
  });
  return { page, errors, counts };
}

async function savedUnchanged(page, label) {
  const saved = await page.evaluate(() => localStorage.getItem('prague-life-save'));
  assert.equal(saved, SENTINEL, `${label}: uložená hra se změnila`);
}

const dataFiles = [
  { name: 'index.json', path: '/data/world/index.json' },
  { name: 'terrain.bin', path: '/data/terrain.bin' },
  { name: 'world/base.bin', path: '/data/world/base.bin' },
  { name: 'transit.json', path: '/data/transit.json' },
];

try {
  for (const file of dataFiles) {
    const { page, errors, counts } = await openPage();
    let blocked = true;
    const match = new RegExp(`${file.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\?|$)`);
    await page.route(match, (route) => blocked ? route.abort('failed') : route.continue());
    await page.goto(urlFor());
    if (!checkedRenderer) { await checkRenderer(page); checkedRenderer = true; }
    await page.waitForSelector('#retry-btn:not(.hidden)', { timeout: 60_000 * T });
    const text = await page.locator('#loading-text').innerText();
    assert.match(text, /Chyba při načítání/, `${file.name}: chybí hláška`);
    assert.equal(await page.locator('#retry-btn').innerText(), 'Zkusit znovu');
    assert.equal(counts.get(file.path), 3, `${file.name}: počet pokusů před obnovením`);
    await savedUnchanged(page, file.name);
    checks.push(`${file.name}: po třech pokusech tlačítko Zkusit znovu, uložená hra beze změny`);

    blocked = false;
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 180_000 * T }),
      page.click('#retry-btn'),
    ]);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
    assert.equal(await page.locator('#retry-btn').isHidden(), true, `${file.name}: tlačítko po úspěchu nezmizelo`);
    await savedUnchanged(page, `${file.name} po obnově`);
    for (const other of dataFiles) {
      const count = counts.get(other.path) ?? 0;
      if (other.path === file.path) {
        assert.equal(count, 4, `${file.name}: počet požadavků ${other.path} (${count})`);
      } else {
        // Obnova stránky může stejný soubor vzít z mezipaměti; nesmí se ale stahovat víckrát než jednou na načtení.
        assert.ok(count >= 1 && count <= 2, `${file.name}: počet požadavků ${other.path} (${count})`);
      }
    }
    assert.deepEqual(errors, [], `${file.name}: chyby v konzoli`);
    checks.push(`${file.name}: obnova stránky tlačítkem, ostatní soubory z mezipaměti`);
    await page.close();
  }

  // Zablokovaný chunk ze startupModules; anglické popisky ověří i slovníkovou cestu.
  {
    const page = await context.newPage();
    const errors = watch(page);
    const counts = new Map();
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      counts.set(path, (counts.get(path) ?? 0) + 1);
    });
    let blocked = true;
    await page.route(/\/src\/sports\/Climbing\.ts(\?|$)/, (route) => blocked ? route.abort('failed') : route.continue());
    await page.goto(urlFor('?quality=low&lang=en'));
    await checkRenderer(page);
    await page.waitForSelector('#retry-btn:not(.hidden)', { timeout: 60_000 * T });
    assert.match(await page.locator('#loading-text').innerText(), /Loading failed/);
    assert.equal(await page.locator('#retry-btn').innerText(), 'Try again');
    await savedUnchanged(page, 'chunk');
    blocked = false;
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 180_000 * T }),
      page.click('#retry-btn'),
    ]);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
    assert.equal(await page.locator('#retry-btn').isHidden(), true);
    await savedUnchanged(page, 'chunk po obnově');
    for (const file of dataFiles) assert.ok((counts.get(file.path) ?? 0) <= 2, `chunk: ${file.path} se stahoval opakovaně`);
    assert.ok((counts.get('/src/airport/AirportSystem.ts') ?? 0) <= 2, 'již načtený startovní modul se stahoval opakovaně');
    assert.ok((counts.get('/src/sports/Climbing.ts') ?? 0) > 3, 'zablokovaný chunk se znovu nezkusil');
    assert.deepEqual(errors, [], 'chunk: chyby v konzoli');
    checks.push('startovní chunk: obnova stránky tlačítkem a anglické texty');
    await page.close();
  }

  // Pomalá odpověď pod časovým limitem projde na první pokus a start se neopakuje.
  {
    const page = await context.newPage();
    const errors = watch(page);
    const counts = new Map();
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      counts.set(path, (counts.get(path) ?? 0) + 1);
    });
    await page.route('**/data/terrain.bin', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    await page.goto(urlFor());
    await checkRenderer(page);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
    assert.equal(await page.locator('#retry-btn').isHidden(), true, 'pomalý start nemá nabízet Zkusit znovu');
    assert.equal(counts.get('/data/terrain.bin'), 1, 'pomalý soubor se stahoval víckrát');
    await savedUnchanged(page, 'pomalá odpověď');
    assert.deepEqual(errors, [], 'pomalá odpověď: chyby v konzoli');
    checks.push('pomalá odpověď terrain.bin: první pokus stačí, bez chyby a opakování');
    await page.close();
  }

  // Selhání přednačtení: Zkusit znovu obnoví stránku, nevznikne druhé plátno ani druhé posluchače.
  {
    const { page, errors } = await openPage();
    await page.addInitScript(() => {
      if (sessionStorage.getItem('__preloadFailed')) return;
      sessionStorage.setItem('__preloadFailed', '1');
      window.__listenerCounts = { resize: 0, beforeunload: 0, pagehide: 0 };
      const add = window.addEventListener.bind(window);
      window.addEventListener = function (type, ...rest) {
        if (type in window.__listenerCounts) window.__listenerCounts[type]++;
        return add(type, ...rest);
      };
      let stored;
      Object.defineProperty(window, 'game', {
        configurable: true,
        get() { return stored; },
        set(value) {
          stored = value;
          const preload = value.preload.bind(value);
          let once = true;
          value.preload = (...args) => {
            if (!once) return preload(...args);
            once = false;
            // Rozepsaná hra by při beforeunload/pagehide nesměla přepsat uložení (sentinel).
            value.started = true;
            value.economy.money = 987654;
            value.safeSpot.x = 9999;
            return Promise.reject(new Error('test: výpadek přednačtení'));
          };
        },
      });
    });
    await page.goto(urlFor());
    await checkRenderer(page);
    await page.waitForSelector('#retry-btn:not(.hidden)', { timeout: 60_000 * T });
    assert.match(await page.locator('#loading-text').innerText(), /Chyba při načítání/);
    await savedUnchanged(page, 'přednačtení před obnovou');
    await page.evaluate(() => { window.__beforeRetry = true; });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 180_000 * T }),
      page.click('#retry-btn'),
    ]);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
    const after = await page.evaluate(() => ({
      reloaded: window.__beforeRetry === undefined,
      canvases: document.querySelectorAll('#app canvas').length,
      hasGame: !!window.game,
    }));
    assert.equal(after.reloaded, true, 'Zkusit znovu neobnovilo stránku');
    assert.equal(after.canvases, 1, 'po obnově stránky je v app více pláten');
    assert.equal(after.hasGame, true, 'po obnově stránky chybí hra');
    await savedUnchanged(page, 'přednačtení po obnově');
    const unexpected = errors.filter((e) => !/test: výpadek přednačtení/.test(e));
    assert.deepEqual(unexpected, [], 'přednačtení: chyby v konzoli');
    checks.push('výpadek přednačtení: Zkusit znovu obnoví stránku, jedna hra a uložení beze změny');
    await page.close();
  }

  // Škrcená síť 1 Mbit/s: pomalé, ale průběžné stahování startovních souborů se nesmí opakovat.
  {
    const { page, errors, counts } = await openPage();
    const supplements = ['/data/transit-osm.json', '/data/transit-ferries.json'], finished = new Set();
    page.on('requestfinished', async (request) => {
      const { pathname } = new URL(request.url());
      if (supplements.includes(pathname) && (await request.response())?.ok()) finished.add(pathname);
    });
    const cdp = engine === 'chromium' ? await page.context().newCDPSession(page) : null;
    if (cdp) {
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false, latency: 20, downloadThroughput: 1_000_000 / 8, uploadThroughput: 1_000_000 / 8,
      });
    }
    try {
      await page.goto(urlFor(), { timeout: 180_000 * T, waitUntil: 'domcontentloaded' });
      await checkRenderer(page);
      // Po vytvoření hry jsou startovní soubory a moduly stažené; škrcení pak vypneme,
      // aby test nečekal na streamování dlaždic během přednačtení světa.
      await page.waitForFunction(() => !!window.game || !document.querySelector('#retry-btn')?.classList.contains('hidden'),
        null, { timeout: 240_000 * T });
      assert.ok(await page.evaluate(() => !!window.game), '1 Mbit/s: hra se nevytvořila včas');
      assert.equal(await page.locator('#retry-btn').isHidden(), true, '1 Mbit/s: start nemá nabízet Zkusit znovu');
      for (const file of dataFiles) {
        assert.equal(counts.get(file.path), 1, `1 Mbit/s: ${file.name} se stahoval víckrát`);
      }
      assert.equal(counts.get('/src/core/Game.ts'), 1, '1 Mbit/s: Game se stahoval víckrát');
      // Doplňky MHD mají krátkou lhůtu nečinnosti a jejich výpadek start nezastaví, proto se hlídají zvlášť.
      for (const path of supplements) {
        assert.ok(finished.has(path), `1 Mbit/s: ${path} se nestáhl`);
        assert.equal(counts.get(path), 1, `1 Mbit/s: ${path} se stahoval víckrát`);
      }
      if (cdp) {
        await cdp.send('Network.emulateNetworkConditions', {
          offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
        });
      }
      await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 * T });
      await savedUnchanged(page, '1 Mbit/s');
      assert.deepEqual(errors, [], '1 Mbit/s: chyby v konzoli');
      checks.push('síť škrcená na 1 Mbit/s: pomalé stahování prošlo bez chyby a bez opakování');
    } finally {
      await cdp?.detach().catch(() => {});
      await page.close();
    }
  }
  console.log(checks.map((c) => `✔ ${c}`).join('\n'));
  console.log(`Start po výpadku sítě: ${checks.length} scénářů prošlo.`);
} finally {
  await context.close();
  await browser.close();
}
