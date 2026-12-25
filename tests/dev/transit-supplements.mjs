// Chování hry bez volitelných doplňků MHD (#220): chybějící, neúplné nebo věcně vadné
// transit-osm.json / transit-ferries.json nesmí shodit start ani nechat hráče uvíznout
// v metru či na přívozu; uložená hra musí zůstat platná a data musí být přesně stejná
// jako bez daného doplňku. Data, chybová hláška a skutečný běh v Chromiu.
//
// Použití: GAME_URL=http://127.0.0.1:5173/ PW_GL=mesa xvfb-run -a node tests/dev/transit-supplements.mjs
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const url = gameUrl();
url.searchParams.set('quality', 'low');
const from = (file) => new URL(`data/${file}`, url);
const read = async (file) => {
  const res = await fetch(from(file));
  assert.ok(res.ok, `HTTP ${res.status}: ${from(file)}`);
  return res.json();
};
const osmData = await read('transit-osm.json');
const ferriesData = await read('transit-ferries.json');
const ferryWithSeason = (season) => ({
  ...ferriesData,
  routes: ferriesData.routes.map((route) => ({ ...route, season })),
});
const osmWithNegativeStop = {
  ...osmData,
  ferries: osmData.ferries.map((ferry) => ferry.id !== 'F-P5' ? ferry : {
    ...ferry,
    variants: ferry.variants.map((variant, i) => i !== 0 ? variant : {
      ...variant,
      stops: variant.stops.map((stop, j) => j === 0 ? { ...stop, s: -100 } : stop),
    }),
  }),
};
const ferriesWithNegativeJuneEnd = {
  ...ferriesData,
  routes: ferriesData.routes.map((route) => route.id !== 'F-P5' ? route : {
    ...route,
    hours: { ...route.hours, endByMonth: route.hours.endByMonth.map((end, i) => i === 5 ? -1 : end) },
  }),
};

