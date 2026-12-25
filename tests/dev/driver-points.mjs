// Bodové konto po skutečném herním přestupku, telefon, uložení a zákaz řízení.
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
  await page.waitForFunction(() => window.game?.roads.graph && window.game.vehicles.vehicles.filter(v => v.kind === 'car').length >= 2, null, { timeout: 120_000 });

  await page.evaluate(({ carFlags, bridgeFlag }) => {
    const g = window.game, graph = g.roads.graph, { edges, ways } = graph.d;
    let chosen = null;
    for (let edge = 0; edge < graph.edgeCount; edge++) {
      const way = edges.way[edge];
      if (ways.limit[way] !== 50 || edges.len[edge] < 35 || !(edges.flags[edge] & carFlags) || (edges.flags[edge] & bridgeFlag)) continue;
      const p = graph.pointAt(edge, edges.len[edge] / 2);
      const ground = g.collision.groundAt(p.x, p.z, g.terrain.heightAt(p.x, p.z));
      if (!ground.bridge) { chosen = { x: p.x, z: p.z, y: ground.y, h: p.h }; break; }
    }
    if (!chosen) throw Error('Nenalezena běžná silnice s limitem 50 km/h.');
    const v = g.vehicles.vehicles.find(v => v.kind === 'car');
    g.vehicles.enter(v);
    v.pos.set(chosen.x, chosen.y, chosen.z); v.heading = chosen.h; g.player.pos.copy(v.pos);
    v.speed = 55 / 3.6;
    for (let i = 0; i < 5; i++) g.roads.update(0.1);
    if (g.roads.driverPoints.state.points !== 0 || !g.roads.trafficFineWarningUsed) throw Error('První upozornění nemá zapsat body.');

    // Testuje se další skutečné zjištění rychlosti; konto už je před ním těsně pod hranicí.
    v.speed = 0; g.roads.update(0.1);
    const now = g.time.abs;
    g.roads.driverPoints.restore({ points: 10, lastOffenceAt: now, banUntil: null }, now);
    v.speed = 70 / 3.6;
    for (let i = 0; i < 5; i++) g.roads.update(0.1);
    if (g.roads.driverPoints.state.points !== 0 || !g.roads.driverPoints.isBanned(now)) throw Error('Přestupek nedokončil bodový limit a zákaz.');
    v.speed = 0; g.vehicles.tryExit();
    const other = g.vehicles.vehicles.find(x => x.kind === 'car' && x !== v);
    g.vehicles.enter(other);
    if (g.vehicles.current) throw Error('Půjčené auto šlo nastartovat během zákazu.');
    g.phone.toggle(true);
  }, { carFlags: EDGE.CAR_F | EDGE.CAR_B, bridgeFlag: EDGE.BRIDGE });

  await page.locator('[data-a="driver-points"]').click();
  await page.locator('#phone').getByText('0 / 12', { exact: false }).waitFor();
  const csText = await page.locator('#phone').innerText();
  assert.match(csText, /zákaz řízení/i);
  assert.match(csText, /Auto teď řídit nesmíš/);
  const screenshot = process.argv[2];
  if (screenshot) await page.screenshot({ path: screenshot });
  const persisted = await page.evaluate(() => {
    const g = window.game;
    const saved = g.save();
    const restored = g.constructor.loadSave();
    return { saved, state: restored?.driverPoints, version: restored?.v };
  });
  assert.equal(persisted.saved, true);
  assert.equal(persisted.state.points, 0);
  assert(persisted.state.banUntil > 0);
  assert.equal(persisted.version, 9);

  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  const enText = await page.locator('#phone').innerText();
  assert.match(enText, /Driving ban until/i);
  assert.match(enText, /You may not drive a car now/);

  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, trafficRules: 'free' }));
  assert.equal(await page.locator('[data-a="driver-points"]').count(), 0, 'aplikace se skryje ve volné jízdě');
  assert.deepEqual(errors, []);
  console.log('Po druhém skutečně vyhodnoceném přestupku se zapíše konto, telefon ukáže zákaz, půjčené auto nelze řídit; save a cs/en fungují.');
} finally {
  await browser.close();
}
