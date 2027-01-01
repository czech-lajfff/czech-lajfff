// Snímky úvodní nabídky, pauzy, nastavení a vzhledu (#1348) ve dne i v noci, česky i anglicky, na počítači i telefonu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/menu-shots.mjs [složka] [pc|telefon]
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const [out = 'test-results/nabidka', device = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];
async function run(phone, night) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, locale: 'cs-CZ' }
    : { viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000 * T);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15, night ? 20 : 11]);
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#loading.title-ready', { timeout: 300_000 * T });
  await checkRenderer(page);
  const sizes = phone ? [['telefon', 915, 412], ['telefon-vysku', 412, 915]] : [['1280', 1280, 720], ['1920', 1920, 1080]];
  const time = night ? 'noc' : 'den';
  const shots = async (name) => {
    for (const lang of ['cs', 'en']) {
      await page.evaluate(language => { const g = window.game; if (g.settings.language !== language) g.setSettings({ ...g.settings, language }); }, lang);
      for (const [size, width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(1200);
        await page.screenshot({ path: `${out}/${name}-${time}-${lang}-${size}.jpg`, type: 'jpeg', quality: 86 });
      }
    }
    await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));
  };
  await shots('uvod');
  await page.setViewportSize({ width: sizes[0][1], height: sizes[0][2] });
  await startGame(page, { input: phone ? 'touch' : 'keyboard' });
  await page.waitForTimeout(4000);
  await page.evaluate(() => window.game.setPaused(true));
  await shots('pauza');
  await page.locator('#pause [data-act="settings"]').click();
  await shots('nastaveni');
  await page.locator('#settings [data-act="close"]').click();
  await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
  await page.locator('#pause [data-act="look"]').click();
  await shots('vzhled');
  await context.close();
  console.log('✓', phone ? 'telefon' : 'pc', time);
}
try {
  for (const night of [false, true]) {
    if (device !== 'telefon') await run(false, night);
    if (device !== 'pc') await run(true, night);
  }
} finally { await browser.close(); }
if (errors.length) { console.error([...new Set(errors)].join('\n')); process.exit(1); }
