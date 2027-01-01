// GAME_URL=http://localhost:5174/ node tests/dev/hud-zoom.mjs [složka snímků]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/hud-zoom';
mkdirSync(out, { recursive: true });

const turn = ['#nav-panel', '#nav-panel .nav-turn svg', '#nav-panel .nav-info b'];
const layout = {};
const failures = [];
const browser = await launchBrowser({ longRun: true });

async function touchNotices(page) {
  const first = 'Zkouška dlouhého oznámení. ' + 'Celý text zůstává čitelný i při větším písmu. '.repeat(12) + 'Konec zprávy.';
  const second = 'Další oznámení ve frontě.';
  await page.evaluate(() => {
    const g = window.game;
    g.renderer.setAnimationLoop(null);
    if (g.onboarding.active) g.onboarding.toggle();
    g.hud.setMission('Aktuální úkol · Dorazit k nejbližší zastávce');
    for (const text of g.hud.shownNotices.keys()) g.hud.dismissNotice(text);
  });
  for (const [width, height] of [[320, 640], [640, 320]]) {
    await page.setViewportSize({ width, height });
    for (const zoom of [100, 200]) {
      await page.evaluate(({ zoom, first, second }) => {
        document.documentElement.style.fontSize = zoom + '%';
        const { hud } = window.game;
        hud.notify(first, 'info', 20000);
        hud.notify(second, 'info', 20000);
      }, { zoom, first, second });
      const notice = page.locator('#hud-notify .notify').filter({ hasText: first });
      await notice.waitFor();
      await page.waitForTimeout(300);
      await page.screenshot({path: `${out}/${width}x${height}-oznameni-${zoom}.png`});
      if (!process.env.HUD_NOTICE_BEFORE) {
        const geometry = await notice.evaluate(el => {
          const box = el.getBoundingClientRect();
          const shown = n => n.checkVisibility({ visibilityProperty: true }) && n.getBoundingClientRect().width > 0;
          const overlap = n => {
            const r = n.getBoundingClientRect();
            return Math.min(r.right, box.right) - Math.max(r.left, box.left) > 1
              && Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) > 1;
          };
          const controls = [...document.querySelectorAll('#touch button, .touch-stick-base, #hud-mission')].filter(shown);
          const text = el.lastElementChild;
          const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
          const lines = text.clientHeight / lineHeight;
          const moreBelow = text.hasAttribute('data-more-below');
          text.scrollTop = text.scrollHeight;
          return {
            overlapping: controls.filter(overlap).map(n => n.id || n.dataset.touch || n.className),
            mission: shown(document.getElementById('hud-mission')),
            inView: box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth,
            scrollToEnd: text.scrollHeight > text.clientHeight && text.scrollTop >= text.scrollHeight - text.clientHeight - 1,
            wholeLines: Math.abs(lines - Math.round(lines)) < .07,
            moreBelow,
            idleF: shown(document.querySelector('#touch [data-touch="f"].idle')),
            count: [...document.querySelectorAll('#hud-notify .notify')].filter(shown).length,
          };
        });
        assert.deepEqual(geometry, {
          overlapping: [], mission: true, inView: true, scrollToEnd: true, wholeLines: true,
          moreBelow: true, idleF: false, count: 1,
        });
      }
      await page.evaluate(text => window.game.hud.dismissNotice(text), first);
      await page.locator('#hud-notify .notify').filter({ hasText: second }).waitFor();
      assert.equal(await page.locator('#hud-notify .notify:visible').count(), 1);
      await page.evaluate(text => window.game.hud.dismissNotice(text), second);
    }
  }
  if (process.env.HUD_NOTICE_BEFORE) return;

  // Přechod z dvou viditelných zpráv na jednu nesmí pustit čekající před rozčtenou.
  await page.setViewportSize({ width: 900, height: 700 });
  const queueNames = ['První po otočení.', 'Druhé po otočení.', 'Třetí po otočení.'];
  await page.evaluate(names => { for (const name of names) window.game.hud.notify(name, 'info', 20000); }, queueNames);
  const visible = page.locator('#hud-notify .notify:visible');
  await visible.nth(1).waitFor();
  await page.setViewportSize({ width: 640, height: 320 });
  await visible.nth(1).waitFor({ state: 'hidden' });
  for (const name of queueNames) {
    await visible.filter({ hasText: name }).waitFor();
    await page.evaluate(text => window.game.hud.dismissNotice(text), name);
  }

  // Zpráva se nesmí spotřebovat, dokud obrazovka nenabízí prostor pro zobrazení.
  const delayed = 'Zpráva čeká na volný prostor.';
  await page.evaluate(text => {
    const mission = document.getElementById('hud-mission');
    mission.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;box-sizing:border-box';
    window.game.hud.notify(text, 'info', 700);
  }, delayed);
  const delayedNotice = page.locator('#hud-notify .notify').filter({ hasText: delayed });
  await delayedNotice.waitFor({ state: 'attached' });
  await page.waitForTimeout(1000);
  assert.equal(await delayedNotice.count(), 1);
  assert.equal(await delayedNotice.isVisible(), false);
  await page.locator('#hud-mission').evaluate(el => el.removeAttribute('style'));
  await delayedNotice.waitFor();
  await page.evaluate(text => window.game.hud.dismissNotice(text), delayed);

  // Skutečný dotyk při čtení zprávu podrží, ale ponechaný fokus nezastaví frontu.
  await page.evaluate(({ first, second }) => {
    window.game.hud.notify(first, 'info', 2000);
    window.game.hud.notify(second, 'info', 20000);
  }, { first, second });
  const scroll = visible.filter({ hasText: first }).locator('[data-scrollable]');
  await scroll.waitFor();
  const rect = await scroll.boundingBox();
  assert.ok(rect && rect.height > 28);
  const touch = await page.context().newCDPSession(page);
  const point = { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height - 4) };
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, y: point.y - 20 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
  await page.waitForFunction(() => document.querySelector('#hud-notify [data-scrollable]')?.scrollTop > 0);
  await page.waitForTimeout(2200);
  assert.equal(await scroll.isVisible(), true);
  await visible.filter({ hasText: second }).waitFor({ timeout: 8500 });
  await page.evaluate(text => window.game.hud.dismissNotice(text), second);
}

