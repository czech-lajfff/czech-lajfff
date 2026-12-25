// Ovládání BMX na dotyku a standardním gamepadu (PW_GL=mesa pod Xvfb).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser({ longRun: true });
const errors = [];
async function boot(page, url) {
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30_000 * T });
  return await page.evaluate(async () => {
    const [{ anchor }, { PUMP_TRACK }] = await Promise.all([
      import('/src/world/skatepark.ts'), import('/src/world/bmxCourse.ts'),
    ]);
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 12 * 3600;
    const w = g.city.weather;
    w.force('clear', 999, true); w.wet = 0; w.snowCover = 0;
    const x = anchor[0] + PUMP_TRACK.x + PUMP_TRACK.rx - 0.55;
    const z = anchor[1] + PUMP_TRACK.z - 0.55;
    g.player.spawn(x, z, 0);
    return [x, z];
  });
}

try {
  // The same DOM controls that appear on phones must mount the BMX and send its jump/trick actions.
  const touchContext = await browser.newContext({ viewport: { width: 980, height: 650 }, locale: 'cs-CZ', hasTouch: true, isMobile: true });
  const touchPage = await touchContext.newPage();
  const touchUrl = gameUrl(); touchUrl.searchParams.set('touch', '1');
  const touchPos = await boot(touchPage, touchUrl);
  await touchPage.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 90)
    && !!window.game.scene.getObjectByName('bmx-course'), touchPos, { timeout: 90_000 * T, polling: 100 });
  await touchPage.locator('#touch [data-touch="bmx-mount"]').tap();
  await touchPage.waitForFunction(() => window.game.bmx.riding, null, { timeout: 15_000 * T });
  await touchPage.evaluate(() => { window.game.bmx.motion.speed = 3; });
  await touchPage.locator('#touch [data-touch="bmx-jump"]').tap();
  await touchPage.waitForFunction(() => window.game.bmx.motion?.phase === 'air', null, { timeout: 10_000 * T });
  await touchPage.locator('#touch [data-touch="bmx-barspin"]').tap();
  await touchPage.waitForFunction(() => window.game.sport.current?.state === 'active'
    && window.game.sport.current.combo?.lastTrick === 'bmx_barspin', null, { timeout: 10_000 * T });
  await touchContext.close();

  // A standard controller: D-pad up mounts, A jumps, X barspins, LB wheelies, RB tailwhips.
  const padContext = await browser.newContext({ viewport: { width: 980, height: 650 }, locale: 'cs-CZ' });
  await padContext.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { id: 'Boat BMX test pad', index: 0, connected: true, mapping: 'standard', timestamp: 0,
      axes: [0, 0, 0, 0], buttons, hapticActuators: [], vibrationActuator: null };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    window.__bmxPad = pad;
  });
  const padPage = await padContext.newPage();
  const padUrl = gameUrl(); padUrl.searchParams.set('touch', '0');
  const padPos = await boot(padPage, padUrl);
  await padPage.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 90)
    && !!window.game.scene.getObjectByName('bmx-course'), padPos, { timeout: 90_000 * T, polling: 100 });
  await padPage.bringToFront();
  await padPage.evaluate(() => { window.__bmxPad.buttons[12].pressed = true; window.__bmxPad.buttons[12].value = 1; });
  await padPage.waitForFunction(() => window.game.bmx.riding, null, { timeout: 15_000 * T });
  await padPage.evaluate(() => {
    window.__bmxPad.buttons[12].pressed = false; window.__bmxPad.buttons[12].value = 0;
    window.game.bmx.motion.speed = 3;
    window.__bmxPad.buttons[0].pressed = true; window.__bmxPad.buttons[0].value = 1;
  });
  await padPage.waitForFunction(() => window.game.bmx.motion?.phase === 'air', null, { timeout: 10_000 * T });
  await padPage.evaluate(() => { window.__bmxPad.buttons[0].pressed = false; window.__bmxPad.buttons[0].value = 0; });
  await padPage.evaluate(() => { window.__bmxPad.buttons[2].pressed = true; window.__bmxPad.buttons[2].value = 1; });
  await padPage.waitForFunction(() => window.game.sport.current?.state === 'active'
    && window.game.sport.current.combo?.lastTrick === 'bmx_barspin', null, { timeout: 10_000 * T });
  await padContext.close();
  assert.deepEqual(errors, []);
  console.log('✓ BMX: dotykový start, skok a barspin; gamepad D-pad, A a X; bez chyb v konzoli');
} finally {
  await browser.close();
}
