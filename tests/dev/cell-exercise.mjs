import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const output = process.env.LAW_SHOT_DIR ?? '/var/tmp/cell-exercise';
mkdirSync(output, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL('/?quality=low', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await clearWeather(page);
  const accepted = await page.evaluate(() => game.custody.reportStreetFight({ wantedLevel: 4, severity: 'serious' }));
  assert.equal(accepted, true, 'zadržení musí být přijato');
  await page.waitForFunction(() => !!game.custody.currentState.active?.stationId, null, { timeout: 60000 });
  await page.evaluate(() => game.custody.update(120));
  await page.waitForFunction(() => game.interiors.current?.type === 'police-station' && game.custody.currentState.active?.stage === 'detained' && !game.fading, null, { timeout: 60000 });
  const before = await page.evaluate(() => ({ skills: { ...game.player.skills }, remaining: game.custody.currentState.active.releaseAt - Date.now() }));
  await page.evaluate(() => { game.player.pos.set(4.25, game.player.pos.y, -2.18); });
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  await page.waitForFunction(() => document.querySelector('#hud-prompt')?.textContent?.includes('Zajištění'), null, { timeout: 15000 });
  await page.keyboard.press('e');
  await page.getByRole('button', { name: 'Počkat v cele' }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Počkat v cele' }).click();
  await page.evaluate(() => { game.player.pos.set(4.3, game.player.pos.y, -3.1); });
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  try { await page.waitForFunction(() => document.querySelector('#hud-prompt')?.textContent?.includes('Cvičit'), null, { timeout: 15000 }); } catch (e) { console.error('Stav nabídky:', await page.evaluate(() => ({ pos: { x: game.player.pos.x, y: game.player.pos.y, z: game.player.pos.z }, mode: game.player.mode, ui: game.input.uiOpen, dialog: game.hud.dialogOpen, prompt: document.querySelector('#hud-prompt')?.textContent, offers: game.offers.map(o => ({ label: o.label, dist: o.dist, key: o.key })) }))); throw e; }
  await page.keyboard.press('e');
  await page.waitForFunction(() => game.cellExercise.active, null, { timeout: 15000 });
  await page.screenshot({ path: join(output, 'cell-exercise.png') });
  assert.equal(await page.locator('#hud-help').isHidden(), true, 'nápověda pohybu nesmí při cvičení zakrývat postavu');
  for (let i = 0; i < 5; i++) {
    await page.evaluate(async () => {
      const { beatTime } = await import('/src/law/cellExercise.ts');
      const activity = game.cellExercise;
      const state = activity.session;
      let beat = 0;
      while (beatTime(beat) <= state.elapsed + 0.3) beat++;
      await game.waitSim(Math.max(0, beatTime(beat) - state.elapsed - 0.04));
    });
    await page.keyboard.press('Space');
    await waitForSim(page, 0.2, Math.max(30_000, (0.2) * 6000));
  }
  const hits = await page.evaluate(() => game.cellExercise.session?.hits ?? 0);
  assert.ok(hits >= 5, `přesných úderů: ${hits}`);
  await page.keyboard.press('e');
  await page.waitForFunction(() => !game.cellExercise.active, null, { timeout: 15000 });
  const after = await page.evaluate(() => ({ skills: { ...game.player.skills }, remaining: game.custody.currentState.active.releaseAt - Date.now() }));
  assert.equal(after.skills.strength - before.skills.strength, hits * 2, 'síla musí dostat právě jeden přínos');
  assert.equal(after.skills.boxing - before.skills.boxing, hits * 5, 'box musí dostat právě jeden přínos');
  assert.ok(after.remaining < before.remaining, 'skutečný zbývající čas musí klesat');
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  const stable = await page.evaluate(() => ({ strength: game.player.skills.strength, boxing: game.player.skills.boxing }));
  assert.deepEqual(stable, { strength: after.skills.strength, boxing: after.skills.boxing }, 'dovednost se nesmí připsat podruhé');
  assert.equal(await page.evaluate(() => game.player.mode), 'foot', 'ovládání se musí vrátit');
  const position = await page.evaluate(() => ({ x: game.player.pos.x, z: game.player.pos.z }));
  let moved = 0;
  for (const key of ['w', 's', 'a', 'd']) {
    await page.keyboard.down(key); await waitForSim(page, 0.7, Math.max(30_000, (0.7) * 6000)); await page.keyboard.up(key);
    moved = await page.evaluate(p => Math.hypot(game.player.pos.x - p.x, game.player.pos.z - p.z), position);
    if (moved > 0.05) break;
  }
  assert.ok(moved > 0.05, 'hráč se musí znovu pohybovat');
  assert.deepEqual(errors, []);
  console.log('cell-exercise: obě nabídky E, čas, jediný přínos dovedností a návrat pohybu bez chyb konzole');
} finally { await browser.close(); }
