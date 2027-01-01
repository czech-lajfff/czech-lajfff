// Venkovní foťák minimapu skryje. Během focení se nekreslí a po zavření se vykreslování obnoví.
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await startGame(page, { input: 'keyboard', buttonTimeout: 240_000 * T });
  await checkRenderer(page);
  await page.evaluate(() => {
    const g = window.game, draw = g.maps.drawMini.bind(g.maps);
    g.maps.cameraTest = { hidden: 0, visible: 0 };
    g.maps.drawMini = () => {
      g.maps.cameraTest[g.photo.cameraMode ? 'hidden' : 'visible']++;
      draw();
    };
  });
  const map = page.locator('#minimap');
  await page.waitForFunction(() => window.game.maps.cameraTest.visible > 0);
  await map.waitFor({ state: 'visible' });

  await page.keyboard.press('KeyC');
  await page.locator('#hud.camera').waitFor();
  await map.waitFor({ state: 'hidden' });
  const whileHidden = await page.evaluate(async () => {
    await window.game.waitSim(0.75);
    return { ...window.game.maps.cameraTest };
  });
  assert.equal(whileHidden.hidden, 0);

  await page.keyboard.press('Escape');
  await map.waitFor({ state: 'visible' });
  await page.waitForFunction(count => window.game.maps.cameraTest.visible > count, whileHidden.visible);
  console.log('Foťák: 0 volání kresby skryté minimapy, po zavření se kresba obnovila.');
} finally {
  await browser.close();
}
