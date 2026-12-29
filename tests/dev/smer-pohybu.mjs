// Směr pohybu na obrazovce: D a páčka vpravo musí postavu vést vpravo, A a páčka vlevo doleva.
// Polohu počítá projekcí kamerou, která stojí na začátku pohybu; ukládá i snímky pro krátký záznam.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/smer-pohybu.mjs [výstup]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/smer-pohybu';
mkdirSync(out, { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'low');
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'cs-CZ' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
try {
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page, { input: 'touch' });
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 30_000 * T });
  const cdp = await context.newCDPSession(page);
  const finger = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: 300, id: 1, radiusX: 8, radiusY: 8, force: 1 }] });
  const press = {
    'klávesa D': [1, () => page.keyboard.down('KeyD'), () => page.keyboard.up('KeyD')],
    'klávesa A': [-1, () => page.keyboard.down('KeyA'), () => page.keyboard.up('KeyA')],
    'dotyk vpravo': [1, async () => { await finger('touchStart', 130); await finger('touchMove', 160); await finger('touchMove', 200); }, () => finger('touchEnd')],
    'dotyk vlevo': [-1, async () => { await finger('touchStart', 130); await finger('touchMove', 100); await finger('touchMove', 60); }, () => finger('touchEnd')],
    'páčka gamepadu vpravo': [1, () => page.evaluate(() => window.game.input.setPad('KeyD', 1)), () => page.evaluate(() => window.game.input.setPad('KeyD', 0))],
  };
  const [x, z] = toLocal(50.0979, 14.4185); // Letenská pláň, volno do všech stran
  let shot = 0;
  for (const yaw of [Math.PI, 0.7]) for (const [name, [side, down, up]] of Object.entries(press)) {
    await page.evaluate(async ([x, z, yaw]) => {
      const g = window.game;
      g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.target.copy(g.player.pos); g.rig.snap();
      await g.waitSim(0.2);
      window.__view = g.camera.clone(); window.__view.updateMatrixWorld(true); window.__from = g.player.pos.clone();
    }, [x, z, yaw]);
    await page.screenshot({ path: `${out}/${String(shot++).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 85 });
    await down();
    try {
      for (let i = 0; i < 5; i++) {
        await waitForSim(page, 0.25, Math.max(30_000, (0.25) * 6000));
        await page.screenshot({ path: `${out}/${String(shot++).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 85 });
      }
    } finally { await up(); }
    const moved = await page.evaluate(() => {
      const { player } = window.game, at = v => v.clone().setY(v.y + 1).project(window.__view).x;
      return { screen: at(player.pos) - at(window.__from), metres: player.pos.distanceTo(window.__from) };
    });
    console.log(`yaw ${yaw.toFixed(2)}, ${name}: ${moved.metres.toFixed(2)} m, na obrazovce ${moved.screen > 0 ? 'vpravo' : 'vlevo'} (${moved.screen.toFixed(3)})`);
    assert.ok(moved.metres > 0.8, `${name}: postava se nepohnula`);
    assert.equal(Math.sign(moved.screen), side, `${name}: opačný směr`);
  }
  assert.deepEqual(errors, []);
  console.log('Směr pohybu odpovídá klávesám, dotyku i páčce.');
} finally { await browser.close(); }
