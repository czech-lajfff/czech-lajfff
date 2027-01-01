// GAME_URL=http://localhost:5173/ node tests/dev/mobile-god-sports.mjs [výstup]
// Jeden vstup z karty pro režim, čtyři kombinace rozměru a velikosti písma v téže relaci.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/mobile-god-sports';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const layouts = [[320, 640, 100], [640, 320, 100], [320, 640, 200], [640, 320, 200]];
const before = process.env.MOBILE_REGIME_BEFORE === '1';
const results = [];
const failures = [];
const pause = action => `#pause [data-act="${action}"]`;
const touch = key => `#touch [data-touch="${key}"]`;

async function swipeUp(cdp, bounds) {
  const x = Math.round(bounds.x + 8);
  const y = Math.round(bounds.y + bounds.height - 24);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) {
    const next = Math.round(y - step * bounds.height / 16);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: next }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function fit(page, selectors, blockers = []) {
  return page.evaluate(({ selectors, blockers }) => {
    const boxes = list => list.flatMap(selector => [...document.querySelectorAll(selector)])
      .filter(el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0)
      .map(el => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { el, left, right, top, bottom, name: el.id || el.dataset.touch || el.textContent.trim().slice(0, 40) || el.className };
      });
    const main = boxes(selectors), occupied = boxes(blockers), issues = [];
    if (!main.length) issues.push('žádný měřený prvek');
    for (const a of main) {
      if (a.left < -1 || a.right > innerWidth + 1 || a.top < -1 || a.bottom > innerHeight + 1) issues.push(`${a.name} mimo displej`);
      if (a.el.clientWidth > 0 && a.el.scrollWidth > a.el.clientWidth + 1) issues.push(`${a.name} oříznutý na šířku`);
      for (const b of occupied) {
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
          && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) issues.push(`${a.name} × ${b.name}`);
      }
    }
    return issues;
  }, { selectors, blockers });
}

