import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { clearWeather } from '../lib/fixed-scene.mjs';
import { startBrawl } from '../lib/brawl-setup.mjs';
import { setDrawing } from '../lib/drawing.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const output = process.env.LAW_SHOT_DIR ?? '/var/tmp/law-patrol';
mkdirSync(output, { recursive: true });
const timeout = setTimeout(() => { console.error('law-custody-save: překročen limit 10 minut'); process.exit(124); }, 600000);
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('/?quality=low', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await clearWeather(page);
  await page.evaluate(() => { game.peds.density = 1; });
    await waitForSim(page, 8, Math.max(30_000, (8) * 6000));
  await page.evaluate(() => game.openSettings());
  await page.locator('[data-toggle="streetFights"]').check();
  await page.locator('#settings [data-act="close"]').click();
  await waitForSim(page, 0.2, Math.max(30_000, (0.2) * 6000));
  await setDrawing(page, false); // při čekání se jen počítá, kreslí se pro snímky
  const incident = await startBrawl(page);
  assert.equal(incident.role, 'initiator');
  assert.ok(incident.state.incidentIds.length, 'rvačka musí mít skutečné ID');
  await page.evaluate(() => { game.peds.density = 0; });
  console.log('Rvačka vznikla; čekám na hlídku.');
  if (incident.state.level < 4) {
    await page.evaluate(() => { const g = game; g.wanted.restore({ ...g.wanted.state, level: 4 }, g.time.abs); });
    console.log('Test zvýšil stupeň hledanosti na 4; ID rvačky zůstalo zachováno.');
  }
  let first = null;
  for (let i = 0; i < 120; i++) {
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
    first = await page.evaluate(() => { const p = game.scene.getObjectByName('arrest-patrol'); return p ? Math.hypot(p.position.x - game.player.pos.x, p.position.z - game.player.pos.z) : null; });
    if (first !== null) break;
    if (i % 20 === 19) console.log(`Čekání na hlídku ${(i + 1) / 2} s`);
  }
  assert.notEqual(first, null, 'hlídka musí vzniknout');
  console.log(`Hlídka vznikla ${Math.round(first)} m od hráče`);
  await setDrawing(page, true);
  await page.screenshot({ path: join(output, '1-prichod.png') });
  await setDrawing(page, false);
  let distance = first, bestDistance = first, lastProgress = null;
  for (let i = 0; i < 200 && distance > 1.5; i++) {
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
    const state = await page.evaluate(() => {
      const p = game.scene.getObjectByName('arrest-patrol'), patrol = game.arrestPatrol;
      return { distance: p ? Math.hypot(p.position.x - game.player.pos.x, p.position.z - game.player.pos.z) : null,
        time: game.simTime, phase: patrol.serialize().phase,
        routeRemaining: Math.max(0, patrol.route.length - patrol.cursor),
        localRemaining: Math.max(0, patrol.localRoute.length - patrol.localCursor),
        stuckSeconds: patrol.stuckSeconds, replanIn: patrol.replanIn };
    });
    distance = state.distance ?? Infinity;
    if (i % 10 === 0) console.log(`Přiblížení ${i}: ${JSON.stringify(state)}`);
    if (!Number.isFinite(distance)) throw new Error(`Hlídka zmizela: ${JSON.stringify(state)}`);
    lastProgress ??= state.time;
    if (distance < bestDistance - 0.1) { bestDistance = distance; lastProgress = state.time; }
    if (state.time - lastProgress >= 15) throw new Error(`Hlídka se 15 s simulace nepřiblížila: ${JSON.stringify(state)}`);
  }
  assert.ok(distance <= 1.5 && distance < first, `hlídka se nepřiblížila: ${first} → ${distance}`);
  assert.ok(distance >= 0.8 && distance <= 1.5, `nesprávný odstup: ${distance}`);
  await setDrawing(page, true);
  await page.screenshot({ path: join(output, '2-zadrzeni.png') });
  await setDrawing(page, false);
  for (let i = 0; i < 20 && !(await page.evaluate(() => game.custody.isDetained)); i++) await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  assert.equal(await page.evaluate(() => game.custody.isDetained), true);
  await page.waitForFunction(() => !!game.custody.currentState.active?.stationId, null, { timeout: 60000 });
  await page.evaluate(() => game.custody.update(120));
  await page.waitForFunction(() => game.interiors.current?.type === 'police-station' && game.custody.currentState.active?.stage === 'detained' && !game.fading, null, { timeout: 60000 });
  const saved = await page.evaluate(() => {
    const active = game.custody.currentState.active;
    if (!active || !game.save()) throw new Error('Nepodařilo se uložit zadržení');
    return { id: active.id, remaining: active.releaseAt - Date.now() };
  });
  // Start a new game from the same browser profile without destroying the saved case fixture.
  const savedStorage = await page.evaluate(() => ({ save: localStorage.getItem('prague-life-save'), ledger: localStorage.getItem('prague-life-custody-v1') }));
  await page.reload();
  await checkRenderer(page);
  page.once('dialog', dialog => dialog.accept());
  await startGame(page, { selector: '#new-btn', buttonTimeout: 240000 });
  await page.waitForFunction(() => game.started && game.outdoors && !game.fading, null, { timeout: 90000 });
  assert.equal(await page.evaluate(() => game.custody.isDetained || game.custody.hasPendingCase), false);
  await page.evaluate(({ save, ledger }) => { if (save) localStorage.setItem('prague-life-save', save); if (ledger) localStorage.setItem('prague-life-custody-v1', ledger); }, savedStorage);
  await page.reload();
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => game.started && game.interiors.current?.type === 'police-station' && game.custody.currentState.active?.stage === 'detained' && !game.fading, null, { timeout: 90000 });
  const restored = await page.evaluate(() => ({ id: game.custody.currentState.active?.id, remaining: game.custody.currentState.active.releaseAt - Date.now(), patrol: !!game.scene.getObjectByName('arrest-patrol'), x: game.player.pos.x, z: game.player.pos.z }));
  assert.equal(restored.id, saved.id);
  assert.ok(restored.x > 2.8 && restored.z < -1.4, 'hráč musí být v cele');
  assert.ok(restored.remaining <= saved.remaining, 'zbývající čas nesmí vzrůst');
  assert.equal(restored.patrol, false);
  await page.evaluate(() => { game.custody.currentState.active.releaseAt = Date.now() - 1; game.custody.update(0); });
  await page.waitForFunction(() => game.custody.currentState.active?.stage === 'decision' && game.hud.dialogOpen, null, { timeout: 30000 });
  await page.getByRole('button', { name: /Obecně prospěšné práce/ }).click();
  await page.evaluate(async () => { await game.interiors.exit(); });
  await page.waitForFunction(() => game.outdoors && !game.custody.isDetained && !game.fading, null, { timeout: 60000 });
  assert.deepEqual(errors, []);
  console.log('law-custody-save: cela, načtení, čas a propuštění bez chyb konzole');
} finally { clearTimeout(timeout); await browser.close(); }
