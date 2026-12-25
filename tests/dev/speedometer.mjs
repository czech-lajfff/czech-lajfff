// Rychloměr a právní limit stejné silnice: HUD, změna jazyka a skrytí limitu mimo vozovku.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { EDGE } from '../../src/data/roadCodec.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  await fixClock(page);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await page.waitForFunction(() => window.game?.roads.graph && window.game.vehicles.vehicles.some(v => v.kind === 'car'), null, { timeout: 120_000 });
  await page.waitForFunction(() => window.game?.world.tiles.size > 0, null, { timeout: 60_000 });
  await clearWeather(page);

  const sample = await page.evaluate((bridgeFlag) => {
    const g = window.game, graph = g.roads.graph, { edges, ways } = graph.d;
    const v = g.vehicles.vehicles.find(v => v.kind === 'car');
    g.vehicles.enter(v);
    const layer = g.collision.groundAt(v.pos.x, v.pos.z, v.pos.y);
    const near = graph.nearest(v.pos.x, v.pos.z, 'car', 200, e => ways.limit[edges.way[e]] === 50 &&
      !!(edges.flags[e] & bridgeFlag) === layer.bridge);
    if (!near) throw Error('Nenalezena průjezdná silnice s limitem 50 km/h poblíž hráče.');
    const edge = near.edge, p = graph.pointAt(edge, near.s), ground = g.collision.groundAt(p.x, p.z, v.pos.y);
    v.pos.set(p.x, ground.y, p.z);
    v.heading = p.h;
    v.speed = 18;
    g.player.pos.copy(v.pos);
    g.player.speed = Math.abs(v.speed);
    g.roads.offences.update(0.1, g.roads.traffic.t, graph, v, () => {});
    g.updateHud();
    return {
      edge, way: edges.way[edge], limit: g.roads.offences.speedLimit,
      visible: !document.querySelector('#hud-speedometer').classList.contains('hidden'),
      speed: document.querySelector('#hud-speed').textContent,
      signVisible: !document.querySelector('#hud-speed-limit').classList.contains('hidden'),
      sign: document.querySelector('#hud-speed-limit-value').textContent,
      ariaCs: document.querySelector('#hud-speed-limit').getAttribute('aria-label'),
    };
  }, EDGE.BRIDGE);
  assert.equal(sample.limit, 50);
  assert.equal(sample.visible, true);
  assert.equal(sample.speed, '65');
  assert.equal(sample.signVisible, true);
  assert.equal(sample.sign, '50');
  assert.match(sample.ariaCs, /Limit rychlosti úseku: 50\u00a0km\/h/);
  await page.waitForTimeout(1000);
  const screenshot = process.argv[2];
  if (screenshot) await page.screenshot({ path: screenshot });

  const en = await page.evaluate(async () => {
    window.game.setSettings({ ...window.game.settings, language: 'en' });
    return {
      unit: document.querySelector('#hud-speed-unit').textContent,
      aria: document.querySelector('#hud-speed-limit').getAttribute('aria-label'),
      label: document.querySelector('#hud-speed-limit-label').textContent,
    };
  });
  assert.deepEqual(en, { unit: 'km/h', aria: 'Road speed limit: 50 km/h', label: 'LIMIT' });

  const offRoad = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    v.pos.set(100_000, 0, 100_000);
    g.roads.offences.update(0.1, g.roads.traffic.t + 0.1, g.roads.graph, v, () => {});
    g.updateHud();
    return {
      signHidden: document.querySelector('#hud-speed-limit').classList.contains('hidden'),
      limit: g.roads.offences.speedLimit,
    };
  });
  assert.deepEqual(offRoad, { signHidden: true, limit: null });
  assert.deepEqual(errors, []);
  console.log('Rychloměr zobrazuje rychlost i limit dané silnice, překládá popis a limit skryje mimo vozovku.');
} finally {
  await browser.close();
}
