// #217: vstup z prohlížeče, cestující na sedačce a poloha vykreslené instance po uspání.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240000 });
  await checkRenderer(page);
  await startGame(page);
  await page.waitForFunction(() => window.game.started);
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 60000 });

  const canvas = page.locator('#app > canvas').first();
  await canvas.click();
  await page.waitForFunction(() => window.game.input.locked);
  await page.evaluate(() => window.game.attractions.lennon.open());
  await page.waitForFunction(() => window.game.input.uiOpen && !document.pointerLockElement);
  await page.keyboard.down('KeyW');
  assert.equal(await page.evaluate(() => window.game.input.isDown('KeyW')), false);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.game.input.uiOpen && !window.game.attractions.lennon.isOpen);
  await canvas.click(); // stejně jako po běžném dialogu se zámek vrací gestem
  await page.waitForFunction(() => window.game.input.locked && !window.game.paused);
  await page.keyboard.down('KeyW');
  assert.ok(await page.evaluate(() => window.game.input.isDown('KeyW')));
  await page.keyboard.up('KeyW');

  assert.ok(await page.evaluate(async () => {
    const { PROP_SPECS } = await import('/src/physics/propLogic.ts');
    const g = window.game, ph = g.physics;
    // První rekvizita bude i první instancí svého druhu, kameru dáme do jejího dosahu.
    const q = ph.props[0];
    ph.simulate(0, q.x, q.z, null);
    q.body.setTranslation({ x: q.x + 50, y: q.pos.y + 100, z: q.z }, true);
    ph.simulate(0, q.x, q.z, null);
    const t = q.body.translation();
    g.camera.position.copy(t);
    ph.draw();
    const mesh = ph.meshes.get(q.kind), matrix = mesh.matrix.clone();
    mesh.getMatrixAt(0, matrix);
    // Model má počátek u země, těleso ve středu.
    return q.body.isSleeping() && mesh.count > 0 && Math.abs(matrix.elements[12] - t.x) < 0.001
      && Math.abs(matrix.elements[13] + PROP_SPECS[q.kind].half[1] - t.y) < 0.001
      && Math.abs(matrix.elements[14] - t.z) < 0.001;
  }), 'vykreslená instance odpovídá uspanému tělesu');

  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 12, 5);
    g.time.seconds = 12 * 3600;
    g.attractions.tickets.set('zoo', 20261205);
    const { lower } = g.attractions.zoo.liftStations;
    g.player.spawn(lower.x, lower.z, 0);
  });
  await page.waitForFunction(() => window.game.attractions.zoo.built, null, { timeout: 150000 });
  await page.evaluate(() => window.game.attractions.zoo.startRide(true));
  await page.waitForFunction(() => window.game.attractions.zoo.riding && window.game.player.avatar.root.visible);
  await page.keyboard.press('KeyM');
  await page.waitForFunction(() => window.game.maps.bigOpen);
  await page.keyboard.press('KeyM');
  await page.waitForFunction(() => !window.game.maps.bigOpen);
  assert.ok(await page.evaluate(() => window.game.attractions.zoo.riding && window.game.player.avatar.root.visible),
    'po zavření mapy je cestující stále vidět na lanovce');
  assert.deepEqual(errors, []);
  console.log('Lanovka, vstup u zdi a instance rekvizity: bez chyb.');
} finally {
  await browser.close();
}
