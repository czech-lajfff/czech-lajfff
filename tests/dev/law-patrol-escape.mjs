import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { setupBrawl } from '../lib/brawl-setup.mjs';
import { setDrawing } from '../lib/drawing.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const output = process.env.LAW_SHOT_DIR ?? '/var/tmp/law-patrol';
mkdirSync(output, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL('/?quality=low', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await clearWeather(page);
  await page.evaluate(() => { game.peds.density = 1; });
    await waitForSim(page, 8, Math.max(30_000, (8) * 6000));
  const setup = await setupBrawl(page);
  assert.equal(setup.ok, true, JSON.stringify(setup));
  await page.evaluate(() => game.openSettings());
  await page.locator('[data-toggle="streetFights"]').check();
  await page.locator('#settings [data-act="close"]').click();
  await waitForSim(page, 0.2, Math.max(30_000, (0.2) * 6000));
  await page.keyboard.press('f');
  await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
  const incident = await page.evaluate(() => ({ role: game.peds.fight?.role, state: game.wanted.state }));
  assert.equal(incident.role, 'initiator');
  assert.ok(incident.state.incidentIds.length, 'rvačka musí mít skutečné ID');
  if (incident.state.level < 4) {
    await page.evaluate(() => { const g = game; g.wanted.restore({ ...g.wanted.state, level: 4 }, g.time.abs); });
    console.log('Test zvýšil stupeň hledanosti na 4; ID rvačky zůstalo zachováno.');
  }
  await setDrawing(page, false); // při čekání se jen počítá, kreslí se pro snímky
  let first = null;
  for (let i = 0; i < 120; i++) {
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
    first = await page.evaluate(() => { const p = game.scene.getObjectByName('arrest-patrol'); return p ? Math.hypot(p.position.x - game.player.pos.x, p.position.z - game.player.pos.z) : null; });
    if (first !== null) break;
    if (i % 20 === 19) console.log(`Čekání na hlídku ${(i + 1) / 2} s`);
  }
  assert.notEqual(first, null, 'hlídka musí vzniknout');
  console.log(`Hlídka vznikla ${Math.round(first)} m od hráče`);
  await page.evaluate(() => {
    const patrol = game.arrestPatrol;
    let state = patrol.state;
    window.patrolPhases = [];
    Object.defineProperty(patrol, 'state', { configurable: true, get: () => state, set: value => { state = value; window.patrolPhases.push(value.phase); } });
    const pos = game.player.pos;
    const officer = game.scene.getObjectByName('arrest-patrol');
    const dx = pos.x - officer.position.x, dz = pos.z - officer.position.z;
    const length = Math.hypot(dx, dz) || 1;
    game.player.spawn(pos.x + dx / length * 100, pos.z + dz / length * 100, 0);
  });
  for (let i = 0; i < 20; i++) {
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
    if (await page.evaluate(() => !game.scene.getObjectByName('arrest-patrol'))) break;
  }
  assert.ok(await page.evaluate(() => window.patrolPhases.includes('leaving')), 'hlídka musí přejít do fáze odchodu');
  assert.equal(await page.evaluate(() => !!game.scene.getObjectByName('arrest-patrol')), false, 'hlídka musí zmizet');
  assert.equal(await page.evaluate(() => game.custody.isDetained), false, 'hráč nesmí být zadržen');
  assert.deepEqual(errors, []);
  console.log('law-patrol-escape: útěk a odchod hlídky bez chyb konzole');
} finally { await browser.close(); }