async function run(mode) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, locale: 'cs-CZ',
    hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(14000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = name => page.screenshot({path: `${out}/${mode}-${name}.png`, timeout: 20000});
  const audit = async (label, selectors, blockers = []) => {
    const issues = await fit(page, selectors, blockers);
    console.log(mode, label, JSON.stringify(issues));
    results.push({ mode, scenario: label, issues });
    failures.push(...issues.map(issue => `${mode} ${label}: ${issue}`));
  };
  const button = page.locator('#god-panel-button');
  const panel = page.locator('#god-panel[open]');
  const sports = page.locator('#phone [data-a="running"]');
  const route = id => page.locator(`#phone [data-a="running:${id}"][data-v="stromovka"]`);
  const cdp = await page.context().newCDPSession(page);
  const godBlockers = ['#touch button', '.touch-stick-base', '#hud-top-left', '#minimap', '#hud-vitals', '#hud-prompt.show', '#hud-notify .notify'];
  async function checkGodClose() {
    await button.waitFor({ state: 'hidden' });
    const close = panel.locator('#god-close');
    assert.ok(await close.evaluate(el => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight && el.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
    }), 'křížek musí být dostupný bez posunu k tlačítku');
  }
  async function checkRunNotice(label) {
    const text = page.locator('#hud-notify .notify > span').filter({ hasText: label });
    await text.waitFor();
    await page.waitForFunction(label => [...document.querySelectorAll('#hud-notify .notify > span')].some(el =>
      el.textContent === label && el.checkVisibility({ visibilityProperty: true })
      && el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1), label);
  }
  async function runningMenu() {
    await page.locator(touch('phone')).tap();
    await sports.tap();
    await route('mark').waitFor();
  }
  try {
    await fixClock(page, [2026, 6, 15]);
    const address = gameUrl({ title: true });
    address.searchParams.set('quality', 'low');
    address.searchParams.set('lang', 'cs');
    address.searchParams.set('touch', '1');
    await page.goto(address.href, { waitUntil: 'domcontentloaded' });
    const card = page.locator(`#title-modes [data-mode="${mode}"]`);
    await card.waitFor({ timeout: 150000 });
    await card.tap({ timeout: 20000 });
    assert.equal(page.url(), address.href);
    await page.locator('#title-launch-selected').tap();
    await page.waitForURL(u => u.searchParams.get('mode') === mode && !u.searchParams.has('title'), { waitUntil: 'commit', timeout: 60000 });
    await page.waitForFunction(() => window.game?.simTime > .1, null, { timeout: 150000 });
    await checkRenderer(page);
    assert.equal(await page.evaluate(() => window.game.player.godMode ? 'god' : window.game.gameMode), mode);
    if (mode === 'sports') {
      await page.waitForFunction(() => window.game.running?.routeList.some(r => r.id === 'stromovka'), null, { timeout: 75000 });
      // Pouze výchozí pozice u fyzické brány. Start i ukončení provádí běžné dotykové UI.
      const at = await page.evaluate(() => {
        const g = window.game, course = g.running.routeList.find(r => r.id === 'stromovka');
        const { x, z } = course.start;
        const h = Math.atan2(course.path[2] - x, course.path[3] - z);
        g.player.spawn(x, z, h);
        g.rig.yaw = h;
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
        return { x, z };
      });
      await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing, at, { timeout: 75000 });
    }

    for (const [width, height, zoom] of layouts) {
      const label = `${width}x${height}-${zoom}`;
      await page.setViewportSize({ width, height });
      await page.evaluate(async zoom => {
        document.documentElement.style.fontSize = zoom + '%';
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, zoom);
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${zoom * .16}px`);
      if (mode === 'god') {
        await audit(`${label} vstup`, ['#god-panel-button'], godBlockers);
        await shot(`${label}-vstup`);
        if (!before && zoom === 200) {
          // Druhý případ rozložení se skutečnou cestou nabídek v HUDu, bez přesunu do jiné scény.
          const prompt = 'Otevřít dveře vozidla';
          await page.evaluate(label => {
            const game = window.game;
            const original = game.running.offer;
            game.running.offer = () => game.offerInteraction({ key: 'KeyE', label, dist: 0, priority: true, action() {} });
            window.__restoreGodOffer = () => { game.running.offer = original; };
          }, prompt);
          await page.locator('#hud-prompt.show').filter({ hasText: prompt }).waitFor();
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          await audit(`${label} vstup vedle nabídky`, ['#god-panel-button'], godBlockers);
          await shot(`${label}-vstup-s-nabidkou`);
          await page.evaluate(() => window.__restoreGodOffer());
        }
        await button.tap();
        await panel.waitFor();
        await audit(`${label} panel`, ['#god-panel']);
        if (!before) {
          await checkGodClose();
          for (const selector of ['#god-heading', '#god-date', '#god-close']) {
            assert.match(await panel.locator(selector).evaluate(el => getComputedStyle(el).fontFamily), /Signika/);
          }
        }
        await panel.evaluate(el => { el.scrollTop = 0; });
        await shot(`${label}-panel`);
        await swipeUp(cdp, await panel.boundingBox());
        try {
          await page.waitForFunction(() => document.querySelector('#god-panel').scrollTop > 0, null, { timeout: 3500 });
        } catch (error) {
          if (!before) throw error;
          failures.push(`${mode} ${label}: tažením se panel neposunul`);
        }
        const content = before ? panel : panel.locator('.god-panel-body');
        const sections = content.locator(':scope > fieldset, :scope > section[id], :scope > section.god-world-settings, :scope > canvas');
        assert.equal(await sections.count(), 6);
        for (const section of await sections.all()) {
          await section.scrollIntoViewIfNeeded();
          const clip = await section.evaluate(el => {
            const b = el.getBoundingClientRect(), p = el.closest('dialog').getBoundingClientRect();
            return b.left < p.left - 1 || b.right > p.right + 1 || el.scrollWidth > el.clientWidth + 2;
          });
          if (clip) failures.push(`${mode} ${label}: vodorovný ořez ${(await section.innerText()).trim().slice(0, 45)}`);
        }
        if (!before) {
          await panel.locator('#god-date').fill('2026-07-15');
          await panel.locator('#god-time').fill('12:45');
          await panel.locator('#god-jump').tap();
          assert.match(await panel.locator('#god-status').textContent(), /12:45/);
        }
        await panel.locator(before ? '#god-close' : '#god-leave').scrollIntoViewIfNeeded();
        if (!before) await checkGodClose();
        await shot(`${label}-dole`);
        await panel.locator('#god-close').tap();
        await panel.waitFor({ state: 'hidden' });
        await page.evaluate(() => { window.__mobileGodSession = window.game; });
        try {
          await page.locator(touch('pause')).tap({ timeout: 3500 });
        } catch (error) {
          if (!before) throw error;
          failures.push(`${mode} ${label}: pauza je zakrytá`);
          await page.keyboard.press('Escape');
        }
        await page.locator(pause('title')).tap();
        await page.locator('#loading.title-parked #start-btn').tap();
        await page.locator('#loading.title-parked').waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => window.__mobileGodSession === window.game && !window.game.atTitle), true);
      } else {
        await runningMenu();
        await audit(`${label} nabídka běhu`, ['#phone:not(.hidden)']);
        await shot(`${label}-nabidka`);
        await route('begin').scrollIntoViewIfNeeded();
        await shot(`${label}-start`);
        await route('begin').tap();
        await page.waitForFunction(() => window.game.running.active);
        const runHud = page.locator('#hud-run');
        await runHud.waitFor();
        assert.equal(await runHud.evaluate(el => el.scrollTop), 0);
        if (!before) {
          await runHud.locator(zoom === 200 ? '.run-compact' : '.run-full').waitFor();
          if (zoom === 200) {
            await runHud.locator('.run-full').waitFor({ state: 'hidden' });
            assert.ok(await runHud.evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'zkrácený stav běhu musí být celý vidět');
          }
          await checkRunNotice('Běh začal');
        }
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await audit(`${label} panel běhu`, ['#hud-run'], ['.touch-stick-base', '#touch button', '#hud-notify .notify', '#hud-top-left', '#hud-prompt.show', '#mini-frame', '#hud-vitals']);
        await shot(`${label}-beh`);
        if (!before && await runHud.evaluate(el => el.scrollHeight - el.clientHeight > 1)) {
          const bottom = await runHud.evaluate(el => el.scrollHeight - el.clientHeight);
          await swipeUp(cdp, await runHud.boundingBox());
          await page.waitForFunction(bottom => document.querySelector('#hud-run').scrollTop > Math.min(20, bottom - 1), bottom);
          await shot(`${label}-beh-posun`);
        }
        await page.locator(touch('pause')).tap();
        await page.locator('#pause:not(.hidden) [data-act="resume"]').waitFor();
        assert.equal(await page.evaluate(() => window.game.paused), true);
        await page.locator(pause('resume')).tap();
        assert.equal(await page.evaluate(() => window.game.running.active && !window.game.paused), true);
        await page.waitForFunction(() => window.game.offerKeys.e);
        if (!before) await page.locator(touch('e')).filter({ hasText: 'Zrušit běh' }).waitFor();
        await page.locator(touch('e')).tap();
        await page.waitForFunction(() => !window.game.running.active);
        if (!before) {
          await checkRunNotice('Běh zrušen');
          await shot(`${label}-zruseno`);
        }
      }
      console.log(mode, label, 'dokončeno dotykem');
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(mode, error);
    failures.push(`${mode}: ${error.message}`);
    await shot('chyba').catch(() => {});
  } finally { await page.close(); }
}

try {
  for (const mode of (process.env.MOBILE_REGIME_ONLY ? [process.env.MOBILE_REGIME_ONLY] : ['god', 'sports'])) await run(mode);
} finally {
  await browser.close();
  writeFileSync(`${out}/vysledky.json`, JSON.stringify({ results, failures }, null, 2) + '\n');
}
assert.deepEqual(failures, []);
