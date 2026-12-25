// Zásek po načtení silničního grafu (#89): od otevření stránky měří razítka rAF a v okamžiku, kdy se objeví
// window.game.roads.graph, vypíše délku toho snímku (zahrnuje úlohu s přípravou grafu a semaforů) a dlouhé úlohy
// hlavního vlákna (PerformanceObserver longtask) kolem něj. Funguje na main i na větvi (na main loadPerf chybí).
// Opakuje --runs× (stroj je sdílený), na konci souhrn a load average.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/roads-startup.mjs [--runs=3]
import { startGame } from '../lib/start-game.mjs';
import { loadavg } from 'node:os';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const RUNS = Number(arg('runs', 3));
const load = () => loadavg().map((v) => v.toFixed(2)).join(' ');
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality', 'medium'));

const browser = await launchBrowser();
const results = [];
const errors = [];
console.log(`load average na startu: ${load()}`);
for (let run = 0; run < RUNS; run++) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    const S = (window.__rs = { frames: [], long: [], graphAt: -1, graphFrame: -1 });
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) S.long.push({ t: e.startTime, ms: e.duration }); }).observe({ type: 'longtask', buffered: true });
    } catch { /* longtask nemusí být k dispozici */ }
    let last = -1;
    const tick = (t) => {
      if (last >= 0) S.frames.push({ t, dt: t - last });
      last = t;
      if (S.graphAt < 0 && window.game?.roads?.graph) { S.graphAt = t; S.graphFrame = S.frames.length - 1; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page, { ready: false });
  await page.waitForFunction(() => window.__rs.graphAt >= 0, null, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const S = window.__rs, f = S.frames[S.graphFrame];
    // dlouhé úlohy, které končí do 50 ms před snímkem s grafem (úloha s přípravou předchází rAF)
    const near = S.long.filter((l) => l.t + l.ms <= S.graphAt + 1 && l.t + l.ms >= S.graphAt - 50 - f.dt);
    const lp = window.game.roads.loadPerf ?? null;
    return { frameMs: f.dt, longMs: near.length ? Math.max(...near.map((l) => l.ms)) : 0, loadPerf: lp, graphAt: S.graphAt };
  });
  results.push(r);
  const lp = r.loadPerf;
  console.log(`běh ${run + 1}: snímek s grafem ${r.frameMs.toFixed(1)} ms, dlouhá úloha před ním ${r.longMs.toFixed(0)} ms`
    + (lp ? `, příprava ${lp.via} (dekódování ${lp.prep?.decode.toFixed(0)} ms, index ${lp.prep?.index.toFixed(0)} ms, semafory ${lp.prep?.signals.toFixed(0)} ms), hlavní vlákno ${lp.mainMs.toFixed(1)} ms (úlohy ${lp.steps?.map((v) => v.toFixed(1)).join(' + ')} ms, z toho ${lp.tileFrames ?? 0} s přechody dlaždic)` : ' (bez loadPerf: main)')
    + `, graf v ${(r.graphAt / 1000).toFixed(1)} s, load ${load()}`);
  await page.close();
}
const max = (k) => Math.max(...results.map((r) => r[k]));
console.log(`souhrn ${RUNS} běhů: nejdelší snímek s grafem ${max('frameMs').toFixed(1)} ms, nejdelší úloha ${max('longMs').toFixed(0)} ms`
  + (results[0].loadPerf ? `, hlavní vlákno max ${Math.max(...results.map((r) => r.loadPerf.mainMs)).toFixed(1)} ms, nejdelší úloha na hlavním vlákně ${Math.max(...results.map((r) => r.loadPerf.mainMaxMs ?? 0)).toFixed(1)} ms` : ''));
console.log(`load average na konci: ${load()}`);
console.log(errors.length ? `chyby v konzoli (${errors.length}):\n  ${[...new Set(errors)].join('\n  ')}` : 'bez chyb v konzoli');
await browser.close();
process.exit(errors.length ? 1 : 0);
