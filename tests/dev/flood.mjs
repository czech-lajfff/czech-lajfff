// Povodeň 2002: běžící telefonní scénář, archivní posuvník, worker rozlivu a návrat bez zápisu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/flood.mjs [adresář pro snímky]
// Mesa: PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/flood.mjs <output-directory>
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { collectDiagnostics } from '../lib/console.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/flood';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  collectDiagnostics(page, errors);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await checkRenderer(page);
  await startGame(page);
  await waitGameProgress(page, { timeout: 90_000 });

  // Keep the before/after camera fixed over the lower Kampa courtyard and point it toward the river.
  await page.evaluate(async () => {
    const { toLocal } = await import('/src/geo/proj.ts');
    const game = window.game;
    const [x, z] = toLocal(50.083759, 14.4083727);
    game.player.spawn(x, z, Math.PI / 2);
    game.rig.target.copy(game.player.pos);
    game.rig.yaw = Math.PI;
    game.rig.pitch = 0.82;
    game.rig.height = 2;
    game.rig.distance = game.rig.targetDistance = 40;
    game.rig.snap();
  });
  await page.waitForFunction(() => window.game.world.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing === 0, null, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/rozliv-pred.jpg`, type: 'jpeg', quality: 90 });

  const before = await page.evaluate(() => ({
    instant: window.game.time.abs * 1000,
    live: window.game.time.live,
    x: window.game.player.pos.x,
    z: window.game.player.pos.z,
    save: localStorage.getItem('prague-life-save'),
  }));
  await page.keyboard.press('p');
  await page.locator('#phone [data-a="flood-2002"]').click();
  assert.match(await page.locator('#phone').innerText(), /citlivé téma|Content note/i, 'úvodní upozornění');
  await page.locator('#phone [data-a="flood:start"]').click();
  await page.waitForSelector('#flood-time', { timeout: 5000 });
  // Vstup do relace hru jednou uloží na původním místě, dál už se slot nesmí změnit.
  before.save = await page.evaluate(() => localStorage.getItem('prague-life-save'));
  assert.ok(before.save, 'hra se před povodní uložila');
  const [savedX, savedZ] = JSON.parse(before.save).pos;
  assert.ok(Math.hypot(savedX - before.x, savedZ - before.z) < 1, 'uložená poloha je ta před povodní');

  // August 14, 12:00 CEST is slider hour 180 from 7 August at 00:00 local.
  await page.locator('#flood-time').evaluate((input) => {
    input.value = '180';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(() => {
    const flood = window.game.floodScenario;
    return flood.currentFlow >= 5100 && flood.result?.wetCells > 0 && !flood.workerBusy;
  }, null, { timeout: 180_000 });
  const result = await page.evaluate(() => {
    const game = window.game, flood = game.floodScenario, layer = flood.layer;
    const calls = game.renderer.info.render.calls;
    return {
      active: flood.active,
      currentFlow: flood.currentFlow,
      wetCells: flood.result.wetCells,
      bounds: flood.result.bounds,
      floodObjects: game.scene.children.filter((node) => node.name === 'historical-flood-spill').length,
      triangles: layer.mesh.geometry.index?.count / 3,
      calls,
      riverChanged: Math.max(...Array.from(game.terrain.water.levels)) > 5,
      peopleVisible: game.people.mesh.visible,
      checks: document.querySelector('#flood-check')?.textContent,
      saveAttempt: game.save(),
      save: localStorage.getItem('prague-life-save'),
      slider: document.querySelector('#flood-time')?.value,
    };
  });
  assert.equal(result.active, true);
  assert.ok(result.currentFlow >= 5100 && result.currentFlow <= 5160, `průtok: ${result.currentFlow}`);
  assert.ok(result.wetCells > 100, `rozliv je příliš malý: ${result.wetCells} buněk`);
  assert.equal(result.floodObjects, 1, 'zatopenou plochu kreslí jedna síť');
  assert.ok(result.triangles <= 400_000, `rozpočet trojúhelníků: ${result.triangles}`);
  assert.equal(result.riverChanged, true, 'mění se také hladina hlavního koryta');
  assert.equal(result.peopleVisible, false, 'v zaplavené relaci nejsou chodci jako oběti');
  assert.match(result.checks ?? '', /4\/4|4 of 4/, `kontrola Kampy a Karlína: ${result.checks}`);
  assert.equal(result.saveAttempt, false, 'ukládání je po dobu scénáře vypnuté');
  assert.equal(result.save, before.save, 'běžný slot zůstal beze změny');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/rozliv-po.jpg`, type: 'jpeg', quality: 90 });

  // The same worker mask drives collision: moving to the documented wet Kampa control becomes swimming.
  await page.evaluate(async () => {
    const { toLocal } = await import('/src/geo/proj.ts');
    const [x, z] = toLocal(50.083759, 14.4083727);
    window.game.player.spawn(x, z, Math.PI / 2);
  });
  await page.waitForFunction(() => window.game.player.swimming, null, { timeout: 10_000 });

  await page.locator('#flood-panel [data-action="exit"]').click();
  await page.waitForFunction(() => !window.game.floodScenario.active && !document.querySelector('#flood-panel'));
  const restored = await page.evaluate(() => ({
    instant: window.game.time.abs * 1000,
    live: window.game.time.live,
    x: window.game.player.pos.x,
    z: window.game.player.pos.z,
    save: localStorage.getItem('prague-life-save'),
  }));
  assert.equal(restored.live, before.live, 'obnovil se živý / ruční režim hodin');
  if (before.live) assert.ok(restored.instant >= before.instant && restored.instant <= Date.now() + 1000, 'obnovil se živý čas');
  else assert.ok(Math.abs(restored.instant - before.instant) < 2000, 'obnovil se čas před scénářem');
  assert.ok(Math.hypot(restored.x - before.x, restored.z - before.z) < 0.2, 'obnovila se původní pozice');
  assert.equal(restored.save, before.save, 'uložení zůstalo stejné i po ukončení');
  assert.deepEqual(errors, [], `chyby v prohlížeči: ${errors.join(' | ')}`);
  console.log(`✓ Povodeň 2002: ${result.wetCells} zaplavených buněk po 4 m, jeden mesh, ${result.triangles} trojúhelníků, ${result.calls} draw calls`);
  console.log(`✓ ${result.checks}; čas, pozice a běžné uložení se po relaci obnovily`);
} finally {
  await browser.close();
}