const browser = await launchBrowser({ longRun: true });
try {
  const cases = [
    { name: 'transit-osm.json chybí (404)', file: 'transit-osm.json', mode: 'missing', railExtras: false, p1Hours: true },
    { name: 'transit-ferries.json chybí (404)', file: 'transit-ferries.json', mode: 'missing', railExtras: true, p1Hours: false },
    { name: 'transit-osm.json neúplný (chybí část rail)', file: 'transit-osm.json', mode: 'incomplete',
      baseline: 'transit-osm.json', patch: { ...osmData, rail: osmData.rail.slice(0, -1) }, railExtras: false, p1Hours: true },
    { name: 'transit-ferries.json neúplný (chybí část routes)', file: 'transit-ferries.json', mode: 'incomplete',
      baseline: 'transit-ferries.json', patch: { ...ferriesData, routes: ferriesData.routes.slice(0, -1) }, railExtras: true, p1Hours: false },
    { name: 'transit-ferries.json neplatné datum sezóny (99-99)', file: 'transit-ferries.json', mode: 'invalid',
      baseline: 'transit-ferries.json', patch: ferryWithSeason({ from: '99-99', to: '99-99' }), railExtras: true, p1Hours: false },
    { name: 'transit-ferries.json neplatné datum sezóny (31. 2.)', file: 'transit-ferries.json', mode: 'invalid',
      baseline: 'transit-ferries.json', patch: ferryWithSeason({ from: '02-31', to: '11-01' }), railExtras: true, p1Hours: false },
    { name: 'transit-ferries.json sezóna bez začátku (jen konec)', file: 'transit-ferries.json', mode: 'invalid',
      baseline: 'transit-ferries.json', patch: ferryWithSeason({ to: '11-01' }), railExtras: true, p1Hours: false },
    { name: 'transit-osm.json se záporným staničením P5 (s = -100 m)', file: 'transit-osm.json', mode: 'invalid',
      baseline: 'transit-osm.json', patch: osmWithNegativeStop, railExtras: false, p1Hours: true },
    { name: 'transit-ferries.json se záporným červnovým endByMonth (-1 s)', file: 'transit-ferries.json', mode: 'invalid',
      baseline: 'transit-ferries.json', patch: ferriesWithNegativeJuneEnd, railExtras: true, p1Hours: false },
  ];
  const baselines = new Map();
  for (const cfg of cases) {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
    page.setDefaultTimeout(120_000 * T);
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      // Záměrná 404 není výjimka hry.
      if (cfg.mode === 'missing' && m.location().url.endsWith(`/${cfg.file}`) && /404/.test(m.text())) return;
      errors.push(`console: ${m.text()}`);
    });
    await page.route(`**/${cfg.file}`, (route) => cfg.mode === 'missing'
      ? route.fulfill({ status: 404, contentType: 'application/json', body: '' })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cfg.patch) }));
    await fixClock(page, [2026, 6, 15, 10]);
    await page.goto(url.href);
    await checkRenderer(page);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
    // Test hlídá stav hry, přechody metra/přívozu a uložení, ne grafiku; v softwarovém
    // WebGL je vykreslování celé Prahy řádově pomalejší než smyčka stavu.
    await page.evaluate(() => { window.game.renderer.render = () => {}; });
    await startGame(page, { buttonTimeout: 180_000 * T, ready: false });
    await page.waitForFunction(() => window.game?.started && !window.game.fading, null, { timeout: 180_000 * T, polling: 250 });
    await page.waitForFunction(() => {
      const g = window.game, w = g.world;
      return w.isAreaLoaded(g.player.pos.x, g.player.pos.z, w.loadRadius) && w.pendingApply === 0 && w.lodDone;
    }, null, { timeout: 180_000 * T, polling: 250 });
    await page.evaluate(() => {
      const g = window.game;
      g.time.setDate(2026, 6, 15);
      g.time.seconds = 12 * 3600;
      g.time.paused = true;
      g.city.realWeather = false;
      g.city.weather.force('clear', 48, true);
      g.economy.money = 100000;
      g.economy.buyTicket('24h');
      g.hud.notify = () => {};
    });

    const data = await page.evaluate(() => {
      const g = window.game, routes = g.transit.routes;
      const rails = routes.filter((r) => r.mode === 'rail');
      return {
        railExtras: rails.some((r) => r.variants.some((v) => v.railOff !== undefined || v.tunnels !== undefined)),
        synthetic: routes.some((r) => r.synthetic),
        ferryRoutes: routes.filter((r) => r.mode === 'ferry').map((r) => r.short).sort(),
        p1Hours: routes.find((r) => r.short === 'P1')?.hours !== undefined,
        metroStations: g.transit.metroStations.length,
        metroEntrances: g.transit.metroStations.reduce((n, s) => n + s.entrances.length, 0),
      };
    });
    assert.equal(data.railExtras, cfg.railExtras, `${cfg.name}: railOff/tunely`);
    assert.equal(data.synthetic, false, `${cfg.name}: syntetická P5 nesmí vzniknout`);
    assert.deepEqual(data.ferryRoutes, ['P1', 'P2'], `${cfg.name}: GTFS přívozy zůstanou`);
    assert.equal(data.p1Hours, cfg.p1Hours, `${cfg.name}: sezónní hodiny přívozů`);
    assert.ok(data.metroStations > 0 && data.metroEntrances > 0, `${cfg.name}: vstupy metra z GTFS`);
    const transitJson = await page.evaluate(() => JSON.stringify(window.game.transit));
    if (cfg.mode === 'missing') baselines.set(cfg.file, transitJson);
    else assert.ok(transitJson === baselines.get(cfg.baseline), `${cfg.name}: data musí být přesně stejná jako bez doplňku`);

    // Jízda metrem nesmí nechat hráče v cutscéně; uložení během ní musí zůstat platné.
    await page.evaluate(() => {
      const g = window.game;
      g.hud.closeDialog();
      const fromStation = g.transit.metroStations.find((s) => s.name === 'Nádraží Holešovice');
      const toStation = g.transit.metroStations.find((s) => s.name === 'Hlavní nádraží');
      if (!fromStation || !toStation) throw new Error('chybí stanice metra');
      g.metro.start(fromStation, toStation, g.metro.route(fromStation, toStation));
    });
    await page.waitForFunction(() => {
      const g = window.game;
      return !!g.metro.scene && !!g.metro.ride && g.player.mode === 'cutscene' && !g.fading;
    }, null, { timeout: 60_000 * T });
    const savedInMetro = await page.evaluate(() => {
      const g = window.game;
      const ok = g.save();
      const loaded = g.constructor.loadSave();
      return { ok, loaded: !!loaded, finite: !!loaded && Number.isFinite(loaded.pos[0] + loaded.pos[1]) };
    });
    assert.ok(savedInMetro.ok && savedInMetro.loaded && savedInMetro.finite, `${cfg.name}: uložení v metru je platné`);
    await page.evaluate(() => window.game.metro.update(60));
    await page.waitForFunction(() => {
      const g = window.game;
      return !g.metro.scene && !g.metro.ride && g.player.mode === 'foot' && !g.fading;
    }, null, { timeout: 60_000 * T });
    const afterMetro = await page.evaluate(() => {
      const g = window.game;
      return { mode: g.player.mode, finite: Number.isFinite(g.player.pos.x + g.player.pos.y + g.player.pos.z) };
    });
    assert.equal(afterMetro.mode, 'foot', `${cfg.name}: metrem se dá vystoupit`);
    assert.ok(afterMetro.finite, `${cfg.name}: poloha po metru je konečná`);

    // Přívoz P1 (z GTFS): nástup přes nabídku a zrušení směny nesmí nechat hráče ve vodě.
    const pier = await page.evaluate(() => {
      const g = window.game, route = g.ferryDriver.routes.find((r) => r.line.route.short === 'P1');
      if (!route) throw new Error('chybí přívoz P1');
      const p = route.piers[0];
      return { name: p.name, x: p.x, z: p.z };
    });
    await page.evaluate(({ x, z }) => {
      const g = window.game;
      g.player.mode = 'foot';
      g.player.setVisible(true);
      g.player.spawn(x, z);
      g.rig.target.copy(g.player.pos);
      g.rig.snap?.();
    }, pier);
    await page.waitForFunction(({ x, z }) => {
      const g = window.game, w = g.world;
      return w.isAreaLoaded(x, z, 150) && w.pendingApply === 0;
    }, pier, { timeout: 120_000 * T });
    await page.evaluate((name) => {
      const g = window.game, route = g.ferryDriver.routes.find((r) => r.line.route.short === 'P1');
      const p = route.piers[0], shore = g.collision.freeSpot(p.x, p.z, 0.5, 28);
      if (!shore) throw new Error(`bez břehu u ${name}`);
      g.player.spawn(shore.x, shore.z);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      g.ferryDriver.open(name);
    }, pier.name);
    await page.locator('#dialog .opts button:not(.secondary)').first().click({ timeout: 10_000 * T });
    await page.waitForFunction(() => !!window.game.ferryDriver.shift, null, { timeout: 10_000 * T });
    const savedOnFerry = await page.evaluate(() => {
      const g = window.game;
      const ok = g.save();
      const loaded = g.constructor.loadSave();
      return {
        ok, loaded: !!loaded, active: g.ferryDriver.active, mode: g.player.mode,
        finite: !!loaded && Number.isFinite(loaded.pos[0] + loaded.pos[1]),
        water: !!loaded && g.terrain.isWater(loaded.pos[0], loaded.pos[1]),
      };
    });
    assert.ok(savedOnFerry.ok && savedOnFerry.loaded && savedOnFerry.finite, `${cfg.name}: uložení na přívozu je platné`);
    assert.equal(savedOnFerry.active, true, `${cfg.name}: směna přívozu začala`);
    assert.equal(savedOnFerry.water, false, `${cfg.name}: uložení na přívozu není na vodě`);
    await page.evaluate(() => {
      const g = window.game;
      if (g.ferryDriver.shift) g.ferryDriver.end(g.ferryDriver.shift, false);
    });
    await page.waitForFunction(() => {
      const g = window.game;
      return !g.ferryDriver.active && g.player.mode === 'foot' && g.transitSys.workingFerry === null;
    }, null, { timeout: 10_000 * T });
    const afterFerry = await page.evaluate(() => {
      const g = window.game;
      const ok = g.save();
      const loaded = g.constructor.loadSave();
      return {
        ok, loaded: !!loaded, mode: g.player.mode,
        finite: Number.isFinite(g.player.pos.x + g.player.pos.y + g.player.pos.z),
        saveMatches: !!loaded && Math.abs(loaded.pos[0] - g.player.pos.x) < 1e-6 && Math.abs(loaded.pos[1] - g.player.pos.z) < 1e-6,
      };
    });
    assert.equal(afterFerry.mode, 'foot', `${cfg.name}: z přívozu se dá vystoupit`);
    assert.ok(afterFerry.finite, `${cfg.name}: poloha po přívozu je konečná`);
    assert.ok(afterFerry.ok && afterFerry.loaded && afterFerry.saveMatches, `${cfg.name}: pěší uložení po přívozu je platné`);
    assert.deepEqual(errors, [], `${cfg.name}: chyby konzole: ${errors.join(' | ')}`);
    console.log(`✓ ${cfg.name}: MHD bez doplňku funguje, metro i přívoz vrátí hráče na zem, uložení je platné`);
    await page.close();
  }
} finally {
  await browser.close();
}
