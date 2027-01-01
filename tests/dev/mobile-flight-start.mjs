// GAME_URL=http://localhost:5173/ node tests/dev/mobile-flight-start.mjs [výstup]
// Jeden vstup přes kartu pro každý režim. Rozměry a velikosti písma se mění v téže relaci.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/mobile-flight-start';
const before = process.env.MOBILE_FLIGHT_BEFORE === '1';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const results = [];
const failures = [];
const layouts = [
  { width: 320, height: 640, zoom: 100 }, { width: 640, height: 320, zoom: 100 },
  { width: 320, height: 640, zoom: 200 }, { width: 640, height: 320, zoom: 200 },
];
const camera = '#god-camera-view[open]';
const cameraControls = [camera + ' .fly-bar button', camera + ' input', camera + ' .fly-stick', camera + ' .fly-height button'];
const birdControls = ['#touch .touch-top button', '#touch .touch-pad button', '#touch .touch-stick-base'];
const picker = '#dialog:not(.hidden)';
const title = '#loading.title-parked';
const pause = action => `#pause [data-act="${action}"]`;

async function fit(page, selectors, against = [], hit = false) {
  return page.evaluate(({ selectors, against, hit }) => {
    const boxes = list => [...document.querySelectorAll(list.join(','))]
      .filter(el => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0)
      .map(el => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { el, name: el.id || el.dataset.touch || el.getAttribute('aria-label') || el.className || el.textContent.trim(),
          left, right, top, bottom };
      });
    const main = boxes(selectors), blockers = against.length ? boxes(against) : [];
    const issues = [];
    if (!main.length) issues.push('žádný měřený prvek');
    for (const a of main) {
      if (a.left < -1 || a.right > innerWidth + 1 || a.top < -1 || a.bottom > innerHeight + 1) issues.push(`${a.name} mimo displej`);
      if (a.el.clientWidth > 0 && a.el.scrollWidth > a.el.clientWidth + 1) issues.push(`${a.name} oříznutý na šířku`);
      if (hit && !a.el.contains(document.elementFromPoint((a.left + a.right) / 2, (a.top + a.bottom) / 2))) {
        issues.push(`${a.name} nepřijímá dotyk uprostřed`);
      }
      for (const b of [...main.slice(main.indexOf(a) + 1), ...blockers]) {
        if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
          && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) issues.push(`${a.name} × ${b.name}`);
      }
    }
    return issues;
  }, { selectors, against, hit });
}

