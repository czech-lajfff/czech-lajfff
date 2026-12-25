// Proti běžícímu produkčnímu kontejneru, nikoli vývojovému Vite:
// GAME_URL=http://localhost:8080/ PW_GL=mesa xvfb-run -a node tests/dev/deploy/csp.mjs
import { startGame, waitGameProgress } from '../../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../../lib/browser.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://localhost:8080/');
url.searchParams.set('quality', 'low');
url.searchParams.set('weather', 'real');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  const errors = [];
  const report = (message) => { errors.push(message); console.error(message); };
  page.on('pageerror', e => report(e.message));
  page.on('console', m => { if (m.type() === 'error') report(m.text()); });
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e =>
    console.error(`CSP: ${e.effectiveDirective} ${e.blockedURI}`)));
  let weather = false;
  await page.route('https://api.open-meteo.com/**', route => {
    weather = true;
    return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: readFileSync(new URL('../../fixtures/weather/clear.json', import.meta.url)) });
  });

  const manifest = page.waitForResponse(r => /\/data\/[a-f0-9]{64}\/world\/index\.json$/.test(r.url()));
  const [html, data] = await Promise.all([page.goto(url.href), manifest]);
  assert.match(html.headers()['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(data.headers()['cache-control'], /immutable/);
  assert.equal(html.headers()['cache-control'], 'no-cache');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 });
  await waitGameProgress(page, { timeout: 30_000 });
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 30_000 });
  assert.ok(weather, 'Požadavek na počasí nebyl odeslán');
  assert.deepEqual(errors, []);
  console.log('Start hry, fyzika, data i počasí bez porušení CSP a chyb v konzoli.');
} finally {
  await browser.close();
}
