import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { checkQuality, clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { setupBrawl } from '../lib/brawl-setup.mjs';
import { setDrawing } from '../lib/drawing.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const quality = process.env.LAW_QUALITY ?? 'low';
const output = process.env.LAW_SHOT_DIR ?? '/var/tmp/law-patrol';
mkdirSync(output, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const screenshot = async name => {
    await setDrawing(page, true);
    try { await page.screenshot({ path: join(output, name) }); }
    catch (error) {
      const probe = async operation => {
        let timer;
        const value = await Promise.race([operation.catch(e => ({ error: String(e) })),
          new Promise(resolve => { timer = setTimeout(() => resolve('časový limit 15 s'), 15000); })]);
        clearTimeout(timer); return value;
      };
      const before = await probe(page.evaluate(() => game.simTime));
      const after = typeof before === 'number'
        ? await probe((async () => { await waitForSim(page, 0.1, 30_000); return page.evaluate(() => game.simTime); })()) : null;
      const state = { before, after };
      console.error('Diagnostika po chybě snímku:', JSON.stringify(state));
      throw error;
    }
  };
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL(`/?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await checkQuality(page, quality);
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
  await screenshot('1-prichod.png');
  await setDrawing(page, false);
  let distance = first;
  for (let i = 0; i < 200 && distance > 1.5; i++) {
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
    distance = await page.evaluate(() => { const p = game.scene.getObjectByName('arrest-patrol'); return p ? Math.hypot(p.position.x - game.player.pos.x, p.position.z - game.player.pos.z) : Infinity; });
  }
  assert.ok(distance <= 1.5 && distance < first, `hlídka se nepřiblížila: ${first} → ${distance}`);
  assert.ok(distance >= 0.8 && distance <= 1.5, `nesprávný odstup: ${distance}`);
  await screenshot('2-zadrzeni.png');
  await setDrawing(page, false);
  for (let i = 0; i < 20 && !(await page.evaluate(() => game.custody.isDetained)); i++) await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  assert.equal(await page.evaluate(() => game.custody.isDetained), true);
  await page.waitForFunction(() => !!game.custody.currentState.active?.stationId, null, { timeout: 60000 });
  await page.evaluate(() => game.custody.update(120));
  await page.waitForFunction(() => game.interiors.current?.type === 'police-station' && game.custody.currentState.active?.stage === 'detained' && !game.fading, null, { timeout: 60000 });
  await screenshot('3-cela.png');
  assert.equal(await page.locator('#hud-wanted').isHidden(), true, 'v cele nesmí svítit pozornost policie');
  assert.deepEqual(errors, []);
  console.log('law-patrol: rvačka, příchod a zadržení bez chyb konzole');
} finally { await browser.close(); }
