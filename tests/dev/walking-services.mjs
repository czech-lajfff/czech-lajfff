// Ověření čtyř živých POI z velké mapy a pěší trasy na skutečném grafu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { clickMapPoint } from '../lib/map-click.mjs';

const west = toLocal(50.08887, 14.3555), east = toLocal(50.07800, 14.46124);
const origins = new Map([
  ['uvn-visitor', west], ['petriny-groceries', west], ['fnkv-visitor', east], ['korunni-library', east],
]);
const out = process.env.SHOT_DIR ?? 'test-results/walking-services';
mkdirSync(out, { recursive: true });

const viewportMatch = /^(\d+)x(\d+)$/.exec(process.env.VIEWPORT ?? '1280x800');
assert.ok(viewportMatch, 'VIEWPORT must be WIDTHxHEIGHT');
const viewport = { width: Number(viewportMatch[1]), height: Number(viewportMatch[2]) };
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  const url = gameUrl();
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 40_000 * T });
  await until(() => window.game.started && window.game.roads.graph && window.game.terrain.overview);
  const targets = await page.evaluate(async () => {
    const { currentWalkingServices } = await import('/src/data/walkingServices.ts');
    return currentWalkingServices();
  });
  assert.equal(targets.length, origins.size);
  assert.ok(targets.every(site => site.id !== 'fnkv-new-emergency'));
  for (const { id, entry } of targets) {
    const start = origins.get(id);
    assert.ok(start, id);
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.maps.waypoint = null;
      g.player.spawn(x, z);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      g.roads.nav.voice = false;
      g.roads.nav.pref = 'car'; // Specifický pěší cíl má přednost před dřívější volbou.
    }, start);
    await page.keyboard.press('KeyM');
    await until(() => window.game.maps.bigOpen && !document.pointerLockElement);
    const legend = await page.locator('#bigmap-legend').innerText();
    assert.match(legend, /nemocnice.*potraviny.*knihovna/si);
    assert.equal(await page.locator('[data-pilot-entrance]').count(), 0);
    // Z dálky je vidět jen nejbližší obchod, ověřené potraviny se ukážou po přiblížení.
    if (id === 'petriny-groceries') await page.evaluate(([x, z]) => {
      const m = window.game.maps;
      Object.assign(m.view, m.pan = { x, z }, { zoom: m.zoom = 24 });
      m.drawBig();
    }, entry);
    await clickMapPoint(page, entry);
    const point = await page.evaluate(() => window.game.maps.waypoint);
    assert.deepEqual([point?.x, point?.z], entry, id);
    assert.ok(point.walk, id);
    assert.match(point.mapLabel, /(?:Nemocnice|Knihovna|Potraviny · (?:obvykle otevřeno|otevřeno|zavřeno)[^·]*) · (?:bezbariérový vstup|přístupnost neověřená)/);
    await until(([x, z]) => {
      const r = window.game.roads.nav.route;
      return r?.mode === 'foot' && Math.hypot(r.points.at(-2) - x, r.points.at(-1) - z) < 0.1;
    }, entry);
    const result = await page.evaluate(() => {
      const { length, steps } = window.game.roads.nav.route;
      return { length: Math.round(length), steps: steps.length, label: window.game.maps.waypoint.label };
    });
    assert.ok(result.steps > 0 && result.length > 700 && result.length < 1260, id + ' ' + JSON.stringify(result));
    await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 86 });
    await clickMapPoint(page, entry);
    assert.equal(await page.evaluate(() => window.game.maps.waypoint), null, id);
    await page.keyboard.press('KeyM');
    await until(() => !window.game.maps.bigOpen);
    console.log(id, result);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
