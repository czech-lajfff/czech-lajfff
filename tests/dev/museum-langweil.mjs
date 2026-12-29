import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = 'test-results/museum-langweil';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await fixClock(page, [2026, 6, 16]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 * T });
  await checkRenderer(page);

  const [x, z] = toLocal(50.09012, 14.43843);
  await page.evaluate(([x, z]) => {
    game.time.setDate(2026, 6, 16);
    game.time.seconds = 13 * 3600;
    game.time.paused = true;
    game.city.weather.force('clear', 999, true);
    game.player.spawn(x, z, 0);
  }, [x, z]);
  await page.waitForFunction(([x, z]) => !game.world.missingAround(x, z).missing && !game.world.lodPending, [x, z], { timeout: 180000 * T });
  await page.evaluate(([x, z]) => {
    const p = game.attractions.snapToWall(x, z);
    game.player.spawn(...p, 0);
    game.rig.update = () => {
      const y = game.collision.groundAt(x, z).y;
      game.camera.position.set(x - 7, y + 3.2, z - 7);
      game.camera.lookAt(x, y + 1.5, z);
    };
  }, [x, z]);
  await page.waitForFunction(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Muzeum Prahy'), null, { timeout: 60000 * T });
  await page.screenshot({ path: `${out}/vchod.jpg` });

  const dialog = page.locator('#dialog');
  const useDoor = async () => {
    await page.waitForFunction(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Muzeum Prahy'));
    await page.keyboard.down('KeyE');
    await dialog.waitFor({ state: 'visible' });
    await page.keyboard.up('KeyE');
  };
  await useDoor();
  assert.equal(await dialog.locator('button').count(), 2);
  assert.match(await dialog.innerText(), /vstup zdarma/i);
  const money = await page.evaluate(() => game.economy.money);
  await dialog.getByRole('button', { name: /Vstoupit/ }).click();
  await page.waitForFunction(() => game.interiors.current?.type === 'florenc' && !game.fading, null, { timeout: 60000 * T });
  assert.equal(await page.evaluate(() => game.economy.money), money);

  await page.evaluate(() => {
    game.rig.update = () => {
      game.camera.position.set(2.4, 4.1, 6.7);
      game.camera.lookAt(0, 1.2, -3.25);
    };
  });
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  await page.screenshot({ path: `${out}/interier.jpg` });
  await page.evaluate(() => {
    game.rig.update = () => {
      game.camera.position.set(3.2, 3.6, 0.3);
      game.camera.lookAt(0, 1.25, -3.25);
    };
  });
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  const modelStats = await page.evaluate(() => {
    const game = window.game;
    const model = game.interiors.scene?.getObjectByName('museum:langweil-model');
    if (!model) return null;
    const stats = model.userData.langweil;
    game.renderer.render(game.interiors.scene, game.camera);
    return { ...stats, calls: game.renderer.info.render.calls, triangles: game.renderer.info.render.triangles };
  });
  assert.ok(modelStats, 'Langweilův sál musí obsahovat vygenerovaný model.');
  assert.ok(modelStats.buildings >= 400, `čekáno alespoň 400 budov, nalezeno ${modelStats.buildings}`);
  assert.ok(modelStats.roads > 1000 && modelStats.waterBodies > 0, 'model musí zahrnovat uliční síť i Vltavu.');
  assert.ok(modelStats.triangles > modelStats.buildings * 5);
  assert.ok(modelStats.calls <= 150, `interiér má ${modelStats.calls} mesh drawů`);
  assert.ok(modelStats.triangles <= 400000, `interiér má ${modelStats.triangles} trojúhelníků`);
  await page.screenshot({ path: `${out}/model.jpg` });

  await page.evaluate(() => game.player.pos.set(0, 0, 3.8));
  const hallPrompt = 'Prohlédnout Živý sál';
  await page.waitForFunction(text => document.querySelector('#hud-prompt.show')?.textContent.includes(text), hallPrompt);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => [...document.querySelectorAll('#hud-notify .notify')].some(node => node.textContent.includes('Antonín Langweil')));
  await page.evaluate(() => game.player.pos.set(0, 0, -6.7));
  const modelHallPrompt = 'Prohlédnout sál Langweilova modelu';
  await page.waitForFunction(text => document.querySelector('#hud-prompt.show')?.textContent.includes(text), modelHallPrompt);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => [...document.querySelectorAll('#hud-notify .notify')].some(node => node.textContent.includes('Antonín Langweil')));

  await page.evaluate(() => game.player.pos.set(0, 0, -1.65));
  const modelPrompt = 'Prohlédnout zmenšený model Starého Města';
  await page.waitForFunction(text => document.querySelector('#hud-prompt.show')?.textContent.includes(text), modelPrompt);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => [...document.querySelectorAll('#hud-notify .notify')].some(node => node.textContent.includes('Antonín Langweil')));
  await page.evaluate(() => game.player.pos.set(0, 0, 6.9));
  await page.waitForFunction(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Odejít ven'));
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => !game.interiors.current && !game.fading, null, { timeout: 60000 * T });
  assert.equal(await page.evaluate(() => game.outdoors), true);
  assert.deepEqual(errors, []);
  console.log(`✓ Vstup zdarma, průchod oběma sály, model ${modelStats.buildings} budov / ${modelStats.roads} úseků silnic / ${modelStats.waterBodies} vodních ploch, ${modelStats.triangles} trojúhelníků; ${modelStats.calls} vykreslovacích volání, bez chyb.`);
} finally {
  await browser.close();
}
