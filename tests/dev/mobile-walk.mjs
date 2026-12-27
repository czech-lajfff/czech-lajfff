// První úkony nového návštěvníka. Přesuny mezi místy zkracujeme, ovládání zůstává dotykové.
// GAME_URL=… node tests/dev/mobile-walk.mjs [složka] [pred]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/mobile-walk', before = process.argv[3] === 'pred';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];

// Jde o podněty k prohlédnutí snímku. Oříznutí u okraje posuvného seznamu může být záměrné.
function measure(root) {
  const panel = document.querySelector(root);
  const items = [];
  for (const el of panel.querySelectorAll('button, a[href], summary, input, select, [role=button], .app-label, h2, .set-row > span')) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.matches(':disabled')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.x >= innerWidth || r.y >= innerHeight) continue;
    const label = el.labels?.[0];
    const hit = el.type === 'checkbox' && label ? label.getBoundingClientRect() : r;
    const name = el.getAttribute('aria-label') || label?.innerText || el.innerText || el.id || el.className;
    const center = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const small = !el.matches('h2, span') && Math.min(hit.width, hit.height) < 44;
    const clipped = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    const covered = !el.contains(center) && !label?.contains(center);
    if (small || clipped || covered) items.push({ name: String(name).trim().slice(0, 85),
      box: [r.x, r.y, r.width, r.height].map(Math.round), target: [hit.width, hit.height].map(Math.round),
      small, clipped, covered, over: covered ? center?.closest('[id]')?.id : undefined });
  }
  return items;
}

