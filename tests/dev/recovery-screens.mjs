// GAME_URL=http://127.0.0.1:5173/ node tests/dev/recovery-screens.mjs [výstup] [--strict]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/recovery-screens';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const results = [];
const strict = process.argv.includes('--strict');
const portrait = [320, 640], landscape = [640, 320];
const crashPanel = '#crash > .menu-panel';
const pause = action => `#pause [data-act="${action}"]`;
const setting = action => `#settings [data-act="${action}"]`;
const touch = action => `#touch [data-touch="${action}"]`;
const confirm = '#phone .phone-confirm';

async function measure(page, selector, action = false) {
  const element = page.locator(selector).first();
  await element.waitFor({ state: 'visible', timeout: 5000 });
  await element.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  return element.evaluate((el, action) => {
    const rect = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const lineRects = [...range.getClientRects()].filter(r => r.width && r.height);
    const issues = [];
    if (action) {
      if (rect.height < 43.9 || rect.width < 43.9) issues.push('cíl pod 44 px');
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (!el.contains(hit)) issues.push('střed cíle překrytý');
    }
    if (el.matches('button, #crash-title')) {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const word = document.createRange();
      for (let node = text.nextNode(); node; node = text.nextNode()) {
        for (const match of node.textContent.matchAll(/\p{L}{2,}/gu)) {
          word.setStart(node, match.index);
          word.setEnd(node, match.index + match[0].length);
          const lines = [...word.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top));
          if (new Set(lines).size > 1) issues.push(`rozlomené slovo: ${match[0]}`);
        }
      }
    }
    const borders = boundary => boundary.left >= -1 && boundary.right <= innerWidth + 1
      && boundary.top >= -1 && boundary.bottom <= innerHeight + 1;
    if (action && !borders(rect)) issues.push('část cíle mimo displej');
    if (el.scrollWidth > el.clientWidth + 1) issues.push('obsah přetéká na šířku');
    if (lineRects.some(r => r.left < -2 || r.right > innerWidth + 2)) issues.push('text mimo displej na šířku');
    for (let box = el; box; box = box.parentElement) {
      const css = getComputedStyle(box), bounds = box.getBoundingClientRect();
      // Posuvný nadřazený panel dovoluje dočíst text, i když se nevejde naráz.
      if (css.overflowY === 'hidden' && lineRects.some(r => r.top < bounds.top - 2 || r.bottom > bounds.bottom + 2)) {
        issues.push('text svisle oříznutý'); break;
      }
      if (css.overflowY === 'auto' && box.scrollHeight > box.clientHeight) break;
    }
    return { selector: el.id || el.getAttribute('data-act') || el.getAttribute('data-a') || el.tagName,
      box: [rect.width, rect.height], font: parseFloat(getComputedStyle(el).fontSize),
      text: el.textContent.trim(), issues };
  }, action);
}

