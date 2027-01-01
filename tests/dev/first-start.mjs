// #1225: nové a staré uložení, průvodce, noční start a dotyková šířka 320 px.
// GAME_URL=http://localhost:5173/ node tests/dev/first-start.mjs [adresář snímků]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/first-start';
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'low');
const timeout = 30_000 * T;
/** ONLY=cs-CZ-day,cs-CZ-night = jen tyto průchody (day = počítač, night = telefon) */
const only = process.env.ONLY?.split(',');
const slot = 'prague-life-save';
await mkdir(out, { recursive: true });

/** Viditelné panely HUD, přes které karta leží (a karta sama, pokud vyčnívá z okna). */
const overlaps = page => page.evaluate(() => {
  const card = document.querySelector('#first-start'), a = card.getBoundingClientRect();
  const hits = [...document.querySelectorAll('#hud *, #touch button, #drone-hud')].filter(el => {
    if (card.contains(el) || el.contains(card) || el.matches('#hud-crosshair, #hud-captions, #hud-captions-live')) return false;
    const b = el.getBoundingClientRect();
    return b.width && b.height && getComputedStyle(el).visibility !== 'hidden'
      && b.left < a.right - 1 && b.right > a.left + 1 && b.top < a.bottom - 1 && b.bottom > a.top + 1;
  }).map(el => el.id || el.dataset.touch || el.className || el.tagName);
  return a.width && a.left >= 0 && a.top >= 0 && a.right <= innerWidth && a.bottom <= innerHeight ? hits : ['okno', ...hits];
});

