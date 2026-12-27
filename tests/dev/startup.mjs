// Studený kontext bez uložené hry; stisk Hrát hned po dokončení preloadu.
// BASELINE_URL a GAME_URL = vite preview obou sestavení. Čas zahrnuje i stažení vstupního JS.
import assert from 'node:assert/strict';
import { fixClock } from '../lib/fixed-scene.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const targets = [{ url: process.env.GAME_URL ?? 'http://localhost:5174/', baseline: false }];
  if (process.env.BASELINE_URL) targets.unshift({ url: process.env.BASELINE_URL, baseline: true });
  const runs = Array.from({ length: 3 }, (_, i) =>
    (i % 2 ? [...targets].reverse() : targets).map(target => ({ ...target, i }))).flat();
  for (const { url, baseline, i } of runs) {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.error(m.text()); } });
    await fixClock(page);
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(2000);
      const observer = new MutationObserver(() => {
        const btn = document.querySelector('#start-btn:not(.hidden)');
        if (!btn || !window.game || !btn.onclick) return;
        observer.disconnect();
        const g = window.game, render = g.renderer.render;
        g.renderer.render = function (...args) {
          const result = render.apply(this, args);
          g.renderer.render = render;
          window.firstGameFrame = {
            ms: Math.round(performance.now()), preload: Math.round(g.loadStats.preloadMs), physics: g.physics.ready,
            draw: this.info.render.calls, triangles: this.info.render.triangles,
          };
          // Sleduj první aktivaci, ještě před krokem simulace (kontakt s hráčem už smí polohu změnit).
          const activate = g.physics.activate;
          g.physics.activate = function (prop, ...rest) {
            activate.call(this, prop, ...rest);
            const p = prop.body.translation(), q = prop.body.rotation();
            window.activationError = Math.max(Math.hypot(prop.pos.x - p.x, prop.pos.y - p.y, prop.pos.z - p.z),
              Math.hypot(prop.quat.x - q.x, prop.quat.y - q.y, prop.quat.z - q.z, prop.quat.w - q.w));
            this.activate = activate;
          };
          return result;
        };
        // Bez požadavku na pointer lock (automatické kliknutí nemá uživatelské gesto).
        g.input.lock = () => {};
        btn.click();
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true });
    });
    await page.goto(url);
    await page.waitForFunction(() => window.firstGameFrame, null, { timeout: 120000 });
    const sample = await page.evaluate(() => window.firstGameFrame);
    console.log(baseline ? 'main' : 'větev', i + 1, sample);
    if (!baseline) {
      assert.ok(await page.evaluate(() => window.game.phone.extraApps.includes(window.game.lodging)), 'Po startu chybí ubytování');
      // Výchozí náměstí nemusí mít rekvizitu v aktivačním okruhu. Po měření k jedné dojdi.
      await page.evaluate(() => {
        if (window.activationError !== undefined) return;
        const g = window.game, q = g.physics.props.find(p => !p.active);
        if (!q) throw new Error('Z načtených dlaždic nevznikly rekvizity');
        g.player.spawn(q.x + 3, q.z, 0);
      });
      await page.waitForFunction(() => window.activationError !== undefined, null, { timeout: 30000 });
      assert.ok(await page.evaluate(() => window.activationError < 0.001), 'Při aktivaci nesmí rekvizita přeskočit');
    }
    if (i === 2) {
      // Nejen měření: skutečný přechod do vlastního interiéru atrakce po studeném startu. Dveře nejdřív stáhnou
      // stavitele (`Attractions.openDoor` → `prepareInterior`) a teprve pak zatmívají. Starší srovnávací sestavení
      // (`BASELINE_URL`) metodu nemá a NTM registruje už při startu.
      assert.ok(await page.evaluate(() => window.game.attractions.prepareInterior?.('ntm') ?? true), 'Interiér se nepřipravil');
      const scripts = [];
      page.on('request', r => { if (r.resourceType() === 'script') scripts.push(r.url()); });
      await page.evaluate(() => {
        const g = window.game;
        g.interiors.enter('ntm', 'NTM', g.player.pos.x, g.player.pos.z, 1);
      });
      await page.waitForFunction(() => window.game.interiors.current?.type === 'ntm', null, { timeout: 30000 });
      assert.deepEqual(scripts, [], 'Přechod nesmí čekat na stažení JS');
    }
    await checkRenderer(page);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally { await browser.close(); }
