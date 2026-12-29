// Paměť MHD (#1214): 20× stejná smyčka nástup, krátká jízda, výstup, jízda metrem
// a přesun mezi dvěma vzdálenými místy (Nádraží Holešovice ↔ Hlavní nádraží).
// Po prvních pěti smyčkách nesmí trvale růst renderer.info.memory, živé WebGL buffery,
// počty instancí dávek ani velikosti map systémů MHD (dlaždice vedení, zastávky, lidé).
//
// Použití: GAME_URL=http://127.0.0.1:5173/ PW_GL=mesa xvfb-run -a node tests/dev/transit-memory.mjs
//          [--rounds=20] [--warmup=5] [--report-only] [--out=test-results/transit-memory]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, describe, gameUrl, launchBrowser, soft } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const ROUNDS = Number(opt('rounds', '20'));
const WARMUP = Number(opt('warmup', '5'));
const REPORT_ONLY = args.includes('--report-only');
const OUT = opt('out', 'test-results/transit-memory');
const T = soft ? 4 : 1;
if (!Number.isInteger(ROUNDS) || ROUNDS <= 0 || !Number.isInteger(WARMUP) || WARMUP < 0 || WARMUP >= ROUNDS) {
  throw new Error('Neplatné --rounds/--warmup');
}
mkdirSync(OUT, { recursive: true });

