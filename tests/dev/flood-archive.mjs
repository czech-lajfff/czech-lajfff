// Prohlédne hodinové záznamy průtoku ČHMÚ za povodně 2002 a 2013 v telefonu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/flood-archive.mjs [adresář snímků]
//          PW_GL=mesa + xvfb-run; PW_BROWSER=firefox ověří i druhý prohlížeč.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { clearWeather } from '../lib/fixed-scene.mjs';
import { checkRenderer, engine, launchBrowser, soft } from '../lib/browser.mjs';
import { collectDiagnostics } from '../lib/console.mjs';

const out = process.argv[2] ?? 'test-results/flood-archive';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  collectDiagnostics(page, errors);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * (soft ? 4 : 1) });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 60_000 * (soft ? 4 : 1) });
  await clearWeather(page);
  await page.keyboard.press('KeyP');
  await page.waitForSelector('#phone:not(.hidden)');
  await page.locator('#phone [data-a="flood-archive"]').click();

  const phone = page.locator('#phone');
  await phone.locator('.flood-archive__chart').waitFor();
  assert.match(await phone.innerText(), /Povodňový archiv/);
  assert.match(await phone.innerText(), /5\s?160 m³\/s/);
  assert.match(await phone.locator('.flood-archive__peak small').innerText(), /14\. 8\.|14 Aug/);
  assert.match(await phone.locator('.flood-archive__source a').getAttribute('href'), /H_0-203-1-200100_HQ_2002\.json$/);
  assert.equal(await phone.locator('[data-a="flood-year"][data-v="2002"]').getAttribute('aria-pressed'), 'true');
  await page.screenshot({ path: `${out}/flood-archive-2002.png` });

  const timeline = phone.locator('[data-a="flood-seek"]');
  await timeline.focus();
  await timeline.press('Home');
  assert.equal(await timeline.inputValue(), '0');
  assert.equal((await phone.locator('[data-flood-value]').innerText()).replace(/\D/g, ''), '129');
  assert.match(await phone.locator('[data-flood-time]').innerText(), /7\. 8\.|7 Aug/);

  await phone.locator('[data-a="flood-year"][data-v="2013"]').click();
  assert.equal(await phone.locator('[data-a="flood-year"][data-v="2013"]').getAttribute('aria-pressed'), 'true');
  assert.match(await phone.innerText(), /3\s?040 m³\/s/);
  assert.match(await phone.locator('.flood-archive__peak small').innerText(), /4\. 6\.|4 Jun/);
  await page.screenshot({ path: `${out}/flood-archive-2013.png` });

  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  assert.match(await phone.innerText(), /Flood archive/);
  assert.match(await phone.innerText(), /Hourly mean · Prague-Chuchle/);
  assert.match(await phone.innerText(), /Czech Hydrometeorological Institute/);
  assert.match(await phone.innerText(), /does not change the water in the city yet/);
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));
  assert.match(await phone.innerText(), /Povodňový archiv/);

  assert.deepEqual(errors, [], `Chyby prohlížeče: ${errors.join(' | ')}`);
  console.log(`✓ ${engine}: archivní průtoky 2002/2013, časová osa, zdroj, cs/en a konzole bez chyb`);
} finally {
  await browser.close();
}
