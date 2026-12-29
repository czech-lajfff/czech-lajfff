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
        g.hud.notify(t('hud.arrived', { label: t('trip.step.tram.lines', { lines: '12, 15, 20, 22, 23' }) }), 'good', 10000);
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
    await page.close();
  }
} finally { await browser.close(); }
if (errors.length) process.exitCode = 1;
