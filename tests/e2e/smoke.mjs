// Smoke test: načtení, start, spawn, pohyb hráče, mapa, telefon, pauza s nastavením, start s poškozeným save,
// bez chyb a varování v konzoli.
// Použití: GAME_URL=http://localhost:5173/ node tests/e2e/smoke.mjs [url] [outDir]
//   prohlížeč a WebGL podle PW_BROWSER a PW_GL (tests/lib/browser.mjs); lokálně Chrome s GPU, bez GPU
//   (PW_GL=mesa v CI) ?quality=low a menší okno. QUALITY vynutí kvalitu (low/medium/high)
//   SMOKE_SUPPLEMENT_RETRY=once zdrží první pokus, always i opakování, empty vrátí při opakování prázdný JSON.
//   Režimy always a empty mají skončit neúspěchem.
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { SPAWN } from '../../src/data/startPlace.mjs';
import { IPR_ATTEMPT_MS, IPR_RETRY_MS } from '../../src/data/iprRetry.mjs';
import { checkRenderer, describe, launchBrowser, soft, T } from '../lib/browser.mjs';
import { canVerifyCanceledDownload, hasSuccessfulRetry, isStartupSupplement, needsRoadRecovery } from '../lib/successful-retry.mjs';

const supplementProbe = process.env.SMOKE_SUPPLEMENT_RETRY;
if (supplementProbe && !['once', 'always', 'empty'].includes(supplementProbe)) {
  throw new Error('SMOKE_SUPPLEMENT_RETRY musí být once, always nebo empty');
}