async function desktopNotice(page) {
  await page.evaluate(() => {
    const g = window.game;
    g.renderer.setAnimationLoop(null);
    for (const text of g.hud.shownNotices.keys()) g.hud.dismissNotice(text);
    g.hud.notify('Zkouška oznámení na počítači.', 'info', 20000);
  });
  const notice = page.locator('#hud-notify .notify').filter({ hasText: 'Zkouška oznámení na počítači.' });
  await notice.waitFor();
  await page.screenshot({path: `${out}/1280x720-oznameni-100.png`});
  const desktop = await notice.evaluate(el => {
    const root = el.parentElement;
    const style = getComputedStyle(el);
    return {
      bounds: el.getBoundingClientRect().toJSON(),
      font: style.font,
      background: style.backgroundColor,
      padding: style.padding,
      customLayout: root.hasAttribute('data-touch-layout'),
    };
  });
  assert.equal(desktop.customLayout, false);
  writeFileSync(`${out}/desktop-notice.json`, JSON.stringify(desktop, null, 2) + '\n');
}

// Na snímku i v měření už musí být promítnuté výšky z ResizeObserveru.
async function measure(page, group, zoom, selectors) {
  await page.evaluate(async zoom => {
    document.documentElement.style.fontSize = `${zoom}%`;
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, zoom);
  const label = `${group}-${zoom}`;
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${zoom * 0.16}px`);
  const issues = await hudOverlaps(page, { stick: true });
  const boxes = {};
  for (const selector of [...selectors, '#hud-place', '#hud-help']) {
    const element = page.locator(selector).first();
    if (!await element.isVisible()) {
      if (selectors.includes(selector)) issues.push(`${selector} není vidět`);
      continue;
    }
    const geometry = await element.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const clipped = rect.left < -1 || rect.top < -1 || rect.right > innerWidth + 1 || rect.bottom > innerHeight + 1
        || (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
        || (el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1);
      const content = el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        && (el instanceof SVGElement || el instanceof HTMLCanvasElement || /\S/.test(el.textContent));
      return { bounds: [rect.x, rect.y, rect.width, rect.height].map(Math.round), clipped, content };
    });
    if (selectors.includes(selector) && (geometry.clipped || !geometry.content)) issues.push(`${selector} je oříznutý nebo prázdný`);
    boxes[selector] = geometry.bounds;
  }
  if (zoom === 200 && page.viewportSize().width > 1000 && boxes['#hud-place']) {
    const sign = await page.locator('#hud-place').evaluate(place => {
      const box = place.getBoundingClientRect();
      const map = document.getElementById('minimap').getBoundingClientRect();
      return { right: box.right, center: innerWidth / 2, gap: box.top - map.bottom };
    });
    if (sign.right > sign.center || sign.gap < 5) issues.push('uliční tabulka nemá volné místo pod minimapou');
  }
  if (boxes['#hud-help']) {
    const items = await page.locator('#hud-help > span').allTextContents();
    if (items.length !== 10 || items.some(item => item.includes('·'))) issues.push('dvojice klávesy a akce nejsou oddělené mezerou');
  }
  if (zoom === 200 && selectors.includes('#nav-panel .nav-line')) {
    const gap = await page.locator('#nav-panel').evaluate(panel => {
      const arrow = panel.querySelector('.nav-turn svg');
      const info = panel.querySelector('.nav-info');
      return arrow && info ? info.getBoundingClientRect().left - arrow.getBoundingClientRect().right : 0;
    });
    console.log(`${label}: mezera ${gap.toFixed(2)} px`);
    if (gap < 5.9) issues.push(`mezera mezi šipkou a textem je jen ${gap.toFixed(1)} px`);
  }
  if (zoom === 200 && selectors.includes('#hud-notify .notify')) {
    const position = await page.locator('#hud-notify .notify').evaluate(notice => {
      const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const edge = 1.125 * root;
      const clock = document.querySelector('#hud-now').getBoundingClientRect();
      const map = document.querySelector('#minimap').getBoundingClientRect();
      const box = notice.getBoundingClientRect();
      const preferred = edge + 5 * root;
      const expected = Math.max(edge + Math.ceil(clock.height) + 6, Math.min(preferred, map.top - Math.ceil(box.height) - 10));
      return { top: box.top, expected, preferred };
    });
    console.log(`${label}: oznámení y=${position.top}, očekáváno ${position.expected}`);
    if (Math.abs(position.top - position.expected) > 1 || position.top >= position.preferred) {
      issues.push('oznámení se neposunulo do volného místa nad minimapou');
    }
  }
  if (zoom === 200) await page.screenshot({ path: `${out}/${label}.png` });
  console.log(label, JSON.stringify(issues));
  failures.push(...issues.map(issue => `${label}: ${issue}`));
  return boxes;
}

async function audit(page, size, language, scenario, selectors) {
  const name = `${size}-${language}-${scenario}`;
  const original = await measure(page, `${name}-pred`, 100, selectors);
  layout[name] = original;
  await measure(page, name, 200, selectors);
  const restored = await measure(page, `${name}-zpet`, 100, selectors);
  if (JSON.stringify(restored) !== JSON.stringify(original)) failures.push(`${name}: rozložení při návratu na 100 % se změnilo`);
}

try {
  for (const touch of [true, false]) {
    const sizes = touch ? [[320, 640], [390, 844], [844, 390], [640, 320]] : [[1280, 720], [1920, 1080]];
    const [width, height] = sizes[0];
    const page = await browser.newPage({ locale: 'cs-CZ', isMobile: touch, hasTouch: touch, reducedMotion: 'reduce', viewport: { width, height } });
    await fixClock(page, [2026, 6, 15, 12]);
    const url = gameUrl();
    url.searchParams.set('quality', 'low');
    url.searchParams.set('weather', 'off');
    if (touch) url.searchParams.set('touch', '1');
    await page.goto(url.href);
    await startGame(page, { input: touch ? 'touch' : 'keyboard', buttonTimeout: 240_000 * T });
    await checkRenderer(page);
    await clearWeather(page);
    if (process.env.HUD_NOTICE_ONLY) {
      if (touch) await touchNotices(page);
      else await desktopNotice(page);
      await page.close();
      continue;
    }
    await page.evaluate(() => {
      const g = window.game;
      g.setSettings({ ...g.settings, hudFull: true, streetAlways: true });
      g.trip.load({ done: ['orloj', 'ticket'] });
      g.onboarding.state = { v: 1, skipped: false, done: ['controls', 'photo', 'phone', 'trip', 'ticket'] };
      g.onboarding.render();
      g.trip.act('trip-nav');
    });
    await page.locator('#nav-panel:not(.hidden) b').first().waitFor();
    await page.locator('#hud-place').waitFor();
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      for (const language of width === 640 ? ['cs'] : ['cs', 'en']) {
        await page.evaluate(async language => {
          const g = window.game;
          g.setSettings({ ...g.settings, language });
          await g.waitSim(0.25);
        }, language);
        await audit(page, `${width}x${height}`, language, 'most', ['#first-start[data-step=bridge]', '#hud-clock', ...turn]);
      }
    }

    // Bez průvodce: běžná trasa na zastávku, samostatné varování a nabídka chůze.
    await page.evaluate(() => {
      const g = window.game;
      g.onboarding.toggle();
      const p = g.player.pos;
      g.maps.waypoint = { x: p.x + 900, z: p.z, label: 'Náměstí Jiřího z Poděbrad' };
      g.roads.nav.pref = 'transit';
      const resolve = Object.getPrototypeOf(g).resolveInteractions;
      g.resolveInteractions = function () {
        this.offers = this.hudTestOffer ? [{ key: 'KeyE', label: this.hudTestOffer, dist: 1, action() {} }] : [];
        resolve.call(this);
      };
      g.hudTestWanted = g.hud.setWanted.bind(g.hud);
      g.hud.setWanted = () => {};
      g.hud.tellWanted = () => {};
    });
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      for (const language of width === 640 ? ['cs'] : ['cs', 'en']) {
        const size = `${width}x${height}`;
        await page.evaluate(async language => {
          const g = window.game;
          const p = g.player.pos;
          g.setSettings({ ...g.settings, language });
          g.roads.nav.transitAdvice = () => ({
            x: p.x + 300, z: p.z,
            text: language === 'cs'
              ? 'Zastávka Náměstí Jiřího z Poděbrad · nastup do tramvaje 11 nebo 13'
              : 'Náměstí Jiřího z Poděbrad stop · take tram 11 or 13',
          });
          g.roads.nav.plan('mode');
          await g.waitSim(0.25);
        }, language);
        await audit(page, size, language, 'zastavka', [...turn, '#nav-panel .nav-line']);
        await page.evaluate(async () => {
          const g = window.game;
          g.hudTestWanted({ level: 2, watched: false });
          await g.waitSim(0.25);
        });
        await audit(page, size, language, 'varovani', ['#hud-wanted:visible, #hud-wanted-mini:visible']);
        await page.evaluate(async language => {
          const g = window.game;
          g.hudTestWanted({ level: 0, watched: false });
          g.hudTestOffer = language === 'cs' ? 'Nastoupit do tramvaje' : 'Board the tram';
          await g.waitSim(0.25);
        }, language);
        await audit(page, size, language, 'nabidka', ['#hud-prompt.show .offer', '#hud-prompt.show kbd']);
        await page.evaluate(async () => {
          const g = window.game;
          g.hudTestOffer = null;
          await g.waitSim(0.25);
        });
      }
    }
    if (!touch) {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.evaluate(async () => {
        const g = window.game;
        g.setSettings({ ...g.settings, language: 'cs' });
        g.maps.waypoint = null;
        g.roads.nav.plan('mode');
        await g.waitSim(0.25);
        g.hud.notify('Na Staroměstském náměstí jsou vánoční trhy', 'good', 120000);
      });
      await page.locator('#hud-notify .notify').filter({ hasText: 'vánoční trhy' }).waitFor();
      await audit(page, '1280x720', 'cs', 'vanocni-trhy', ['#hud-notify .notify', '#minimap', '#hud-help']);
      // Na nízkém okně se při 100 % nemění mapa ani horní odsazení oznámení.
      for (const [width, height] of [[800, 260], [1280, 400]]) {
        await page.setViewportSize({ width, height });
        const map = await page.locator('#minimap').boundingBox();
        const notice = await page.locator('#hud-notify .notify').boundingBox();
        assert.ok(map && notice, `Mapa a oznámení při ${width} × ${height} musí být vidět`);
        assert.deepEqual([map.width, map.height, notice.y], [212, 212, 98]);
        console.log(`${width}x${height}-cs-vanocni-trhy-100: mapa ${map.width} × ${map.height}, oznámení y=${notice.y}`);
      }
    }
    if (touch) await touchNotices(page);
    await page.close();
  }
} finally {
  await browser.close();
  writeFileSync(`${out}/layout-100.json`, JSON.stringify(layout, null, 2) + '\n');
}
assert.deepEqual(failures, []);
