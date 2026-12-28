import { captureScreenshot } from '../lib/screenshot.mjs';
// Odolnost (#220): dlaždice, které server nevydá, hra žádá s rostoucí prodlevou, hráči to oznámí a po obnovení je
// doplní; chyba v jednom snímku hru nezastaví, opakovaná a ztráta grafiky ukážou obrazovku s uložením a obnovením.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/tile-failure.mjs
//          (PW_SWIFTSHADER=1 = softwarový WebGL; PW_BROWSER=firefox|webkit = jiný engine, Firefox pod xvfb-run)
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, describe, launchBrowser, soft, scenarioUrl } from '../lib/browser.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const T = soft ? 5 : 1;
// Ztrátu WebGL kontextu tu vyvoláváme záměrně a ověřujeme reakci hry.
const b = await launchBrowser({ allowContextLoss: true });
console.log('prohlížeč:', describe(b));
const [width, height] = (process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
const page = await b.newPage({ viewport: { width, height }, locale: 'cs-CZ' });
const ev = (fn, arg) => page.evaluate(fn, arg);
const screenshot = async name => {
  if (!process.env.SCREENSHOT_DIR) return;
  mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true });
  await captureScreenshot(page, { path: join(process.env.SCREENSHOT_DIR, `${name}.png`) });
};
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const until = (fn, arg, ms = 60000) => page.waitForFunction(fn, arg, { timeout: ms * T, polling: 100 });
const pageErrors = [];
const tileConsoleErrors = [];
let watchingTileRecovery = false;
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('console', m => { if (watchingTileRecovery && m.type() === 'error') tileConsoleErrors.push(m.text()); });
const boot = async () => {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await until(() => window.game?.started);
  await ev(() => { const g = window.game, n = g.hud.notify.bind(g.hud); window.__notes = []; g.hud.notify = (s, ...a) => { window.__notes.push(s); n(s, ...a); }; });
  await ev(() => window.game.waitSim(0.3));
};

// Nechat vzdálené bloky i první várku dlaždic rozpracované při ukončení workeru.
let releaseFar, farRequests = 0;
const firstFar = new Promise((resolve) => { releaseFar = resolve; });
await page.route('**/world/lod.bin', async (r) => {
  if (++farRequests === 1) await firstFar;
  await r.continue();
});
// První index simuluje starou cache, druhý už vydá server v aktuální verzi.
let indexRequests = 0;
const indexUrl = '**/world/index.json';
await page.route(indexUrl, r => ++indexRequests === 1 ? r.fulfill({ json: { version: 998 } }) : r.continue());
await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5174/').href);
await checkRenderer(page);
await boot();
check('po obnovení zastaralého indexu hra nastartuje', indexRequests === 2);
await page.unroute(indexUrl);

const tileUrl = /\/data\/world\/t_-?\d+_-?\d+\.bin/;
let slowAsked = 0;
await page.route(tileUrl, async (r) => {
  if (++slowAsked <= 6) await new Promise((resolve) => setTimeout(resolve, 4000));
  await r.continue();
});
await ev(() => window.game.player.spawn(2500, 1000, 0));
await page.waitForSelector('#stream-status:visible');
check('pomalá síť: hráč vidí načítání okolí', slowAsked > 0 && /načítá/.test(await page.textContent('#stream-status')));
await ev(() => { window.__worker = window.game.world.worker; window.__worker.terminate(); });
releaseFar();
await until(() => window.__worker !== window.game.world.worker, null, 90000);
await until(() => { const g = window.game, p = g.player.pos; return g.world.lodDone && !g.world.missingAround(p.x, p.z).missing && document.querySelector('#stream-status').hidden; });
check('ukončený worker nahradí nový, zopakuje loadFar a doplní okolí', farRequests >= 2 && await page.locator('#crash:not(.hidden)').count() === 0);
await page.unroute(tileUrl);

