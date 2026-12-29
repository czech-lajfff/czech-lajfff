// Po přechodu mostu přibude odměna, při nástupu ještě dobíhá potvrzení příchodu.
import { mkdirSync } from 'node:fs';
import { gameUrl, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';

const out = process.argv[2] ?? 'test-results/tram-guide';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];
try {
  for (const locale of ['cs-CZ', 'en-GB']) {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, locale, isMobile: true, hasTouch: true });
    await fixClock(page, [2026, 6, 15, 12]);
    const url = gameUrl();
    url.searchParams.set('quality', 'low');
    await page.goto(url.href);
    await startGame(page, { input: 'touch' });
    await page.evaluate(async () => {
      const { t } = await import('/src/i18n/index.ts');
      const g = window.game;
      g.renderer.setAnimationLoop(null);
      for (const notice of g.hud.notices.list) g.hud.dismissNotice(notice.text);
      document.documentElement.style.fontSize = '200%';
      g.trip.load({ done: ['ticket', 'orloj', 'bridge'] });
      g.onboarding.start({ onboarding: { v: 1, skipped: false, done: ['controls', 'photo', 'phone', 'trip', 'ticket', 'bridge'] } }, true);
      g.touch.update({ ctx: 'foot', canE: true, canF: false });
      g.hud.showMoneyChange(100);
      g.hud.setPrompt(`<span class="offer"><kbd>E</kbd> ${t('transit.board', { what: t('transit.what.tram') + ' 23', headsign: 'Bílá labuť' })}</span>`);
      await document.fonts.ready;
    });
    for (const ride of [false, true]) {
      if (ride) await page.evaluate(async () => {
        const { t } = await import('/src/i18n/index.ts');
        const g = window.game;
        g.touch.update({ ctx: 'transit', canE: true, textE: t('transit.getOffShort'), canF: false });
        g.hud.setMode('transit');
        g.hud.setPrompt(null);
        g.hud.setRide({ line: '23', color: '#7a0603', to: t('hud.ride.to', { headsign: 'Bílá labuť' }), stop: 'Malostranské náměstí', standing: true, stops: ['Pražské Jezulátko', 'Újezd'] });
        g.hud.notify(t('trip.atStop'), 'good', 10000);
      });
      const name = locale + (ride ? '-jizda' : '-nastup');
      await page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); });
      await page.waitForTimeout(500);
      const issues = await hudOverlaps(page, { stick: true });
      const faults = await page.evaluate(ride => {
        const selectors = ['#first-start[data-step="tram"]', ...(ride ? ['#hud-ride', '#hud-notify .notify'] : ['#hud-prompt .offer', '#hud-money-change'])];
        return selectors.filter(sel => {
          const el = document.querySelector(sel);
          return !el?.checkVisibility() || !el.textContent.trim() || el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
        });
      }, ride);
      console.log(name, issues, faults);
      errors.push(...issues, ...faults);
      await page.screenshot({ path: `${out}/${name}.png` });
    }
    await page.evaluate(async () => {
      const { offerText } = await import('/src/ui/touchLogic.ts');
      const g = window.game, sys = g.transitSys;
      for (const notice of g.hud.notices.list) g.hud.dismissNotice(notice.text);
      g.touch.update({ ctx: 'foot', canE: true, canF: false });
      g.hud.setMode('foot');
      g.hud.setRide(null);
      const stop = sys.stops.find(s => s.name === 'Malostranské náměstí' &&
        s.calls.some(({ line, i }) => line.variant.stops[i + 1]?.name === 'Pražské Jezulátko'));
      const pole = sys.poles.get(stop.x + ',' + stop.z) ?? stop;
      g.player.pos.x = pole.x;
      g.player.pos.z = pole.z;
      g.offers.length = 0;
      sys.offerInfo();
      const offer = g.offers.find(o => o.label.includes(stop.name) && o.label.includes('\n'));
      if (!offer) throw Error('Chybí příjezdy u označníku');
      g.hud.setPrompt(`<span class="offer">${offerText(offer, true, 'E').prompt}</span>`);
    });
    // Smyčka stojí. Game.resize musí dokončit změnu plátna před ručním vykreslením.
    const resize = async (width, height) => {
      await page.setViewportSize({ width, height });
      await page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const g = window.game;
        g.renderer.render(g.scene, g.camera);
      });
    };
    for (const width of [320, 412]) {
      await resize(width, width === 320 ? 640 : 915);
      await page.waitForTimeout(500);
      const issues = await hudOverlaps(page, { stick: true });
      const prompt = page.locator('#hud-prompt .offer');
      if (await prompt.evaluate(el => el.scrollWidth > el.clientWidth + 1)) issues.push('hud-prompt');
      console.log(locale, width, await prompt.innerText(), issues);
      errors.push(...issues);
      await page.screenshot({ path: `${out}/${locale}-${width}.png` });
    }
    await resize(320, 640);
    const done = await page.evaluate(async () => {
      const { t } = await import('/src/i18n/index.ts');
      const g = window.game;
      g.hud.setPrompt(null);
      g.trip.complete('tram');
      return t('trip.tramDone');
    });
    const notice = page.locator('#hud-notify .notify').filter({ hasText: done });
    await notice.waitFor({ timeout: 5000 });
    if (await notice.evaluate(el => el.scrollWidth > el.clientWidth + 1)) errors.push(done);
    await page.screenshot({ path: `${out}/${locale}-hotovo.png` });
    await page.close();
  }
} finally { await browser.close(); }
if (errors.length) process.exitCode = 1;
