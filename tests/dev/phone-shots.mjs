// Snímky telefonu (#1348): domovská obrazovka, jízdenky, počasí, taxi, peněženka a oznámení; den i noc, česky i anglicky.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/phone-shots.mjs <složka> [pc|telefon] [--pred]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const args = process.argv.slice(2), before = args.includes('--pred');
const [out = 'test-results/telefon', device = ''] = args.filter(a => !a.startsWith('--'));
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];
async function run(phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, locale: 'cs-CZ' }
    : { viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000 * T);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  if (phone) url.searchParams.set('touch', '1');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  await startGame(page, { input: phone ? 'touch' : 'keyboard' });
  assert.equal(await page.evaluate(() => window.game.settings.quality), 'medium', 'úroveň kvality');
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await ev(() => { const g = window.game; g.economy.money = 12450; g.city.weather.force('clear', 480, true); g.economy.buyTicket('90'); });
  await page.waitForTimeout(6000);
  const sizes = phone ? [['telefon', 915, 412], ['vyska-390', 390, 844], ['vyska-320', 320, 640]] : [['1280', 1280, 720], ['1920', 1920, 1080], ['nizke-okno', 960, 460]];
  for (const [time, hour] of [['den', 13], ['noc', 22.5]]) {
    await ev(h => { window.game.time.seconds = h * 3600; }, hour);
    for (const lang of ['cs', 'en']) {
      await ev(language => { const g = window.game; if (g.settings.language !== language) g.setSettings({ ...g.settings, language }); }, lang);
      for (const [name, width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(1500);
        const shot = n => page.screenshot({ path: `${out}/${n}-${time}-${lang}-${name}.jpg`, type: 'jpeg', quality: 86 });
        await ev(() => window.game.togglePhone(true));
        await page.waitForTimeout(300);
        await shot('domu');
        if (time === 'den') for (const app of ['tickets', 'weather', 'taxi', 'wallet', ...(before ? [] : ['notices'])]) {
          if (lang === 'en' && app !== 'weather') continue;
          await page.locator(`#phone [data-a="${app}"]`).click();
          await page.waitForTimeout(200);
          await shot(app);
          await page.locator('#phone [data-a="home"]').click();
        }
        if (!before) {
          const fit = await ev(() => { const s = document.querySelector('.phone-screen'); return { wide: s.scrollWidth > s.clientWidth + 1, cut: [...document.querySelectorAll('#phone .app')].filter(a => a.scrollWidth > a.clientWidth + 2).map(a => a.textContent) }; });
          assert.deepEqual(fit, { wide: false, cut: [] }, `${lang} ${name}: obsah telefonu se vejde na šířku`);
          // popisky ikon v obou velikostech písma: nic se neořezává ani nesahá do sousedního popisku
          for (const largeText of [false, true]) {
            await ev(large => { const g = window.game; g.setSettings({ ...g.settings, largeText: large }); }, largeText);
            await page.waitForTimeout(300);
            const wrong = await ev(() => {
              const boxes = [...document.querySelectorAll('#phone .app-label')].map(el => { const range = document.createRange(); range.selectNodeContents(el); return { text: el.textContent, r: range.getBoundingClientRect(), app: el.closest('.app').getBoundingClientRect(), dock: !!el.closest('.phone-dock') }; });
              const icons = [...document.querySelectorAll('#phone .phone-groups .app-icon, #phone .phone-dock .app-icon')].map(el => ({ text: el.closest('.app').dataset.a, r: el.getBoundingClientRect(), dock: !!el.closest('.phone-dock') }));
              return [...icons.flatMap((a, i) => icons.slice(i + 1).filter(b => a.dock === b.dock && a.r.left < b.r.right + 4 && b.r.left < a.r.right + 4 && a.r.top < b.r.bottom && b.r.top < a.r.bottom).map(b => `ikony ${a.text} × ${b.text}`)),
                ...boxes.filter(b => b.r.left < b.app.left - .5 || b.r.right > b.app.right + .5 || b.r.height > 2.6 * parseFloat(getComputedStyle(document.querySelector('#phone .app-label')).fontSize)).map(b => b.text),
                ...boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => a.dock === b.dock && a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom).map(b => `${a.text} × ${b.text}`))];
            });
            const wide = await ev(() => { const s = document.querySelector('.phone-screen'), edge = s.getBoundingClientRect().right; return { px: s.scrollWidth - s.clientWidth, over: s.scrollWidth > s.clientWidth ? [...s.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > edge).map(e => e.className || e.tagName).slice(0, 5) : [], cut: [...s.querySelectorAll('.widget b')].filter(b => b.scrollWidth > b.clientWidth || b.getClientRects().length > 1 || b.offsetHeight > 1.8 * parseFloat(getComputedStyle(b).fontSize)).map(b => b.textContent), under: getComputedStyle(s.querySelector('.phone-dock')).position === 'sticky' && s.getBoundingClientRect().bottom - s.querySelector('.phone-dock').getBoundingClientRect().bottom > 6 }; });
            assert.deepEqual(wide, { px: 0, over: [], cut: [], under: false }, `${lang} ${name}${largeText ? ' větší písmo' : ''}: obrazovka se neposouvá do strany`);
            assert.deepEqual(wrong, [], `${lang} ${name}${largeText ? ' větší písmo' : ''}: popisky ikon`);
            if (time === 'den') {
              await ev(() => document.querySelector('.phone-groups [data-group=travel]').closest('.apps').previousElementSibling.scrollIntoView());
              await shot(`popisky${largeText ? '-vetsi' : ''}`);
              await ev(() => { document.querySelector('.phone-screen').scrollTop = 0; });
            }
          }
          await ev(() => { const g = window.game; g.setSettings({ ...g.settings, largeText: false }); });
          if (phone) assert.equal(await ev(() => document.querySelector('#hud-clock').checkVisibility({ visibilityProperty: true })), false, `${lang} ${name}: hodiny jsou jen v telefonu`);
          await page.waitForTimeout(300);
          // ikony první řady musí být celé nad přilepenou lištou, ne jen v obrazovce pod ní
          const row = await ev(() => { const s = document.querySelector('.phone-screen').getBoundingClientRect(), dock = document.querySelector('.phone-dock'), end = getComputedStyle(dock).position === 'sticky' ? dock.getBoundingClientRect().top : s.bottom; return Math.round(Math.min(end - document.querySelector('.phone-groups .app-icon').getBoundingClientRect().bottom, s.bottom - document.querySelector('.phone-groups .app').getBoundingClientRect().bottom)); });
          assert.ok(row >= 0, `${lang} ${name}: první řada aplikací je vidět bez posunu (${row} px)`);
        }
        await ev(() => window.game.togglePhone(false));
      }
    }
  }
  if (!before) {
    // otevřená domovská obrazovka: zůstatek, počasí a oznámení se obnoví na místě, fokus a posun zůstanou
    await ev(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'cs' }); g.togglePhone(true); });
    const state = () => ev(() => {
      const q = s => document.querySelector('#phone ' + s), screen = q('.phone-screen');
      return { money: q('[data-a=wallet] b').textContent, temp: q('[data-a=weather] b').textContent, news: q('.phone-news li')?.textContent ?? '', badge: q('[data-a=notices] .app-badge').textContent,
        focus: document.activeElement?.dataset.a, scroll: screen.scrollTop };
    });
    await ev(() => { document.querySelector('#phone [data-a=wallet]').focus(); document.querySelector('.phone-screen').scrollTop = 40; });
    const first = await state();
    await ev(() => { window.game.city.weather.force('snow', 480, true); window.game.economy.earn(300, window.game.phone.extraApps.find(a => a.id === 'trip').label); });
    await page.waitForFunction(b => document.querySelector('#phone [data-a=wallet] b').textContent !== b.money && document.querySelector('#phone .phone-news li').textContent !== b.news, first);
    const next = await state();
    assert.equal(next.focus, 'wallet', 'obnovení domovské obrazovky nechá fokus');
    assert.equal(next.scroll, first.scroll, 'obnovení domovské obrazovky nechá posun');
    assert.equal(next.badge > '', true, 'odznak nepřečtených oznámení');
    assert.match(next.news, /300.*Výlet/, 'poslední oznámení je na domovské obrazovce hned');
    await ev(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'en' }); });
    await page.waitForFunction(() => /300.*Trip/.test(document.querySelector('#phone .phone-news li').textContent));
    await page.locator('#phone [data-a=notices]').click();
    const czech = await ev(() => [...document.querySelectorAll('#phone .phone-news li')].map(l => l.textContent).filter(x => /Výlet|orloj|jízdenk/i.test(x)));
    assert.deepEqual(czech, [], 'historie oznámení je po přepnutí jazyka přeložená');
    await ev(() => window.game.togglePhone(false));
    console.log('✓ domovská obrazovka se obnovuje na místě, oznámení jsou v aktuálním jazyce');
  }
  console.log('✓', phone ? 'telefon' : 'pc');
  await context.close();
}
try {
  if (device !== 'telefon') await run(false);
  if (device !== 'pc') await run(true);
} finally { await browser.close(); }
if (errors.length) { console.error([...new Set(errors)].join('\n')); process.exit(1); }
