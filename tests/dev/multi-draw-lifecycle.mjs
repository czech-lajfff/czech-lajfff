// Izolovaný WebGL test zhuštěných dávek, včetně obnovy kontextu bez restartu hry.
// PW_GL=mesa nebo PW_BROWSER=firefox pod Xvfb; GAME_URL míří na Vite.
import { checkRenderer, launchBrowser, gameUrl } from '../lib/browser.mjs';

const url = gameUrl();
// Test ztrátu kontextu vyvolává záměrně a ověřuje obnovu.
const browser = await launchBrowser({ allowContextLoss: true });
try {
  for (const wide of [false, true]) {
    const page = await browser.newPage();
    try {
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => {
        if (m.type() === 'error') errors.push(m.text());
        if (m.type() === 'warning') console.log('WebGL:', m.text());
      });
      // Prázdná stránka na stejném originu: vlastní renderer, žádná simulace ani záchranná obrazovka hry.
      await page.route(url.href, route => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><link rel="icon" href="data:,">',
      }));
      await page.goto(url.href);
      await checkRenderer(page);
      const report = await page.evaluate(wide => import('/tests/dev/lib/multi-draw-lifecycle.mjs').then(m => m.run(wide)), wide);
      if (errors.length) throw Error(errors.join('\n'));
      console.log(`✓ Uint${wide ? 32 : 16}: ${report.join(', ')}; bez chyb v konzoli`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
