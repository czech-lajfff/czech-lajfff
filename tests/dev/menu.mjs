// Úvodní nabídka (#248): karty režimů z registru, klávesnice s viditelným fokusem, zašedlé položky,
// přepnutí jazyka, odkazy v rozích, rozvržení na čtyřech obrazovkách a klid kamery při omezeném pohybu.
// Odkazy se testují přes zástupný modul core/links, takže skript nezávisí na buildovacích proměnných.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/menu.mjs
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchBrowser, gameUrl, checkRenderer, describe } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { captureScreenshot } from '../lib/screenshot.mjs';
import { startGame } from '../lib/start-game.mjs';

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

/** PNG snímek až po ustálení compositoru: dva po sobě stejné snímky. */
async function stablePng(page, label) {
  let previous = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const png = await captureScreenshot(page, { type: 'png' });
    if (previous && png.equals(previous)) return png;
    previous = png;
    await page.waitForTimeout(100);
  }
  throw new Error(`${label}: snímek se neustálil`);
}

/**
 * Vypočítá kontrast veškerého viditelného textu nabídky z vypočtených barev CSS: barva textu a barvy podkladů
 * (panel, karty, tlačítka, patičky), které text skutečně kryjí, složené přes nejsvětlejší a nejtmavší možné pozadí
 * scény (#fff a #000). Nepoužívá snímek obrazovky, takže výsledek nezávisí na načítání ani na compositoru.
 */
async function collectMenuContrast(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#loading');
    const parse = color => {
      const values = color.match(/[\d.]+/g)?.map(Number) ?? [];
      return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 0, values[3] ?? 1];
    };
    const over = (top, bottom) => {
      const alpha = top[3] ?? 1;
      return [0, 1, 2].map(index => top[index] * alpha + bottom[index] * (1 - alpha));
    };
    const luminance = rgb => rgb.slice(0, 3).map(value => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const contrast = (a, b) => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (light + 0.05) / (dark + 0.05);
    };
    const extremes = [[255, 255, 255], [0, 0, 0]];
    /** podklad prvku p kryje text jen tehdy, když jeho obdélník obsahuje celý obdélník textu (fixovaný odkaz mimo patičku) */
    const covers = (p, box) => {
      // obsah posuvného panelu se kreslí jen uvnitř něj, i když je právě odrolovaný pod okraj
      if (getComputedStyle(p).overflowY !== 'visible') return true;
      const r = p.getBoundingClientRect();
      const eps = 0.5;
      return r.left <= box.left + eps && r.top <= box.top + eps
        && r.right >= box.right - eps && r.bottom >= box.bottom - eps;
    };
    /** pozadí pod textem: průhledné vrstvy od #loading k prvku, které text kryjí, složené přes extrém scény */
    const backgroundBelow = (el, extreme, box) => {
      const chain = [];
      for (let p = el; p && p !== root.parentElement; p = p.parentElement) chain.push(p);
      let bg = extreme.slice();
      for (const p of chain.reverse()) {
        const color = parse(getComputedStyle(p).backgroundColor);
        if (color[3] > 0 && covers(p, box)) bg = over(color, bg);
      }
      return bg;
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Map();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.textContent.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || el.closest('[hidden]')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter(r => r.width >= 1 && r.height >= 1);
      if (!rects.length) continue;
      const box = {
        left: Math.min(...rects.map(r => r.left)), top: Math.min(...rects.map(r => r.top)),
        right: Math.max(...rects.map(r => r.right)), bottom: Math.max(...rects.map(r => r.bottom)),
      };
      let opacity = 1;
      for (let p = el; p && p !== root.parentElement; p = p.parentElement) {
        const value = parseFloat(getComputedStyle(p).opacity);
        opacity *= Number.isFinite(value) ? value : 1;
      }
      if (opacity <= 0) continue;
      const color = parse(cs.color);
      let colors = [color];
      if (color[3] === 0 && /gradient/.test(cs.backgroundImage)) {
        colors = [...cs.backgroundImage.matchAll(/rgba?\(([^)]+)\)/g)].map(match => {
          const values = match[1].split(/[,\s/]+/).map(Number);
          return [values[0], values[1], values[2], values[3] ?? 1];
        });
        if (!colors.length) colors = [[255, 255, 255, 1]];
      }
      if (colors.every(value => value[3] * opacity <= 0)) continue;
      const group = el.closest('footer a') ? 'odkaz' : el.closest('.title-card') ? 'karta' : 'panel';
      const existing = seen.get(el);
      if (existing) {
        existing.text = (existing.text + ' ' + text).slice(0, 48);
        existing.box = {
          left: Math.min(existing.box.left, box.left), top: Math.min(existing.box.top, box.top),
          right: Math.max(existing.box.right, box.right), bottom: Math.max(existing.box.bottom, box.bottom),
        };
      } else {
        seen.set(el, { el, text: text.slice(0, 48), group, opacity, colors, box });
      }
    }
    const results = [];
    for (const target of seen.values()) {
      let minRatio = Infinity, worst = null;
      for (const extreme of extremes) {
        const background = backgroundBelow(target.el, extreme, target.box);
        for (const foreground of target.colors) {
          const visible = over([foreground[0], foreground[1], foreground[2], foreground[3] * target.opacity], background);
          const ratio = contrast(visible, background);
          if (ratio < minRatio) {
            minRatio = ratio;
            worst = {
              scene: extreme[0] === 255 ? 'světlé' : 'tmavé',
              background: background.map(Math.round),
              foreground: visible.map(Math.round),
            };
          }
        }
      }
      results.push({ text: target.text, group: target.group, ratio: minRatio, worst });
    }
    return results;
  });
}