// Režimy „zaklad“ a „dotyk“ spusť postupně do stejné složky proti oběma verzím.
async function controls(baseline) {
  const metrics = {};
  const reference = baseline ? {} : JSON.parse(readFileSync(out + '/zaklad.json', 'utf8'));
  const dir = out + (baseline ? '/pred' : '/po');
  mkdirSync(dir, { recursive: true });
  for (const [device, w, h, deviceScaleFactor] of [['pixel', 360, 808, 3], ['legion', 800, 1280, 2]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor, locale: 'cs-CZ' });
    page.on('pageerror', e => errors.push(e.message));
    const tap = selector => page.locator(selector).first().tap();
    const cdp = await page.context().newCDPSession(page);
    try {
      await fixClock(page, [2026, 6, 15, 13]);
      const url = gameUrl();
      url.searchParams.set('quality', 'low');
      await page.goto(url.href);
      await startGame(page, { input: 'touch', buttonTimeout: 300_000 * T });
      for (const language of device === 'pixel' ? ['cs', 'en'] : ['cs']) {
        await page.evaluate(language => {
          const g = window.game;
          g.setSettings({ ...g.settings, language, largeText: false });
        }, language);
        for (const [side, width, height] of [['vyska', w, h], ['sirka', h, w]]) {
          const id = [device, language, side].join('-');
          const check = (ok, message) => { if (!baseline && !ok) errors.push(id + ' ' + message); };
          await page.setViewportSize({ width, height });
          const shot = async (name, root) => {
            await page.locator(root).waitFor();
            await page.waitForTimeout(300);
            await page.screenshot({ path: dir + '/' + id + '-' + name + '.png' });
            if (device === 'pixel') {
              const items = await page.evaluate(measure, root);
              for (const i of items) if (i.small && !i.covered) check(false, name + ' ' + i.name + ' ' + i.target);
            }
          };
          await tap('[data-touch=phone]');
          await shot('telefon', '#phone');
          if (device === 'pixel') {
            const focus = await page.evaluate(() => {
              const phone = document.querySelector('#phone');
              const center = el => { const r = el.getBoundingClientRect(); return r.x + r.width / 2; };
              return { offset: Math.max(...[...phone.querySelectorAll('.phone-clock,.phone-date')].map(e => Math.abs(center(e) - center(phone)))),
                weather: document.activeElement.dataset.a, outline: getComputedStyle(document.activeElement).outlineStyle };
            });
            if (side === 'vyska') check(focus.offset < 1, JSON.stringify(focus));
            check(focus.weather === 'weather' && focus.outline === 'none', JSON.stringify(focus));
          }
          if (!baseline && device === 'pixel') {
            await page.keyboard.press('Tab');
            check(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== 'none'), 'zaměření klávesnicí');
            await page.evaluate(() => {
              window.game.input.markDevice('gamepad');
              document.querySelector('#phone [data-a=weather]').focus();
            });
            await page.waitForFunction(() => document.querySelector('#phone').dataset.device === 'gamepad');
            check(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== 'none'), 'zaměření ovladačem');
          }
          await tap('[data-touch=close]');
          await tap('[data-touch=map]');
          await shot('mapa', '#bigmap');
          const box = await page.locator('#bigmap-legend').boundingBox();
          metrics[id] = box;
          if (!baseline && device === 'pixel') {
            check(box.width <= reference[id].width + 1 && box.height <= reference[id].height + (side === 'vyska' ? 16 : 0) + 1, 'panel ' + JSON.stringify(box));
            const credit = await page.locator('#bigmap-attribution').boundingBox();
            check(credit.y + credit.height <= height + 1 && (box.y + box.height <= credit.y || box.x + box.width <= credit.x), 'atribuce');
          }
          await tap('#bigmap [data-map=close]');
          await page.evaluate(() => {
            const g = window.game;
            g.metro.openMenu(g.transit.metroStations.find(s => s.name === 'Můstek'));
          });
          await shot('dialog', '#dialog');
          if (device === 'pixel' && side === 'sirka') {
            for (const sel of ['#hud-top-left', '#hud-vitals']) check(!await page.locator(sel).isVisible(), sel);
          }
          await tap('[data-touch=close]');
          await tap('[data-touch=pause]');
          await tap('#pause [data-act=settings]');
          await page.locator('#settings .set-body').waitFor();
          const show = selector => page.locator(selector).first().evaluate(el => el.scrollIntoView({ block: 'center' }));
          await show('#set-weather');
          await shot('pocasi', '#settings');
          if (device === 'pixel') {
            await show('input[data-vol]');
            await shot('zvuk', '#settings');
            if (!baseline) await sliders(page, cdp, check);
            await tap('#set-graphics-more');
            for (const large of [false, true]) {
              if (large) await tap('#settings [data-toggle=largeText]');
              await page.evaluate(async () => { await document.fonts.ready; });
              await show('#set-weather');
              if (large) await shot('pismo', '#settings');
              const sizes = await page.evaluate(() => {
                const ctx = document.createElement('canvas').getContext('2d');
                return [...document.querySelectorAll('#settings select')].map(el => {
                  const style = getComputedStyle(el);
                  ctx.font = style.font;
                  const space = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 18;
                  return { id: el.id, space, text: el.selectedOptions[0]?.text, width: ctx.measureText(el.selectedOptions[0]?.text ?? '').width };
                });
              });
              for (const s of sizes) check(s.width <= s.space, JSON.stringify(s));
              const tabs = page.locator('#settings .set-nav button');
              for (let i = 0; i < await tabs.count(); i++) {
                await tabs.nth(i).tap();
                const current = page.locator('#settings .set-nav [aria-current=true]');
                const n = await page.locator('#settings .set-nav').boundingBox(), b = await current.boundingBox();
                check(b.x >= n.x - 1 && b.x + b.width <= n.x + n.width + 1, 'záložka ' + i);
                const items = await page.evaluate(measure, '#settings');
                for (const item of items) if (item.small && !item.covered) check(false, item.name + ' ' + item.target);
              }
            }
            await tap('#settings [data-toggle=largeText]');
            await tap('#set-graphics-more');
          }
          await tap('#settings [data-act=close]');
          await tap('#pause [data-act=resume]');
          console.log(id, box, errors.length);
        }
      }
    } catch (e) {
      errors.push(e.stack);
      await page.screenshot({ path: dir + '/' + device + '-chyba.png' }).catch(() => {});
    } finally { await page.close(); }
  }
  writeFileSync(out + (baseline ? '/zaklad.json' : '/dotyk.json'), JSON.stringify(metrics));
}

async function sliders(page, cdp, check) {
  const slider = page.locator('#settings input[data-vol]').first();
  const body = page.locator('#settings .set-body');
  for (const vertical of [true, false]) {
    await slider.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(250);
    const start = await slider.inputValue(), scroll = await body.evaluate(el => el.scrollTop);
    const r = await slider.boundingBox();
    const x = r.x + 8 + (r.width - 16) * Number(start), y = r.y + r.height / 2;
    for (let i = 0; i <= 8; i++) {
      const touchPoints = [{ x: vertical ? x : x + (r.x + r.width * (Number(start) > .5 ? .25 : .75) - x) * i / 8, y: vertical ? y - i * 10 : y }];
      await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints });
      await page.waitForTimeout(35);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(450);
    const end = await slider.inputValue(), moved = await body.evaluate(el => el.scrollTop) - scroll;
    console.log({ vertical, start, end, moved });
    check(vertical ? start === end && moved > 10 : start !== end && Math.abs(moved) < 2, 'tah ' + JSON.stringify({ vertical, start, end, moved }));
  }
}

