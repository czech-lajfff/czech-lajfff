// Profil snímků: rozpad CPU času po systémech, rAF vs. performance.now jitter, dlouhé snímky, GC (CDP tracing).
// Použití: GAME_URL=http://localhost:5181/ node tests/dev/profile.mjs [--quality=medium] [--seconds=15] [--trace=soubor.json]
import { startGame } from '../lib/start-game.mjs';
import { writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const SECONDS = Number(arg('seconds') ?? 15);
const where = arg('at') ?? 'old';
const PLACES = { old: [50.08745, 14.42095, Math.PI / 2], bridge: [50.08648, 14.41135, -Math.PI / 2], wenc: [50.08105, 14.42795, Math.PI * 0.8], drive: [50.0905, 14.4365, 0] };
// --at=drive: ohnisko jede 20 m/s z Florence na Smíchov (streaming dlaždic za jízdy, jako perf.mjs)
const DRIVE_TO = [50.0745, 14.4035];

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
const [lat, lon, yaw] = PLACES[where];
const [x, z] = toLocal(lat, lon);
await page.evaluate(({ x, z, yaw }) => {
  const g = window.game;
  g.time.seconds = 12 * 3600; g.city.weather.force('clear', 24, true);
  g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
}, { x, z, yaw });
await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 60_000 }).catch(() => {});
await page.waitForTimeout(4000);

// instrumentace: obalit update metody systémů
await page.evaluate(() => {
  const g = window.game;
  const P = (window.__prof = { frames: [], cur: null });
  const wrap = (obj, name, label) => {
    const f = obj[name];
    if (typeof f !== 'function') return;
    obj[name] = function (...a) {
      const t = performance.now();
      try { return f.apply(this, a); } finally { if (P.cur) P.cur[label] = (P.cur[label] ?? 0) + performance.now() - t; }
    };
  };
  const sys = { world: [g.world, 'update'], player: [g.player, 'update'], vehicles: [g.vehicles, 'update'], transit: [g.transitSys, 'update'], tramDriver: [g.tramDriver, 'update'],
    places: [g.places, 'update'], taxi: [g.taxi, 'update'], peds: [g.peds, 'update'], roads: [g.roads, 'update'], airport: [g.airport, 'update'], physics: [g.physics, 'update'],
    attractions: [g.attractions, 'update'], metro: [g.metro, 'update'], rig: [g.rig, 'update'], sky: [g.sky, 'update'], city: [g.city, 'update'], landmarks: [g.landmarks, 'update'],
    terrainFollow: [g.terrain, 'follow'], buildingsLod: [g.buildings, 'updateLod'], transitStatics: [g.transitSys, 'updateStatics'], roadsCull: [g.roads, 'updateCull'],
    bridgesVis: [g.bridges, 'updateVisibility'], pump: [g.terrain, 'pumpUploads'], render: [g.renderer, 'render'], hud: [g, 'updateHud'], interactions: [g, 'resolveInteractions'],
    minimap: [g.maps, 'drawMini'], detail: [g, 'updateDetail'],
    'tr.place': [g.transitSys, 'place'], 'tr.offerBoarding': [g.transitSys, 'offerBoarding'], 'tr.offerInfo': [g.transitSys, 'offerInfo'], 'tr.lineActive': [g.transitSys, 'lineActive'],
    'rd.traffic': [g.roads.traffic, 'update'], 'rd.nav': [g.roads.nav, 'update'], 'rd.courier': [g.roads.courier, 'update'],
    'phys.statics': [g.physics, 'rebuildStatics'], 'phys.simulate': [g.physics, 'simulate'], 'phys.draw': [g.physics, 'draw'], 'phys.activate': [g.physics, 'activate'], 'phys.load': [g.physics, 'loadRapier'] };
  for (const [label, [o, n]] of Object.entries(sys)) wrap(o, n, label);
  // posluchače dlaždic (onTileLoaded) zvlášť
  g.world.onTileLoaded.forEach((fn, i) => { g.world.onTileLoaded[i] = function (t) { const t0 = performance.now(); try { return fn(t); } finally { if (P.cur) P.cur['tile#' + i] = (P.cur['tile#' + i] ?? 0) + performance.now() - t0; } }; });
  g.world.onTileUnloaded.forEach((fn, i) => { g.world.onTileUnloaded[i] = function (t) { const t0 = performance.now(); try { return fn(t); } finally { if (P.cur) P.cur['untile#' + i] = (P.cur['untile#' + i] ?? 0) + performance.now() - t0; } }; });
  // GPU čas render() přes EXT_disjoint_timer_query_webgl2
  const gl = g.renderer.getContext();
  const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  P.gpu = []; const pending = [];
  if (tq) {
    const render = g.renderer.render;
    g.renderer.render = function (...a) {
      const q = gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      try { return render.apply(this, a); } finally { gl.endQuery(tq.TIME_ELAPSED_EXT); pending.push(q); }
    };
    P.pollGpu = () => {
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift();
        const ok = !gl.getParameter(tq.GPU_DISJOINT_EXT);
        if (ok && P.on) P.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
    };
  }
  const frame = g.frame;
  g.frame = function () {
    const c = { t0: performance.now() };
    P.cur = c;
    P.pollGpu?.();
    try { frame.call(this); } finally { c.cpu = performance.now() - c.t0; P.cur = null; c.calls = g.renderer.info.render.calls; c.tris = g.renderer.info.render.triangles; if (P.on) P.frames.push(c); }
  };
  // rAF timestamp (stejný pro všechny callbacky snímku)
  P.raf = [];
  const loop = (ts) => { if (P.on) P.raf.push(ts); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  P.long = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (P.on) P.long.push({ start: e.startTime, dur: e.duration }); }).observe({ type: 'longtask', buffered: false }); } catch {}
});

