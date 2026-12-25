// MHD po oddělení zdrojů: běžný start, chybějící, poškozený a neodpovídající doplněk OSM.
// TRANSIT_BASE_URL ukazuje při A/B na dev server z origin/main se smíšeným exportem.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const url = gameUrl();
const from = (file, base = url) => new URL(`data/${file}`, base);
const read = async (target) => {
  const res = await fetch(target);
  assert.ok(res.ok, `HTTP ${res.status}: ${target}`);
  return res.json();
};
const gtfs = await read(from('transit.json'));
const osm = await read(from('transit-osm.json'));
const main = process.env.TRANSIT_BASE_URL ? await read(from('transit.json', process.env.TRANSIT_BASE_URL)) : null;
const browser = await launchBrowser();
const byId = (a, b) => a.id.localeCompare(b.id);
const railRoutes = routes => routes.filter(r => r.mode === 'rail').sort(byId);
try {
  for (const kind of ['běžný', 'chybí', 'poškozený', 'jiný feed']) {
    const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() !== 'error') return;
      // Úmyslná 404 není výjimka hry.
      if (kind === 'chybí' && m.location().url.endsWith('/transit-osm.json') && m.text().includes('404')) return;
      errors.push(m.text());
    });
    if (kind !== 'běžný') await page.route('**/transit-osm.json', r => {
      if (kind === 'chybí') return r.fulfill({ status: 404 });
      if (kind === 'jiný feed') return r.fulfill({ json: { ...osm, feedVersion: 'jiný feed' } });
      return r.fulfill({ contentType: 'application/json', body: '{neplatný JSON' });
    });
    await fixClock(page);
    await page.goto(url.href);
    if (kind === 'běžný') await checkRenderer(page);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
    await startGame(page);
    const actual = await page.evaluate(() => {
      const g = window.game;
      const st = g.transit.metroStations.find(s => s.name === 'Můstek');
      g.metro.openMenu(st);
      return {
        stations: g.transit.metroStations,
        routes: g.transit.routes,
        railStations: g.transit.railStations,
        markers: g.metro.entrances.map(e => [e.st.id, e.x, e.z]),
        metroMenu: document.querySelector('#dialog')?.textContent,
      };
    });
    const expected = gtfs.metroStations.map(s => {
      const ext = kind === 'běžný' && !s.entrances.length ? osm.metro.find(e => e.id === s.id) : null;
      return ext ? { ...s, entrances: ext.entrances } : s;
    }).sort(byId);
    assert.deepEqual(actual.stations.slice().sort(byId), expected);
    assert.deepEqual(actual.markers, actual.stations.flatMap(s => s.entrances.map(e => [s.id, e.x, e.z])));
    assert.match(actual.metroMenu ?? '', /Můstek/);
    const variants = actual.routes.filter(r => r.mode === 'rail').flatMap(r => r.variants);
    assert.equal(variants.some(v => !!v.railOff), kind === 'běžný');
    if (kind !== 'běžný') {
      assert.deepEqual(railRoutes(actual.routes), railRoutes(gtfs.routes));
      const orderedStations = stations => stations.map(s => ({
        ...s, lines: [...s.lines].sort(), departures: [...s.departures].sort(),
      })).sort(byId);
      assert.deepEqual(orderedStations(actual.railStations), orderedStations(gtfs.railStations));
      const board = await page.evaluate(() => {
        const g = window.game;
        g.hud.closeDialog();
        const station = g.transit.railStations.find(s => s.name === 'Praha-Holešovice');
        const deps = g.transitSys.upcoming(station, 12);
        g.transitSys.openBoard(station);
        return { rideable: deps.some(d => d.ride), title: document.querySelector('#dialog-heading')?.textContent };
      });
      assert.ok(board.rideable);
      assert.match(board.title ?? '', /Praha-Holešovice/);
    }
    assert.equal(actual.routes.some(r => r.synthetic && r.short === 'P5'), kind === 'běžný');
    if (main && kind === 'běžný') {
      assert.deepEqual(actual.stations, main.metroStations);
      assert.deepEqual(actual.routes, main.routes);
      assert.deepEqual(actual.railStations, main.railStations);
    }
    if (kind === 'jiný feed') {
      // Nejen data: skutečná jízda metrem i vlakem s odpojeným doplňkem.
      await page.evaluate(() => {
        const g = window.game;
        g.hud.closeDialog();
        g.economy.buyTicket('24h');
        g.metro.openMenu(g.transit.metroStations.find(s => s.name === 'Můstek'));
      });
      await page.locator('#dialog .opts button:not(.secondary)').first().click();
      await page.waitForFunction(() => window.game.player.mode === 'cutscene' && window.game.metro.scene, null, { timeout: 60_000 });
      await page.waitForFunction(() => window.game.player.mode === 'foot' && !window.game.metro.scene, null, { timeout: 90_000 });
      await page.evaluate(() => {
        const g = window.game;
        const station = g.transit.railStations.find(s => s.name === 'Praha-Holešovice');
        const dep = g.transitSys.upcoming(station, 12).find(d => d.ride);
        const { line, from } = dep.ride;
        g.transitSys.rideTrain(dep.t, line, from, from + 1);
      });
      await page.waitForFunction(() => window.game.transitSys.riding?.speed > 1, null, { timeout: 90_000 });
      await page.evaluate(() => window.game.input.press('Tab'));
      await page.waitForFunction(() => window.game.player.mode === 'foot' && !window.game.transitSys.riding, null, { timeout: 90_000 });
      console.log('✓ jiný feed: dokončená jízda metrem i vlakem');
    }
    assert.deepEqual(errors, []);
    console.log(`✓ OSM ${kind}: ${actual.stations.length} stanic, ${actual.markers.length} vstupů; hra bez výjimek`);
    await page.close();
  }
} finally {
  await browser.close();
}
