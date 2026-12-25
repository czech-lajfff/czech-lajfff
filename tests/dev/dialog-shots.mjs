// Snímky dialogu, výplaty, odměny s uložením hry, výzvy k nižší grafice, vzhledu postavy a obrazovky po pádu (#1348),
// ve dne i v noci, česky i anglicky, na počítači i telefonu. Srovnání před a po: spustit proti oběma verzím.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/dialog-shots.mjs [složka] [pc|telefon]
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const [out = 'test-results/dialogy', device = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];

async function run(phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, locale: 'cs-CZ' }
    : { viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000 * T);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  if (phone) url.searchParams.set('touch', '1');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  await startGame(page, { input: phone ? 'touch' : 'keyboard' });
  await page.evaluate(() => { const g = window.game; g.economy.money = 12450; });
  await page.waitForTimeout(15_000);
  const sizes = phone ? [['telefon', 915, 412]] : [['1280', 1280, 720], ['1920', 1920, 1080]];
  const scenes = {
    dialog: async () => {
      // stejný dialog jako ve skutečném pronájmu fontány (attractions/Fountain.ts): jedna show, jedna cena
      const { t, fmtMoney: formatKc } = await import('/src/i18n/index.ts');
      const { FOUNTAIN_RENT } = await import('/src/attractions/calendar.ts');
      const price = formatKc(FOUNTAIN_RENT);
      window.game.hud.dialog(t('fountain.rentTitle'), t('fountain.rentInfo', { price }), [{ label: t('fountain.rentStart', { price }), action() {} }]);
    },
    vyplata: async () => {
      const { t, fmtMoney: formatKc } = await import('/src/i18n/index.ts');
      const g = window.game;
      g.economy.earn(640, t('tram.payLog', { line: '22' }));
      g.hud.dialog(t('tram.endTitle'), t('tram.endText', { reason: '', served: 12, avg: 87, fines: formatKc(0), pay: formatKc(640) }), []);
    },
    odmena: () => { const g = window.game; g.economy.earn(350, 'Czech LajFFF'); g.saveManual(); },
    // v automatickém prohlížeči se výzva sama nenabídne, text proto vyplní skript stejně jako PerfPrompt
    vyzva: async () => {
      const { t } = await import('/src/i18n/index.ts');
      const el = document.getElementById('perf-prompt');
      el.querySelector('p').textContent = t('ui.perf.slowFrames', { target: t('set.q.low') });
      el.hidden = false;
    },
    oznameni: () => {
      const g = window.game;
      for (const text of ['Pražský orloj: 200 Kč', 'Kondice se zlepšila na úroveň 3.', 'Zastávka je mimo provoz.']) g.hud.notify(text, text.startsWith('Z') ? 'bad' : 'good');
    },
    vzhled: () => { window.game.openLook(); },
  };
  for (const [time, hour] of [['den', 13], ['noc', 22.5]]) {
    await page.evaluate(h => { const g = window.game; g.time.seconds = h * 3600; g.city.weather.force('clear', 480, true); }, hour);
    for (const lang of ['cs', 'en']) {
      await page.evaluate(language => { const g = window.game; if (g.settings.language !== language) g.setSettings({ ...g.settings, language }); }, lang);
      for (const [name, open] of Object.entries(scenes)) {
        for (const [size, width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(1500);
          await page.evaluate(open);
          await page.waitForTimeout(1200);
          await page.screenshot({ path: `${out}/${name}-${time}-${lang}-${size}.jpg`, type: 'jpeg', quality: 84 });
          await page.evaluate(() => { const g = window.game; g.hud.closeDialog(); g.lookMenu.close(); document.getElementById('perf-prompt').hidden = true; });
        }
      }
    }
    console.log('✓', phone ? 'telefon' : 'pc', time);
  }
  await page.evaluate(async () => (await import('/src/ui/CrashScreen.ts')).showCrash('error', true));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/pad-${sizes[0][0]}.jpg`, type: 'jpeg', quality: 84 });
  await context.close();
}
try {
  if (device !== 'telefon') await run(false);
  if (device !== 'pc') await run(true);
} finally { await browser.close(); }
if (errors.length) { console.error([...new Set(errors)].join('\n')); process.exit(1); }