// --- dlaždice, které server nevydá ---
watchingTileRecovery = true;
let down = true;
const attempts = new Map();
const probe = await ev(async () => {
  const w = window.game.world, T = w.manifest.tileSize;
  const { tileFile, decodeTile, unpackWorld } = await import('/src/data/worldCodec.mjs');
  const { parkingNeighbourKeys } = await import('/src/vehicles/parkingObstacles.ts');
  const exists = new Set(w.manifest.list.map(([tx, tz]) => `${tx},${tz}`));
  const cache = new Map();
  const neighbours = async (tx, tz) => {
    const key = `${tx},${tz}`;
    if (!exists.has(key)) return [];
    if (!cache.has(key)) {
      const response = await fetch(new URL(`world/${tileFile(tx, tz)}`, w.dataBaseUrl));
      if (!response.ok) throw new Error(`Nelze ověřit sousední dlaždici ${key}: HTTP ${response.status}`);
      const tile = decodeTile(await unpackWorld(await response.arrayBuffer()));
      cache.set(key, parkingNeighbourKeys(tile.cars ?? new Float32Array(), tx, tz, T));
    }
    return cache.get(key);
  };
  const tiles = w.manifest.list.map(([tx, tz]) => ({ tx, tz, x: tx * T - 580, z: (tz + 0.5) * T }));
  tiles.sort((a, b) => Math.hypot(a.x + 3200, a.z - 1500) - Math.hypot(b.x + 3200, b.z - 1500));
  for (const { tx, tz, x, z } of tiles) {
    const key = `${tx},${tz}`;
    let shared = false;
    for (let dx = -1; dx <= 1 && !shared; dx++) for (let dz = -1; dz <= 1 && !shared; dz++) {
      if ((dx || dz) && (await neighbours(tx + dx, tz + dz)).includes(key)) shared = true;
    }
    // Sousední parkovací výpočet si může nezávisle načíst stejnou dlaždici a přidat vlastní HTTP pokusy.
    if (!shared) return { key, inside: { x, z }, outside: { x: x - 50, z } };
  }
  throw new Error('Nelze najít dlaždici bez nezávislého parkovacího načítání sousedů');
});
// První náhradu a hlášku zachytit v tomtéž snímku, bez čekání na ostatní dlaždice.
await ev(() => {
  const w = window.game.world, onStatus = w.onStatus;
  window.__tileHttpAttempts = 0;
  window.__firstEmpty = null;
  w.onStatus = state => {
    onStatus?.(state);
    if (state !== 'empty' || window.__firstEmpty) return;
    const p = window.game.player.pos, status = document.querySelector('#stream-status');
    const area = w.measurementStatus(p.x, p.z, w.loadRadius);
    window.__firstEmpty = { attempts: window.__tileHttpAttempts, placeholders: area.placeholders,
      status: status?.textContent ?? '', visible: !!status && !status.hidden };
  };
});
await page.route(tileUrl, async (r) => {
  const match = new URL(r.request().url()).pathname.match(/\/t_(-?\d+)_(-?\d+)\.bin$/);
  if (!match || `${match[1]},${match[2]}` !== probe.key) return r.continue();
  attempts.set(probe.key, (attempts.get(probe.key) ?? 0) + 1);
  await ev(n => { window.__tileHttpAttempts = n; }, attempts.get(probe.key));
  if (!down) return r.continue();
  return r.fulfill({ status: 503, body: '' });
});
await ev(({ x, z }) => window.game.player.spawn(x, z, 0), probe.inside);
await until(() => window.__notes.some((n) => /nedaří načíst/.test(n)), null);
const waitArea = async (failed, ms) => {
  const state = await until(failed => {
    const { world, player: { pos } } = window.game;
    const s = world.measurementStatus(pos.x, pos.z, world.loadRadius);
    if (failed) return s.placeholders.length && !s.missing.length && !s.pendingApply && s.placeholders;
    return s.ready && s.tiles;
  }, failed, ms);
  return state.jsonValue();
};
const firstEmpty = await until(() => window.__firstEmpty, null, 180000).then(h => h.jsonValue()).catch(async error => {
  const state = await ev(() => ({ attempts: window.__tileHttpAttempts, placeholders: [...window.game.world.placeholders],
    status: document.querySelector('#stream-status')?.textContent, visible: !document.querySelector('#stream-status')?.hidden }));
  throw new Error(`První náhrada nebyla oznámena: ${JSON.stringify(state)}`, { cause: error });
});
const initialAttempts = firstEmpty.attempts;
check('po devíti HTTP pokusech zbude jediná náhradní dlaždice s vysvětlením',
  initialAttempts === 9 && firstEmpty.placeholders.length === 1 && firstEmpty.placeholders[0] === probe.key
  && firstEmpty.visible && /okolí chybí/.test(firstEmpty.status), JSON.stringify(firstEmpty));
await waitArea(true, 180000);
const within = await ev(({ pos }) => {
  const w = window.game.world, s = w.measurementStatus(pos.x, pos.z, 600);
  return { s, isAreaLoaded: w.isAreaLoaded(pos.x, pos.z, 600) };
}, { key: probe.key, pos: probe.inside });
check('náhrada do 600 m neprojde měřením, přestože stream umožní pokračovat',
  !within.s.ready && within.isAreaLoaded && within.s.placeholders.length === 1 && within.s.placeholders[0] === probe.key
  && within.s.missing.length === 0 && within.s.pendingApply === 0, probe.key);
const outside = await ev(({ key, pos }) => {
  const w = window.game.world, s = w.measurementStatus(pos.x, pos.z, 600);
  return { s, placeholderStillHeld: w.placeholders.has(key) };
}, { key: probe.key, pos: probe.outside });
check('stejná náhrada za 600 m měření neblokuje',
  outside.s.ready && !outside.s.placeholders.length && !outside.s.missing.length && outside.placeholderStillHeld, probe.key);
