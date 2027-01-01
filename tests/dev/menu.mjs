// Úvodní nabídka (#248): karty režimů z registru, klávesnice s viditelným fokusem, zašedlé položky,
// přepnutí jazyka, odkazy v patičce, rozvržení na čtyřech obrazovkách a omezený pohyb.
// Odkazy se testují přes zástupný modul core/links, takže skript nezávisí na buildovacích proměnných.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/menu.mjs
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { launchBrowser, gameUrl, checkRenderer, describe } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { captureScreenshot } from '../lib/screenshot.mjs';
import { startGame } from '../lib/start-game.mjs';

const require = createRequire(import.meta.url);
const { PNG } = createRequire(require.resolve('playwright-core/package.json'))('./lib/utilsBundle');

const REPO = 'https://github.com/czech-lajfff/czech-lajfff';
const SITE = 'https://prague-lajfff.rhiz3k.dev/';
const VIEWPORTS = [[1280, 720], [2560, 1080], [390, 844], [844, 390]];
const out = resolve(process.argv[2] ?? process.env.MENU_SHOTS ?? 'test-results/menu');
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
console.log('prohlížeč:', describe(browser));
const errors = [];
let checks = 0;
const ok = (msg) => { checks++; console.log(`✓ ${msg}`); };
const listen = (page, label) => {
  page.on('pageerror', e => errors.push(`${label}: pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`${label}: console: ${m.text()}`); });
};
const stubLinks = (links) => ({
  status: 200,
  contentType: 'application/javascript',
  body: `export const links = ${JSON.stringify(links)};`,
});

/** Nastaví čas, datum a počasí panoramatu a ručně vykreslí několik snímků (titulní smyčka je zastavená). */
async function setMenuScene(page, state) {
  await page.evaluate(async (state) => {
    const g = window.game;
    const { renderTitleFrame } = await import('/src/ui/TitleScreen.ts');
    g.time.setDate(state.year, state.month, state.day);
    g.time.seconds = state.hour * 3600;
    g.time.paused = true;
    g.city.weather.force(state.weather, 48, true);
    g.city.weather.wet = state.weather === 'rain' ? 0.8 : 0;
    g.city.weather.snowCover = state.weather === 'snow' ? 0.5 : 0;
    for (let i = 0; i < 6; i++) renderTitleFrame(g, 60, 0.1);
  }, state);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  await page.waitForTimeout(80);
}

/** Změří skutečný podklad textu, včetně gradientů a fotografie. */
async function auditMenuContrast(page, label) {
  const targets = await page.evaluate(() => {
    const targets = [];
    const root = document.querySelector('#loading.title-ready');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const element = node.parentElement;
      const text = node.textContent.trim();
      if (!text || !element.checkVisibility() || element.closest('.title-list .title-card-state')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()]
        .map(r => [Math.max(0, Math.ceil(r.left)), Math.max(0, Math.ceil(r.top)),
          Math.min(innerWidth, Math.floor(r.right)), Math.min(innerHeight, Math.floor(r.bottom))])
        .filter(([left, top, right, bottom]) => left < right && top < bottom);
      if (!rects.length) continue;
      const group = element.closest('footer a') ? 'odkaz' : element.closest('.title-card') ? 'karta' : 'nabídka';
      const color = getComputedStyle(element).color.match(/[\d.]+/g).slice(0, 3).map(Number);
      element.setAttribute('data-menu-contrast', '');
      targets.push({ text, group, color, rects });
    }
    return targets;
  });
  const options = { type: 'png', scale: 'css' };
  const full = PNG.sync.read(await captureScreenshot(page, options));
  const backdrop = PNG.sync.read(await captureScreenshot(page, {
    ...options,
    style: `
      [data-menu-contrast] { color: transparent !important; text-shadow: none !important; }
      /* Podtržení odkazu dědí vnořený text od odkazu, jehož barva má zůstat nezměněná. */
      a:has([data-menu-contrast]), [data-menu-contrast] { text-decoration-color: transparent !important; }
    `,
  }));
  await page.evaluate(() => {
    document.querySelectorAll('[data-menu-contrast]').forEach(el => el.removeAttribute('data-menu-contrast'));
  });
  const luminance = (rgb) => rgb.map(value => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const measured = [];
  for (const { text, group, color, rects } of targets) {
    const foreground = luminance(color);
    let minimum = Infinity;
    for (const [left, top, right, bottom] of rects) {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const pixel = (y * backdrop.width + x) * 4;
          // Pixel mimo kresbu písma může patřit rámečku fokusu nebo mezeře.
          if ([0, 1, 2].every(channel => full.data[pixel + channel] === backdrop.data[pixel + channel])) continue;
          const background = luminance([...backdrop.data.subarray(pixel, pixel + 3)]);
          const ratio = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
          minimum = Math.min(minimum, ratio);
        }
      }
    }
    if (Number.isFinite(minimum)) measured.push({ text, group, minimum });
  }
  for (const group of ['nabídka', 'karta', 'odkaz']) {
    assert.ok(measured.some(item => item.group === group), `${label}: chybí měřený text skupiny ${group}`);
  }
  const worst = measured.reduce((a, b) => a.minimum < b.minimum ? a : b);
  assert.ok(worst.minimum >= 4.5, `${label}: ${worst.text} má kontrast ${worst.minimum.toFixed(2)} : 1`);
  console.log(`kontrast ${label}: ${measured.length} textů, minimum ${worst.minimum.toFixed(2)} : 1`);
  return worst.minimum;
}

async function measureMenuBudget(page) {
  return page.evaluate(async () => {
    const g = window.game;
    const { renderTitleFrame } = await import('/src/ui/TitleScreen.ts');
    let calls = 0, triangles = 0;
    for (const seconds of [0, 30, 60, 90, 120, 150]) {
      renderTitleFrame(g, seconds, 0);
      calls = Math.max(calls, g.renderer.info.render.calls);
      triangles = Math.max(triangles, g.renderer.info.render.triangles);
    }
    return { calls, triangles };
  });
}

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const page = await context.newPage();
  listen(page, 'menu');
  await page.route('**/src/core/links.ts*', route => route.fulfill(stubLinks({ repo: REPO, site: SITE })));
  await fixClock(page);
  const url = gameUrl({ title: true });
  url.searchParams.set('lang', 'cs');
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await clearWeather(page);
  await page.waitForSelector('#loading.title-ready #title-modes');

  const active = () => page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return null;
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return {
      id: el.id, mode: el.dataset.mode ?? null, focusVisible: el.matches(':focus-visible'),
      outlineStyle: cs.outlineStyle, outlineWidth: parseFloat(cs.outlineWidth), outlineColor: cs.outlineColor,
      width: r.width, height: r.height,
    };
  });
  const assertFocus = async (label) => {
    const f = await active();
    assert.ok(f, `${label}: žádný fokus`);
    assert.ok(f.focusVisible, `${label}: :focus-visible (fokus ${f.id || f.mode})`);
    assert.ok(f.outlineStyle !== 'none' && f.outlineWidth > 0, `${label}: viditelný obrys (${f.outlineStyle} ${f.outlineWidth})`);
    assert.ok(f.width > 0 && f.height > 0, `${label}: viditelný prvek`);
    return f;
  };

  // --- karty z registru, klávesnice a odkazy ---
  const more = page.locator('[aria-controls="title-more-actions"]');
  const list = page.locator('#title-modes');
  const planned = page.locator('#title-planned');
  const plannedButton = page.locator('#title-planned-button');
  const status = page.locator('#title-more-actions [role=status]');
  const cards = await page.locator(':is(#title-modes, #title-planned) .title-card').evaluateAll(els => els.map(el => ({
    mode: el.dataset.mode, name: el.querySelector('.title-card-name')?.textContent?.trim(),
    detail: el.querySelector('.title-card-detail')?.textContent?.trim(),
    state: el.querySelector('.title-card-state')?.textContent?.trim(),
    disabled: el.getAttribute('aria-disabled'), icon: el.querySelectorAll('.title-card-icon path').length,
  })));
  assert.equal(cards.length, 11);
  assert.ok(cards.every(c => c.icon === 1 && c.name && c.detail && c.state));
  assert.equal(cards.filter(c => c.disabled === 'true').length, 4);
  assert.deepEqual(await list.locator('.title-card').evaluateAll(els => els.map(el => el.dataset.mode)),
    ['real-life', 'ride', 'bird-view', 'free-camera', 'sports', 'god']);
  assert.ok(await list.isVisible());
  assert.equal(await planned.isVisible(), false);
  assert.equal(await list.locator('[data-mode="real-life"]').getAttribute('aria-current'), 'true');
  await more.click();
  assert.equal(await plannedButton.getAttribute('aria-expanded'), 'false');
  await plannedButton.click();
  assert.equal(await plannedButton.getAttribute('aria-expanded'), 'true');
  assert.equal(await planned.locator('.title-card:visible').count(), 5);
  ok('šest dostupných karet a pět připravovaných režimů v dalších volbách');

  for (const mode of ['multiplayer', 'mmo', 'simulation', 'tour']) {
    await planned.locator(`[data-mode="${mode}"]`).click({ force: true });
    assert.equal(await page.evaluate(() => !!window.game.started), false, `${mode}: simulace nezačne`);
    assert.ok(await status.isVisible(), `${mode}: vysvětlení je vidět`);
    assert.ok((await status.innerText()).trim().length > 0);
  }
  await planned.locator('[data-mode="hero"]').click();
  await page.locator('#hero-briefing[open]').waitFor({ timeout: 5000 });
  assert.equal(await page.evaluate(() => !!window.game.started), false);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#hero-briefing')?.open);
  assert.equal((await active())?.mode, 'hero');
  ok('oznámené režimy vysvětlují dostupnost a Pérák otevírá představení');

  await list.locator('[data-mode="real-life"]').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal((await assertFocus('karta Jízda'))?.mode, 'ride');
  await page.keyboard.press('End');
  assert.equal((await active())?.mode, 'god');
  await page.keyboard.press('Tab');
  assert.equal((await assertFocus('tlačítko Připravované režimy'))?.id, 'title-planned-button');
  await page.keyboard.press('Tab');
  assert.equal((await assertFocus('karta Multiplayer'))?.mode, 'multiplayer');
  await page.keyboard.press('ArrowRight');
  assert.equal((await active())?.mode, 'mmo');
  await page.keyboard.press('ArrowDown');
  assert.equal((await active())?.mode, 'hero');
  await page.keyboard.press('End');
  assert.equal((await active())?.mode, 'tour');
  await page.keyboard.press('Home');
  assert.equal((await active())?.mode, 'multiplayer');
  await page.keyboard.press('Enter');
  assert.match(await status.innerText(), /přáteli/);
  assert.equal(await page.evaluate(() => !!window.game.started), false);
  await page.keyboard.press('Escape');
  assert.ok(await list.isVisible());
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  await assertFocus('tlačítko Více po Esc');
  assert.equal(await more.evaluate(el => document.activeElement === el), true);
  await page.keyboard.press('Enter');
  assert.equal(await more.getAttribute('aria-expanded'), 'true');

  const addressBeforeSelection = page.url();
  const ride = list.locator('[data-mode="ride"]');
  await ride.focus();
  await page.keyboard.press('Enter');
  assert.equal(await ride.getAttribute('aria-pressed'), 'true');
  assert.equal(page.url(), addressBeforeSelection);
  assert.equal(await page.locator('#title-launch-selected').innerText(), 'Vybrat prostředek');
  await page.keyboard.press('Enter');
  assert.equal((await assertFocus('hlavní tlačítko po druhém Enter'))?.id, 'title-launch-selected');
  const real = list.locator('[data-mode="real-life"]');
  await real.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  assert.equal((await assertFocus('Spustit na aktuální kartě'))?.id, 'start-btn');
  assert.ok(await list.isVisible());
  ok('šipky, Home, End, Enter a Escape ovládají výběr, spuštění a další volby');

  await planned.locator('[data-mode="multiplayer"]').focus();
  await page.keyboard.press('Enter');
  await page.locator('#lang-switch [data-lang="en"]').click();
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.equal(await page.locator('.title-description').innerText(), 'Live in Prague with real time and weather.');
  assert.match(await status.innerText(), /friends/);
  assert.equal(await more.innerText(), 'More');
  assert.equal(await page.locator('#settings-btn').innerText(), 'Settings');
  assert.equal(await page.locator('#look-btn').innerText(), 'Character');
  assert.equal(await page.locator('#start-btn').innerText(), 'Start');
  assert.match(await page.locator('footer .title-repo-link').innerText(), /Source code/);
  assert.equal(await page.locator('footer a.title-site-link').innerText(), 'Official website');
  await page.locator('#lang-switch [data-lang="cs"]').click();
  await page.waitForFunction(() => document.documentElement.lang === 'cs');
  assert.match(await status.innerText(), /přáteli/);
  assert.equal(await more.innerText(), 'Více');
  assert.equal(await page.locator('#settings-btn').innerText(), 'Nastavení');
  assert.equal(await page.locator('#look-btn').innerText(), 'Postava');
  assert.equal(await page.locator('#start-btn').innerText(), 'Spustit');
  assert.equal(await page.locator('footer .title-repo-link').innerText(), 'Zdrojový kód');
  assert.equal(await page.locator('footer .title-repo-link svg.title-repo-icon path').count(), 1);
  assert.match(await page.locator('.title-ready footer').innerText(), /Raná alfa · v\d+\.\d+\.\d+/);
  const footerLinks = await page.locator('.title-ready footer a').evaluateAll(links => links.map(a => ({
    href: a.getAttribute('href'), target: a.target, rel: a.rel,
  })));
  assert.deepEqual(footerLinks, ['./data/LICENSE-DATA.md', REPO, SITE].map(href => ({ href, target: '_blank', rel: 'noopener' })));
  await more.click();
  ok('přepnutí jazyka udržuje překlad karet, zpráv, ovládání a odkazů');

  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
    const layout = await page.evaluate(() => {
      const root = document.querySelector('#loading');
      const list = document.querySelector('#title-modes');
      const footer = root.querySelector('footer');
      const site = footer.querySelector('a.title-site-link');
      return {
        scrollX: root.scrollWidth - root.clientWidth,
        scrollY: root.scrollHeight - root.clientHeight,
        deckScrollX: list.scrollWidth - list.clientWidth,
        cardCount: list.children.length,
        footerLeft: footer.getBoundingClientRect().left,
        deckLeft: list.getBoundingClientRect().left,
        siteVisible: site.checkVisibility(),
        siteRight: site.getBoundingClientRect().right,
        menuRight: root.querySelector('.title-controls').getBoundingClientRect().right,
      };
    });
    assert.ok(layout.scrollX <= 1, `${width}×${height}: vodorovný posuv jen v řadě karet`);
    if (height >= 640) assert.ok(layout.scrollY <= 1, `${width}×${height}: základní nabídka bez svislého posuvu`);
    assert.equal(layout.cardCount, 6);
    if (width <= 640) {
      assert.ok(layout.deckScrollX > 0);
      assert.equal(layout.siteVisible, false);
    } else {
      assert.ok(layout.deckScrollX <= 1);
      assert.ok(layout.siteVisible);
      assert.ok(Math.abs(layout.footerLeft - layout.deckLeft) <= 1);
      assert.ok(Math.abs(layout.siteRight - layout.menuRight) <= 1);
    }
    ok(`rozvržení ${width}×${height}: řada karet, ovládání a patička`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await real.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal((await active())?.mode, 'ride');
  ok('vodorovná řada karet se ovládá klávesnicí i na telefonu');

  // Zavřít hlavní okno: titulní smyčka na softwarovém WebGL jinak soutěží o CPU s dalšími stránkami.
  await context.close();

  // --- skrytí odkazů bez adresy (zástupný modul s prázdnými odkazy) ---
  const hiddenContext = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const hidden = await hiddenContext.newPage();
  listen(hidden, 'hidden');
  await hidden.route('**/src/core/links.ts*', route => route.fulfill(stubLinks({})));
  await fixClock(hidden);
  await hidden.goto(url.href);
  await hidden.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await hidden.waitForSelector('#loading.title-ready #title-modes');
  assert.deepEqual(await hidden.locator('.title-ready footer a').evaluateAll(links => links.map(a => a.getAttribute('href'))), ['./data/LICENSE-DATA.md']);
  assert.match(await hidden.locator('.title-ready footer').innerText(), /Raná alfa · v\d+\.\d+\.\d+/);
  assert.ok(await hidden.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await hidden.locator('#title-modes .title-card').count(), 6);
  await hiddenContext.close();
  ok('bez nastavené adresy se odkazy v rozích skryjí a rozvržení zůstane');


  // --- dotyk: skutečné klepnutí na karty, přepínač seznamu, briefing a start na telefonu ---
  const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'cs-CZ', reducedMotion: 'reduce', hasTouch: true });
  const touch = await touchContext.newPage();
  listen(touch, 'touch');
  await touch.route('**/src/core/links.ts*', route => route.fulfill(stubLinks({ repo: REPO, site: SITE })));
  await fixClock(touch);
  await touch.goto(url.href);
  await touch.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await touch.waitForSelector('#loading.title-ready #title-modes');
  const touchMore = touch.locator('[aria-controls="title-more-actions"]');
  await touchMore.tap();
  await touch.locator('#title-planned-button').tap();
  await touch.locator('#title-planned [data-mode="multiplayer"]').tap({ force: true });
  await touch.waitForFunction(() => document.querySelector('#title-more-actions [role=status]')?.textContent?.includes('přáteli'));
  assert.equal(await touch.evaluate(() => !!window.game.started), false);
  await touchMore.tap();
  assert.equal(await touchMore.getAttribute('aria-expanded'), 'false');
  assert.ok(await touch.locator('#title-modes').isVisible());
  await touchMore.tap();
  await touch.locator('#title-planned [data-mode="hero"]').tap();
  await touch.locator('#hero-briefing[open]').waitFor();
  await touch.locator('#hero-briefing [data-act="close"]').tap();
  await touch.locator('#hero-briefing[open]').waitFor({ state: 'hidden' });
  await touchMore.tap();
  await touch.locator('#title-modes [data-mode="real-life"]').tap();
  assert.equal(await touch.evaluate(() => document.activeElement?.id), 'start-btn');
  await startGame(touch, { input: 'touch' });
  assert.equal(await touch.evaluate(() => window.game.started), true);
  await touchContext.close();
  ok('dotyk: karty, další volby, Pérákovo představení i spuštění');

  // --- snímky a kontrast nabídky, rozpočet panoramatu na střední kvalitě ---
  const visualContext = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const visual = await visualContext.newPage();
  listen(visual, 'visual');
  await visual.route('**/src/core/links.ts*', route => route.fulfill(stubLinks({ repo: REPO, site: SITE })));
  await fixClock(visual, [2026, 6, 15]);
  const visualUrl = gameUrl({ title: true });
  visualUrl.searchParams.set('lang', 'cs');
  visualUrl.searchParams.set('quality', 'medium');
  await visual.goto(visualUrl.href);
  await checkRenderer(visual);
  await visual.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await clearWeather(visual);
  await visual.waitForSelector('#loading.title-ready #title-modes');
  await visual.evaluate(() => document.fonts.ready.then(() => true));
  // Aktivně posouvej proud dlaždic i LOD (i kdyby byla titulní smyčka zpomalená) a čekej na hotovou scénu.
  await visual.waitForFunction(() => {
    const g = window.game;
    if (!g.roads.graph) return false;
    g.world.update(-720, 0, 30);
    g.world.pumpLod(12);
    return g.world.lodDone && g.world.missingAround(-720, 0, 500).missing === 0;
  }, null, { timeout: 240_000, polling: 100 }).catch(async error => {
    const state = await visual.evaluate(() => {
      const g = window.game;
      return {
        roadsGraph: !!g.roads.graph, lodDone: g.world.lodDone, farMs: g.world.stats.farMs,
        lodPending: g.world.lodPending, missing: g.world.missingAround(-720, 0, 500),
        placeholders: [...g.world.placeholders], loadRadius: g.world.loadRadius, tiles: g.world.tiles.size,
      };
    }).catch(e => ({ error: e.message }));
    throw new Error(`Scéna nabídky se nenačetla: ${JSON.stringify(state)}`, { cause: error });
  });
  await visual.evaluate(() => window.game.renderer.setAnimationLoop(null));
  const visualStates = [
    { label: 'poledne', year: 2026, month: 6, day: 15, hour: 12, weather: 'clear' },
    { label: 'noc', year: 2026, month: 6, day: 15, hour: 22, weather: 'clear' },
    { label: 'déšť', year: 2026, month: 6, day: 15, hour: 12, weather: 'rain' },
    { label: 'sníh', year: 2026, month: 12, day: 15, hour: 12, weather: 'snow' },
  ];
  let maxCalls = 0, maxTriangles = 0;

  for (const state of visualStates) {
    await setMenuScene(visual, state);
    const budget = await measureMenuBudget(visual);
    maxCalls = Math.max(maxCalls, budget.calls);
    maxTriangles = Math.max(maxTriangles, budget.triangles);
    console.log(`rozpočet ${state.label}: ${budget.calls} draw callů, ${budget.triangles} trojúhelníků`);
    assert.ok(budget.calls > 0 && budget.calls <= 150 && budget.triangles > 0 && budget.triangles <= 400_000,
      `${state.label}: rozpočet nabídky ${budget.calls} draw callů / ${budget.triangles} trojúhelníků (limit 150 / 400 000)`);
  }
  await visual.locator('#loading .loading-view img').evaluate(img => img.decode());
  await auditMenuContrast(visual, 'real-life');
  await captureScreenshot(visual, { path: resolve(out, 'menu-real-life.jpg'), type: 'jpeg', quality: 90 });
  for (const mode of ['ride', 'bird-view', 'free-camera', 'sports', 'god']) {
    await visual.locator(`#title-modes [data-mode="${mode}"]`).click();
    await visual.locator('.title-artwork:not([hidden])').evaluate(img => img.decode());
    await auditMenuContrast(visual, mode);
    if (mode === 'free-camera' || mode === 'god') {
      await captureScreenshot(visual, { path: resolve(out, `menu-${mode}.jpg`), type: 'jpeg', quality: 90 });
    }
  }
  await visualContext.close();
  ok('kontrast textu alespoň 4,5 : 1 na všech šesti obrázcích');
  ok(`rozpočet panoramatu ≤ 150 draw callů / 400 000 trojúhelníků (max ${maxCalls} / ${maxTriangles})`);

  // --- prefers-reduced-motion: kamera stojí i na střední kvalitě ---
  const reducedContext = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const reduced = await reducedContext.newPage();
  listen(reduced, 'reduced');
  await reduced.route('**/src/core/links.ts*', route => route.fulfill(stubLinks({ repo: REPO, site: SITE })));
  await fixClock(reduced);
  const reducedUrl = gameUrl({ title: true });
  reducedUrl.searchParams.set('lang', 'cs');
  reducedUrl.searchParams.set('quality', 'medium');
  await reduced.goto(reducedUrl.href);
  await reduced.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await clearWeather(reduced);
  await reduced.waitForSelector('#loading.title-ready #title-modes');
  await reduced.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const pose = () => reduced.evaluate(() => ({
    pos: window.game.camera.position.toArray(),
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    quality: window.game.settings.quality,
    anim: getComputedStyle(document.querySelector('#loading .loading-inner')).animationName,
  }));
  const before = await pose();
  await reduced.waitForTimeout(900);
  const after = await pose();
  const moved = Math.hypot(...after.pos.map((v, i) => v - before.pos[i]));
  assert.equal(before.reduced, true, 'redukovaný pohyb je aktivní');
  assert.equal(before.quality, 'medium', 'běží střední kvalita, ne nízká');
  assert.equal(before.anim, 'none', 'animace panelu je vypnutá');
  assert.ok(moved < 1e-3, `kamera stojí (pohyb ${moved.toFixed(4)} m)`);
  await reducedContext.close();
  ok('prefers-reduced-motion drží kameru i panel v klidu');

  assert.deepEqual(errors, []);
  console.log(`MENU_OK ${checks} kontrol`);
} finally {
  await browser.close();
}
