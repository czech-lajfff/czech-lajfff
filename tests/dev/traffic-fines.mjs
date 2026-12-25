// Reálné nastavení, přestupek, jednorázová pokuta, záporný zůstatek a uložení.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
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

  const setup = await page.evaluate(({ carFlags, bridgeFlag }) => {
    const g = window.game, graph = g.roads.graph, { edges, ways } = graph.d;
    const v = g.vehicles.vehicles.find(v => v.kind === 'car');
    let chosen = null;
    for (let edge = 0; edge < graph.edgeCount; edge++) {
      const way = edges.way[edge];
      if (ways.limit[way] !== 50 || edges.len[edge] < 35 || !(edges.flags[edge] & carFlags) || edges.flags[edge] & bridgeFlag) continue;
      const p = graph.pointAt(edge, edges.len[edge] / 2);
      const ground = g.collision.groundAt(p.x, p.z, g.terrain.heightAt(p.x, p.z));
      if (ground.bridge) continue;
      chosen = { edge, x: p.x, z: p.z, y: ground.y, h: p.h };
      break;
    }
    if (!chosen) throw Error('Nenalezena běžná silnice s limitem 50 km/h.');
    g.vehicles.enter(v);
    v.pos.set(chosen.x, chosen.y, chosen.z);
    v.heading = chosen.h;
    g.player.pos.copy(v.pos);
    g.openSettings();
    return { selected: document.querySelector('#set-traffic-rules').value, x: chosen.x, z: chosen.z };
  }, { carFlags: EDGE.CAR_F | EDGE.CAR_B, bridgeFlag: EDGE.BRIDGE });
  assert.equal(setup.selected, 'fines');
  await page.locator('#set-traffic-rules').selectOption('fines');
  const result = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    const initialMoney = g.economy.money;
    const initialRecords = g.roads.offences.records.length;
    const description = [];
    const speed = 55 / 3.6;
    v.speed = speed;
    for (let i = 0; i < 5; i++) g.roads.update(0.1);
    const first = { money: g.economy.money, initialMoney, records: g.roads.offences.records.length - initialRecords, warningUsed: g.roads.trafficFineWarningUsed };

    // Konec prvního rychlostního přestupku a nový, samostatný přestupek.
    v.speed = 0; g.roads.update(0.1);
    g.economy.money = 250; g.hud.setMoney(g.economy.money);
    v.speed = speed;
    for (let i = 0; i < 5; i++) g.roads.update(0.1);
    description.push(...[...document.querySelectorAll('.notify')].map(e => e.textContent));
    const charged = { money: g.economy.money, records: g.roads.offences.records.length - initialRecords };
    const saved = g.save();
    const restored = g.constructor.loadSave();
    return { first, charged, saved, restored: { money: restored?.money, warningUsed: restored?.trafficFineWarningUsed }, description };
  });
  assert.deepEqual(result.first, { money: result.first.initialMoney, initialMoney: result.first.initialMoney, records: 1, warningUsed: true });
  assert.deepEqual(result.charged, { money: -250, records: 2 });
  assert.equal(result.saved, true);
  assert.deepEqual(result.restored, { money: -250, warningUsed: true });
  const notices = result.description.map(text => text.replace(/\s/g, ' '));
  assert(notices.some(text => text.includes('pouze upozornění')), JSON.stringify(notices));
  assert(notices.some(text => text.includes('500 Kč')), JSON.stringify(notices));

  const screenshot = process.argv[2];
  if (screenshot) {
    await page.locator('#set-traffic-rules').scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshot });
  }

  // Volná jízda zachová upozornění, ale další případ už nic nestrhne.
  await page.locator('#set-traffic-rules').selectOption('free');
  const free = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    v.speed = 0; g.roads.update(0.1);
    const before = g.economy.money;
    v.speed = 55 / 3.6; g.roads.update(0.1);
    return { mode: g.settings.trafficRules, storedMode: JSON.parse(localStorage.getItem('prague-life-settings')).trafficRules, before, after: g.economy.money };
  });
  assert.deepEqual(free, { mode: 'free', storedMode: 'free', before: -250, after: -250 });

  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  const translated = await page.locator('#set-traffic-rules').evaluate(el => ({
    selected: el.value,
    options: [...el.options].map(o => o.textContent),
  }));
  assert.equal(translated.selected, 'free');
  assert.deepEqual(translated.options, ['Free driving', 'With fines']);
  assert.deepEqual(errors, []);
  console.log('Pokuty se účtují jednou za samostatný přestupek, dluh a stav upozornění přežijí uložení; režim i texty cs/en fungují.');
} finally {
  await browser.close();
}
