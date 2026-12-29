// 30s průlet: z volby grafiky rovnou v otevřené simulaci, živé FPS, malý panel, doporučení a použití bez nového načtení.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/flight.mjs <složka>
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/flight';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
for (const [name, options] of [['pc', { viewport: { width: 1280, height: 720 } }], ['telefon', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]]) {
  const context = await browser.newContext({ locale: 'cs-CZ', recordVideo: { dir: out, size: options.viewport }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000 * T);
  page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
  const url = gameUrl();
  url.searchParams.set('choice', '1');
  await page.goto(url.href);
  await page.locator('#quality-choice [data-try]').click({ timeout: 300_000 * T });
  // první příprava: velký panel uprostřed, ne černý obraz s proužkem v rohu
  await page.waitForSelector('#flight .flight-wait, #quality-choice [role="status"]', { timeout: 300_000 * T });
  await page.screenshot({ path: `${out}/${name}-priprava.png` });
  const shown = () => page.evaluate(() => ['hud', 'touch'].filter((id) => document.getElementById(id)?.checkVisibility()));
  check((await shown()).length === 0, `${name}: při přípravě není vidět HUD`);
  await page.waitForSelector('#flight .flight-scene', { timeout: 300_000 * T });
  await checkRenderer(page);
  const t0 = Date.now();
  check(await page.evaluate(() => window.game.settings.quality === 'high' && localStorage.getItem('prague-life-settings') === null), `${name}: letí ve Vysoké a nic neukládá`);
  await page.waitForFunction(() => document.querySelector('.flight-fps')?.textContent, null, { timeout: 120_000 * T });
  await page.screenshot({ path: `${out}/${name}-prulet.png` });
  const share = await page.evaluate(() => { const r = document.querySelector('.flight-panel').getBoundingClientRect(); return r.width * r.height / (innerWidth * innerHeight); });
  check(share < (name === 'pc' ? 0.05 : 0.13), `${name}: panel za letu zabírá ${(share * 100).toFixed(1)} % obrazu`);
  await page.evaluate(() => { window.flightMark = 1; });
  // Karlův most: kamera musí zůstat na mostovce, ne nad vodou pod ním
  await page.waitForFunction(() => document.querySelector('.flight-scene')?.textContent === 'Karlův most' && window.game.director?.at > 0.6, null, { timeout: 200_000 * T });
  const deck = await page.evaluate(() => { const c = window.game.camera.position; return c.y - window.game.terrain.waterLevelAt(c.x, c.z); });
  check(deck > 6, `${name}: kamera na mostě je ${deck.toFixed(1)} m nad hladinou`);
  await page.screenshot({ path: `${out}/${name}-most.png` });
  await page.waitForSelector('#flight [data-act="apply"]', { timeout: 300_000 * T });
  console.log(`${name}: ${Math.round((Date.now() - t0) / 1000)} s, ${await page.textContent('#flight-title')} / ${await page.textContent('#flight .menu-hint')}`);
  await page.screenshot({ path: `${out}/${name}-vysledek.png` });
  await page.click('[data-act="report"]');
  await page.waitForSelector('#report:not(.hidden)');
  await page.screenshot({ path: `${out}/${name}-hlaseni.png` });
  await page.keyboard.press('Escape');
  await page.click('#flight [data-act="apply"]');
  await page.waitForSelector('#flight', { state: 'detached' });
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  const after = await page.evaluate(() => ({ same: window.flightMark === 1, stored: !!localStorage.getItem('prague-life-settings'), chosen: window.game.settings.qualityChosen, live: window.game.time.live, director: !!window.game.director, paused: window.game.paused }));
  check(after.same && after.stored && after.chosen && after.live && !after.director && !after.paused, `${name}: po Použít běží dál bez nového načtení (${JSON.stringify(after)})`);
  await page.screenshot({ path: `${out}/${name}-po.png` });
  await context.close();
}
// stávající hráč: jazyk na stránce průletu ani přeskočení nic nezmění
{
  const context = await browser.newContext({ locale: 'cs-CZ' });
  await context.addInitScript(() => {
    if (location.protocol !== 'about:' && !localStorage.getItem('prague-life-settings')) localStorage.setItem('prague-life-settings', JSON.stringify({ v: 4, quality: 'low', qualityChosen: true, autoQuality: true, weather: 'real', muted: true }));
  });
  const page = await context.newPage();
  const url = gameUrl();
  url.searchParams.set('benchmark', '1');
  await page.goto(url.href);
  const stored = () => page.evaluate(() => localStorage.getItem('prague-life-settings'));
  const before = await stored();
  await page.locator('#flight .flight-fps:not(:empty)').waitFor({ timeout: 300_000 * T });
  await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'en' }); });
  check(await stored() === before, 'za letu se nic neukládá');
  await page.click('#flight [data-act="skip"]');
  await page.waitForSelector('#flight', { state: 'detached' });
  check(await stored() === before, 'po přeskočení zůstalo nastavení, jaké bylo');
  await context.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