const args = process.argv.slice(2);
const base = args.find((a) => /^https?:/.test(a)) ?? process.env.GAME_URL ?? 'http://localhost:5173/';
const out = args.find((a) => !/^https?:/.test(a)) ?? 'test-results';
const quality = process.env.QUALITY ?? (soft ? 'low' : '');
const url = new URL(base);
if (quality) url.searchParams.set('quality', quality);
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
const smokeBrowser = browser.browserType().name();
console.log('prohlížeč:', describe(browser));
// softwarový WebGL: menší okno (méně fragmentů na snímek)
const [vw, vh] = (process.env.VIEWPORT ?? (soft ? '800x450' : '1280x720')).split('x').map(Number);
// a poloviční jemnost kreslení: rozložení, vstup ani LOD na ní nezávisí (#1383)
const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: soft ? 0.5 : 1 });
await fixClock(page);
const errors = [];
collectDiagnostics(page, errors, { smokeBrowser });
// Katalogy IPR načítá worker. Při chybě rozlišit čekání na odpověď,
// přerušené tělo a požadavek přesahující do další navigace.
let phase = 'start';
let generation = 0, sequence = 0;
const requests = new WeakMap();
const canceledDownloads = [], completedDownloads = [];
const verifiedRoads = new Set();
const recovered = failure => hasSuccessfulRetry(failure, completedDownloads, verifiedRoads);
page.on('request', r => requests.set(r, {
  phase, generation, sequence: ++sequence, pathname: new URL(r.url()).pathname, status: null, start: performance.now(),
}));
page.on('response', r => {
  const entry = requests.get(r.request());
  if (entry) entry.status = r.status();
  if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`);
});
page.on('requestfinished', r => {
  const entry = requests.get(r);
  if (entry?.status === 200) {
    entry.finishedAt = performance.now();
    completedDownloads.push(entry);
  }
});
page.on('requestfailed', r => {
  const entry = requests.get(r);
  const errorText = r.failure()?.errorText ?? '';
  const elapsed = entry ? `${Math.round(performance.now() - entry.start)} ms` : 'čas neznámý';
  const response = entry?.status ? `HTTP ${entry.status}` : 'bez odpovědi';
  const path = entry?.pathname ?? '';
  const gameDownload = isStartupSupplement(path) || /\/data\/(river(-levels)?|roads-levels)\.json$/.test(path) || path.endsWith('/data/roads.bin') || path.includes('/data/ipr-3d/');
  const canceled = ['net::ERR_ABORTED', 'Load request cancelled'].includes(errorText);
  // Doložíme úplné opakování téhož souboru v téže relaci.
  if (entry && gameDownload && canceled) {
    const failure = {
      ...entry,
      canceledAt: performance.now(),
      webkitCanceled: smokeBrowser === 'webkit' && errorText === 'Load request cancelled',
      message: `${r.url()} ${errorText} (${entry.phase} → ${phase}, ${elapsed}, ${response}, zrušeno v ${(performance.now() / 1000).toFixed(1)} s běhu)`,
    };
    if (canVerifyCanceledDownload(failure)) {
      canceledDownloads.push(failure);
      return;
    }
  }
  const message = `request: ${r.url()} ${errorText} (${entry?.phase ?? '?'} → ${phase}, ${elapsed}, ${response})`;
  errors.push(message);
  console.error(message);
});

const supplementAttempts = new Map();
if (supplementProbe) {
  await page.route(url => isStartupSupplement(url.pathname), async route => {
    if (generation !== 0) return route.continue();
    const request = route.request(), { pathname } = new URL(request.url());
    const attempt = (supplementAttempts.get(pathname) ?? 0) + 1;
    supplementAttempts.set(pathname, attempt);
    if (attempt === 1 || supplementProbe === 'always') {
      // Lhůta 4 s patří aplikaci. První odpověď se k ní záměrně nedostane včas.
      await new Promise(resolve => setTimeout(resolve, 6000));
      if (request.failure()) return;
    }
    if (attempt === 2 && supplementProbe === 'empty') {
      return route.fulfill({ status: 200, json: {} });
    }
    await route.continue().catch(error => { if (!request.failure()) throw error; });
  });
}

let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const g = (fn, arg) => page.evaluate(fn, arg);
const verifyRoads = async () => {
  if (verifiedRoads.has(generation) ||
      !canceledDownloads.some(entry => entry.generation === generation && needsRoadRecovery(entry))) return;
  const state = await g(() => {
    const roads = window.game?.roads;
    return { edges: roads?.graph?.edgeCount ?? 0, roadTriangles: roads?.meshes.stats.triangles ?? 0 };
  });
  if (state.edges > 0 && state.roadTriangles > 0) {
    verifiedRoads.add(generation);
    console.log(`roads.bin (${phase}): graf a geometrie po přerušení ${JSON.stringify(state)}`);
  }
};
const checkSupplements = async () => {
  const supplements = await g(() => {
    const { routes } = window.game.transit;
    const paths = window.game.world.unlitPaths;
    return {
      rail: routes.filter(route => route.mode === 'rail' && route.variants.some(variant => variant.railOff?.length)).length,
      ferries: routes.filter(route => route.mode === 'ferry' && route.hours?.weekday?.length).length,
      paths: paths.size,
      lampPaths: window.game.city.lamps.darkPaths === paths,
    };
  });
  check(supplements.rail > 0 && supplements.ferries > 0 && supplements.paths > 0 && supplements.lampPaths,
    `doplňky startu (${phase}): ${JSON.stringify(supplements)}`);
};
// Zrušené čtení IPR hra zopakuje po odstupech z `iprRetry.mjs` (WebKit hlásí zrušení i opakování se zpožděním),
// proto čekáme na dva další pokusy od posledního zrušení. Ostatní stahování mají 6 s, celé čekání nejvýš 60 s.
const retryWait = failure => failure.pathname.includes('/data/ipr-3d/')
  ? IPR_RETRY_MS[0] + IPR_RETRY_MS[1] + 2 * IPR_ATTEMPT_MS : 6_000;
const waitForRetries = async (matches = () => true) => {
  const start = performance.now();
  const pending = () => canceledDownloads.filter(failure => matches(failure) && !recovered(failure));
  const due = failure => Math.max(start + 6_000, failure.canceledAt + retryWait(failure));
  await verifyRoads();
  while (performance.now() - start < 60_000 && pending().some(failure => performance.now() < due(failure))) {
    await page.waitForTimeout(100);
    await verifyRoads();
  }
};
/** počká na podmínku (softwarový WebGL běží jen pár snímků za sekundu) */
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 15_000 * T, polling: 100 }).catch(() => {});

try {
  const t0 = Date.now();
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  console.log(`načteno za ${((Date.now() - t0) / 1000).toFixed(1)} s (${url.href})`);
  phase = 'ovládání';
  await startGame(page, { input: 'mouse', force: true });
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 30_000 * T });
  if (supplementProbe) {
    for (const name of ['transit-osm', 'transit-ferries', 'unlit-paths']) {
      const canceled = canceledDownloads.filter(entry => entry.generation === 0 && entry.pathname.endsWith(`/data/${name}.json`));
      const attempts = [...supplementAttempts].find(([path]) => path.endsWith(`/data/${name}.json`))?.[1];
      check(attempts === 2 && canceled.length === (supplementProbe === 'always' ? 2 : 1) && canceled.every(entry => entry.status === null),
        `${name}.json: ${attempts ?? 0} pokusy, ${canceled.length} zrušené`);
    }
  }
  await checkSupplements();
  const spawn = await g(() => ({ pos: window.game.player.pos.toArray(), mode: window.game.player.mode }));
  check(spawn.mode === 'foot' && spawn.pos.every(Number.isFinite), `spawn ${spawn.pos.map((v) => v.toFixed(1)).join(', ')} (${spawn.mode})`);
  await page.screenshot({ path: `${out}/smoke-01-spawn.png` });

  // pohyb: drž W, dokud hráč neujde aspoň 3 m
  await page.keyboard.down('KeyW');
  const moved = await page.waitForFunction((p0) => {
    const p = window.game.player.pos;
    const d = Math.hypot(p.x - p0[0], p.z - p0[2]);
    return d > 3 && d;
  }, spawn.pos, { timeout: 20_000 * T, polling: 100 }).then((h) => h.jsonValue()).catch(() => 0);
  await page.keyboard.up('KeyW');
  check(moved > 3, `chůze: ${(+moved).toFixed(1)} m`);
  await page.screenshot({ path: `${out}/smoke-02-walk.png` });

  // mapa
  await page.keyboard.press('KeyM');
  await until(() => window.game.maps.bigOpen);
  check(await g(() => window.game.maps.bigOpen && !document.getElementById('bigmap').classList.contains('hidden')), 'mapa (M) otevřená');
  await page.screenshot({ path: `${out}/smoke-03-map.png` });
  await page.keyboard.press('Escape');
  await until(() => !window.game.maps.bigOpen);
  check(await g(() => !window.game.maps.bigOpen), 'mapa zavřená (Esc)');

  // telefon
  await page.keyboard.press('KeyP');
  await until(() => window.game.phone.open);
  check(await g(() => window.game.phone.open && document.querySelectorAll('#phone .app').length > 5), 'telefon (P) otevřený');
  // Telefon předává akci aplikacím popořadě; ta, která odpoví na cizí akci, zablokuje tlačítka všem za sebou.
  const greedy = await g(() => window.game.phone.extraApps.filter((x) => x.act?.('test:unknown', undefined, { root: document.getElementById('phone'), live: false })).map((x) => x.id));
  check(greedy.length === 0, greedy.length ? `aplikace spolkly cizí akci: ${greedy.join(', ')}` : 'aplikace telefonu nechávají cizí akce být');
  await page.screenshot({ path: `${out}/smoke-04-phone.png` });
  await page.keyboard.press('Escape');
  await until(() => !window.game.phone.open);
  check(await g(() => !window.game.phone.open), 'telefon zavřený (Esc)');

  // pauza a nastavení
  await page.keyboard.press('Escape');
  await until(() => window.game.paused);
  check(await g(() => window.game.paused && window.game.pauseMenu.open), 'pauza (Esc)');
  const day0 = await g(() => window.game.time.seconds);
  await page.click('#pause [data-act="settings"]');
  await until(() => window.game.settingsMenu.open && !!document.querySelector('#settings input[data-k="fov"]'));
  check(await g(() => window.game.settingsMenu.open && !!document.querySelector('#settings input[data-k="fov"]')), 'nastavení otevřené z pauzy');
  await page.screenshot({ path: `${out}/smoke-05-settings.png` });
  check(await g((d) => window.game.time.seconds === d, day0), 'herní čas v pauze stojí');
  await page.click('#settings [data-act="close"]');
  await page.click('#pause [data-act="resume"]');
  await until(() => !window.game.paused);
  check(await g(() => !window.game.paused), 'pokračování ve hře');
  const clock = await g(async () => {
    await window.game.waitSim(0.1);
    const [h, m, s] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Prague' }).split(':').map(Number);
    const d = Math.abs(window.game.time.seconds - (h * 3600 + m * 60 + s));
    return Math.min(d, 86400 - d);
  });
  check(clock < 3, `hodiny po pauze ukazují skutečný pražský čas (rozdíl ${clock.toFixed(1)} s)`);

  const tel = await g(() => window.game.telemetry.snapshot());
  console.log(`telemetrie: FPS ${tel.fps.toFixed(1)}, ⌀ ${tel.avgMs.toFixed(1)} ms, p95 ${tel.p95Ms.toFixed(1)} ms, draw ${tel.calls}, tris ${(tel.triangles / 1000).toFixed(0)}k, geometrie ${tel.geometries}, textury ${tel.textures}`);
  check(tel.frames > 0 && tel.calls > 0, 'telemetrie (window.game.telemetry)');
  // bez WEBGL_multi_draw (Firefox) kreslí BatchedMesh náhrada se seskupením instancí (src/core/multiDrawFallback.ts)
  const md = await g(() => ({ ...window.game.multiDrawFallback, ext: !!window.game.renderer.getContext().getExtension('WEBGL_multi_draw') }));
  console.log(`WEBGL_multi_draw: ${md.ext ? 'ano' : 'ne'}, náhrada ${md.active ? `zapnutá (ušetřeno ${md.skipped} kreslení, ${md.instanced} instančních)` : 'vypnutá'}`);
  check(md.active === !md.ext, 'náhrada multi_draw odpovídá prohlížeči');

  const tileErrors = await g(() => window.game.world.stats.errors);
  check(tileErrors === 0, `dlaždice světa bez chyb načítání (${tileErrors})`);

  // poškozený save (src/save/Save.ts, sanitizeSave): hra naběhne na místě startu s počátečními penězi. Zapisuje se
  // skriptem před načtením stránky, protože odcházející stránka při beforeunload ukládá.
  await page.addInitScript(() => localStorage.setItem('prague-life-save', JSON.stringify({
    v: 1, pos: [null, 'x'], heading: 'sever', money: 'tisíc', ticket: 5, photos: 5, time: { day: -1, seconds: 'poledne' },
    weather: { seed: 1, segs: 'x' }, attractions: { zoo: { pass: 3 }, lennon: { s: [null] } }, savedAt: 'včera',
  })));
  // Stejný start také v prostředí bez Pointer Lock API (např. tablet s myší).
  await page.addInitScript(() => Object.defineProperty(HTMLCanvasElement.prototype, 'requestPointerLock', { value: undefined }));
  // Graf a geometrie patří k této relaci, proto dokončení ověříme před jejím zahozením.
  if (!failed) await waitForRetries(failure => failure.generation === generation && needsRoadRecovery(failure));
  const t1 = Date.now();
  generation++;
  phase = 'obnovení stránky';
  await page.reload();
  phase = 'poškozený save';
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  console.log(`poškozený save: načteno za ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  check(await page.locator('#new-btn').count() === 1, 'poškozený save: tlačítka Pokračovat a Nový začátek');
  await startGame(page);
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 30_000 * T });
  await checkSupplements();
  const [sx, sz] = toLocal(SPAWN.lat, SPAWN.lon);
  const st = await g(() => ({ pos: window.game.player.pos.toArray(), money: window.game.economy.money, photos: window.game.photo.taken.size }));
  check(Math.hypot(st.pos[0] - sx, st.pos[2] - sz) < 5 && st.money === 1500 && st.photos === 0,
    `poškozený save: start na Staroměstském nám. (${st.pos.map((v) => v.toFixed(1)).join(', ')}), ${st.money} Kč, ${st.photos} fotek`);
  const yaw = await g(() => window.game.rig.yaw);
  await page.mouse.move(vw / 2, vh / 2);
  await page.mouse.down();
  await page.mouse.move(vw / 2 + 80, vh / 2);
  await page.mouse.up();
  const turned = await page.waitForFunction(y => Math.abs(window.game.rig.yaw - y) > 0.1, yaw,
    { timeout: 5000 }).then(() => true, () => false);
  check(turned, 'kamera reaguje na tažení myší bez pointer locku');
  // Otevření telefonu má zrušit roztažené gesto i bez pohybu myši v nabídce.
  await page.mouse.down();
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => window.game.phone.open);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.game.phone.open);
  const resumedYaw = await g(() => window.game.rig.yaw);
  await page.mouse.move(vw / 2, vh / 2);
  await page.mouse.up();
  await g(() => window.game.waitSim(0.1));
  check(Math.abs(await g(() => window.game.rig.yaw) - resumedYaw) < 0.01,
    'po zavření telefonu se staré tažení neobnoví');
  // Interiér má vlastní kolize: kamera i snímek musí běžet uvnitř i po návratu ven.
  await g(() => { const { x, z } = window.game.player.pos; window.game.interiors.enter('pub', 'Hospoda', x, z, 1); });
  await page.waitForFunction(() => window.game.interiors.scene && !window.game.fading, null, { timeout: 15_000 * T });
  const frames = await g(() => window.game.renderer.info.render.frame);
  await page.waitForFunction((n) => window.game.renderer.info.render.frame > n + 5, frames, { timeout: 15_000 * T });
  const arm = await g(() => window.game.camera.position.distanceTo(window.game.rig.target));
  check(arm > 0.5 && arm < 6, `kamera v interiéru drží u hráče (${arm.toFixed(1)} m)`);
  await g(() => { void window.game.interiors.exit(); });
  await page.waitForFunction(() => !window.game.interiors.scene && window.game.canTravel, null, { timeout: 15_000 * T });
  check(!await g(() => window.game.input.uiOpen), 'po odchodu z interiéru není rozhraní zablokované');

  // Živý denní spoj, bez čekání na jízdní řád. Jízdu podle návěstí ověřuje transit.mjs.
  await page.waitForFunction(() => window.game.transitSys.cars.some(
    (car) => car.kind === 'tram' && !car.line.route.night && car.mesh.visible,
  ), null, { timeout: 15_000 * T });
  const tram = await g(async () => {
    const game = window.game;
    const transit = game.transitSys;
    const car = transit.cars.find((car) => car.kind === 'tram' && !car.line.route.night && car.mesh.visible);
    if (!car) return null;
    transit.board(car);
    await game.waitSim(0.1);
    const riding = transit.riding === car && game.player.mode === 'transit';
    transit.exit(car);
    return { riding, onFoot: game.player.mode === 'foot', line: car.line.route.short };
  });
  check(tram?.riding && tram.onFoot, `tramvaj: nástup a výstup (linka ${tram?.line ?? '—'})`);

  await g(() => {
    const game = window.game;
    const station = game.transit.metroStations.find((station) => station.name === 'Můstek');
    if (!station) throw new Error('Chybí stanice Můstek');
    game.economy.buyTicket('24h');
    game.metro.openMenu(station);
  });
  await page.locator('#dialog .opts button:not(.secondary)').first().click();
  await page.waitForFunction(() => window.game.metro.scene && window.game.player.mode === 'cutscene', null, { timeout: 15_000 * T });
  const metroFrame = await g(() => window.game.renderer.info.render.frame);
  await page.waitForFunction((frame) => window.game.renderer.info.render.frame > frame, metroFrame, { timeout: 15_000 * T });
  check(await g(() => !!window.game.metro.scene), 'metro: výběr cíle a vykreslení jízdy');
} catch (e) {
  check(false, 'výjimka: ' + e.message);
  await page.screenshot({ path: `${out}/smoke-error.png` }).catch(() => {});
}

// Opakování po lhůtě hlaviček mohlo odstartovat těsně před koncem testu.
if (!failed) await waitForRetries();
const seconds = ms => `${(ms / 1000).toFixed(1)} s`;
for (const failure of canceledDownloads) {
  if (recovered(failure)) {
    const retry = completedDownloads.find(s => s.sequence > failure.sequence && s.generation === failure.generation && s.pathname === failure.pathname);
    console.log(`opakování uspělo: ${failure.pathname} (${seconds(retry.finishedAt - failure.canceledAt)} po zrušení; ${failure.message})`);
  } else errors.push(`přerušené stahování bez úspěšného opakování: ${failure.message}, čekáno ${seconds(performance.now() - failure.canceledAt)}`);
}
check(errors.length === 0, errors.length ? 'chyby a varování v konzoli:\n  ' + errors.join('\n  ') : 'bez chyb a varování v konzoli');
await browser.close();
process.exit(failed ? 1 : 0);
