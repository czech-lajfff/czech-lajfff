// Produkční regrese startu (#220): po výpadku vstupního index-*.js, sdíleného nebo
// startovního chunku či přednačtení „Zkusit znovu“ obnoví stránku, načte hru z mezipaměti
// a nedokončená hra nepřepíše uložení ani polohu.
// Použití: GAME_URL=http://localhost:4173/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/prod/start-retry.mjs (proti `vite preview` po `vite build`)
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../../lib/browser.mjs';

const base = process.env.GAME_URL ?? 'http://localhost:4173/';
const baseUrl = new URL(base);
const urlFor = (search = '?quality=low&lang=cs&keep=1', hash = '#start') => {
  const url = new URL(baseUrl.href);
  url.search = search;
  url.hash = hash;
  return url.href;
};
const SAVE = JSON.stringify({
  v: 9, pos: [120, -340], heading: 0.4, money: 3210, photos: ['tyn'],
  time: { day: 2, seconds: 54000 }, savedAt: '2026-12-01T10:00:00.000Z',
});
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
await context.addInitScript((save) => {
  if (!localStorage.getItem('prague-life-save')) localStorage.setItem('prague-life-save', save);
}, SAVE);
const checks = [];

function watch(page) {
  const errors = [];
  const expected = /Failed to fetch|dynamically imported module|NetworkError|Load failed|offline|ERR_FAILED|Failed to load resource|Importing a module script failed|error loading dynamically imported module|test: výpadek přednačtení/i;
  page.on('pageerror', (e) => { if (!expected.test(e.message)) errors.push(e.message); });
  page.on('console', (m) => { if (m.type() === 'error' && !expected.test(m.text())) errors.push(m.text()); });
  return errors;
}

const savedRaw = (page) => page.evaluate(() => localStorage.getItem('prague-life-save'));
const checkPreserved = async (page, label) => {
  assert.equal(await savedRaw(page), SAVE, `${label}: uložení se změnilo`);
  const saved = await page.evaluate((raw) => {
    const s = JSON.parse(raw);
    return { pos: s.pos, money: s.money };
  }, SAVE);
  const now = JSON.parse(await savedRaw(page));
  assert.deepEqual(now.pos, saved.pos, `${label}: poloha v uložení se změnila`);
  assert.equal(now.money, saved.money, `${label}: peníze v uložení se změnily`);
};
const oneGame = (page) => page.evaluate(() => ({
  canvases: document.querySelectorAll('#app canvas').length,
  hasGame: !!window.game && !!window.game.world,
  search: location.search,
  hash: location.hash,
}));

async function reloadByRetry(page) {
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 180_000 * T }),
    page.click('#retry-btn'),
  ]);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 * T });
  assert.equal(await page.locator('#retry-btn').isHidden(), true, 'tlačítko Zkusit znovu po úspěchu nezmizelo');
}

async function chunkyScenario(name, chunk) {
  const page = await context.newPage();
  const errors = watch(page);
  let blocked = true;
  let rejects = 0;
  await page.route(new RegExp(`/assets/${chunk}-[^/]+\\.js`), (route) => {
    if (blocked) { rejects++; return route.abort('failed'); }
    return route.continue();
  });
  try {
    await page.goto(urlFor());
    await checkRenderer(page);
    await page.waitForSelector('#retry-btn:not(.hidden)', { timeout: 90_000 * T });
    assert.ok(rejects > 0, `${name}: blokovaný chunk se vůbec nepožadoval`);
    assert.match(await page.locator('#loading-text').innerText(), /Chyba při načítání/);
    assert.equal(await page.locator('#retry-btn').innerText(), 'Zkusit znovu');
    await checkPreserved(page, name);
    blocked = false;
    await reloadByRetry(page);
    const after = await oneGame(page);
    assert.equal(after.canvases, 1, `${name}: v app je více herních pláten`);
    assert.equal(after.hasGame, true, `${name}: hra se nevytvořila`);
    assert.equal(after.search, '?quality=low&lang=cs&keep=1', `${name}: adresa po obnovení ztratila parametry`);
    assert.equal(after.hash, '#start', `${name}: adresa po obnovení ztratila kotvu`);
    await checkPreserved(page, `${name} po obnově`);
    assert.deepEqual(errors, [], `${name}: chyby v konzoli`);
    checks.push(`${name}: Zkusit znovu obnoví stránku, jedna hra a uložení i poloha beze změny`);
  } finally {
    await page.close();
  }
}

