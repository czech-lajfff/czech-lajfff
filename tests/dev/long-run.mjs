// Dlouhý běh hrou (#1214): automatická hra střídá chůzi, auto, MHD a interiér,
// mění den/noc i počasí a měří paměť JS a počty geometrií/textur.
//
// Použití:
//   GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//     node tests/dev/long-run.mjs [výstup] [--minutes=60] [--census]
// --census vypíše, komu patří geometrie na začátku a na konci (jen vývojový server; soupis sám
// zabírá paměť, proto čísla haldy ber z běhu bez něj).
// VIEWPORT=320x180 zmenší obraz pro Mesu (llvmpipe). --minutes=N je jen krátký test vývoje;
// kritérium 10.–60. minuty se kontroluje jen při plném běhu (minut >= 60).
//
// Plán po pětiminutových blocích: chůze, auto, MHD, interiér, chůze. Každý blok má jiné
// počasí a denní dobu (5 bloků = celý cyklus). Díky tomu jsou 10. a 60. minuta stejná fáze
// (chůze, stejné místo, stejné počasí a hodina), takže se dají přímo srovnat.
//
// Paměť JS se hodnotí mezi 10. a 60. minutou (růst nejvýš 10 %). Geometrie a textury se
// během první poloviny zvětší, jak se při návštěvě nových míst načtou modely památek a další
// sdílené geometrie (ty zůstávají globálně); trvalý růst (únik) se proto měří ve druhé
// polovině: medián 31.–40. a 51.–60. minuty nesmí vzrůst o víc než 10 % (nebo +20 kusů).
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { censusDiff, geometryCensus, installGeometryCensus } from './lib/geometry-census.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, soft } from '../lib/browser.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const CENSUS = args.includes('--census');
const minutesArg = args.find(arg => arg.startsWith('--minutes='));
const MINUTES = minutesArg ? Number(minutesArg.slice('--minutes='.length)) : 60;
if (!Number.isInteger(MINUTES) || MINUTES < 1) throw new Error('Neplatný parametr --minutes');
const out = args.find(arg => !arg.startsWith('--')) ?? 'test-results/long-run';
mkdirSync(out, { recursive: true });
const T = soft ? 4 : 1;

const ENVIRONMENTS = [
  { hour: 12, weather: 'clear' },
  { hour: 19, weather: 'rain' },
  { hour: 1, weather: 'fog' },
  { hour: 6, weather: 'snow' },
  { hour: 9, weather: 'wind' },
];
const MODES = ['walk', 'car', 'transit', 'interior', 'walk'];
const WALK_SPOTS = [[0, 0], [-30, 0], [-682, 119], [193, -526], [44, -597]];
// Bez hotelu: z pokoje bez zaplaceného noclehu simulace hráče hned vrátí ven (`Game.inBedroom`).
const INTERIORS = ['cafe', 'pub', 'restaurant', 'shop', 'gym', 'museum', 'bank', 'mall'];

