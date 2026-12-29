// Editor postavy a šatník na telefonu: rozměry na výšku, na šířku a 320 px, písmo 200 %, překryvy, dosažitelnost
// všech tlačítek, uložené sady po obnovení stránky a ztráta grafiky (náhledu i města).
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/look-phone.mjs [výstup]
import { mkdirSync, writeFileSync } from 'node:fs';
import { gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/look-phone';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true, allowContextLoss: true });
const report = [];
const note = (text) => { console.log(text); report.push(text); };
const SIZES = [['vyska', 390, 844], ['sirka', 844, 390], ['uzky', 320, 568], ['uzky-sirka', 568, 320], ['velky', 430, 932], ['velky-sirka', 932, 430]];
const url = gameUrl();
url.searchParams.set('quality', 'low');
url.searchParams.set('weather', 'climate');

const ready = (page) => page.waitForFunction(() => { const p = window.game.lookMenu.preview; return p?.shown && p.shown === p.avatar && p.renderer.info.render.frame > 3; }, null, { timeout: 120_000 * T });
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** každé viditelné tlačítko a posuvník: po odrolování musí být pod středem ono samo */
const audit = (page) => page.evaluate(() => {
  const bad = [];
  const boxes = document.querySelector('.look-controls').getBoundingClientRect();
  const preview = document.querySelector('.look-preview').getBoundingClientRect();
  if (boxes.height < 100) bad.push(`volby vysoké ${Math.round(boxes.height)} px`);
  if (preview.height < 90 || preview.width < 90) bad.push(`náhled ${Math.round(preview.width)}×${Math.round(preview.height)}`);
  const canvas = document.querySelector('.look-canvas')?.getBoundingClientRect();
  if (canvas && canvas.width > 40 && canvas.height > 40) {
    const mid = document.elementFromPoint(canvas.left + canvas.width / 2, canvas.top + canvas.height / 2);
    if (mid?.closest('.look-view')) bad.push('tlačítka náhledu zakrývají střed postavy');
  }
  const tab = document.querySelector('.look-tabs [aria-selected=true]');
  if (tab) {
    const s = getComputedStyle(tab);
    if (tab.scrollHeight > tab.clientHeight + 1) bad.push('text záložky se nevejde nad podtržení');
    if (Math.min(tab.offsetWidth, tab.offsetHeight) < 44) bad.push(`záložka ${tab.offsetWidth}×${tab.offsetHeight}`);
    const tabs = document.querySelector('.look-tabs').getBoundingClientRect();
    const first = document.querySelector('.look-controls p, .look-controls span, .look-controls button');
    if (first && first.getBoundingClientRect().top - tabs.bottom > 12) bad.push(`mezera pod záložkami ${Math.round(first.getBoundingClientRect().top - tabs.bottom)} px`);
    const muz = [...document.querySelectorAll('.look-controls button')].find((b) => b.textContent.trim() === 'Muž' || b.textContent.trim() === 'Man');
    if (muz && innerWidth <= 390 && innerHeight >= 560) {
      const r = muz.getBoundingClientRect();
      if (r.bottom > innerHeight - 1 || r.top < 0) bad.push('volba Muž není vidět bez rolování');
    }
  }
  for (const el of document.querySelectorAll('#look-menu button, #look-menu input')) {
    if (!el.getClientRects().length || el.disabled) continue;
    // prstem se roluje jen v prvku s overflow auto/scroll; scrollIntoView by posunul i oříznutý
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p), a = el.getBoundingClientRect(), b = p.getBoundingClientRect();
      if ((s.overflowY === 'hidden' && (a.bottom > b.bottom + 1 || a.top < b.top - 1)) || (s.overflowX === 'hidden' && (a.right > b.right + 1 || a.left < b.left - 1)))
        bad.push(`oříznuté v ${p.className || p.tagName}: ${el.dataset.act ?? el.dataset.k ?? el.dataset.tab}`);
      // co je nad rolovacím prvkem, už ořez dotekem nepoznamená
      if (/auto|scroll/.test(s.overflowY + s.overflowX)) break;
    }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    const name = el.dataset.act ?? el.dataset.tab ?? `${el.dataset.k ?? el.dataset.outfit ?? el.dataset.store ?? ''}=${el.dataset.v ?? ''}`;
    if (!hit || (hit !== el && !el.contains(hit) && !hit.closest('label')?.contains(el))) bad.push(`nedostupné ${name} (${Math.round(x)},${Math.round(y)}: ${hit?.className || hit?.tagName})`);
    if (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1) bad.push(`mimo obrazovku ${name}`);
    else if (el.tagName === 'BUTTON' && Math.min(el.offsetWidth, el.offsetHeight) < 44) bad.push(`malé ${name} ${el.offsetWidth}×${el.offsetHeight}`);
    else if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1) bad.push(`text se nevejde ${name}: ${el.textContent.trim().slice(0, 30)}`);
  }
  for (const p of document.querySelectorAll('.look-panel .menu-hint, .look-stored, .look-busy')) {
    if (p.getClientRects().length && p.scrollWidth > p.clientWidth + 1) bad.push(`přetéká ${p.className || p.tagName}`);
  }
  return [...new Set(bad)];
});

async function open(width, height, font, lang = 'cs') {
  const context = await browser.newContext({ locale: lang === 'en' ? 'en-GB' : 'cs-CZ', viewport: { width, height }, hasTouch: true, isMobile: true });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/context/i.test(m.text())) errors.push(m.text().slice(0, 300)); });
  const at = new URL(url); at.searchParams.set('lang', lang);
  await page.goto(at.href);
  await page.waitForSelector('#look-btn', { state: 'visible', timeout: 240_000 * T });
  if (font) await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.tap('#look-btn');
  await ready(page);
  return { context, page, errors };
}

