// Průchod na každé šířce zahrnuje návrat nasazení a úložiště,
// které při prvním pokusu zápis tiše zahodí.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { gameUrl, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/version-notice';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  for (const [width, height] of [[1280, 720], [320, 640]]) {
    const touch = width === 320;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch, locale: 'cs-CZ' });
    const url = gameUrl();
    url.searchParams.set('quality', 'low');
    if (touch) url.searchParams.set('touch', '1');
    await fixClock(page, [2026, 6, 15, 11]);
    let reads = 0;
    const update = '9999999999999999999999999999999999999999';
    let served = update;
    const responses = [];
    await page.route('**/version.json', route => {
      reads++;
      const commit = responses.length ? responses.shift() : served;
      if (commit === null) return route.fulfill({ status: 503 });
      return route.fulfill({ json: { version: `alfa-${commit.slice(0, 9)}`, commit } });
    });
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    const [, shortCommit] = (await page.locator('meta[name="build"]').getAttribute('content')).split(' ');
    assert.match(shortCommit, /^[a-f0-9]{7,40}$/);
    const current = process.env.VITE_BUILD_SHA ?? shortCommit.padEnd(40, '0');
    assert.ok(current.startsWith(shortCommit));
    await startGame(page, { input: touch ? 'touch' : 'keyboard', timeout: 180000 });
    await page.evaluate(() => {
      const g = window.game;
      if (g.onboarding.active) g.onboarding.toggle();
      if (g.paused) g.setPaused(false);
      g.input.unlock();
      return g.startVersionNotice(1000);
    });
    const hud = page.locator('#hud > #version-update');
    await hud.waitFor({ timeout: 20000 });
    assert.ok(reads >= 2);
    const shot = async (label, card) => {
      const bounds = await card.boundingBox();
      assert.ok(bounds && bounds.x >= -1 && bounds.x + bounds.width <= width + 1, JSON.stringify(bounds));
      assert.ok(await card.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
      await page.screenshot({ path: `${out}/${width}-${label}.png` });
    };
    const lang = language => page.evaluate(language => {
      const g = window.game;
      g.setSettings({ ...g.settings, language });
    }, language);
    await shot('hud-cs', hud);
    await lang('en');
    await hud.getByText('An update is available').waitFor();
    await shot('hud-en', hud);
    const later = hud.getByRole('button', { name: 'Later' });
    if (touch) await later.tap();
    else await later.click();
    await hud.waitFor({ state: 'detached' });
    await page.evaluate(() => window.game.setPaused(true));
    const pause = page.locator('#pause #version-update');
    await pause.waitFor();
    await shot('pause-en', pause);
    await lang('cs');
    await pause.getByText('Je tu aktualizace').waitFor();
    await shot('pause-cs', pause);
    await page.evaluate(() => { window.game.temporaryNote = () => ''; });
    await pause.getByText('Aktualizace se načte po obnovení stránky.').waitFor();
    assert.equal(await pause.getByRole('button', { name: 'Uložit a obnovit' }).count(), 0);
    await page.evaluate(() => { window.game.temporaryNote = null; });

    served = current;
    responses.push(current, null, current, current);
    await pause.waitFor({ state: 'detached' });
    assert.equal(responses.length, 0);
    served = update;
    await pause.getByRole('button', { name: 'Později' }).waitFor();

    await page.evaluate(() => {
      window.restoreSaveSetter = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key !== 'prague-life-save') window.restoreSaveSetter.call(this, key, value);
      };
    });
    const reload = pause.getByRole('button', { name: 'Uložit a obnovit' });
    await reload.press('Enter');
    await pause.getByText('Postup se nepodařilo uložit, stránku jsme neobnovili.').waitFor();
    assert.equal(page.url(), url.href);
    await shot('chyba-cs', pause);
    await page.evaluate(() => {
      Storage.prototype.setItem = window.restoreSaveSetter;
      window.addEventListener('beforeunload', event => { event.preventDefault(); event.returnValue = ''; }, { once: true });
    });
    const refusedReload = page.waitForEvent('dialog', dialog => dialog.type() === 'beforeunload').then(dialog => dialog.dismiss());
    await reload.press('Enter');
    await refusedReload;
    await pause.getByText('Stránku se nepodařilo obnovit. Zkus to znovu.').waitFor({ timeout: 35_000 });
    assert.ok(await reload.isEnabled());
    assert.equal(page.url(), url.href);
    const navigated = page.waitForEvent('framenavigated', frame => frame === page.mainFrame());
    await reload.press('Enter');
    await navigated;
    const snapshot = await page.evaluate(() => localStorage.getItem('prague-life-save'));
    const save = JSON.parse(snapshot);
    assert.ok(save.savedAt);
    await startGame(page, { input: touch ? 'touch' : 'keyboard', timeout: 180000 });
    assert.equal(await page.evaluate(() => window.game.economy.money), save.money);
    assert.equal(await page.evaluate(() => localStorage.getItem('prague-life-save')), snapshot);
    console.log(`${width} px: HUD a pauza cs/en, Později, návrat nasazení, selhání čtení zpět, ruční obnova a načtení postupu OK`);
    await page.close();
  }
} finally { await browser.close(); }
