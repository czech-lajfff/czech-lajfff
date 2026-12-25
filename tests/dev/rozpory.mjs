// Drobné rozpory rozhraní (#1348): gamepad Y jen telefon a kříž dolů prkno, fotorežim s přemapovanými klávesami, nový pokus po chybě načítání.
// GAME_URL=http://localhost:5173/ node tests/dev/rozpory.mjs
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(60_000 * T);
  await page.addInitScript(() => {
    const pad = { index: 0, id: 'test', mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.testPad = pad;
    navigator.getGamepads = () => [pad];
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'low');

  // chyba načítání: tlačítko pro nový pokus stránku načte znovu
  await page.route('**/terrain.bin*', route => route.abort());
  await page.goto(url.href);
  const retry = page.locator('#retry-btn');
  await retry.waitFor();
  assert.equal(await retry.innerText(), 'Zkusit znovu');
  assert.ok(await retry.evaluate(el => el === document.activeElement), 'nový pokus má fokus');
  await page.unroute('**/terrain.bin*');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 * T });
  assert.equal(await retry.isHidden(), true);
  console.log('✓ nový pokus po chybě načítání');

  await checkRenderer(page);
  await startGame(page);
  // stisk drží, dokud se neprojeví; uvolnění musí vidět aspoň dva snímky (sdílený stroj kreslí pomalu)
  const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
  const board = async (on) => {
    await page.evaluate(() => { window.testPad.buttons[13].pressed = true; });
    await page.waitForFunction(want => !!window.game.skateboard?.motion === want, on);
    await page.evaluate(() => { window.testPad.buttons[13].pressed = false; });
    await frames();
  };
  await page.evaluate(() => { document.hasFocus = () => true; window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: window.testPad })); });
  const riding = () => page.evaluate(() => !!window.game.skateboard?.motion);
  await page.evaluate(() => { const g = window.game; g.phone.toggle(false); if (g.paused) g.setPaused(false); });
  await page.evaluate(() => { window.testPad.buttons[3].pressed = true; });
  await page.waitForFunction(() => window.game.phone.open);
  assert.equal(await riding(), false, 'Y otevře telefon a nenasedne na prkno');
  await page.evaluate(() => { window.testPad.buttons[3].pressed = false; window.game.phone.toggle(false); });
  await page.waitForFunction(() => !window.game.paused && !window.game.input.uiOpen);
  await frames();
  await board(true);
  await board(false);
  console.log('✓ gamepad: Y telefon, kříž dolů prkno');

  // fotorežim: pohyb dopředu na přemapované klávese
  const moved = async (key) => {
    const at = () => page.evaluate(() => { const { x, z } = window.game.photoMode.offset; return [x, z]; });
    const a = await at();
    await page.keyboard.down(key); await page.waitForTimeout(700); await frames(); await page.keyboard.up(key);
    const b = await at();
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, bindings: { KeyW: 'KeyI' } }); g.photoMode.open(); });
  await page.waitForFunction(() => window.game.photoMode.active);
  assert.match(await page.locator('.photo-panel p').first().innerText(), /I/, 'nápověda ukazuje nastavené klávesy');
  assert.ok(await moved('i') > 0.1, 'přemapovaná klávesa hýbe kamerou');
  assert.equal(await moved('w'), 0, 'původní klávesa po přemapování nic nedělá');
  await page.keyboard.press('o');
  await page.waitForFunction(() => !window.game.photoMode.active);
  console.log('✓ fotorežim respektuje nastavení kláves');
} finally {
  await browser.close();
}