const browser = await launchBrowser({ longRun: true });
try {
  for (const [locale, night, mobile] of [
    ['cs-CZ', false, false], ['en-GB', false, false],
    ['cs-CZ', true, true], ['en-GB', true, true],
  ]) {
    const id = `${locale}-${night ? 'night' : 'day'}`;
    if (only && !only.includes(id)) continue;
    const context = await browser.newContext({
      locale, viewport: mobile ? { width: 320, height: 640 } : { width: 960, height: 600 }, hasTouch: mobile,
    });
    try {
      const page = await context.newPage();
      const diagnostics = [];
      collectDiagnostics(page, diagnostics);
      await fixClock(page, night ? [2026, 12, 10, 1] : [2026, 12, 10, 11]);
      const load = async () => {
        await page.goto(url.href);
        await checkRenderer(page);
        await startGame(page, { input: mobile ? 'touch' : 'keyboard', buttonTimeout: 240_000 });
      };
      const card = page.locator('#first-start');
      const nightNote = page.locator('#first-start-night');
      const market = page.locator('#hud-notify').getByText(/vánoční trhy|Christmas markets/i);
      const fixture = locale === 'cs-CZ'
        ? { controls: /Pohyb/, night: /metro.*zoo.*muzea.*noční tramvají/ }
        : { controls: /Move|move/, night: /metro.*zoo.*museums.*night tram/ };
      const take = (stage) => page.screenshot({ path: join(out, `${id}-${stage}.png`) });
      const pause = async () => {
        if (mobile) await page.locator('[data-touch="pause"]').tap();
        else await page.keyboard.press('Escape');
        await expect(page.locator('#pause')).toBeVisible({ timeout });
      };
      // na počítači se orloj vyfotí hned, na telefonu zůstane otevřený až do konce
      const next = mobile ? { trip: 'photo', ticket: 'photo' } : { trip: 'ticket', ticket: 'bridge' };
      /** Cíl na mapě, nabídka, navigace, hláška i pátrání najednou, na všech šířkách; při činnosti karta zmizí a pak se vrátí. */
      const layout = async () => {
        const { width, height } = page.viewportSize();
        await page.evaluate(() => {
          const g = window.game, p = g.player.pos;
          g.maps.waypoint = { x: p.x + 900, z: p.z, label: 'Náměstí Jiřího z Poděbrad – kostel Nejsvětějšího Srdce Páně' };
          g.hud.notify('Výlet, další krok: Kup si v telefonu jízdenku na 24 hodin (Jízdenky)', undefined, 600_000);
          const set = g.hud.setPrompt.bind(g.hud);
          g.hud.setPrompt = () => set('<span class="offer"><kbd>E</kbd> Vyfotit Staroměstský orloj</span> <span class="offer"><kbd>F</kbd> Nastoupit do vozidla</span>');
        });
        await expect(page.locator('#hud-mission:not(:empty), #nav-panel:not(.hidden)')).not.toHaveCount(0, { timeout });
        for (const [w, h] of mobile ? [[320, 640], [412, 860], [640, 360], [844, 390], [1024, 768]] : [[800, 600], [960, 600], [1280, 720], [1920, 1080]]) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForTimeout(600);
          if (mobile && h <= 500) {
            const collisions = await hudOverlaps(page, { stick: true });
            assert.deepEqual(collisions.filter(pair => pair.includes('nav-panel')), [], `${w}×${h}: navigace se překrývá`);
          }
          await take(`layout-${w}`);
          assert.deepEqual(await overlaps(page), [], `${id} ${w}×${h}: karta se kryje s panelem`);
        }
        await page.setViewportSize({ width, height });
        for (const [name, begin, end] of [
          ['stav mise', g => g.missions.panel = () => 'Mise', g => delete g.missions.panel],
          ['běžecký závod', g => g.running.panel = () => 'Běh', g => delete g.running.panel],
          ['pátrání', g => g.hud.setWanted({ level: 2, watched: true }), g => g.hud.setWanted({ level: 0, watched: false })],
        ]) {
          await page.evaluate(`(${begin})(window.game)`);
          await expect(card, name).toBeHidden({ timeout });
          await page.evaluate(`(${end})(window.game)`);
          await expect(card, name).toBeVisible({ timeout });
        }
        await page.evaluate(() => { const g = window.game; g.maps.waypoint = null; delete g.hud.setPrompt; });
      };
      const step = (value) => expect(card).toHaveAttribute('data-step', value, { timeout });

      await load();
      await expect(card).toBeVisible({ timeout });
      await expect(card).toContainText(fixture.controls);
      await step('controls');
      await expect(market).toHaveCount(0);
      if (night) {
        await expect(nightNote).toContainText(fixture.night);
        // řádek jde s časem: ve 14 h je otevřeno, v noci zase zavřeno
        const setHour = hour => page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
        await setHour(14);
        await expect(nightNote).toBeHidden({ timeout });
        await setHour(1);
        await expect(nightNote).toContainText(fixture.night, { timeout });
      } else await expect(nightNote).toBeHidden();
      if (mobile) {
        const overlapping = await page.evaluate(() => {
          const card = document.querySelector('#first-start').getBoundingClientRect();
          return [...document.querySelectorAll('#touch button')].filter(button => {
            const b = button.getBoundingClientRect();
            return b.width && b.height && b.left < card.right && b.right > card.left
              && b.top < card.bottom && b.bottom > card.top;
          }).map(button => button.dataset.touch);
        });
        assert.deepEqual(overlapping, [], `${id}: nápověda zasahuje do tlačítek na 320 px`);
      }
      await take('start');
      await layout();
      await pause();
      await page.locator('#pause [data-act="onboarding"]').click();
      await expect(card).toBeHidden({ timeout });
      await expect(market).toBeVisible({ timeout });

      await load();
      await expect(card).toBeHidden({ timeout });
      await expect(market).toHaveCount(0);
      await pause();
      await page.locator('#pause [data-act="onboarding"]').click();
      await expect(card).toBeVisible({ timeout });
      await step('controls');

      if (mobile) {
        await page.locator('[data-touch="phone"]').tap();
        await step('photo');
      } else {
        await page.keyboard.down('w');
        try { await step('photo'); } finally { await page.keyboard.up('w'); }
        await page.evaluate(() => window.game.photo.taken.add('orloj'));
        await step('phone');
        await take('phone');
        await page.keyboard.press('c');
        // P ve stejném snímku jako C by otevřel telefon dřív než foťák
        await page.waitForFunction(() => window.game.photo.cameraMode, null, { timeout });
        await page.keyboard.press('p');
      }
      await expect(page.locator('#phone')).toBeVisible({ timeout });
      await step(mobile ? 'photo' : 'trip');
      await expect(card).toBeHidden();
      // otevřený telefon zavře foťák
      expect(await page.evaluate(() => window.game.photo.cameraMode)).toBe(false);
      await page.locator('#phone [data-a="trip"]').click();
      await step(next.trip);
      await page.locator('#phone [data-a="home"]').click();
      await page.locator('#phone [data-a="tickets"]').click();
      await page.locator('#phone [data-a="buy"][data-v="24h"]').click();
      await step(next.ticket);
      await page.locator('#phone [data-a="home"]').click();
      await page.locator('#phone [data-a="save"]').click();
      assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).trip.done.includes('save'), slot), true);
      await page.keyboard.press('Escape');
      await expect(card).toBeVisible({ timeout });
      await take(next.ticket);

      await load();
      await expect(card).toBeVisible({ timeout });
      await step(next.ticket);

      if (!mobile) {
        await page.addInitScript((key) => {
          const save = JSON.parse(localStorage.getItem(key) ?? '{}');
          delete save.onboarding;
          localStorage.setItem(key, JSON.stringify(save));
        }, slot);
        await load();
        await expect(card).toBeHidden({ timeout });
        await pause();
        await expect(page.locator('#pause [data-act="onboarding"]')).toBeVisible();
        await take('legacy');
      }
      assert.deepEqual(diagnostics, [], `${id}: chyby nebo varování v konzoli`);
      console.log(`✓ ${id}: první spuštění, přeskočení, návrat, Výlet, jízdenka a reload`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
