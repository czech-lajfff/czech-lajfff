// Režim Jízda na dotyku (#1809): po nasednutí je jedinou akcí „Vyměnit“, neaktivní F se neukazuje
// a lišta #ride-bar nic nepřekrývá. GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/ride-touch.mjs [VÝSTUP]
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/ride-touch';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: false });
let failed = false;
for (const [width, height] of [[320, 640], [640, 320]]) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'cs-CZ', hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.setDefaultTimeout(300000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('mode', 'ride');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#ride-picker[open]', { timeout: 420000 });
  for (const id of ['hatchback', 'ebike']) {
    if (!await page.$('#ride-picker[open]')) await page.tap('#ride-bar button:first-child');
    await page.waitForSelector('#ride-picker[open]');
    await page.tap(`#ride-picker button[data-ride="${id}"]`);
    await page.waitForSelector('#ride-bar:not([hidden])');
    // počkej, až zmizí nápověda po nasednutí
    await page.evaluate(() => window.game.waitSim(9));
    await page.screenshot({ path: `${out}/dotyk-${id}-${width}x${height}.png` });
    const state = await page.evaluate(() => {
      const seen = el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0;
      const bar = [...document.querySelectorAll('#ride-bar button')];
      const others = [...document.querySelectorAll('#touch button, #hud-prompt button, #hud-prompt .prompt, #hud-speedometer, #hud-now, #mini-frame, #hud-place')].filter(seen);
      const name = el => el.dataset.touch ?? el.id ?? el.className;
      const overlaps = [];
      for (const b of bar) {
        const r = b.getBoundingClientRect();
        if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) overlaps.push('mimo obrazovku');
        for (const o of others) {
          const q = o.getBoundingClientRect();
          if (r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top) overlaps.push(name(o));
        }
      }
      return { f: [...document.querySelectorAll('[data-touch=f]')].filter(seen).map(el => el.textContent.trim()), overlaps,
        touch: others.filter(o => o.dataset.touch).map(o => o.dataset.touch), vehicle: window.game.vehicles.current?.kind };
    });
    const ok = !state.f.length && !state.overlaps.length && !errors.length;
    failed ||= !ok;
    console.log(JSON.stringify({ width, height, id, ...state, errors: errors.slice(0, 3), ok }));
  }
  await context.close();
}
await browser.close();
console.log(failed ? 'RIDE-TOUCH: CHYBY' : 'RIDE-TOUCH: OK');
process.exit(failed ? 1 : 0);