async function indexScenario() {
  const page = await context.newPage();
  const errors = watch(page);
  let blocked = true;
  let hits = 0;
  await page.route(/\/assets\/index-[^/]+\.js/, (route) => {
    if (blocked) { hits++; return route.abort('failed'); }
    return route.continue();
  });
  try {
    await page.goto(urlFor());
    await page.waitForSelector('#retry-btn:not(.hidden)', { timeout: 30_000 * T });
    assert.ok(hits > 0, 'index: blokovaný vstupní modul se vůbec nepožadoval');
    assert.match(await page.locator('#loading-text').innerText(), /Chyba při načítání/);
    assert.equal(await page.locator('#retry-btn').innerText(), 'Zkusit znovu');
    assert.ok(await page.evaluate(() => !window.game), 'index: vstupní modul se neměl načíst');
    await checkPreserved(page, 'index');
    blocked = false;
    await reloadByRetry(page);
    const after = await oneGame(page);
    assert.equal(after.canvases, 1, 'index: po obnově je v app více pláten');
    assert.equal(after.hasGame, true, 'index: po obnově chybí hra');
    assert.equal(after.search, '?quality=low&lang=cs&keep=1');
    assert.equal(after.hash, '#start');
    await checkPreserved(page, 'index po obnově');
    assert.deepEqual(errors, [], 'index: chyby v konzoli');
    checks.push('index-*.js: obsluha z HTML, Zkusit znovu obnoví stránku a hra naběhne');
  } finally {
    await page.close();
  }

  const english = await context.newPage();
  let blockedEn = true;
  await english.route(/\/assets\/index-[^/]+\.js/, (route) => blockedEn ? route.abort('failed') : route.continue());
  try {
    await english.goto(urlFor('?quality=low&lang=en', ''));
    await english.waitForSelector('#retry-btn:not(.hidden)', { timeout: 30_000 * T });
    assert.match(await english.locator('#loading-text').innerText(), /Loading failed/);
    assert.equal(await english.locator('#retry-btn').innerText(), 'Try again');
    assert.equal(await savedRaw(english), SAVE);
    checks.push('index-*.js: HTML obsluha má české i anglické texty');
  } finally {
    blockedEn = false;
    await english.close();
  }
}

async function preloadScenario() {
  const page = await context.newPage();
  const errors = watch(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__preloadFailedOnce')) return;
    sessionStorage.setItem('__preloadFailedOnce', '1');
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
          // Rozepsaná hra se nesmí uložit při beforeunload/pagehide před obnovením stránky.
          value.started = true;
          value.economy.money = 987654;
          value.safeSpot = { x: 9999, y: 0, z: 9999, heading: 0 };
          return Promise.reject(new Error('test: výpadek přednačtení'));
        };
      },
    });
  });
  try {
    await page.goto(urlFor());
    await page.waitForSelector('#retry-btn:not(.hidden)', { timeout: 90_000 * T });
    assert.match(await page.locator('#loading-text').innerText(), /Chyba při načítání/);
    assert.equal(await page.locator('#retry-btn').innerText(), 'Zkusit znovu');
    await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    await checkPreserved(page, 'preload před obnovou');
    await reloadByRetry(page);
    const after = await oneGame(page);
    assert.equal(after.canvases, 1, 'preload: po obnově je v app více pláten');
    assert.equal(after.hasGame, true, 'preload: po obnově chybí hra');
    assert.equal(after.search, '?quality=low&lang=cs&keep=1');
    assert.equal(after.hash, '#start');
    await checkPreserved(page, 'preload po obnově');
    assert.deepEqual(errors, [], 'preload: chyby v konzoli');
    checks.push('preload(): chyba nechá uložení i polohu beze změny, Zkusit znovu obnoví stránku s jednou hrou');
  } finally {
    await page.close();
  }
}

try {
  for (const [name, chunk] of [
    ['three-*.js', 'three'],
    ['GameTime-*.js', 'GameTime'],
    ['Interiors-*.js', 'Interiors'],
    ['transportMuseum-*.js', 'transportMuseum'],
  ]) await chunkyScenario(name, chunk);
  await indexScenario();
  await preloadScenario();
  console.log(checks.map((c) => `✔ ${c}`).join('\n'));
  console.log(`Start produkce po výpadku: ${checks.length} scénářů prošlo.`);
} finally {
  await context.close();
  await browser.close();
}
