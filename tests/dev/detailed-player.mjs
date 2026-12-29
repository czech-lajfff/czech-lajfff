// Podrobná postava hráče ve střední kvalitě (?postava=podrobna) proti dnešní: za jak dlouho od spuštění se ukáže,
// nejdelší snímek při výměně, doba snímku po ní, paměť JS, geometrie, textury a volání kreslení. Varianty A (dnešní)
// a B (podrobná) se střídají, každá v novém kontextu s prázdnou mezipamětí. Časy platí jen pro skutečnou grafickou
// kartu; softwarové vykreslování (mesa, swiftshader) ověří jen, že běh projde a čísla paměti.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/detailed-player.mjs [--runs=5] [--seconds=8]
import { startGame } from '../lib/start-game.mjs';
import { T, checkRenderer, describe, launchBrowser } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k, d) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d);
const RUNS = arg('runs', 5), SECONDS = arg('seconds', 8);
const base = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
base.searchParams.set('quality', 'medium');

const browser = await launchBrowser({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
console.log(describe(browser));
const results = { A: [], B: [] }, errors = [];

for (let run = 0; run < RUNS; run++) for (const variant of run % 2 ? ['B', 'A'] : ['A', 'B']) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${variant}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || /Postava Ultra/.test(m.text())) errors.push(`${variant}: ${m.text()}`); });
  const url = new URL(base);
  if (variant === 'B') url.searchParams.set('postava', 'podrobna');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await checkRenderer(page);
  // zjednodušené sítě mají jen muže a ženu v letním: jiná podoba by zůstala jednoduchá
  await page.evaluate(() => { const p = window.game.player; p.setLook({ ...p.look, body: 'man', cut: 'casual', sleeves: 'short', legs: 'covered' }); });
  await page.evaluate(() => {
    const M = (window.__m = { frames: [], shown: null, start: performance.now() });
    let last = performance.now();
    const tick = (now) => {
      const g = window.game;
      if (g?.started) M.frames.push([now, now - last]);
      last = now;
      if (M.shown === null && g?.player.avatar.detailed) M.shown = performance.now();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await startGame(page);
  const started = await page.evaluate(() => performance.now());
  if (variant === 'B') await page.waitForFunction(() => window.__m.shown !== null, null, { timeout: 90_000 * T });
  else await waitForSim(page, 6, Math.max(30_000, (6) * 6000));
  await waitForSim(page, SECONDS, Math.max(30_000, (SECONDS) * 6000));
  const r = await page.evaluate((started) => {
    const M = window.__m, g = window.game;
    globalThis.gc?.();
    const sorted = (a) => a.map((f) => f[1]).sort((x, y) => x - y), at = (a, q) => a[Math.min(a.length - 1, Math.floor(a.length * q))];
    // okno výměny: půl sekundy kolem prvního zobrazení (bez podrobné postavy tatáž doba po startu)
    const mid = M.shown ?? started + 3000;
    const swap = sorted(M.frames.filter(([t]) => t > mid - 500 && t < mid + 500));
    const steady = sorted(M.frames.filter(([t]) => t > mid + 2000));
    const net = performance.getEntriesByType('resource').filter((e) => e.name.includes('/people-light/'));
    return {
      look: `${g.player.look.body} ${g.player.look.cut} ${g.player.look.sleeves}`,
      shownMs: M.shown === null ? null : M.shown - started,
      swapMax: swap.at(-1), p50: at(steady, 0.5), p95: at(steady, 0.95), frames: steady.length,
      heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
      geometries: g.renderer.info.memory.geometries, textures: g.renderer.info.memory.textures,
      calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles,
      files: net.length, kB: net.reduce((n, e) => n + e.encodedBodySize, 0) / 1024,
    };
  }, started);
  if (variant === 'B' && r.shownMs === null) errors.push('B: podrobná postava se neukázala');
  if (variant === 'A' && (r.shownMs !== null || r.files)) errors.push('A: podrobná postava se stahuje i bez přepínače');
  results[variant].push(r);
  console.log(variant, run + 1, JSON.stringify(r, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
  await context.close();
}

const median = (a) => { const s = a.filter((x) => x !== null).sort((x, y) => x - y); return s.length ? Math.round(s[Math.floor(s.length / 2)] * 10) / 10 : null; };
console.log('\nmedián', 'A (dnešní)', 'B (podrobná)');
for (const key of ['shownMs', 'swapMax', 'p50', 'p95', 'heapMB', 'geometries', 'textures', 'calls', 'triangles', 'files', 'kB'])
  console.log(key.padEnd(11), median(results.A.map((r) => r[key])), median(results.B.map((r) => r[key])));
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
