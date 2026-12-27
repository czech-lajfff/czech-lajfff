// Skrytí karty je řízené, ztráta WebGL a obnovení stránky skutečné. Nejde o zkoušku ukončení procesu Androidem.
import { courierRun } from './lib/courier-run.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, gameUrl, T } from '../lib/browser.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';

const browser = await launchBrowser({ allowContextLoss: true });
try {
  const page = await browser.newPage({ viewport: { width: 808, height: 360 }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await startGame(page, { input: 'touch', buttonTimeout: 300_000 * T });
  await checkRenderer(page);
  const hidden = (value) => page.evaluate(v => {
    // Při skutečné navigaci musí Chrome znovu hlásit skrytí odcházející stránky.
    if (v) Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await page.evaluate(async () => {
    const g = window.game;
    g.input.setVirtual('KeyW', 1);
    await g.waitSim(1);
    g.input.setVirtual('KeyW', 0);
    await g.waitSim(0.5);
  });
  await hidden(true);
  let pos = await page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-save')).pos);
  const checkPosition = async () => {
    const [x, z] = await page.evaluate(() => [window.game.player.pos.x, window.game.player.pos.z]);
    assert.ok(Math.hypot(x - pos[0], z - pos[1]) < 0.5, 'návrat do půl metru od uloženého místa');
  };
  await hidden(false);
  await checkPosition();
  await hidden(true);
  await page.evaluate(() => window.game.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  await page.waitForSelector('#crash:not(.hidden)');
  await Promise.all([page.waitForNavigation({ timeout: 90_000 * T }), hidden(false)]);
  await page.waitForFunction(() => window.game?.started || document.querySelector('#start-btn:not(.hidden):enabled'),
    null, { timeout: 300_000 * T });
  assert.equal(await page.evaluate(() => window.game.started), true, 'přímý návrat bez nabídky');
  await waitGameProgress(page);
  await checkPosition();
  const pickup = await page.evaluate(courierRun, { checkpoint: 'pickup' });
  pos = await page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-save')).pos);
  // Další ztráta WebGL, tentokrát prohlížeč uvolní kartu ještě před návratem.
  await hidden(true);
  const savedAt = () => page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-save')).savedAt);
  const first = await savedAt();
  await page.waitForFunction(time => Date.now() > Date.parse(time), first);
  await page.evaluate(() => window.game.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  await page.waitForSelector('#crash:not(.hidden)');
  assert.notEqual(await savedAt(), first, 'druhý zápis změnil čas');
  await page.addInitScript(() => {
    if (sessionStorage.getItem('test-discarded')) {
      sessionStorage.removeItem('test-discarded');
      Object.defineProperty(document, 'wasDiscarded', { value: true });
    }
  });
  await page.evaluate(() => sessionStorage.setItem('test-discarded', '1'));
  await page.reload();
  await waitGameProgress(page, { timeout: 300_000 * T });
  await checkPosition();
  await page.screenshot({ path: 'test-results/missions/kuryr-dotyk.png' });
  const result = await page.evaluate(courierRun, { checkpoint: 'finish', ...pickup });
  assert.equal(result.deliveries, pickup.remaining);
  assert.equal(result.reward, result.expected);
  assert.equal(result.active, false);
  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  assert.equal(await page.evaluate(() => window.game.started), false);
  assert.deepEqual(errors, []);
  console.log('✓ skrytí, návrat po ztrátě WebGL, uvolnění karty, poloha a jednorázové obnovení');
} finally { await browser.close(); }
