// Přepnutí střední → Ultra za běhu u vánočního trhu: auta, MHD i trh se nahrají po částech vedle sebe a všechny doběhnou.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-switch.mjs [--limit=600]; bez GPU PW_GL=mesa pod xvfb-run
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { clearWeather } from '../lib/fixed-scene.mjs';

// Delší čas má jen samotné přepnutí: nahrává přes 500 MB a snímek bez GPU trvá sekundy (8 jader, llvmpipe: asi 3 minuty).
const limit = +(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? 600);
const browser = await launchBrowser(), errors = [];
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
try {
  // softwarové kreslení Ultra ve větším okně trvá mnohem déle a na nahrávání nic nemění
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(180_000 * T);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: INVALID/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 * T });
  await clearWeather(page);
  await page.evaluate(async () => {
    const g = window.game, { ultraMode } = await import('/src/render/ultraMode.ts');
    if (!ultraMode.entries.size) throw new Error('jiná kopie ultraMode, restartuj vývojový server');
    g.time.setDate(2026, 12, 12); g.time.seconds = 15 * 3600;
    const { x, z } = g.landmarks.market.tree;
    g.player.spawn(x, z + 5, 0);
    await g.waitSim(1);
    let frames = 0;
    const count = () => { frames++; requestAnimationFrame(count); };
    requestAnimationFrame(count);
    window.__state = () => ({ frames, loading: ultraMode.loading, market: !!g.landmarks.market.ultra, cars: !!g.scene.getObjectByName('ultra-cars'), transit: !!g.scene.getObjectByName('ultra-mhd'),
      left: [...ultraMode.entries].filter((e) => e.loading || e.showing).map((e) => e.feature.name) });
  });
  const from = Date.now(), seconds = () => (Date.now() - from) / 1000;
  await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, quality: 'ultra', ultraEffects: true }); });
  let state, printed = 0;
  do {
    await page.waitForTimeout(1000);
    state = await page.evaluate(() => window.__state());
    if (seconds() - printed >= 15) { printed = seconds(); console.log(`  ${printed.toFixed(0)} s, ${state.frames} snímků, zbývá: ${state.left.join(', ')}`); }
  } while (state.loading && seconds() < limit);
  check(!state.loading, `přepnutí doběhlo za ${seconds().toFixed(0)} s (${state.frames} snímků, limit ${limit} s)`);
  check(state.market && state.cars && state.transit, `podrobný je trh, auta i MHD: ${JSON.stringify(state)}`);
} catch (e) { check(false, e.message); }
check(!errors.length, `konzole bez chyb ${[...new Set(errors)].slice(0, 5).join(' | ')}`);
await browser.close();
process.exit(failed ? 1 : 0);