await screenshot('tile-failure-before');
const f0 = await ev(() => window.game.simTime);
await ev(() => window.game.waitSim(0.3));
check('hra během výpadku běží', (await ev(() => window.game.simTime)) > f0 && (await ev(() => window.__notes.filter((n) => /nedaří načíst/.test(n)).length)) === 1, 'hláška jednou');
down = false;
await until(({ key, pos }) => {
  const w = window.game.world, s = w.measurementStatus(pos.x, pos.z, 600);
  return s.ready && s.tiles.includes(key) && !w.placeholders.has(key);
}, { key: probe.key, pos: probe.inside }, 180000);
await screenshot('tile-failure-after');
await until(() => window.__notes.some((n) => /zase načtené/.test(n)), null);
check('bez události online se opakuje požadavek a po obnovení projde tentýž bod',
  attempts.get(probe.key) > initialAttempts && (await ev(({ key, pos }) => {
    const w = window.game.world, s = w.measurementStatus(pos.x, pos.z, 600);
    return s.ready && s.tiles.includes(key) && !w.placeholders.has(key);
  }, { key: probe.key, pos: probe.inside })), `${probe.key}: ${attempts.get(probe.key)} požadavků`);
watchingTileRecovery = false;
check('obnova dlaždice proběhne bez chyb v konzoli', tileConsoleErrors.length === 0, tileConsoleErrors.slice(0, 3).join(' | '));

// --- chyba ve snímku ---
await ev(() => { const g = window.game, u = g.peds.update.bind(g.peds); let n = 0; g.peds.update = (dt) => { if (n++ < 3) throw new Error('test: ojedinělá chyba'); u(dt); }; });
await ev(() => window.game.waitSim(0.5));
check('ojedinělá chyba ve snímku hru nezastaví', await page.locator('#crash:not(.hidden)').count() === 0);
await ev(() => { const g = window.game; g.economy.money = 777; g.peds.update = () => { throw new Error('test: trvalá chyba'); }; });
await page.waitForSelector('#crash:not(.hidden)', { timeout: 60000 * T });
const crash = await page.textContent('#crash');
check('opakovaná chyba: obrazovka s vysvětlením a uloženou hrou', /Něco se pokazilo/.test(crash) && /Postup je uložený/.test(crash), crash);
// Ztracená odpověď na první detail nesmí zablokovat start z uložené pozice.
await page.addInitScript(() => {
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (message, ...args) {
    if (message?.t === 'detail' && !window.__lostDetail) { window.__lostDetail = true; return; }
    return post.call(this, message, ...args);
  };
});
await Promise.all([page.waitForNavigation({ timeout: 60000 * T }), page.click('#crash-reload')]);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await page.waitForSelector('#new-btn', { timeout: 60000 * T });
await ev(() => {
  const g = window.game;
  window.__preloadBeforeRejection = g.preload;
  g.preload = async () => { throw new Error('test: new-game preload rejection'); };
});
await page.click('#new-btn');
await until(() => document.getElementById('loading-text')?.textContent.includes('Nový začátek se nepodařilo připravit'), null, 30000);
const rejectedPreload = await ev(() => ({
  started: window.game.started,
  startDisabled: document.getElementById('start-btn').disabled,
  newDisabled: document.getElementById('new-btn').disabled,
  savedMoney: window.game.constructor.loadSave()?.money,
}));
check('odmítnutý preload nové hry zachová uloženou polohu a obě volby',
  !rejectedPreload.started && !rejectedPreload.startDisabled && !rejectedPreload.newDisabled && rejectedPreload.savedMoney === 777);
await ev(() => { window.game.preload = window.__preloadBeforeRejection; });
await boot();
check('i bez odpovědi na detail hra pokračuje z uloženého stavu', await ev(() => window.__lostDetail && window.game.economy.money === 777));

// --- ztráta grafiky (uspání počítače, přepnutí GPU) ---
await ev(() => window.game.renderer.forceContextLoss());
await page.waitForSelector('#crash:not(.hidden)', { timeout: 30000 * T });
const gpuCrash = await page.textContent('#crash');
check('ztráta grafiky: obrazovka s obnovením stránky', /ztratil spojení s grafikou/.test(gpuCrash), gpuCrash);

// --- skript workeru se nenačte: hra ještě nezačala, hráč dostane vysvětlení místo věčného načítání ---
await page.route(/worldWorker/, (r) => r.fulfill({ status: 503, body: '' }));
await page.reload();
await page.waitForSelector('#crash:not(.hidden)', { timeout: 60000 * T });
const early = await page.textContent('#crash');
check('worker světa se nenačte: obrazovka bez zmínky o uložení', /Něco se pokazilo/.test(early) && !/ulož/i.test(early), early);
// Nesprávný manifest odmítnout ještě před vytvořením workeru.
let incompatible = 0;
await page.route(indexUrl, r => r.fulfill({ json: { version: ++incompatible === 1 ? 998 : 999 } }));
await page.reload();
await until(() => document.getElementById('loading-text')?.textContent.includes('999'));
check('nekompatibilní data mají vysvětlení místo tlačítka Hrát', incompatible === 2 && /Verze dat města/.test(await page.textContent('#loading-text')) && !await page.locator('#start-btn').isVisible());
check('bez nezachycených výjimek', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await b.close();
console.log(fails.length ? `SELHALO ${fails.length}: ${fails.join('; ')}` : 'VŠE OK');
process.exit(fails.length ? 1 : 0);