async function layout(page, { width, height, zoom }) {
  await page.setViewportSize({ width, height });
  await page.evaluate(async zoom => {
    document.documentElement.style.fontSize = zoom + '%';
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, zoom);
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${zoom * .16}px`);
}

async function run(mode) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, locale: 'cs-CZ',
    hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(14000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = name => page.screenshot({path: `${out}/${mode}-${name}.png`, timeout: 20000});
  const audit = async (label, selectors, against = [], hit = false) => {
    const issues = await fit(page, selectors, against, hit);
    results.push({ mode, scenario: label, issues });
    failures.push(...issues.map(issue => `${mode} ${label}: ${issue}`));
    console.log(mode, label, JSON.stringify(issues));
  };
  try {
    await fixClock(page, [2026, 11, 12]);
    const address = gameUrl({ title: true });
    address.searchParams.set('quality', 'low');
    address.searchParams.set('lang', 'cs');
    address.searchParams.set('touch', '1');
    await page.goto(address.href, { waitUntil: 'domcontentloaded' });
    const card = page.locator(`#title-modes [data-mode="${mode}"]`);
    await card.waitFor({ timeout: 150000 });
    for (const size of layouts) {
      await layout(page, size);
      await card.scrollIntoViewIfNeeded();
      await audit(`karta ${size.width}×${size.height} ${size.zoom}%`, [`#title-modes [data-mode="${mode}"]`], [], true);
    }
    await card.tap({ timeout: 20000 });
    await page.locator('#title-launch-selected').tap();
    await page.waitForURL(u => u.searchParams.get('mode') === mode && !u.searchParams.has('title'), { waitUntil: 'commit', timeout: 60000 });
    if (mode === 'bird-view') {
      await page.locator('#bird-hud').waitFor({ state: 'attached', timeout: 150000 });
      await page.locator('#touch[data-ctx="ui"]').waitFor();
      await page.locator(picker + ' .opts button').filter({ hasText: 'Poštolka' }).tap();
    } else await page.locator(camera).waitFor({ timeout: 150000 });
    await page.evaluate(() => { window.__mobileFlightSession = window.game; });

    for (const size of layouts) {
      await layout(page, size);
      const label = `${size.width}x${size.height}-${size.zoom}`;
      if (mode === 'bird-view') {
        await page.locator('[data-touch="birdChoose"]').tap();
        await page.locator(picker).waitFor();
        await page.locator('#touch[data-ctx="ui"]').waitFor();
        const choices = page.locator(picker + ' .opts button');
        assert.ok(await choices.count() >= 3);
        for (const choice of await choices.all()) {
          await choice.scrollIntoViewIfNeeded();
          await audit(`${label} volič ${await choice.innerText()}`, [picker], []);
          const target = await choice.evaluate(el => {
            const b = el.getBoundingClientRect();
            const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
            return b.top >= -1 && b.bottom <= innerHeight + 1 && el.contains(top);
          });
          if (!target) failures.push(`${mode} ${label}: nedosažitelná volba ${await choice.innerText()}`);
        }
        await shot(`${label}-volic`);
        await page.locator('[data-touch="close"]').tap();
        await page.locator(picker).waitFor({ state: 'hidden' });
        await page.locator('#bird-hud .state').waitFor();
        await audit(`${label} HUD a ovládání`, [...birdControls, '#bird-hud']);
        const text = 'Zkušební oznámení za letu nad Prahou.';
        await page.evaluate(text => window.game.hud.notify(text, 'info', 12000), text);
        const notice = page.locator('#hud-notify .notify').filter({ hasText: text });
        await notice.waitFor();
        await audit(`${label} oznámení`, ['#hud-notify .notify'], [...birdControls, '#bird-hud']);
        await shot(`${label}-let`);
        await page.evaluate(text => window.game.hud.dismissNotice(text), text);
      } else {
        if (before) {
          // Před opravou mohou být terče překryté; nápověda pro doklad musí jít přesto zobrazit.
          await page.evaluate(() => window.game.god.camera.showHelp());
        } else {
          await page.locator(camera + ' .fly-pause').tap();
          await page.locator(pause('help')).tap();
        }
        await page.locator(camera + ' .fly-help').waitFor();
        const helpFont = await page.locator(camera + ' .fly-help').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
        if (Math.abs(helpFont - size.zoom * .136) > .05) failures.push(`${mode} ${label}: nápověda nezachovala velikost písma`);
        await audit(`${label} ovládání`, cameraControls, [camera + ' .fly-help'], true);
        await audit(`${label} nápověda`, [camera + ' .fly-help']);
        await shot(`${label}-let`);
        if (before) continue;
        await page.locator(camera + ' .fly-visibility').tap();
        await page.locator(camera + '.camera-clean').tap({ position: { x: 8, y: 8 } });
        await page.locator(camera + ' .fly-pause').waitFor();
      }
      await page.locator(mode === 'bird-view' ? '[data-touch="pause"]' : camera + ' .fly-pause').tap();
      await page.locator(pause('title')).tap();
      await page.locator(title).waitFor();
      await page.locator(title + ' #start-btn').tap();
      await page.locator(title).waitFor({ state: 'detached' });
      await page.locator(mode === 'bird-view' ? '#bird-hud' : camera).waitFor();
      assert.equal(await page.evaluate(() => window.__mobileFlightSession === window.game && !window.game.atTitle), true);
      console.log(mode, label, 'návrat do stejné relace dotykem OK');
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    failures.push(`${mode}: ${error.message}`);
    await shot('chyba').catch(() => {});
  } finally { await page.close(); }
}

try {
  for (const mode of before ? ['free-camera'] : ['bird-view', 'free-camera']) await run(mode);
} finally {
  await browser.close();
  writeFileSync(`${out}/vysledky.json`, JSON.stringify({ results, failures }, null, 2) + '\n');
}
assert.deepEqual(failures, []);