async function audit(lang) {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: lang === 'cs' ? 'cs-CZ' : 'en-GB',
    hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const boot = await context.newPage();
  const address = gameUrl();
  address.searchParams.set('lang', lang);
  address.searchParams.set('touch', '1');
  address.searchParams.set('quality', 'low');
  let failedRequests = 0;
  await boot.route('**/world/index.json*', route => {
    failedRequests++;
    return route.fulfill({ status: 503, body: 'Test' });
  });
  const wait = (selector, p = page) => p.locator(selector).waitFor({ state: 'visible', timeout: 6000 });
  try {
    await fixClock(page, [2026, 6, 15, 13]);
    await page.goto(address.href, { waitUntil: 'domcontentloaded' });
    await startGame(page, { input: 'touch', buttonTimeout: 150000, ready: false });
    await page.waitForFunction(() => window.game?.simTime > .1, null, { timeout: 150000 });
    await boot.goto(address.href, { waitUntil: 'domcontentloaded' });
    await boot.locator('#retry-btn:not(.hidden)').waitFor({ timeout: 90000 });
    await page.bringToFront();
    await page.evaluate(async () => {
      const [{ showCrash }, { VersionNotice }] = await Promise.all([
        import('/src/ui/CrashScreen.ts'), import('/src/ui/VersionNotice.ts'),
      ]);
      const game = window.game;
      window.audit = { reloads: 0, reports: 0, links: 0, resets: 0, save: game.save.bind(game), version: undefined };
      game.phone.actions.reset = () => { window.audit.resets++; };
      window.simulationReload = async () => { window.audit.reloads++; return true; };
      window.audit.crash = kind => {
        const github = { url: '/audit-report', filled: true };
        const report = { text: 'Kontrolní hlášení', release: 'alfa-141 kontrola', github };
        showCrash(kind, false, () => {
          window.audit.reports++;
          game.crashed = true;
          try { game.openReport(report); }
          finally { game.crashed = false; }
        }, report, kind === 'gpu' ? 'high' : null);
        document.querySelector('#crash-github').addEventListener('click', event => {
          event.preventDefault();
          window.audit.links++;
        });
      };
      window.audit.notice = () => {
        const notice = window.audit.version ??= new VersionNotice({
          clientCommit: '1111111111111111111111111111111111111111',
          placement: () => ({ parent: document.querySelector('#pause .pause-panel'), pause: true, canSave: true }),
          save: () => false,
        });
        notice.available = '2222222222222222222222222222222222222222';
        notice.dismissed = null;
        notice.failure = null;
        notice.refresh();
      };
      window.audit.hideNotice = () => {
        window.audit.version.available = null;
        window.audit.version.refresh();
      };
    });
    for (const [width, height] of [portrait, landscape]) for (const zoom of [100, 200]) {
      const layout = `${lang}-${width}x${height}-${zoom}`;
      const rows = [];
      const record = (stage, item) => { rows.push({ stage, ...item }); };
      const box = async (stage, selector, action = false, p = page) => {
        const item = await measure(p, selector, action);
        record(stage, item);
        return item;
      };
      const tap = async (selector, p = page) => {
        const el = p.locator(selector).first();
        try { await el.tap({ timeout: 5000 }); }
        catch (error) {
          record('dotyk', { selector, issues: [error.message.split('\n')[0]] });
          await el.evaluate(el => el.click());
        }
      };
      const shot = (name, p = page) => p.screenshot({ path: `${out}/${layout}-${name}.png`, timeout: 20000 });
      const resize = async p => {
        await p.setViewportSize({ width, height });
        await p.evaluate(zoom => { document.documentElement.style.fontSize = zoom + '%'; }, zoom);
        assert.equal(await p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)), zoom * .16);
      };

      await boot.bringToFront();
      await resize(boot);
      await box('chyba startu', '#loading-text', false, boot);
      if (await boot.locator('#browser-support').isVisible()) {
        await box('chyba startu', '#browser-support h2', false, boot);
        await box('chyba startu', '#browser-support p', false, boot);
      }
      await box('chyba startu', '#retry-btn', true, boot);
      await shot('start', boot);
      const requests = failedRequests;
      await tap('#retry-btn', boot);
      await boot.waitForFunction(() => !document.querySelector('#retry-btn').classList.contains('hidden'));
      assert.ok(failedRequests > requests);

      await page.bringToFront();
      await resize(page);
      for (const kind of ['error', 'gpu']) {
        const counts = await page.evaluate(kind => {
          window.audit.crash(kind);
          return [window.audit.reloads, window.audit.reports, window.audit.links];
        }, kind);
        for (const selector of [`${crashPanel} h2`, `${crashPanel} > p:first-of-type`, `${crashPanel} > p:nth-of-type(2)`,
          `${crashPanel} [role=status]`]) await box(kind, selector);
        for (const selector of ['#crash-reload', '#crash-report', '#crash-github']) await box(kind, selector, true);
        await shot(kind);
        await tap('#crash-github');
        await tap('#crash-report');
        await box(kind, '#report [data-act="close"]', true);
        await tap('#report [data-act="close"]');
        await tap('#crash-reload');
        const after = await page.evaluate(() => [window.audit.reloads, window.audit.reports, window.audit.links]);
        assert.deepEqual(after, counts.map(n => n + 1));
        await page.locator('#crash').evaluate(el => el.classList.add('hidden'));
      }

      await page.evaluate(() => {
        window.game.setPaused(true);
        window.audit.notice();
      });
      const version = '#pause #version-update';
      await box('nová verze', `${version} .version-notice-description`);
      await box('nová verze', `${version} [data-version-action=reload]`, true);
      await box('nová verze', `${version} [data-version-action=later]`, true);
      await tap(`${version} [data-version-action=reload]`);
      await page.waitForFunction(() => !!document.querySelector('#version-update [role=status]')?.textContent);
      await box('neúspěšná aktualizace', `${version} [role=status]`);
      await shot('verze');
      await tap(`${version} [data-version-action=later]`);
      await page.locator(`${version} [data-version-action=later]`).waitFor({ state: 'hidden' });
      await page.evaluate(() => { window.audit.hideNotice(); window.game.save = () => false; });

      const pauseButtons = page.locator('#pause .pause-panel button:enabled:visible');
      for (let i = 0; i < await pauseButtons.count(); i++) {
        await box('tlačítka pauzy', `#pause .pause-panel button:enabled:visible >> nth=${i}`, true);
      }
      await tap(pause('save'));
      await page.waitForFunction(() => !!document.querySelector('.pause-save-status')?.textContent);
      const failure = await box('selhání v pauze', '.pause-save-status');
      assert.match(failure.text, lang === 'cs' ? /neuložil/ : /wasn’t saved/);
      if (width > height && zoom === 200 && failure.box[1] > height / 2) {
        record('selhání v pauze', { issues: ['hláška se nevejde do poloviny displeje'] });
      }
      await shot('pauza');
      await tap(pause('settings'));
      await wait('#settings:not(.hidden)');
      const more = await box('lišta nastavení', setting('more'), true);
      const close = await box('lišta nastavení', setting('close'), true);
      if (width > height && zoom === 200 && Math.max(more.box[1], close.box[1]) > 65) {
        record('lišta nastavení', { issues: ['lišta zabírá přes 65 px výšky'] });
      }
      await shot('nastaveni');
      await tap(setting('close'));
      await tap(pause('resume'));

      await tap(touch('phone'));
      await tap('#phone [data-a=save]');
      await page.locator('#phone .phone-latest > span').filter({ hasText: failure.text }).waitFor();
      const phoneFailure = await box('selhání v telefonu', '#phone .phone-latest > span');
      assert.match(phoneFailure.text, lang === 'cs' ? /neuložil/ : /wasn’t saved/);
      await shot('telefon');
      const notice = page.locator('#phone .phone-latest');
      const scroll = await notice.evaluate(el => {
        if (el.scrollHeight <= el.clientHeight || el.scrollHeight - el.clientHeight < 2) return null;
        const range = document.createRange();
        range.selectNodeContents(el.firstElementChild);
        el.scrollTop = el.scrollHeight;
        const last = [...range.getClientRects()].filter(r => r.width > 0).at(-1);
        const bounds = el.getBoundingClientRect();
        return { at: el.scrollTop, end: last.bottom <= bounds.bottom + 1 && last.top >= bounds.top - 1 };
      });
      if (scroll) {
        record('dočtení chyby uložení', { issues: scroll.at > 0 && scroll.end ? [] : ['konec zprávy nelze dočíst'] });
        await shot('telefon-konec');
      }
      await page.evaluate(() => window.game.phone.act('reset'));
      await box('smazání uložení', '#phone .phone-body > p');
      await box('smazání uložení', `${confirm} [data-a=credits]`, true);
      await box('smazání uložení', `${confirm} [data-a=resetYes]`, true);
      await box('smazání uložení', touch('close'), true);
      await shot('smazani');
      const resets = await page.evaluate(() => window.audit.resets);
      await tap(`${confirm} [data-a=credits]`);
      await page.locator(confirm).waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.audit.resets), resets);
      await page.evaluate(() => window.game.phone.act('reset'));
      await tap(`${confirm} [data-a=resetYes]`);
      await page.locator(confirm).waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.audit.resets), resets + 1);
      await page.evaluate(() => {
        const game = window.game;
        if (!game.economy.hasValidTicket()) game.economy.buyTicket('24h');
        game.phone.act('tickets');
      });
      await tap('#phone [data-v="24h"]');
      const ticketFailure = await box('odmítnutá koupě', '#phone .phone-latest[data-ticket-failed] > span');
      assert.match(ticketFailure.text, lang === 'cs' ? /platí ještě/ : /still valid/);
      const returnToTrip = '#phone [data-a=trip]';
      const tripButton = await box('zpět na Výlet', returnToTrip, true);
      if (Math.abs(tripButton.font - .9375 * zoom * .16) > .1) {
        record('zpět na Výlet', { issues: ['písmo tlačítka se neřídí zvětšením'] });
      }
      await shot('vylet');
      await tap(returnToTrip);
      await page.locator(returnToTrip).waitFor({ state: 'detached' });
      await tap(touch('close'));
      await page.locator('#phone.hidden').waitFor({ state: 'attached' });
      await page.evaluate(() => { window.game.save = window.audit.save; });
      results.push({ layout, rows });
      console.log(layout, JSON.stringify(rows.filter(row => row.issues.length)));
    }
  } catch (error) {
    results.push({ layout: lang, error: error.message });
    console.error(lang, error);
    await page.screenshot({ path: `${out}/${lang}-chyba.png`, timeout: 10000 }).catch(() => {});
  } finally { await context.close(); }
}

try {
  for (const lang of ['cs', 'en']) await audit(lang);
} finally {
  await browser.close();
  writeFileSync(`${out}/vysledky.json`, JSON.stringify(results, null, 2) + '\n');
}
assert.equal(results.filter(result => result.rows).length, 8, 'matice musí doběhnout');
if (strict) {
  assert.deepEqual(results.flatMap(({ layout, rows }) => rows.filter(row => row.issues.length).map(row => ({ layout, ...row }))), []);
}