try {
  for (const [size, width, height] of SIZES.filter(([n]) => !process.env.ONLY || process.env.ONLY.split(',').includes(n))) for (const [font, lang] of [[false, 'cs'], [true, 'cs'], [true, 'en']]) {
    const name = `${size}${font ? '-200' : ''}-${lang}`;
    const { context, page, errors } = await open(width, height, font, lang);
    for (const tab of ['body', 'face', 'hair', 'clothes', 'extras']) {
      // nejde-li ťuknout prstem, je to nález; pokračuje se kliknutím ze skriptu
      await page.tap(`[data-tab="${tab}"]`, { timeout: 5000 * T }).catch(async () => { note(`${name}: na záložku ${tab} nejde ťuknout`); await page.evaluate((t) => document.querySelector(`[data-tab="${t}"]`).click(), tab); });
      await frames(page);
      await page.screenshot({ path: `${out}/${name}-${tab}.png` });
      const bad = await audit(page);
      if (bad.length) note(`${name} ${tab}: ${bad.slice(0, 8).join('; ')}${bad.length > 8 ? ` … (+${bad.length - 8})` : ''}`);
      if (tab === 'clothes') {
        await page.evaluate(() => document.querySelector('.look-sets').scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: `${out}/${name}-sady.png` });
      }
    }
    if (errors.length) note(`${name} chyby: ${errors.join(' | ')}`);
    await context.close();
  }

  if (process.env.ONLY) throw new Error('jen vybrané rozměry, zbytek přeskočen');
  // sady oblečení a volby po obnovení stránky, pak ztráta grafiky náhledu a města
  const { context, page, errors } = await open(390, 844, false);
  await page.tap('[data-tab="clothes"]');
  await page.tap('[data-store="work"]');
  await page.tap('[data-outfit="winter"]');
  await page.tap('[data-tab="hair"]');
  await page.tap('[data-k="hair"][data-v="bob"]');
  // posuvník prstem: ťuknutí ke konci dráhy změní rys a ten se uloží
  await page.tap('[data-tab="face"]');
  const slider = page.locator('.look-slide input').first();
  await slider.scrollIntoViewIfNeeded();
  const track = await slider.boundingBox(), was = await page.evaluate(() => window.game.player.look.traits);
  await page.touchscreen.tap(track.x + track.width * 0.9, track.y + track.height / 2);
  await page.waitForTimeout(500);
  note(`posuvník ${Math.round(track.width)}×${Math.round(track.height)} px: rys ${was} → ${await page.evaluate(() => window.game.player.look.traits)}`);
  // jazyk přepnutý mezi zavřením a otevřením: editor musí mít nové popisky
  await page.tap('#look-menu [data-act="close"]');
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLanguage('en'));
  await page.tap('#look-btn');
  await ready(page);
  note(`po přepnutí jazyka: ${await page.evaluate(() => document.querySelector('.look-panel h2').textContent + ' / ' + document.querySelector('[data-tab="clothes"]').textContent)}`);
  await page.tap('[data-tab="hair"]');
  const before = await page.evaluate(() => ({ look: window.game.player.look, outfits: window.game.settings.outfits }));
  // jako u skutečné ztráty: prohlížeč kontext po chvíli sám vrátí
  await page.evaluate(() => { const c = document.querySelector('.look-canvas'), ext = c.getContext('webgl2').getExtension('WEBGL_lose_context'); ext.loseContext(); setTimeout(() => ext.restoreContext(), 500); });
  await page.waitForTimeout(3000);
  const lost = await page.evaluate(() => { const p = window.game.lookMenu.preview; return { lost: p.lost, context: p.renderer.getContext().isContextLost(), raf: !!p.raf }; });
  note(`po ztrátě náhledu: ${JSON.stringify(lost)}`);
  await page.screenshot({ path: `${out}/ztrata-nahledu.png` });
  await page.tap('[data-k="hair"][data-v="ponytail"]');
  await page.tap('#look-menu [data-act="close"]');
  await page.tap('#look-btn');
  await ready(page).then(() => note('po zavření a otevření náhled kreslí'), () => note('NÁHLED PO OTEVŘENÍ NEKRESLÍ'));
  await page.screenshot({ path: `${out}/po-otevreni.png` });
  await page.evaluate(() => window.game.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${out}/ztrata-mesta.png` });
  note(`po ztrátě města: ${await page.evaluate(() => JSON.stringify({ editor: window.game.lookMenu.open, crash: !!document.querySelector('[class*=crash]:not(.hidden)') }))}`);
  await page.reload();
  await page.waitForSelector('#look-btn', { state: 'visible', timeout: 240_000 * T });
  const after = await page.evaluate(() => ({ look: window.game.player.look, outfits: window.game.settings.outfits }));
  note(`po obnovení: sada uložená ${!!after.outfits?.work}, účes ${after.look.hair} (čekám ponytail), rys ${after.look.traits} (čekám ${before.look.traits}), oblečení stejné ${after.look.fabric === before.look.fabric && after.look.top === before.look.top}`);
  if (errors.length) note(`ztráta chyby: ${errors.join(' | ')}`);
  await context.close();
} catch (e) {
  note('výjimka: ' + (e?.stack ?? e));
} finally {
  writeFileSync(`${out}/report.txt`, report.join('\n') + '\n');
  await browser.close();
}