if (where === 'drive') {
  const [x1, z1] = toLocal(...DRIVE_TO);
  await page.evaluate(({ x0, z0, x1, z1 }) => { window.__drive = { x0, z0, x1, z1, len: Math.hypot(x1 - x0, z1 - z0), yaw: Math.atan2(x1 - x0, z1 - z0) }; }, { x0: x, z0: z, x1, z1 });
}
const trace = arg('trace');
const cdp = await page.context().newCDPSession(page);
const events = [];
if (trace) {
  cdp.on('Tracing.dataCollected', (e) => events.push(...e.value));
  await cdp.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'v8', 'v8.gc', 'disabled-by-default-devtools.timeline', 'blink', 'gpu', 'cc', 'viz', 'disabled-by-default-devtools.timeline.frame'] }, transferMode: 'ReportEvents' });
}
const cpuprof = process.argv.includes('--cpuprofile');
if (cpuprof) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await cdp.send('Profiler.start'); }
await page.keyboard.down('KeyW');
const res = await page.evaluate(async (seconds) => {
  const g = window.game, P = window.__prof;
  P.on = true;
  const t0 = performance.now();
  const dr = window.__drive;
  await new Promise((r) => { const s = () => {
    const t = (performance.now() - t0) / 1000;
    if (dr) { const k = Math.min(1, (t * 20) / dr.len); const x = dr.x0 + (dr.x1 - dr.x0) * k, z = dr.z0 + (dr.z1 - dr.z0) * k; g.player.pos.set(x, g.collision.groundAt(x, z).y, z); g.rig.yaw = dr.yaw; }
    else if (g.player.mode === 'foot') g.rig.yaw += (Math.PI * 2 / 8) / 60;
    if (t < seconds) requestAnimationFrame(s); else r(); }; requestAnimationFrame(s); });
  P.on = false;
  const mem = performance.memory ? { used: performance.memory.usedJSHeapSize } : null;
  return { frames: P.frames, raf: P.raf, long: P.long, mem, gpu: P.gpu };
}, SECONDS);
await page.keyboard.up('KeyW');
let profile = null;
if (cpuprof) profile = (await cdp.send('Profiler.stop')).profile;
if (trace) {
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.end');
  await done;
  writeFileSync(trace, JSON.stringify({ traceEvents: events }));
}

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p / 100 * s.length) - 1))] ?? 0; };
const F = res.frames;
const dNow = F.slice(1).map((f, i) => f.t0 - F[i].t0);
const dRaf = res.raf.slice(1).map((t, i) => t - res.raf[i]);
const cpu = F.map((f) => f.cpu);
const fmt = (a) => `p50 ${pct(a, 50).toFixed(2)}  p95 ${pct(a, 95).toFixed(2)}  p99 ${pct(a, 99).toFixed(2)}  max ${Math.max(...a).toFixed(1)}  >20 ms ${a.filter((v) => v > 20).length}  >33 ms ${a.filter((v) => v > 33).length}  (n=${a.length})`;
console.log(`místo ${where}, ${SECONDS} s`);
console.log('interval perf.now:', fmt(dNow));
console.log('interval rAF ts:  ', fmt(dRaf));
console.log('CPU snímku:       ', fmt(cpu));
if (res.gpu.length) console.log('GPU render():     ', fmt(res.gpu));
const keys = [...new Set(F.flatMap((f) => Object.keys(f)))].filter((k) => !['t0', 'cpu', 'calls', 'tris'].includes(k));
const rows = keys.map((k) => { const v = F.map((f) => f[k] ?? 0); return [k, v.reduce((a, b) => a + b, 0) / v.length, pct(v, 95), pct(v, 99), Math.max(...v)]; }).sort((a, b) => b[1] - a[1]);
console.log('\nsystém            ⌀ ms   p95    p99    max');
for (const [k, a, p95, p99, m] of rows) console.log(k.padEnd(16) + [a, p95, p99, m].map((v) => v.toFixed(2).padStart(7)).join(''));
// dlouhé snímky: co v nich trvalo
const longIdx = dNow.map((d, i) => [d, i + 1]).filter(([d, i]) => d > 20 || F[i - 1].cpu > 12);
console.log(`\ndlouhé intervaly (>20 ms) nebo CPU > 12 ms: ${longIdx.length}`);
for (const [d, i] of longIdx.slice(0, 25)) {
  const f = F[i - 1];
  const top = keys.map((k) => [k, f[k] ?? 0]).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ');
  console.log(`  ${d.toFixed(1)} ms (CPU předchozího ${f.cpu.toFixed(1)}; ${top})`);
}
console.log(`longtasks: ${res.long.length} ${res.long.slice(0, 10).map((l) => l.dur.toFixed(0)).join(',')}`);
console.log(`draw ⌀ ${(F.reduce((a, f) => a + f.calls, 0) / F.length).toFixed(0)} max ${Math.max(...F.map((f) => f.calls))}, tris max ${(Math.max(...F.map((f) => f.tris)) / 1000).toFixed(0)}k`);
if (profile) {
  // self-time po funkcích: celkově a ve snímcích s CPU > 12 ms (časy profilu jsou v µs od startu, P.frames v performance.now)
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const label = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
  const total = new Map(), inLong = new Map();
  await page.evaluate(() => performance.timeOrigin);
  // Profiler timestamps jsou monotónní µs; převod přes první/poslední snímek není přesný, proto bereme vzorky podle startTime+delta
  let ts = profile.startTime;
  const longF = F.filter((f) => f.cpu > 12).map((f) => [f.t0, f.t0 + f.cpu]);
  const t0prof = profile.startTime, t0frames = F[0].t0 * 1000; // zarovnání: první vzorek ≈ start měření
  for (let i = 0; i < profile.samples.length; i++) {
    ts += profile.timeDeltas[i];
    const n = byId.get(profile.samples[i]);
    const l = label(n);
    total.set(l, (total.get(l) ?? 0) + profile.timeDeltas[i] / 1000);
    const tf = (ts - t0prof + t0frames) / 1000;
    if (longF.some(([a, b]) => tf >= a - 1 && tf <= b + 1)) inLong.set(l, (inLong.get(l) ?? 0) + profile.timeDeltas[i] / 1000);
  }
  const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([l, v]) => `  ${v.toFixed(0).padStart(6)} ms  ${l}`).join('\n');
  console.log('\nCPU profil – self time celkem:\n' + top(total, 30));
  console.log(`\nCPU profil – self time v ${longF.length} snímcích s CPU > 12 ms (zarovnání přibližné):\n` + top(inLong, 20));
}
if (errors.length) console.log('chyby:\n  ' + errors.slice(0, 5).join('\n  '));
writeFileSync(arg('json') ?? '/dev/null', JSON.stringify({ dNow, dRaf, cpu }));
await browser.close();