async function auditMenuContrast(page, label) {
  const results = await collectMenuContrast(page);
  assert.ok(results.length >= 20, `${label}: málo textů pro kontrolu kontrastu (${results.length})`);
  for (const group of ['panel', 'karta', 'odkaz']) assert.ok(results.some(item => item.group === group), `${label}: chybí text skupiny ${group}`);
  const failures = results.filter(item => item.ratio < 4.5);
  const minimum = results.reduce((best, item) => item.ratio <= best.ratio ? item : best);
  const groupMin = Object.fromEntries(['panel', 'karta', 'odkaz'].map(group => [
    group, Math.min(...results.filter(item => item.group === group).map(item => item.ratio)),
  ]));
  console.log(`kontrast ${label}: ${results.length} textů, min ${minimum.ratio.toFixed(2)}:1 (${minimum.group}: „${minimum.text}“, ${minimum.worst.scene} pozadí rgb(${minimum.worst.background.join(', ')}), text rgb(${minimum.worst.foreground.join(', ')})), panel ${groupMin.panel.toFixed(2)}, karty ${groupMin.karta.toFixed(2)}, odkazy ${groupMin.odkaz.toFixed(2)}`);
  assert.deepEqual(failures.map(({ text, group, ratio, worst }) => ({
    text, group, ratio: +ratio.toFixed(2), worst,
  })), [], `${label}: text panelu, karet a odkazů musí mít kontrast nejméně 4,5 : 1 proti podkladu panelu přes nejsvětlejší i nejtmavší pozadí`);
  return { minimum: minimum.ratio, groupMin };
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

  // --- karty z registru a zašedlé položky ---
  const cards = await page.locator('#title-modes .title-card').evaluateAll(els => els.map(el => ({
    mode: el.dataset.mode, name: el.querySelector('.title-card-name')?.textContent?.trim(),
    detail: el.querySelector('.title-card-detail')?.textContent?.trim(),
    state: el.querySelector('.title-card-state')?.textContent?.trim(),
    disabled: el.getAttribute('aria-disabled'), icon: el.querySelectorAll('.title-card-icon path').length,
  })));
  assert.equal(cards.length, 8, 'počet karet z registru');
  assert.ok(cards.every(c => c.icon === 1 && c.name && c.detail && c.state), 'každá karta má ikonu, název, popis a štítek');
  assert.equal(cards.find(c => c.mode === 'real-life')?.disabled, 'false');
  assert.equal(cards.filter(c => c.disabled === 'true').length, 4, 'čtyři nehotové režimy jsou zašedlé');
  // hratelné režimy jsou hned vidět, připravované až po rozbalení, a nabídka se do 1280 × 720 vejde bez posouvání
  const shown = () => page.locator('#title-modes .title-card').evaluateAll(els => els.filter(el => el.checkVisibility()).map(el => el.dataset.mode));
  assert.deepEqual(await shown(), ['real-life', 'god', 'sports'], 'bez rozbalení jen hratelné režimy');
  await page.setViewportSize({ width: 1280, height: 720 });
  assert.ok(await page.locator('#loading .loading-inner').evaluate(el => el.scrollHeight <= el.clientHeight), '1280×720: nabídka bez posouvání');
  const plannedButton = page.locator('#title-planned-button');
  assert.equal(await plannedButton.getAttribute('aria-expanded'), 'false');
  await plannedButton.click();
  assert.equal(await plannedButton.getAttribute('aria-expanded'), 'true');
  assert.equal((await shown()).length, 8, 'po rozbalení všechny režimy');
  assert.equal(await page.locator('#title-modes [data-mode="real-life"]').getAttribute('aria-current'), 'true');
  ok('nabídka vykreslí 8 karet z registru včetně 4 zašedlých');

  for (const mode of ['multiplayer', 'mmo', 'simulation', 'tour']) {
    await page.locator(`[data-mode="${mode}"]`).click({ force: true });
    assert.equal(await page.evaluate(() => !!window.game.started), false, `${mode}: hra nezačne`);
    const status = page.locator('#title-modes [role=status]');
    assert.ok(await status.isVisible(), `${mode}: vysvětlení je vidět`);
    assert.ok((await status.innerText()).trim().length > 0, `${mode}: vysvětlení není prázdné`);
  }
  await page.locator('[data-mode="hero"]').click({ force: true });
  await page.locator('#hero-briefing[open]').waitFor({ timeout: 5000 });
  assert.equal(await page.evaluate(() => !!window.game.started), false, 'Pérák: hra nezačne');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#hero-briefing')?.hasAttribute('open'));
  ok('zašedlé položky nic nespustí a ukážou vysvětlení; Pérák jen představení');

  // --- klávesnice: šipky v mřížce, Enter, Esc, viditelný fokus ---
  await page.locator('#title-modes [data-mode="real-life"]').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal((await active())?.mode, 'god');
  await assertFocus('karta god');
  await page.keyboard.press('End');
  assert.equal((await active())?.mode, 'sports');
  await page.keyboard.press('Tab');
  assert.equal((await active())?.id, 'title-planned-button');
  await assertFocus('tlačítko Připravované režimy');
  await page.keyboard.press('Tab');
  assert.equal((await active())?.mode, 'multiplayer');
  await assertFocus('karta multiplayer');
  await page.keyboard.press('ArrowRight');
  assert.equal((await active())?.mode, 'mmo');
  await assertFocus('karta mmo');
  await page.keyboard.press('ArrowDown');
  assert.equal((await active())?.mode, 'hero');
  await page.keyboard.press('End');
  assert.equal((await active())?.mode, 'tour');
  await page.keyboard.press('Home');
  assert.equal((await active())?.mode, 'multiplayer');
  await page.locator('#title-modes [data-mode="god"]').focus();
  await page.keyboard.press('Home');
  assert.equal((await active())?.mode, 'real-life');
  await assertFocus('karta real-life');
  ok('šipky, Home a End procházejí mřížku karet s viditelným fokusem');

  await page.locator('#title-modes [data-mode="multiplayer"]').focus();
  await page.keyboard.press('Enter');
  assert.match(await page.locator('#title-modes [role=status]').innerText(), /přáteli/);
  assert.equal(await page.evaluate(() => !!window.game.started), false);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#title-modes').isVisible(), false, 'Esc zavře seznam');
  assert.equal((await active())?.id, 'title-modes-button');
  await assertFocus('tlačítko Režimy po Esc');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#title-modes').isVisible(), true, 'Enter na Režimech otevře seznam');
  assert.equal((await active())?.mode, 'real-life', 'po otevření je fokus na první kartě');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#title-modes').isVisible(), false, 'Enter na aktuální kartě zavře seznam');
  assert.equal((await active())?.id, 'start-btn');
  await assertFocus('tlačítko start po Enter');
  ok('Enter na kartě i tlačítku funguje, Esc vrací fokus na Režimy');

  // Seznam znovu otevřít pro jazyk, odkazy a rozvržení.
  await page.locator('#title-modes-button').click({ force: true });
  await page.waitForFunction(() => document.querySelector('#title-modes')?.checkVisibility());

  // --- přepnutí jazyka za běhu ---
  await page.locator('[data-mode="multiplayer"]').focus();
  await page.keyboard.press('Enter');
  assert.match(await page.locator('#title-modes [role=status]').innerText(), /přáteli/);
  await page.locator('#lang-switch [data-lang="en"]').click({ force: true });
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.equal(await page.locator('#title-modes [data-mode="real-life"] .title-card-detail').innerText(), 'Live in Prague with real time and weather.');
  assert.match(await page.locator('#title-modes [role=status]').innerText(), /friends/);
  assert.equal(await page.locator('#title-modes-button').innerText(), 'Modes');
  assert.equal(await page.locator('#settings-btn').innerText(), 'Settings');
  assert.equal(await page.locator('#look-btn').innerText(), 'Character');
  assert.equal(await page.locator('#start-btn').innerText(), 'New start');
  assert.match(await page.locator('footer a').first().innerText(), /Source code/);
  assert.equal(await page.locator('footer a').first().locator('svg.title-repo-icon path').count(), 1, 'ikona GitHubu v en');
  assert.equal(await page.locator('footer a.title-site-link').innerText(), 'Official website');
  await page.locator('#lang-switch [data-lang="cs"]').click({ force: true });
  await page.waitForFunction(() => document.documentElement.lang === 'cs');
  assert.match(await page.locator('#title-modes [role=status]').innerText(), /přáteli/);
  assert.equal(await page.locator('#title-modes-button').innerText(), 'Režimy');
  assert.equal(await page.locator('#settings-btn').innerText(), 'Nastavení');
  assert.equal(await page.locator('#look-btn').innerText(), 'Vzhled postavy');
  assert.equal(await page.locator('#start-btn').innerText(), 'Nový začátek');
  assert.match(await page.locator('footer a').first().innerText(), /Zdrojový kód/);
  assert.equal(await page.locator('footer a').first().locator('svg.title-repo-icon path').count(), 1, 'ikona GitHubu v cs');
  ok('přepnutí jazyka cs/en přepíše karty, vysvětlení, tlačítka i odkazy a ikona zůstane');

  // --- odkazy v rozích (viditelné adresy) ---
  const links = await page.evaluate(() => [...document.querySelectorAll('.title-ready footer a')].map(a => ({
    href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'),
    text: a.textContent?.trim(), cls: a.className, icon: a.querySelectorAll('svg.title-repo-icon path').length,
  })));
  assert.equal(links.length, 2, 'dva odkazy v patičce');
  assert.deepEqual(links[0], { href: REPO, target: '_blank', rel: 'noopener', text: 'Zdrojový kód', cls: '', icon: 1 });
  assert.deepEqual(links[1], {
    href: SITE, target: '_blank', rel: 'noopener', text: 'Oficiální stránky', cls: 'title-site-link', icon: 0,
  });
  const footerText = await page.locator('.title-ready footer').innerText();
  assert.match(footerText, /^v\d+\.\d+\.\d+/);
  ok('odkazy v rozích mají adresu, novou záložku, noopener a ikonu');

  // --- rozvržení na čtyřech obrazovkách ---
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const layout = await page.evaluate(() => {
      const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      const panel = document.querySelector('#loading .loading-inner');
      const list = document.querySelector('#title-modes');
      const footer = document.querySelector('.title-ready footer');
      const site = document.querySelector('.title-ready footer a.title-site-link');
      const controls = [...document.querySelectorAll('.title-ready #start-btn, .title-ready #new-btn, .title-ready .title-controls button, .title-ready #lang-switch button')];
      return {
        vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth,
        panel: rect(panel), panelScrollW: panel.scrollWidth, panelClientW: panel.clientWidth,
        list: rect(list), columns: getComputedStyle(list).gridTemplateColumns.split(' ').filter(Boolean).length,
        cards: [...document.querySelectorAll('#title-modes .title-card')].map(rect),
        controls: controls.map(rect), footer: rect(footer), site: rect(site), sitePos: getComputedStyle(site).position,
        footerVis: getComputedStyle(footer).position,
      };
    });
    assert.ok(layout.scrollW <= width, `${width}×${height}: bez vodorovného přetečení (${layout.scrollW})`);
    assert.ok(layout.panel.left >= -0.5 && layout.panel.right <= width + 0.5, `${width}×${height}: panel se vejde do šířky`);
    assert.ok(layout.panel.height <= height - 16 + 0.5, `${width}×${height}: panel se vejde do výšky (${layout.panel.height})`);
    assert.ok(layout.panel.top >= -0.5, `${width}×${height}: panel nezačíná nad okrajem`);
    assert.ok(layout.panelScrollW <= layout.panelClientW + 1, `${width}×${height}: panel bez vodorovného posuvu`);
    assert.equal(layout.columns, width <= 600 ? 1 : 3, `${width}×${height}: počet sloupců karet`);
    assert.equal(layout.cards.length, 8);
    assert.ok(layout.cards.every(c => c.width > 0 && c.height > 0 && c.left >= layout.panel.left - 1 && c.right <= layout.panel.right + 1),
      `${width}×${height}: všechny karty jsou viditelné v panelu`);
    assert.ok(layout.controls.every(c => c.width > 0 && c.height > 0 && c.left >= -0.5 && c.right <= width + 0.5),
      `${width}×${height}: ovládací prvky jsou viditelné v obrazovce`);
    assert.ok(layout.footer.left >= -0.5 && layout.footer.right <= width + 0.5, `${width}×${height}: patička se vejde do šířky`);
    if (width >= 701 && height >= 521) {
      assert.equal(layout.sitePos, 'fixed', `${width}×${height}: odkaz webu je vpravo dole`);
      assert.ok(Math.abs(width - layout.site.right - 12) <= 1.5, `${width}×${height}: pravý okraj 12 px (${width - layout.site.right})`);
      assert.ok(Math.abs(height - layout.site.bottom - 5) <= 1.5, `${width}×${height}: spodní okraj 5 px (${height - layout.site.bottom})`);
      assert.ok(layout.footer.right < layout.site.left, `${width}×${height}: patička se nepřekrývá s odkazem webu`);
    } else {
      assert.equal(layout.sitePos, 'static', `${width}×${height}: odkaz webu v toku patičky`);
      assert.ok(layout.site.left >= -0.5 && layout.site.right <= width + 0.5, `${width}×${height}: odkaz webu se vejde`);
      assert.ok(layout.footer.bottom <= height + 200, `${width}×${height}: patička je dostupná v posuvu`);
    }
    ok(`rozvržení ${width}×${height}: bez přetečení, ${layout.columns} sloupec/sloupců, ovládání i odkazy v obraze`);
  }
  // Na telefonu má jednosloupcová mřížka posouvat ArrowDown na další kartu.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#title-modes [data-mode="real-life"]').focus();
  await page.keyboard.press('ArrowDown');
  assert.equal((await active())?.mode, 'god', 'na telefonu šipka dolů na další kartu');
  await page.setViewportSize({ width: 1280, height: 720 });
  ok('klávesnice v jednosloupcovém rozvržení telefonu');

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
  assert.equal(await hidden.locator('.title-ready footer a').count(), 0, 'bez adresy se patička s odkazy nezobrazí');
  assert.match(await hidden.locator('.title-ready footer').innerText(), /^v\d+\.\d+\.\d+/);
  assert.ok(await hidden.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await hidden.locator('#title-modes .title-card').count(), 8);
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
  const tap = async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0, 'dotykový prvek nemá obdélník');
    await touch.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  await tap(touch.locator('#title-planned-button'));
  await touch.waitForFunction(() => !document.querySelector('#title-planned').hidden);
  await tap(touch.locator('#title-modes [data-mode="multiplayer"]'));
  await touch.waitForFunction(() => document.querySelector('#title-modes [role=status]')?.textContent?.includes('přáteli'));
  assert.equal(await touch.evaluate(() => !!window.game.started), false, 'dotyk: oznámený režim hru nespustí');
  await tap(touch.locator('#title-modes-button'));
  await touch.waitForFunction(() => document.querySelector('#title-modes').hidden);
  assert.equal(await touch.locator('#title-modes-button').getAttribute('aria-expanded'), 'false', 'dotyk: tlačítko Režimy zavře seznam');
  await tap(touch.locator('#title-modes-button'));
  await touch.waitForFunction(() => !document.querySelector('#title-modes').hidden);
  assert.equal(await touch.evaluate(() => document.activeElement?.dataset?.mode), 'real-life', 'dotyk: po otevření je fokus na první kartě');
  await tap(touch.locator('#title-modes [data-mode="hero"]'));
  await touch.waitForSelector('#hero-briefing[open]');
  await tap(touch.locator('#hero-briefing [data-act="close"]'));
  await touch.waitForFunction(() => !document.querySelector('#hero-briefing')?.open);
  await tap(touch.locator('#title-modes [data-mode="real-life"]'));
  await touch.waitForFunction(() => document.querySelector('#title-modes').hidden && document.activeElement?.id === 'start-btn');
  await startGame(touch, { input: 'touch' });
  assert.equal(await touch.evaluate(() => window.game.started), true, 'dotyk: start hry klepnutím projde');
  await touchContext.close();
  ok('dotyk: karty, přepínač režimů, briefing i start reagují na klepnutí');

  // --- snímky dne/noci/deště, kontrast proti skutečnému pozadí a rozpočet na střední kvalitě ---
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
  await visual.waitForFunction(async () => {
    const g = window.game;
    const graph = await g.roads.ready;
    if (!graph) throw new Error('Silniční graf se nenačetl');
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
  // Regrese: pravý odkaz je fixovaný mimo patičku, takže bez vlastního podkladu nesmí převzít podklad patičky.
  await visual.evaluate(() => {
    const style = document.createElement('style');
    style.id = 'menu-transparent-site';
    style.textContent = '.title-ready footer a.title-site-link { background: transparent !important; backdrop-filter: none !important; }';
    document.head.append(style);
  });
  const transparentLinks = await collectMenuContrast(visual);
  await visual.evaluate(() => document.getElementById('menu-transparent-site')?.remove());
  const transparentSite = transparentLinks.find(item => item.group === 'odkaz' && item.text.includes('Oficiální stránky'));
  assert.ok(transparentSite, 'regrese průhledného pravého odkazu: chybí text odkazu');
  assert.ok(transparentSite.ratio < 4.5,
    `průhledný pravý odkaz musí mít nízký kontrast přes pozadí scény (${transparentSite.ratio.toFixed(2)} : 1)`);
  const transparentLeft = transparentLinks.find(item => item.group === 'odkaz' && item.text.includes('Zdrojový kód'));
  assert.ok(transparentLeft && transparentLeft.ratio >= 4.5,
    `levý odkaz v patičce má mít dál kontrast ≥ 4,5 : 1 (${transparentLeft?.ratio.toFixed(2)} : 1)`);
  console.log(`regrese průhledného odkazu: ${transparentSite.text} ${transparentSite.ratio.toFixed(2)} : 1, levý ${transparentLeft.ratio.toFixed(2)} : 1`);
  const visualStates = [
    { label: 'poledne', name: 'day', year: 2026, month: 6, day: 15, hour: 12, weather: 'clear', shot: 'menu-day.jpg' },
    { label: 'noc', name: 'night', year: 2026, month: 6, day: 15, hour: 22, weather: 'clear', shot: 'menu-night.jpg' },
    { label: 'déšť', name: 'rain', year: 2026, month: 6, day: 15, hour: 12, weather: 'rain', shot: 'menu-rain.jpg' },
    { label: 'sníh', name: 'snow', year: 2026, month: 12, day: 15, hour: 12, weather: 'snow' },
  ];
  let maxCalls = 0, maxTriangles = 0;
  const contrastMin = [];
  for (const state of visualStates) {
    await setMenuScene(visual, state);
    if (state.shot) {
      await stablePng(visual, `snímek ${state.shot}`);
      await captureScreenshot(visual, { path: resolve(out, state.shot), type: 'jpeg', quality: 90 });
      console.log(`snímek ${state.shot}`);
    }
    if (state.name !== 'rain') contrastMin.push((await auditMenuContrast(visual, state.label)).minimum);
    const budget = await measureMenuBudget(visual);
    maxCalls = Math.max(maxCalls, budget.calls);
    maxTriangles = Math.max(maxTriangles, budget.triangles);
    console.log(`rozpočet ${state.label}: ${budget.calls} draw callů, ${budget.triangles} trojúhelníků`);
    assert.ok(budget.calls > 0 && budget.calls <= 150 && budget.triangles > 0 && budget.triangles <= 400_000,
      `${state.label}: rozpočet nabídky ${budget.calls} draw callů / ${budget.triangles} trojúhelníků (limit 150 / 400 000)`);
  }
  await visualContext.close();
  ok(`kontrast textu nabídky ≥ 4,5 : 1 v poledne, noci a ve sněhu (min ${Math.min(...contrastMin).toFixed(2)}:1)`);
  ok(`snímky menu-day.jpg, menu-night.jpg a menu-rain.jpg; rozpočet nabídky ≤ 150 draw callů / 400 000 trojúhelníků (max ${maxCalls} / ${maxTriangles})`);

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
