// Produkční build. URL poskytuje lokální Vite preview s hashi skutečných chunků.
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { gameUrl, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const client = process.env.VITE_BUILD_SHA;
assert.match(client, /^[a-f0-9]{40}$/);
const newer = client.startsWith('b') ? 'a'.repeat(40) : 'b'.repeat(40);
const browser = await launchBrowser({ longRun: true });

try {
  for (const kind of ['nová verze', 'stejná verze', 'offline', 'opakovaný pád workeru']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    try {
      page.setDefaultTimeout(25_000);
      const url = gameUrl();
      url.searchParams.set('quality', 'low');
      let reads = 0, missing = 0, navigations = 0;
      const workerCase = kind === 'opakovaný pád workeru';
      await page.route('**/version.json', route => {
        reads++;
        if (kind === 'offline') return route.abort('internetdisconnected');
        const commit = kind === 'stejná verze' ? client : newer;
        return route.fulfill({ json: { version: `alfa-${commit.slice(0, 9)}`, commit } });
      });
      await page.goto(url.href, { waitUntil: 'domcontentloaded' });
      assert.match(await page.locator('meta[name=build]').getAttribute('content'), new RegExp(client.slice(0, 12)));
      await startGame(page, { timeout: 180_000 });
      await page.evaluate(() => {
        const g = window.game;
        if (g.onboarding.active) g.onboarding.toggle();
      });
      await page.waitForFunction(() => window.game.player.onGround);
      page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
      const asset = workerCase ? /\/assets\/worldWorker-[^/?]+\.js(?:\?|$)/ : /\/assets\/DroneMode-[^/?]+\.js(?:\?|$)/;
      await page.route(asset, route => {
        missing++;
        if (kind === 'offline') return route.abort('internetdisconnected');
        return route.fulfill({ status: 404, body: '' });
      });
      if (workerCase) {
        // První worker už běží. Další instance pak skutečně narazí na chybějící chunk.
        await page.evaluate(() => window.game.world.worker.dispatchEvent(new ErrorEvent('error', { message: 'Test restartu' })));
        await expect(page.locator('#crash')).toBeVisible();
        const card = page.locator('#crash #version-update');
        await expect(card).toContainText('Je tu aktualizace');
        await expect(card.locator('[data-version-action="reload"]')).toBeVisible();
        assert.ok(missing >= 2);
      } else {
        const loadDrone = () => page.evaluate(() => window.game.loadDrone().then(() => false, () => true));
        assert.equal(await loadDrone(), true);
        assert.equal(reads, 0, 'po prvním chybném importu výzva ještě nekontroluje verzi');
        assert.equal(await loadDrone(), true);
        await expect.poll(() => reads).toBe(1);
        assert.ok(missing >= 2, 'chybí skutečné požadavky na produkční chunk');
        if (kind === 'nová verze') {
          const hud = page.locator('#hud > #version-update');
          await expect(hud).toContainText('Je tu aktualizace');
          assert.equal(navigations, 0);
          const pauseStarted = performance.now();
          await page.keyboard.press('Escape');
          const pausePanel = page.locator('#pause:not(.hidden)');
          await pausePanel.waitFor({ timeout: 25_000 });
          console.log(`Pauza po Esc: ${Math.round(performance.now() - pauseStarted)} ms`);
          const pause = pausePanel.locator('#version-update');
          const reload = pause.locator('[data-version-action="reload"]');
          await expect(reload).toBeVisible({ timeout: 25_000 });
          console.log(`Výzva v pauze po Esc: ${Math.round(performance.now() - pauseStarted)} ms`);
          await page.evaluate(() => {
            window.__setItem = Storage.prototype.setItem;
            Storage.prototype.setItem = function (key, value) {
              if (key === 'prague-life-save') throw new DOMException('Test úložiště', 'QuotaExceededError');
              return window.__setItem.call(this, key, value);
            };
          });
          await reload.click();
          await expect(pause.locator('[role=status]')).not.toBeEmpty();
          assert.equal(navigations, 0, 'neúspěšný zápis nesmí navigovat');
          await page.evaluate(() => { Storage.prototype.setItem = window.__setItem; });
          const refreshed = page.waitForEvent('framenavigated', frame => frame === page.mainFrame());
          await reload.click();
          await refreshed;
          const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-save') ?? 'null'));
          assert.ok(saved?.savedAt);
          assert.equal(navigations, 1);
        } else {
          await page.waitForTimeout(500);
          await expect(page.locator('#version-update')).toHaveCount(0);
        }
      }
      assert.equal(reads, 1);
      if (kind !== 'nová verze') assert.equal(navigations, 0);
      console.log(`OK ${kind}: chybějící soubory=${missing}, version.json=${reads}, navigace=${navigations}`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