try {
  if (['zaklad', 'dotyk'].includes(process.argv[3])) await controls(process.argv[3] === 'zaklad');
  else for (const [side, width, height] of [['vyska', 360, 808], ['sirka', 808, 360]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'cs-CZ' });
    page.on('pageerror', e => errors.push(side + ' ' + e.message));
    const tap = selector => page.locator(selector).first().tap({ timeout: 15_000 * T });
    const close = async selector => {
      await tap('[data-touch=close]');
      await page.locator(selector).waitFor({ state: 'hidden' });
    };
    const shot = async (step, root) => {
      await page.locator(root).waitFor({ state: 'visible' });
      await page.waitForTimeout(350);
      const path = out + '/' + side + '-' + step;
      const items = await page.evaluate(measure, root);
      writeFileSync(path + '.json', JSON.stringify(items, null, 2));
      await page.screenshot({ path: path + '.png' });
      console.log(side, step, items.filter(i => i.small).length, 'pod 44 px');
    };
    try {
      await fixClock(page, [2026, 6, 15, 13]);
      const url = gameUrl();
      url.searchParams.set('quality', 'low');
      await page.goto(url.href);
      await startGame(page, { input: 'touch', buttonTimeout: 300_000 * T });
      await tap('[data-touch=phone]');
      await shot('01-telefon', '#phone');
      const place = await page.locator('#hud-place').evaluate(el => ({ text: el.textContent, hidden: el.hidden, visibility: getComputedStyle(el).visibility }));
      console.log(side, place);
      if (before) continue;
      if (place.visibility !== 'hidden') errors.push(side + ' cedule');
      await close('#phone');
      await tap('[data-touch=map]');
      await shot('02-mapa', '#bigmap');
      const legend = page.locator('#bigmap-legend summary').first();
      if (await legend.isVisible()) {
        await legend.tap();
        await shot('03-legenda', '#bigmap');
      }
      await tap('#bigmap [data-map=close]');
      await tap('[data-touch=phone]');
      await tap('#phone [data-a=tickets]');
      await shot('04-jizdenky', '#phone');
      await tap('#phone [data-a=buy][data-v="30"]');
      await page.waitForFunction(() => window.game.economy.hasValidTicket());
      await shot('05-koupeno', '#phone');
      await close('#phone');

      await page.evaluate(() => {
        const g = window.game, e = g.metro.entrances.find(e => e.st.name === 'Můstek');
        g.player.spawn(e.x, e.z);
      });
      const action = '[data-touch=e].ready';
      await page.locator('#hud-prompt.show').filter({ hasText: 'Můstek' }).waitFor({ state: 'attached' });
      await shot('06-vstup', '#touch');
      await tap(action);
      await shot('07-metro', '#dialog');
      await close('#dialog');

      // Podobně jako v talk.mjs postavíme skutečného chodce před návštěvníka.
      await page.evaluate(() => window.game.player.spawn(8, 8));
      await page.waitForFunction(() => !window.game.world.missingAround(8, 8).missing && window.game.peds.list.some(p => !p.group));
      await page.evaluate(() => {
        const g = window.game, p = g.peds.list.find(p => !p.group);
        p.path = { ...p.path, pts: [9, 3, 9, 13], cum: [0, 10], len: 10, loop: true, dead: false, xs: [] };
        Object.assign(p, { x: 9, y: g.player.pos.y, z: 8, s: 5, lat: 0, dir: 1, xing: null, pause: 40, seed: 2, side: 0, talkLeft: 0 });
      });
      await page.locator('#hud-prompt.show').filter({ hasText: 'Oslovit chodce' }).waitFor({ state: 'attached' });
      await tap(action);
      await page.locator('#hud-notify .notify').filter({ hasText: ' – ' }).first().waitFor();
      await shot('08-rozhovor', '#touch');
      for (const [app, step] of [['photos', '09-fotopas'], ['taxi', '10-taxi']]) {
        await tap('[data-touch=phone]');
        await tap('#phone [data-a=' + app + ']');
        await shot(step, '#phone');
        await page.locator('.phone-body').evaluate(el => { el.scrollTop = el.scrollHeight; });
        await shot(step + '-konec', '#phone');
        await close('#phone');
      }
      await tap('[data-touch=pause]');
      await shot('11-pauza', '#pause');
      await tap('#pause [data-act=settings]');
      await shot('12-nastaveni', '#settings');
      const tabs = page.locator('#settings .set-nav button');
      for (let i = 1; i < await tabs.count(); i++) {
        await tabs.nth(i).tap();
        await shot('13-oddil-' + i, '#settings');
      }
      await tap('#settings [data-act=close]');
      await tap('#pause [data-act=resume]');
    } catch (e) {
      errors.push(side + ' ' + e.stack);
      await page.screenshot({ path: out + '/' + side + '-chyba.png' }).catch(() => {});
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
if (errors.length) throw Error(errors.join('\n'));
