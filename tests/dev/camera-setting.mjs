// Volba „Kamera při chůzi“ v nastavení: omezený pohyb ji zamkne, uloženou volbu nezmění; úzký displej s větším písmem.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/camera-setting.mjs [výstup]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/camera-setting'; mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl(); url.searchParams.set('quality', 'low'); url.searchParams.set('lang', 'en');
  await page.goto(url.href); await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await startGame(page);
  const change = (patch) => page.evaluate((p) => { const m = window.game.settingsMenu; m.set(p, true); }, patch);
  await change({ language: 'en' });
  await page.evaluate(() => window.game.settingsMenu.show());
  const side = page.locator('#set-camera-side'), calm = page.locator('[data-toggle="reducedMotion"]');
  const state = async () => ({ value: await side.inputValue(), disabled: await side.isDisabled(),
    saved: await page.evaluate(() => window.game.settings.cameraSide), centered: await page.evaluate(() => window.game.rig.centered) });
  assert.deepEqual(await state(), { value: 'shoulder', disabled: false, saved: 'shoulder', centered: false });
  await calm.focus(); await page.keyboard.press('Space');
  assert.equal(await calm.isChecked(), true);
  assert.deepEqual(await state(), { value: 'center', disabled: true, saved: 'shoulder', centered: false });
  await calm.focus(); await page.keyboard.press('Space');
  assert.equal(await calm.isChecked(), false);
  assert.deepEqual(await state(), { value: 'shoulder', disabled: false, saved: 'shoulder', centered: false });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.querySelector('#set-camera-side').disabled);
  assert.equal((await state()).value, 'center');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => !document.querySelector('#set-camera-side').disabled);
  assert.equal((await state()).value, 'shoulder');
  assert.equal(await page.getByLabel('Walking camera').getAttribute('id'), 'set-camera-side', 'popisek patří k výběru');
  await side.focus(); await page.keyboard.press('ArrowDown');
  assert.deepEqual(await state(), { value: 'center', disabled: false, saved: 'center', centered: true });
  await side.selectOption('shoulder');
  await change({ largeText: true });
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await side.scrollIntoViewIfNeeded();
    const fit = await side.evaluate((el) => {
      const panel = el.closest('.set-body'), r = el.getBoundingClientRect(), p = panel.getBoundingClientRect(), css = getComputedStyle(el);
      const ink = document.createElement('canvas').getContext('2d'); ink.font = css.font;
      const text = Math.max(...[...el.options].map((o) => ink.measureText(o.text).width));
      return { inside: r.left >= p.left && r.right <= p.right + 0.5, overflow: panel.scrollWidth - panel.clientWidth,
        room: r.width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 20 - text };
    });
    console.log(width, JSON.stringify(fit));
    await page.screenshot({ path: `${out}/${width}.png` });
    assert.ok(fit.inside && fit.overflow <= 0 && fit.room >= 0, `řádek se na ${width} px nevejde`);
  }
  assert.deepEqual(errors, []);
  console.log('camera-setting: v pořádku');
} finally { await browser.close(); }
