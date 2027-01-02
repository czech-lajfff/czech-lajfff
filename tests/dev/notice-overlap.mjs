// Oznámení v malém okně: nejvýš dvě a nikdy přes ceduli ulice, minimapu, přístroje ani ovládání.
// GAME_URL=http://localhost:5173/ node tests/dev/notice-overlap.mjs [složka]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gameUrl, launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { captureScreenshot } from '../lib/screenshot.mjs';

const out = process.argv[2] ?? 'test-results/notice-overlap', timeout = 40_000 * T;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failures = 0;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failures++; };
try {
  for (const lang of ['cs', 'en']) for (const touch of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: touch, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const url = gameUrl({ title: false });
    url.searchParams.set('lang', lang); url.searchParams.set('quality', 'low'); url.searchParams.set('touch', touch ? '1' : '0');
    await fixClock(page, [2026, 10, 14]);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { input: touch ? 'touch' : 'mouse', buttonTimeout: 150_000 * T });
    for (const kind of ['car', 'plane']) {
      if (kind === 'car') await page.evaluate(() => { game.player.spawn(3126, 5061); game.rig.target.copy(game.player.pos); game.rig.snap(); });
      await page.waitForFunction(() => !!game.roads.graph, null, { timeout });
      await page.evaluate(async kind => {
        const g = game, vm = g.vehicles;
        if (vm.current) vm.tryExit();
        g.economy.money = 28500; g.settings.streetAlways = true;
        let v = vm.vehicles.find(v => v.kind === kind && !v.queueOnly && !v.occupied
          && (kind === 'car' ? g.airport.inCity(v.pos.x, v.pos.z) : Math.abs(v.home.x) < 5000));
        if (!v) {
          const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
          const { x, y, z } = g.player.pos;
          v = new Vehicle(kind, x, z, 0, '#527283'); vm.addVehicle(v, y);
        }
        g.player.spawn(v.pos.x + v.spec.radius + 0.4, v.pos.z);
        g.rig.target.copy(g.player.pos); g.rig.snap();
        vm.enter(v);
      }, kind);
      await page.waitForFunction(kind => game.vehicles.current?.kind === kind, kind, { timeout });
      for (const [width, height] of [[844, 390], [320, 568]]) {
        await page.setViewportSize({ width, height });
        const label = `${lang}-${touch ? 'dotyk' : 'klavesnice'}-${width}-${kind}`;
        await page.waitForFunction(() => !document.querySelector('#hud-notify > .notify'), null, { timeout: 60_000 * T });
        // anglický průchod s větším písmem: vyšší oznámení se nesmí oříznout
        await page.evaluate(large => { game.settings.largeText = large; document.body.classList.toggle('large-text', large); }, lang === 'en');
        await page.evaluate(lang => {
          // dva dlouhé pokyny a dvě krátké zprávy: dlouhý stojí sám a celý, krátké smějí být spolu
          for (const n of [1, 2]) game.hud.notify(lang === 'cs'
            ? `${n}. Vítej na Letišti Václava Havla. Dojeď po pojezdové dráze k terminálu, zastav u stání a vystup. Letadlo se zaparkuje a ke dveřím tě dovede značka na mapě.`
            : `${n}. Welcome to Václav Havel Airport. Taxi to the terminal, stop at the stand and get out. The aircraft will be parked and a marker will lead you to the door.`, 'info', 3000);
          for (const n of [3, 4]) game.hud.notify(lang === 'cs' ? `${n}. Uloženo.` : `${n}. Saved.`, 'info', 5000);
        }, lang);
        const read = () => page.evaluate(() => {
          const rect = sel => {
            const el = document.querySelector(sel);
            if (!el?.checkVisibility({ visibilityProperty: true })) return null;
            const r = el.getBoundingClientRect();
            return r.width && r.height ? r : null;
          };
          const all = [...document.querySelectorAll('#hud-notify > .notify')];
          const notes = all.filter(el => el.checkVisibility({ visibilityProperty: true }));
          const box = document.querySelector('#hud-notify').getBoundingClientRect();
          // s větším písmem smí dotyk dlouhý text posouvat, s klávesnicí musí být rámeček oznámení celý
          // s klávesnicí nesmí z textu nic chybět, na dotyku se dlouhý posouvá
          const keyboard = !document.body.classList.contains('touch');
          const whole = notes.filter(el => el.getBoundingClientRect().bottom <= box.bottom + 1
            && (!keyboard || el.lastElementChild.scrollHeight <= el.lastElementChild.clientHeight + 1));
          const hits = ['#minimap', '#hud-place', '#flight-hud', '#hud-speedometer'].filter(sel => {
            const s = rect(sel);
            return s && notes.some(el => { const r = el.getBoundingClientRect(); return r.left < s.right && s.left < r.right && r.top < s.bottom && s.top < r.bottom; });
          });
          const at = el => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(','); };
          const where = hits.map(sel => `${sel} ${at(document.querySelector(sel))} × ${notes.map(at).join(' ')}`);
          return { where, left: all.length, count: notes.length, clipped: notes.length - whole.length, texts: whole.map(el => el.textContent.trim()[0]), hits,
            seen: ['#minimap', '#hud-place', '#flight-hud', '#hud-speedometer'].filter(rect) };
        });
        const most = kind === 'plane' && height <= 700 ? 1 : 2;
        const shown = new Set(), hits = new Set();
        let count = 0, clipped = 0, seen = [], shot = false;
        // sledovat, dokud fronta nedoběhne: každá zpráva se musí aspoň jednou ukázat celá
        for (const end = Date.now() + 90_000 * T; Date.now() < end;) {
          await page.waitForTimeout(500);
          const state = await read();
          count = Math.max(count, state.count); clipped = Math.max(clipped, state.clipped);
          for (const t of state.texts) shown.add(t);
          // panel, který se právě objevil nebo posunul, oznámení uhne při dalším přepočtu (po 200 ms); chyba je, co trvá
          if (state.hits.length) {
            await page.waitForTimeout(400);
            const later = await read();
            console.log(`${label}: dotek ${state.where.join('; ')} → po 400 ms ${later.where.join('; ') || 'volno'}`);
            for (const h of state.hits) if (later.hits.includes(h)) hits.add(h);
          }
          if (!shot && state.count) { await page.waitForTimeout(700); await captureScreenshot(page, { path: join(out, label + '.png') }); seen = state.seen; shot = true; }
          if (!state.left && shown.size) break;
        }
        check(count >= 1 && count <= most && !clipped && ['1', '2', '3', '4'].every(n => shown.has(n)) && !hits.size,
          `${label}: najednou ${count}/${most}, oříznutá ${clipped}, ukázáno ${[...shown].sort().join('')}/1234, přes ${[...hits].join(',') || 'nic'} (vidět ${seen.join(',')})`);
        await page.evaluate(() => { for (const el of document.querySelectorAll('#hud-notify > .notify')) el.remove(); });
      }
    }
    check(!errors.length, `${lang} ${touch ? 'dotyk' : 'klávesnice'}: konzole ${errors.join(' | ') || 'čistá'}`);
    await page.close();
  }
} finally { await browser.close(); }
if (failures) process.exitCode = 1;
