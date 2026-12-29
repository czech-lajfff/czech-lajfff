// Přepnutí střední → Ultra za běhu u vánočního trhu: auta, MHD i trh se nahrají po částech vedle sebe a všechny doběhnou.
// `--navrat` = po prvním zapnutí ještě dvakrát střední → Ultra: hned a po `KEEP_MS`, kdy už jsou data vozidel uvolněná; vypíše dobu,
// nejdelší pauzu hlavního vlákna mimo kreslení a paměť. Běží i na mainu, pro srovnání před a po.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-switch.mjs [--limit=600] [--navrat]; bez GPU PW_GL=mesa pod xvfb-run
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { clearWeather } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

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
  const quality = (q) => page.evaluate((q) => { const g = window.game; g.setSettings({ ...g.settings, quality: q, ultraEffects: q === 'ultra' }); }, q);
  let from = Date.now();
  const seconds = () => (Date.now() - from) / 1000;
  await quality('ultra');
  let state, printed = 0;
  do {
    await page.waitForTimeout(1000);
    state = await page.evaluate(() => window.__state());
    if (seconds() - printed >= 15) { printed = seconds(); console.log(`  ${printed.toFixed(0)} s, ${state.frames} snímků, zbývá: ${state.left.join(', ')}`); }
  } while (state.loading && seconds() < limit);
  check(!state.loading, `přepnutí doběhlo za ${seconds().toFixed(0)} s (${state.frames} snímků, limit ${limit} s)`);
  check(state.market && state.cars && state.transit, `podrobný je trh, auta i MHD: ${JSON.stringify(state)}`);
  if (process.argv.includes('--navrat')) {
    const cdp = await page.context().newCDPSession(page);
    const memory = async () => { for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(700); } const h = await cdp.send('Runtime.getHeapUsage'); return Math.round((h.usedSize + (h.backingStorageSize ?? 0)) / 1048576); };
    await page.evaluate(async () => {
      const { ultraMode } = await import('/src/render/ultraMode.ts'), now = ultraMode.now;
      let ahead = 0;
      window.__later = (ms) => { ahead += ms; ultraMode.now = () => now() + ahead; };
      window.__toggle = async (limit) => {
        const g = window.game, start = performance.now(), { render } = g.renderer;
        // softwarové kreslení a čekání na kartu do pauzy hlavního vlákna nepatří
        let drawn = 0, tick = start, longest = 0, on = true;
        g.renderer.render = function (...a) { const t = performance.now(); try { return render.apply(this, a); } finally { drawn += performance.now() - t; } };
        const channel = new MessageChannel();
        channel.port1.onmessage = () => { const t = performance.now(); longest = Math.max(longest, t - tick - drawn); tick = t; drawn = 0; if (on) channel.port2.postMessage(0); };
        channel.port2.postMessage(0);
        g.setSettings({ ...g.settings, quality: 'ultra', ultraEffects: true });
        let cars = 0;
        while (performance.now() - start < limit * 1000) {
          await new Promise((r) => setTimeout(r, 50));
          if (!cars && g.scene.getObjectByName('ultra-cars') && g.scene.getObjectByName('ultra-mhd')) cars = performance.now() - start;
          if (!ultraMode.loading && cars) break;
        }
        on = false; g.renderer.render = render;
        return { vse: Math.round(performance.now() - start) / 1000, vozidla: Math.round(cars) / 1000, pauza: Math.round(longest), hotovo: !ultraMode.loading && cars > 0 };
      };
    });
    console.log(`  JS v Ultra po úklidu ${await memory()} MB`);
    for (const [name, later] of [['hned', 0], ['po uvolnění', 130_000]]) {
      await quality('medium');
      await page.waitForFunction(() => !window.game.scene.getObjectByName('ultra-cars'));
      await page.evaluate((ms) => { if (ms) window.__later(ms); }, later);
      await waitForSim(page, 1, 30_000);
      const mb = await memory(), r = await page.evaluate((s) => window.__toggle(s), limit);
      check(r.hotovo, `návrat ${name}: vše za ${r.vse} s, vozidla za ${r.vozidla} s, nejdelší pauza bez kreslení ${r.pauza} ms; JS ve střední úrovni ${mb} MB, znovu v Ultra ${await memory()} MB`);
    }
  }
} catch (e) { check(false, e.message); }
check(!errors.length, `konzole bez chyb ${[...new Set(errors)].slice(0, 5).join(' | ')}`);
await browser.close();
process.exit(failed ? 1 : 0);