const browser = await launchBrowser({
  longRun: true,
  args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
});
const errors = [];
const warnings = [];
const startedAt = Date.now();
let reportWritten = false;
let width = 0, height = 0, quality = 'low';
let pageCrashed = null;
let signalCrash = null;
const crashSignal = new Promise(resolve => { signalCrash = resolve; });
try {
  console.log('prohlížeč:', describe(browser));
  [width, height] = (process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
  quality = process.env.LONG_RUN_QUALITY ?? 'low';
  const page = await browser.newPage({ viewport: { width, height }, locale: 'cs-CZ' });
  page.setDefaultTimeout(180_000 * T);
  const markCrash = (message) => {
    if (pageCrashed) return;
    pageCrashed = new Error(message);
    signalCrash(pageCrashed);
  };
  // Playwright může při pádu stránky nechat rozpracované evaluate viset; všechny čekající
  // operace proto ukončí signál pádu, aby se zapsal report a skript nespadl v tichosti.
  const withCrash = (promise) => pageCrashed
    ? Promise.reject(pageCrashed)
    : Promise.race([promise, crashSignal.then(error => { throw error; })]);
  page.on('pageerror', error => {
    errors.push('pageerror: ' + error.message);
    console.error('CHYBA pageerror:', error.message);
  });
  page.on('console', message => {
    if (message.type() === 'error') {
      errors.push('console.error: ' + message.text());
      console.error('CHYBA console.error:', message.text());
    } else if (message.type() === 'warning') {
      warnings.push(message.text());
    }
  });
  page.on('crash', () => {
    const message = 'stránka prohlížeče spadla';
    errors.push('page crash: ' + message);
    console.error('CHYBA page crash: ' + message);
    markCrash('Stránka prohlížeče spadla');
  });
  await page.addInitScript(() => {
    window.__longRunUnhandled = [];
    addEventListener('unhandledrejection', event => {
      window.__longRunUnhandled.push('unhandledrejection: ' + String(event.reason?.message ?? event.reason));
    });
  });
  const ev = (fn, arg) => withCrash(page.evaluate(fn, arg));
  const waitFor = (fn, arg, options) => withCrash(page.waitForFunction(fn, arg, options));
  const url = gameUrl();
  url.searchParams.set('quality', quality);
  await fixClock(page, [2026, 12, 10, 11]);
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 * T });
  await waitGameProgress(page, { timeout: 120_000 * T });
  await clearWeather(page);
  await ev(() => {
    const g = window.game;
    g.time.setDate(2026, 12, 10);
    g.time.seconds = 12 * 3600;
    g.economy.money = 100_000;
    g.player.spawn(0, 0, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await waitFor(() => {
    const g = window.game, p = g.player.pos;
    return g.world.missingAround(p.x, p.z).missing === 0;
  }, null, { timeout: 180_000 * T });

  // každý pohyb v peněžence hned, jak ho hra zapíše (log je nejnovější napřed a ořezává se)
  await ev(() => {
    const g = window.game, moves = window.__moves = [], log = g.economy.log, unshift = log.unshift;
    Object.defineProperty(log, 'unshift', { configurable: true, value(...rows) {
      for (const r of rows) moves.push({ t: r.t, label: r.label, amount: r.amount, balance: g.economy.money });
      return unshift.apply(this, rows);
    } });
  });

  const simNow = () => ev(() => window.game.simTime);
  const waitSim = async (seconds) => {
    if (seconds <= 0.001) return;
    await withCrash(page.evaluate(seconds => new Promise((resolve, reject) => {
      const g = window.game;
      if (!g?.started) { reject(new Error('Hra neběží')); return; }
      let done = false;
      const finish = (error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(poll);
        if (error) reject(error); else resolve();
      };
      const timer = setTimeout(() => finish(new Error(`waitSim(${seconds}) překročil limit`)), Math.max(60_000, seconds * 12_000));
      const poll = setInterval(() => {
        if (g.crashed || document.querySelector('#crash:not(.hidden)')) finish(new Error('Pád hry během čekání'));
      }, 500);
      g.waitSim(seconds).then(() => finish(), error => finish(error));
    }), seconds));
  };
  // Po malých krocích simulovaného času, aby se pád nebo obrazovka pádu zachytily hned.
  const waitSimTo = async (target) => {
    let now = await simNow();
    while (target > now + 0.01) {
      await waitSim(Math.min(5, target - now));
      now = await simNow();
    }
  };
  const clearVirtual = () => ev(() => {
    const g = window.game;
    for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space']) g.input.setVirtual(code, 0);
    if (window.__longRunSteer) { clearInterval(window.__longRunSteer); delete window.__longRunSteer; }
  });

  async function setEnvironment(environment) {
    await ev(({ hour, weather }) => {
      const g = window.game;
      g.time.seconds = hour * 3600;
      g.city.weather.force(weather, 12, true);
      if (weather === 'rain') { g.city.weather.wet = 0.8; g.city.weather.snowCover = 0; }
      else if (weather === 'snow') { g.city.weather.snowCover = 0.5; g.city.weather.wet = 0; }
      else { g.city.weather.wet = 0; g.city.weather.snowCover = 0; }
    }, environment);
  }

  async function prepareWalk(block) {
    const [x, z] = WALK_SPOTS[block % WALK_SPOTS.length];
    await ev(({ x, z }) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      g.input.setVirtual('KeyW', 1);
      window.__longRunSteer = setInterval(() => { window.game.rig.yaw += 0.55; }, 4000);
    }, { x, z });
  }

  async function prepareCar() {
    const ok = await ev(async () => {
      const g = window.game;
      const { driveClear } = await import('/tests/dev/lib/scenario-car-clear.mjs');
      const cars = g.vehicles.vehicles.filter(v => v.kind === 'car' && !v.occupied && !v.queueOnly);
      let vehicle = null;
      for (const candidate of cars.slice(0, 30)) if (await driveClear(g, candidate)) { vehicle = candidate; break; }
      if (!vehicle) vehicle = cars[0] ?? null;
      if (!vehicle) {
        g.player.godMode = true;
        vehicle = g.vehicles.summonGodVehicle('car');
        g.player.godMode = false;
      }
      if (!vehicle) return false;
      const fx = vehicle.pos.x + Math.sin(vehicle.heading + Math.PI / 2) * 2.5;
      const fz = vehicle.pos.z + Math.cos(vehicle.heading + Math.PI / 2) * 2.5;
      g.player.spawn(fx, fz, Math.atan2(vehicle.pos.x - fx, vehicle.pos.z - fz));
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      // jízda bez řízení bourá a platí škody a pokuty: peněženku před nástupem doplnit, doplnění zapsat zvlášť
      const before = g.economy.money;
      g.economy.money = 100_000;
      window.__moves.push({ t: g.time.format(), label: 'test: doplněno před nástupem', amount: 100_000 - before, balance: 100_000, test: true });
      const notes = [], notify = g.hud.notify;
      g.hud.notify = function (text, ...rest) { notes.push(text); return notify.call(this, text, ...rest); };
      g.vehicles.enter(vehicle);
      g.hud.notify = notify;
      if (g.vehicles.current !== vehicle) {
        return { notes, before, mode: g.player.mode, outdoors: g.outdoors, drunk: g.vehicles.tooDrunk(), money: g.economy.money,
          licenseBan: g.vehicles.licenseBanActive(), driverPoints: g.roads.driverPoints.state,
          distance: Math.hypot(vehicle.pos.x - g.player.pos.x, vehicle.pos.z - g.player.pos.z),
          vehicle: { kind: vehicle.kind, occupied: vehicle.occupied, queueOnly: vehicle.queueOnly, paid: vehicle.paid } };
      }
      g.input.setVirtual('KeyW', 0.55);
      return true;
    });
    if (ok !== true) throw new Error('Nepodařilo se nastoupit do auta: ' + JSON.stringify(ok));
  }

  async function prepareTransit() {
    const ok = await ev(() => {
      const g = window.game;
      const cars = g.transitSys.cars.filter(c => !c.temp && (c.kind === 'tram' || c.kind === 'bus' || c.kind === 'trolleybus'));
      const car = cars.find(c => c.kind === 'tram') ?? cars[0];
      if (!car) return false;
      g.transitSys.board(car);
      return g.player.mode === 'transit';
    });
    if (!ok) throw new Error('Nepodařilo se nastoupit do MHD');
  }

  async function prepareInterior(block, minute) {
    const type = INTERIORS[block % INTERIORS.length];
    await ev(({ type, seed }) => {
      const g = window.game;
      g.player.spawn(0, 0, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      g.interiors.enter(type, `Dlouhý běh ${type}`, 0, 0, seed);
    }, { type, seed: 100 + minute });
    await waitFor(() => !!window.game.interiors.scene && !window.game.fading,
      null, { timeout: 180_000 * T });
  }

  async function cleanup(mode) {
    await clearVirtual();
    if (mode === 'car') {
      if (!(await ev(() => !!window.game.vehicles.current))) return;
      await ev(() => {
        const g = window.game, v = g.vehicles.current;
        if (v) { v.speed = 0; g.vehicles.tryExit(); }
      });
      if (await ev(() => !!window.game.vehicles.current)) {
        await waitSim(0.4);
        await ev(() => { const g = window.game; if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); } });
      }
      if (await ev(() => !!window.game.vehicles.current)) throw new Error('Nepodařilo se vystoupit z auta');
    } else if (mode === 'transit') {
      await ev(() => {
        const g = window.game, car = g.transitSys.riding;
        if (car) g.transitSys.exit(car);
      });
    } else if (mode === 'interior') {
      if (!(await ev(() => !!window.game.interiors.scene))) return;
      await ev(() => window.game.interiors.exit());
      await waitFor(() => window.game.outdoors && !window.game.interiors.scene && !window.game.fading,
        null, { timeout: 180_000 * T });
    }
  }

  async function sample(minute, playedMode, environment) {
    const data = await ev(() => {
      const g = window.game;
      if (typeof window.gc === 'function') window.gc();
      const memory = performance.memory;
      const crash = document.querySelector('#crash:not(.hidden)');
      return {
        simTime: g.simTime,
        heapUsed: memory?.usedJSHeapSize ?? null,
        heapTotal: memory?.totalJSHeapSize ?? null,
        heapLimit: memory?.jsHeapSizeLimit ?? null,
        geometries: g.renderer.info.memory.geometries,
        textures: g.renderer.info.memory.textures,
        programs: g.renderer.info.programs?.length ?? null,
        calls: g.renderer.info.render.calls,
        triangles: g.renderer.info.render.triangles,
        tiles: g.world.tiles.size,
        mode: g.player.mode,
        hour: g.time.hour,
        weather: g.city.weather.type,
        paused: g.paused,
        crashed: !!g.crashed,
        crashScreen: !!crash,
        crashText: crash?.textContent?.slice(0, 160) ?? '',
        unhandled: window.__longRunUnhandled?.splice(0) ?? [],
      };
    });
    for (const message of data.unhandled) {
      errors.push(message);
      console.error('CHYBA ' + message);
    }
    delete data.unhandled;
    return {
      minute,
      playedMode,
      environment: `${environment.hour}h ${environment.weather}`,
      realSeconds: Math.round((Date.now() - startedAt) / 1000),
      errors: errors.length,
      warnings: warnings.length,
      ...data,
    };
  }

  let censusStart = null;
  if (CENSUS) {
    try {
      await withCrash(installGeometryCensus(page));
      censusStart = await withCrash(geometryCensus(page));
    } catch (error) {
      console.warn('Soupis geometrií se nepodařilo zapnout, měřím bez něj:', error.message);
    }
  }
  const moves = [], censusSteps = [];
  const collectMoves = async (minute) => {
    for (const row of await withCrash(page.evaluate(() => window.__moves.splice(0))).catch(() => [])) {
      moves.push({ minute, ...row });
      console.log(`  peníze ${row.t}: ${row.amount} Kč, ${row.label}, zůstatek ${row.balance} Kč`);
    }
  };
  const startSim = await simNow();
  const samples = [];
  let baseline = null;
  let final = null;
  let failed = false;
  console.log(`start: ${MINUTES} min, ${width}x${height}, kvalita ${quality}, T=${T}`);
  for (let minute = 1; minute <= MINUTES; minute++) {
    const block = Math.floor((minute - 1) / 5);
    const mode = MODES[(minute - 1) % MODES.length];
    const environment = ENVIRONMENTS[block % ENVIRONMENTS.length];
    const target = startSim + minute * 60;
    let minuteError = null;
    try {
      if ((minute - 1) % 5 === 0) await setEnvironment(environment);
      if (mode === 'walk') await prepareWalk(block);
      else if (mode === 'car') {
        await prepareCar();
        await waitSim(8);
        await ev(() => window.game.input.setVirtual('KeyW', 0));
      } else if (mode === 'transit') await prepareTransit();
      else await prepareInterior(block, minute);
      await waitSimTo(target);
    } catch (error) {
      minuteError = error;
      const message = `minuta ${minute} (${mode}): ${error?.message ?? error}`;
      errors.push(message);
      console.error('CHYBA ' + message);
    } finally {
      try {
        await cleanup(mode);
      } catch (error) {
        const message = `úklid minuty ${minute} (${mode}): ${error?.message ?? error}`;
        errors.push(message);
        console.error('CHYBA ' + message);
        if (!minuteError) minuteError = error;
      }
    }
    let current;
    try {
      current = await sample(minute, mode, environment);
    } catch (error) {
      const message = `vzorek minuty ${minute}: ${error?.message ?? error}`;
      errors.push(message);
      console.error('CHYBA ' + message);
      current = {
        minute, playedMode: mode, environment: `${environment.hour}h ${environment.weather}`,
        realSeconds: Math.round((Date.now() - startedAt) / 1000), errors: errors.length, warnings: warnings.length,
        simTime: null, heapUsed: null, heapTotal: null, heapLimit: null,
        geometries: null, textures: null, programs: null, calls: null, triangles: null, tiles: null,
        mode: null, hour: environment.hour, weather: environment.weather, paused: null,
        crashed: true, crashScreen: true, crashText: message, sampleError: message,
      };
      failed = true;
    }
    samples.push(current);
    await collectMoves(minute);
    // po pětiminutových blocích: rostou skupiny geometrií i po zahřátí, nebo se ustálí?
    if (censusStart && minute % 5 === 0) {
      const step = await withCrash(geometryCensus(page)).catch(() => null);
      if (step) {
        censusSteps.push({ minute, ...step });
        const count = (name) => Object.entries(step.groups).filter(([key]) => key.startsWith(name)).reduce((sum, [, n]) => sum + n, 0);
        console.log(`  soupis: celkem ${step.total}, transit-static ${count('transit/transit-static')}, btile ${count('buildings/btile')}, silnice ${count('roads/roads')}, dlaždic ${step.tiles}`);
      }
    }
    if (minute === 10) baseline = current;
    if (minute === MINUTES) final = current;
    const heap = current.heapUsed === null ? 'n/a' : (current.heapUsed / 1048576).toFixed(1) + ' MiB';
    console.log(`minuta ${String(minute).padStart(2)}/${MINUTES} ${mode.padEnd(8)} ${heap.padStart(10)} geo ${current.geometries} tex ${current.textures} tiles ${current.tiles} ${current.hour}h ${current.weather} chyby ${current.errors} pád ${current.crashScreen || current.crashed ? 'ANO' : 'ne'}`);
    if (current.crashScreen || current.crashed) {
      failed = true;
      console.error('PÁD HRY:', current.crashText || 'g.crashed=true');
    }
    if (minuteError || current.crashScreen || current.crashed) {
      failed = true;
      break;
    }
  }

  const censusEnd = censusStart && await withCrash(geometryCensus(page)).catch(() => null);
  if (censusEnd) {
    console.log(`geometrie podle vlastníka, začátek ${censusStart.total} (${censusStart.tiles} dlaždic, ${censusStart.hour} h) → konec ${censusEnd.total} (${censusEnd.tiles} dlaždic, ${censusEnd.hour} h):`);
    for (const [key, a, b] of censusDiff(censusStart, censusEnd).slice(0, 25)) console.log(`  ${a} → ${b}  ${key}`);
  }

  const full = MINUTES >= 60;
  const median = (values) => {
    const nums = values.filter(value => typeof value === 'number').sort((a, b) => a - b);
    if (!nums.length) return null;
    const mid = Math.floor(nums.length / 2);
    return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  };
  const memoryAvailable = typeof baseline?.heapUsed === 'number' && typeof final?.heapUsed === 'number';
  const heapGrowth = memoryAvailable ? (final.heapUsed - baseline.heapUsed) / baseline.heapUsed : null;
  const heapOk = !full || (memoryAvailable && heapGrowth !== null && heapGrowth <= 0.10);
  // Druhá polovina běhu po zahřátí (globální modely památek apod.): stabilní úroveň místo trvalého růstu.
  const midStart = Math.max(31, MINUTES - 29), midEnd = midStart + 9, tailStart = MINUTES - 9;
  const midWindow = samples.filter(s => s.minute >= midStart && s.minute <= midEnd);
  const tailWindow = samples.filter(s => s.minute >= tailStart && s.minute <= MINUTES);
  const stableWindows = midWindow.length === 10 && tailWindow.length === 10;
  const geometryMid = median(midWindow.map(s => s.geometries));
  const geometryTail = median(tailWindow.map(s => s.geometries));
  const textureMid = median(midWindow.map(s => s.textures));
  const textureTail = median(tailWindow.map(s => s.textures));
  const stableOk = (mid, tail) => mid !== null && tail !== null && tail <= Math.max(mid * 1.10, mid + 20);
  const geometryOk = !full || (stableWindows && stableOk(geometryMid, geometryTail));
  const textureOk = !full || (stableWindows && stableOk(textureMid, textureTail));
  const crashScreens = samples.filter(s => s.crashScreen || s.crashed).length;
  const passed = !failed && crashScreens === 0 && errors.length === 0 && heapOk && geometryOk && textureOk;
  const checks = {
    full,
    errors: errors.length,
    warnings: warnings.length,
    crashScreens,
    heapAvailable: memoryAvailable,
    heapBaseline: baseline?.heapUsed ?? null,
    heapFinal: final?.heapUsed ?? null,
    heapGrowthPercent: heapGrowth === null ? null : heapGrowth * 100,
    heapLimitPercent: 10,
    heapOk,
    geometryBaseline: baseline?.geometries ?? null,
    geometryFinal: final?.geometries ?? null,
    geometryMidStart: midStart,
    geometryMidEnd: midEnd,
    geometryMidMedian: geometryMid,
    geometryTailStart: tailStart,
    geometryTailEnd: MINUTES,
    geometryTailMedian: geometryTail,
    geometryOk,
    textureBaseline: baseline?.textures ?? null,
    textureFinal: final?.textures ?? null,
    textureMidMedian: textureMid,
    textureTailMedian: textureTail,
    textureOk,
    passed,
  };
  // stržené peníze podle důvodu; doplňování testem se nepočítá
  const charged = {};
  for (const row of moves) {
    if (row.test || row.amount >= 0) continue;
    const sum = charged[row.label] ??= { count: 0, amount: 0 };
    sum.count++;
    sum.amount -= row.amount;
  }
  const report = {
    issue: 1214, minutes: MINUTES, full, width, height, quality,
    browser: describe(browser), startSim, realSeconds: Math.round((Date.now() - startedAt) / 1000),
    samples, checks, errors, warnings, money: { moves, charged },
    geometries: { start: censusStart, steps: censusSteps, end: censusEnd },
  };
  const reportPath = join(out, 'long-run-report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  reportWritten = true;
  console.log('--- SOUHRN ---');
  console.log(`chyby konzole: ${errors.length}, varování: ${warnings.length}, obrazovky pádu: ${crashScreens}`);
  if (memoryAvailable) {
    console.log(`paměť JS 10→${MINUTES} min: ${(baseline.heapUsed / 1048576).toFixed(1)} → ${(final.heapUsed / 1048576).toFixed(1)} MiB (${heapGrowth >= 0 ? '+' : ''}${(heapGrowth * 100).toFixed(1)} %, limit +10 %)`);
  } else {
    console.log('paměť JS: chybí vzorek 10. a koncové minuty' + (full ? ' (SELHALO)' : ' (zkrácený běh)'));
  }
  if (baseline && final && baseline.geometries != null && final.geometries != null) {
    const fmt = value => value === null ? 'n/a' : Number.isInteger(value) ? String(value) : value.toFixed(1);
    console.log(`geometrie 10→${MINUTES} min: ${baseline.geometries} → ${final.geometries} (střed ${midStart}–${midEnd} ${fmt(geometryMid)}, konec ${tailStart}–${MINUTES} ${fmt(geometryTail)}, limit +10 % / +20), textury: ${baseline.textures} → ${final.textures} (${fmt(textureMid)} → ${fmt(textureTail)})`);
  }
  console.log('stržené peníze podle důvodu:', Object.keys(charged).length ? '' : 'nic');
  for (const [label, { count, amount }] of Object.entries(charged).sort((a, b) => b[1].amount - a[1].amount)) console.log(`  ${amount} Kč (${count}×) ${label}`);
  console.log(`report: ${reportPath}`);
  console.log(`VÝSLEDEK: ${passed ? 'PROŠLO' : 'SELHALO'}${full ? '' : ' (zkrácený běh, kritérium 10–60 min se nekontroluje)'}`);
  if (!passed) process.exitCode = 1;
} catch (error) {
  errors.push('běh: ' + (error?.message ?? String(error)));
  console.error('CHYBA běhu:', error?.message ?? error);
  if (!reportWritten) {
    const reportPath = join(out, 'long-run-report.json');
    writeFileSync(reportPath, JSON.stringify({
      issue: 1214, minutes: MINUTES, full: MINUTES >= 60, width, height, quality,
      browser: describe(browser), realSeconds: Math.round((Date.now() - startedAt) / 1000),
      samples: [], checks: { passed: false }, errors, warnings,
    }, null, 2));
    console.log('report:', reportPath);
  }
  process.exitCode = 1;
} finally {
  try { await browser.close(); } catch { /* prohlížeč už může být zavřený */ }
}
