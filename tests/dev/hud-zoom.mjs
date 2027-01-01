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
    await page.close();
  }
} finally {
  await browser.close();
  writeFileSync(`${out}/layout-100.json`, JSON.stringify(layout, null, 2) + '\n');
}
assert.deepEqual(failures, []);