// Kanonická místa u zastávek tramvají/metra (nedaleko vlakových nádraží): dlaždice s vedením,
// označníky, lidmi na zastávkách a obě vzdálená od sebe přes tři kilometry.
const A = { name: 'Nádraží Holešovice', x: 1344 + 4, z: -2392 + 4, heading: 0.4 };
const B = { name: 'Hlavní nádraží', x: 918 + 4, z: 445 + 4, heading: -0.6 };

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(180_000 * T);
  const errors = [];
  page.on('pageerror', (error) => { errors.push(`pageerror: ${error.message}`); console.error('CHYBA pageerror:', error.message); });
  page.on('console', (message) => {
    if (message.type() === 'error') { errors.push(`console: ${message.text()}`); console.error('CHYBA console.error:', message.text()); }
  });
  // Živé handle WebGL bufferů a textur: renderer.info.memory nepozná instancované buffery,
  // které třída zapomněla uvolnit při dispose() (InstancedMesh.dispose není volané).
  await page.addInitScript(() => {
    const proto = (window.WebGL2RenderingContext || window.WebGLRenderingContext)?.prototype;
    if (!proto || proto.__memoryProbe) return;
    proto.__memoryProbe = true;
    const live = { buffers: new Set(), textures: new Set() };
    window.__glLive = live;
    for (const [create, del, key] of [
      ['createBuffer', 'deleteBuffer', 'buffers'],
      ['createTexture', 'deleteTexture', 'textures'],
    ]) {
      const make = proto[create], drop = proto[del];
      if (typeof make !== 'function' || typeof drop !== 'function') continue;
      proto[create] = function (...a) { const out = make.apply(this, a); if (out) live[key].add(out); return out; };
      proto[del] = function (out) { if (out) live[key].delete(out); return drop.call(this, out); };
    }
  });
  await fixClock(page, [2026, 6, 15, 10]);
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { ready: false });
  // Na pomalém stroji nečekáme na počet snímků v okně: hra běží, jakmile started
  // a game.simTime roste mezi dvěma vzorky (startGame záměrně s ready: false).
  await page.waitForFunction(() => {
    const g = window.game;
    if (g?.started !== true || !Number.isFinite(g.simTime)) return false;
    const prev = window.__transitMemorySim;
    window.__transitMemorySim = g.simTime;
    return prev !== undefined && g.simTime > prev;
  }, null, { timeout: 180_000 * T, polling: 100 });
  await page.waitForFunction(() => {
    const g = window.game;
    return g?.world?.lodDone && g.world.stats.farMs > 0 && !!g.roads?.graph;
  }, null, { timeout: 180_000 * T });

  await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 12 * 3600;
    g.time.paused = true;
    g.city.realWeather = false;
    g.city.weather.force('clear', 48, true);
    g.city.weather.wet = 0;
    g.city.weather.snowCover = 0;
    g.economy.money = 100000;
    g.economy.buyTicket('24h');
    g.hud.notify = () => {};
    window.__i18n = await import('/src/i18n/index.ts');
    await window.__i18n.ensureLanguage('en');
  });

  /** přesun na místo, dočkání dlaždic a ustálení (0,8 s simulace) */
  const goTo = async (spot, settle = 0.8) => {
    await page.evaluate(({ x, z, heading }) => {
      const g = window.game;
      g.hud.closeDialog();
      g.player.mode = 'foot';
      g.player.setVisible(true);
      g.player.spawn(x, z, heading);
      g.rig.target.copy(g.player.pos);
      g.rig.yaw = heading;
      g.rig.pitch = 0.08;
      g.rig.snap?.();
    }, spot);
    await page.waitForFunction(({ x, z }) => {
      const g = window.game, w = g.world;
      return w.isAreaLoaded(x, z, w.loadRadius) && w.pendingApply === 0 && w.lodDone;
    }, spot, { timeout: 180_000 * T });
    await waitForSim(page, settle, Math.max(30_000, (settle) * 6000) * T);
  };

  const snapshot = () => page.evaluate(() => {
    const g = window.game, t = g.transitSys, m = g.metro;
    const size = (value) => value instanceof Map || value instanceof Set ? value.size : 0;
    const len = (value) => Array.isArray(value) ? value.length : 0;
    const overhead = t.overhead;
    return {
      renderer: {
        geometries: g.renderer.info.memory.geometries,
        textures: g.renderer.info.memory.textures,
        programs: g.renderer.info.programs?.length ?? 0,
      },
      gl: {
        buffers: window.__glLive?.buffers.size ?? -1,
        textures: window.__glLive?.textures.size ?? -1,
      },
      transit: {
        lines: t.lines.length,
        cars: t.cars.length,
        tempCars: t.cars.filter((c) => c.temp).length,
        groupChildren: t.group.children.length,
        bodyOf: size(t.bodyOf),
        bodyGeo: size(t.bodyGeo),
        busGeos: size(t.busGeos),
        lineOn: size(t.lineOn),
        railSeen: t.railSeen.reduce((n, columns) => n + columns.size, 0),
        signCells: size(t.signs.cells),
        stopPieces: len(t.stopProps.pieces),
        statics: t.statics.children.length,
        stops: t.stops.length,
        ferryStops: t.ferryStops.length,
        railPoints: t.railPoints.length,
        nightStops: t.nightStops.length,
        onRide: t.onRide.length,
        bodiesInstances: t.bodies.instances,
        bodiesMeshInstances: t.bodies.mesh.instanceCount,
        bodiesMeshMax: t.bodies.mesh.maxInstanceCount,
        bodiesBatchGeometries: t.bodies.geometries,
        trainInstances: t.trainBodies.instances,
        trainMeshInstances: t.trainBodies.mesh.instanceCount,
        trainMeshMax: t.trainBodies.mesh.maxInstanceCount,
        trainBatchGeometries: t.trainBodies.geometries,
      },
      overhead: {
        tiles: size(overhead.tiles),
        nearby: size(overhead.nearby),
        selectorPairs: size(overhead.selector?.pairs),
        wireCapacity: overhead.wirePos.array.length,
        poles: overhead.poles.count,
      },
      metro: {
        scene: m.scene ? 1 : 0,
        riding: m.ride ? 1 : 0,
        passengers: m.passengers.size,
        passengerPeople: m.passengerPeople.slots.n,
        passengerMeshInstances: m.passengerPeople.mesh.instanceCount,
        passengerMeshParent: m.passengerPeople.mesh.parent ? 1 : 0,
        sceneAttached: g.scene.children.includes(m.group) ? 1 : 0,
      },
      people: {
        all: g.people.count,
        slots: g.people.slots.n,
        meshInstances: g.people.mesh.instanceCount,
        meshMax: g.people.mesh.maxInstanceCount,
        slotsCap: g.people.slots.cap,
        stopPeople: g.stopPeople.group.size,
        stopActive: size(g.stopPeople.active),
        stopPlatforms: size(g.stopPeople.grid),
        stopByLine: size(g.stopPeople.byLine),
        cabins: size(g.cabinPeople.cabins),
        funicularFigures: size(g.funicularDuty.passengerFigures),
        ferryRiders: len(g.ferryDriver.passengers.riders),
      },
      world: {
        tiles: size(g.world.tiles),
        tileLoadedListeners: len(g.world.onTileLoaded),
        tileUnloadedListeners: len(g.world.onTileUnloaded),
        parkingListeners: len(g.world.onParkingChanged),
        i18nListeners: g.i18n?.onLanguageChange?.length ?? window.__i18n?.onLanguageChange?.length ?? -1,
      },
    };
  });

  // Smyčka: vlak (dočasný vůz + cedule), metro (celá scéna), přesun B → A, změna jazyka.
  const round = async () => {
    const train = await page.evaluate(async () => {
      const g = window.game, t = g.transitSys;
      g.hud.closeDialog();
      const station = g.transit.railStations.find((s) => s.name === 'Praha-Holešovice');
      const dep = t.upcoming(station, 12).find((d) => d.ride);
      if (!dep) throw new Error('Praha-Holešovice: žádný odjíždějící vlak');
      const { line, from } = dep.ride;
      const car = t.rideTrain(dep.t, line, from, from + 1);
      if (!car || t.riding !== car) throw new Error('nástup do vlaku selhal');
      await g.waitSim(0.1); // cedule i geometrie se stihnou vykreslit
      car.dwell = 0;
      await g.waitSim(0.6);
      if (!(car.s > line.stopS[from] + 0.05)) throw new Error('vlak se nerozjel: ' + (car.s - line.stopS[from]));
      t.exit(car);
      await g.waitSim(0.05);
      if (t.riding || t.cars.includes(car) || t.cars.some((c) => c.temp)) throw new Error('dočasný vlak zůstal v soupravě');
      return { line: dep.short, moved: +(car.s - line.stopS[from]).toFixed(2) };
    });

    const metro = await page.evaluate(async () => {
      const g = window.game;
      g.hud.closeDialog();
      const from = g.transit.metroStations.find((s) => s.name === 'Nádraží Holešovice');
      const to = g.transit.metroStations.find((s) => s.name === 'Hlavní nádraží');
      if (!from || !to) throw new Error('chybí stanice metra');
      g.metro.start(from, to, g.metro.route(from, to));
      return { from: from.name, to: to.name };
    });
    await page.waitForFunction(() => {
      const g = window.game;
      return !!g.metro.scene && !!g.metro.ride && g.player.mode === 'cutscene' && !g.fading;
    }, null, { timeout: 60_000 * T });
    await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000) * T); // scéna se vykreslí včetně instancovaných sítí
    await page.evaluate(() => window.game.metro.update(60)); // dokončí cutscénu stejnou cestou jako čas
    await page.waitForFunction(() => {
      const g = window.game;
      return !g.metro.scene && !g.metro.ride && g.player.mode === 'foot' && !g.fading;
    }, null, { timeout: 60_000 * T });

    await goTo(B, 0.5); // vzdálené místo B: plné dlaždice, vedení, označníky
    await goTo(A, 0.9); // zpět na A: dlaždice B se uvolní (onTileUnloaded)
    await page.evaluate(() => {
      window.__i18n.setLanguage('en');
      window.__i18n.setLanguage('cs');
    });
    await waitForSim(page, 0.05, Math.max(30_000, (0.05) * 6000) * T);
    const data = await snapshot();
    return { train, metro };
  };

  const flatten = (value, prefix = '', out = {}) => {
    for (const [key, item] of Object.entries(value)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (item && typeof item === 'object' && !Array.isArray(item)) flatten(item, path, out);
      else if (typeof item === 'number' && Number.isFinite(item)) out[path] = item;
    }
    return out;
  };
  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const m = sorted.length >> 1;
    return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
  };
  const analyze = (series) => {
    const failures = [];
    const rows = [];
    const keys = Object.keys(series[0].flat);
    for (const key of keys) {
      const values = series.map((s) => s.flat[key]);
      const tested = values.slice(WARMUP);
      const half = Math.max(1, Math.min(5, Math.floor(tested.length / 2)));
      const earlyWindow = tested.slice(0, half);
      const lateWindow = tested.slice(-half);
      const early = median(earlyWindow);
      const late = median(lateWindow);
      const baseMax = Math.max(...earlyWindow);
      const tolerance = Math.max(2, Math.ceil(Math.max(Math.abs(early), Math.abs(late)) * 0.005));
      const growth = late - early;
      const fail = !REPORT_ONLY && late > baseMax + tolerance && late > early + tolerance;
      if (fail) failures.push({ key, early, baseMax, late, growth, tolerance, values });
      if (values.some((v) => v !== values[0]) || fail) rows.push({ key, values, early, baseMax, late, growth, tolerance, fail });
    }
    return { rows, failures };
  };

  await goTo(A, 0.9);
  const series = [];
  const startedAt = Date.now();
  for (let i = 1; i <= ROUNDS; i++) {
    const { train, metro } = await round();
    const data = await snapshot();
    const flat = flatten(data);
    const elapsed = Math.round((Date.now() - startedAt) / 1000);
    series.push({ round: i, data, flat });
    console.log(`kolo ${i}/${ROUNDS} (${elapsed} s) vlak ${train.line} +${train.moved} m, metro ${metro.from}→${metro.to}: ` +
      `geo ${data.renderer.geometries} tex ${data.renderer.textures} gl ${data.gl.buffers}/${data.gl.textures} ` +
      `tiles ${data.world.tiles} overhead ${data.overhead.tiles}/${data.overhead.nearby} ` +
      `instances ${data.transit.bodiesInstances}/${data.transit.bodiesMeshInstances} ` +
      `train ${data.transit.trainInstances}/${data.transit.trainMeshInstances} stop ${data.people.stopPeople}/${data.people.stopActive}`);
  }
  const analysis = analyze(series);
  console.log(`\nPo ${WARMUP} zahřívacích kolech: ${analysis.rows.length} sledovaných hodnot, ${analysis.failures.length} růstů nad tolerancí`);
  if (analysis.failures.length) {
    console.log('| Metrika | early | max základu | late | růst | tolerance |');
    console.log('| --- | ---: | ---: | ---: | ---: | ---: |');
    for (const row of analysis.failures) console.log(`| ${row.key} | ${row.early} | ${row.baseMax} | ${row.late} | ${row.growth} | ${row.tolerance} |`);
  }
  const report = {
    rounds: ROUNDS, warmup: WARMUP, spots: [A, B], browser: describe(browser), errors,
    failures: analysis.failures,
    samples: series.map((s) => ({ round: s.round, snapshot: s.data })),
  };
  const file = join(OUT, 'transit-memory.json');
  writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(`report: ${file}`);
  if (errors.length) console.error(`CHYBY v konzoli (${errors.length}): ${errors.slice(0, 5).join(' | ')}`);
  const failed = errors.length > 0 || analysis.failures.length > 0;
  console.log(failed ? 'SELHALO: po zahřátí některá hodnota trvale roste nebo jsou chyby v konzoli.' : 'OK: žádná sledovaná hodnota po zahřátí netrvala roste.');
  console.log(`prohlížeč: ${describe(browser)}, chyby: ${errors.length}`);
  process.exitCode = failed ? 1 : 0;
} finally {
  await browser.close();
}
