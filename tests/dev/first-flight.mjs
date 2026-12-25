// První průlet letadlem ve 150 m (jako úsek „Průlet 150 m“ v perf.mjs) s rozpisem dlouhých snímků: kolik času
// v nich zabralo volání WebGL (nahrání bufferů a textur, kompilace a linkování programů, čekání na stav programu),
// render() a načítání okolí (výšky, textura, zástavba, letiště). Slouží k hledání záseků při prvním letu (#39).
//
// S --profile zapne během prvního průletu CPU profiler (CDP) a pro každou dlouhou úlohu hlavního vlákna (> 25 ms)
// vypíše funkce s největším inkluzivním časem.
//
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/first-flight.mjs [--seconds=8] [--flights=2] [--profile] [--hour=21] [--settle=20]
//   PW_BROWSER=firefox [PW_HEADED=1] = Firefox (bez --profile)
//   --hour = herní hodina (výchozí 12; 21 = noční průlet se světly a vzdáleným provozem)
import { startGame } from '../lib/start-game.mjs';
import { loadavg } from 'node:os';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const SECONDS = Number(arg('seconds') ?? 8);
const FLIGHTS = Number(arg('flights') ?? 2);
const PROFILE = process.argv.includes('--profile');
const HOUR = Number(arg('hour') ?? 12);
/** --settle = sekundy na zemi po startu před prvním průletem (doběhne skládání vzdálených bloků jako v perf.mjs) */
const SETTLE = Number(arg('settle') ?? 0);
const load = () => loadavg().map((v) => v.toFixed(2)).join(' ');

// PW_BROWSER=firefox: Firefox z Playwrightu (bez WEBGL_multi_draw, bez CPU profilu); PW_HEADED=1 = okno na X displeji
const ff = process.env.PW_BROWSER === 'firefox';
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
console.log(`load average na startu: ${load()}`);
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page, { ready: false });
await page.waitForTimeout(1500);
const env = await page.evaluate((hour) => {
  const g = window.game;
  g.time.seconds = hour * 3600;
  g.city.weather.force('clear', 48, true);
  const gl = g.renderer.getContext();
  // události snímku: časy podle kategorie (ms) a počty
  const F = (window.__ff = { on: false, cur: null, frames: [] });
  const add = (k, ms, n = 1) => { const c = F.cur; if (!c) return; c.t[k] = (c.t[k] ?? 0) + ms; c.n[k] = (c.n[k] ?? 0) + n; };
  const wrap = (obj, name, key, size) => {
    const f = obj[name];
    if (typeof f !== 'function') return;
    obj[name] = function (...a) {
      const t0 = performance.now();
      try { return f.apply(this, a); } finally { add(key, performance.now() - t0, size ? size(a) : 1); }
    };
  };
  const bytes = (a) => { for (const x of a) if (x && x.byteLength !== undefined) return x.byteLength; return typeof a[1] === 'number' ? a[1] : 0; };
  for (const n of ['bufferData', 'bufferSubData']) wrap(gl, n, 'gl.buffer', bytes);
  for (const n of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'texSubImage3D']) wrap(gl, n, 'gl.texture');
  for (const n of ['compileShader', 'linkProgram']) wrap(gl, n, 'gl.compile');
  wrap(gl, 'getProgramParameter', 'gl.programParam');
  wrap(gl, 'getShaderParameter', 'gl.shaderParam');
  wrap(gl, 'getShaderInfoLog', 'gl.shaderLog');
  wrap(gl, 'getProgramInfoLog', 'gl.programLog');
  wrap(g.renderer, 'render', 'render');
  const ab = g.airport;
  wrap(ab.region, 'load', 'region.load');
  wrap(g.terrain, 'setRegion', 'terrain.setRegion');
  wrap(g.terrain, 'setRegionTexture', 'terrain.setRegionTexture');
  wrap(ab, 'onRegion', 'airport.onRegion');
  const instrumentBuildings = () => {
    wrap(ab.buildings, 'onReady', 'rb.onReady');
    wrap(ab.buildings, 'onTile', 'rb.onTile');
    wrap(ab.buildings, 'update', 'rb.update');
  };
  if (ab.buildings) instrumentBuildings();
  else ab.region.onReady.unshift(instrumentBuildings);
  // systémy snímku (kde se ztrácí CPU mimo render)
  for (const k of ['world', 'player', 'vehicles', 'transitSys', 'tramDriver', 'places', 'taxi', 'peds', 'stopPeople', 'roads', 'physics', 'attractions', 'trip', 'metro', 'rig', 'sky', 'city', 'landmarks', 'people']) if (g[k]) wrap(g[k], 'update', `${k}.update`);
  // načítání dlaždic po krocích: dekódování, posluchači (číslo = pořadí v onTileLoaded), uvolnění, LOD1
  const listeners = g.world.onTileLoaded.map((f, i) => `${i}: ${f.toString().replace(/\s+/g, ' ').slice(0, 90)}`);
  wrap(g.world, 'apply', 'tile.decode');
  for (const [list, key] of [['onTileLoaded', 'tile.load'], ['onTileUnloaded', 'tile.unload'], ['onLodTile', 'tile.lod']]) {
    g.world[list].forEach((fn, i) => { g.world[list][i] = (...a) => { const t0 = performance.now(); try { return fn(...a); } finally { add(`${key}${i}`, performance.now() - t0); } }; });
  }
  wrap(g, 'updateDetail', 'updateDetail');
  wrap(g, 'resolveInteractions', 'interactions');
  wrap(g, 'updateHud', 'hud');
  wrap(g.buildings, 'updateLod', 'buildings.updateLod');
  wrap(g.landmarks, 'updateLod', 'landmarks.updateLod');
  wrap(g.terrain, 'follow', 'terrain.follow');
  wrap(g.terrain, 'pumpUploads', 'terrain.pumpUploads');
  wrap(g.transitSys, 'updateStatics', 'transit.updateStatics');
  wrap(g.bridges, 'updateVisibility', 'bridges.updateVisibility');
  wrap(g.roads, 'updateCull', 'roads.updateCull');
  const frame = g.frame;
  g.frame = function (t) {
    const t0 = performance.now();
    try { frame.call(this, t); } finally { add('frame', performance.now() - t0); }
  };
  let last = 0;
  let known = new Set(g.renderer.info.programs);
  const step = (ts) => {
    if (F.on) {
      const progs = g.renderer.info.programs, fresh = progs.filter((p) => !known.has(p)).map((p) => p.name || p.cacheKey.slice(0, 40));
      known = new Set(progs);
      const buildings = ab.buildings;
      const build = buildings?.build;
      const state = (buildings?.state ?? 'idle') + (build ? ` ${build.ci}/${build.chunks.length}` : '');
      if (F.cur) F.frames.push({ dt: ts - last, ...F.cur, programs: progs.length, fresh, rb: state, region: ab.region.state, at: performance.now() - (F.t0 ??= performance.now()) });
      F.cur = { t: {}, n: {} };
    } else F.cur = null;
    last = ts;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return { listeners, gpu: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), programs: g.renderer.info.programs.length, warmupMs: g.loadStats.warmupMs };
}, HOUR);
console.log(`posluchači dlaždic (tile.loadN):\n  ${env.listeners.join('\n  ')}`);
console.log(`GPU: ${env.gpu}, hodina ${HOUR}, programů po načtení ${env.programs}, předkompilace ${env.warmupMs.toFixed(0)} ms`);

/** dlouhé úlohy z CPU profilu: souvislé běhy vzorků mimo (idle)/(program), u každé funkce inkluzivní čas */
function printTasks(prof) {
  const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of prof.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const idle = (n) => ['(idle)', '(program)', '(garbage collector)'].includes(n.callFrame.functionName) && n.callFrame.functionName !== '(garbage collector)';
  const label = (n) => { const cf = n.callFrame; const file = cf.url.split('/').pop()?.split('?')[0] ?? ''; return `${cf.functionName || '(anon)'}${file ? ` ${file}:${cf.lineNumber + 1}` : ''}`; };
  let run = null;
  const tasks = [];
  let t = prof.startTime;
  for (let i = 0; i < prof.samples.length; i++) {
    t += prof.timeDeltas[i];
    const n = byId.get(prof.samples[i]);
    if (idle(n)) { if (run) { tasks.push(run); run = null; } continue; }
    if (!run) run = { t0: t, t1: t, incl: new Map(), self: new Map(), n: 0 };
    run.t1 = t; run.n++;
    const dt = prof.timeDeltas[i + 1] ?? 250;
    run.self.set(label(n), (run.self.get(label(n)) ?? 0) + dt);
    const seen = new Set();
    for (let id = n.id; id !== undefined; id = parent.get(id)) {
      const l = label(byId.get(id));
      if (seen.has(l) || l.startsWith('(root)')) continue;
      seen.add(l);
      run.incl.set(l, (run.incl.get(l) ?? 0) + dt);
    }
  }
  if (run) tasks.push(run);
  const long = tasks.filter((r) => r.t1 - r.t0 > 25000);
  console.log(`\nCPU profil prvního průletu: ${long.length} úloh > 25 ms`);
  for (const r of long) {
    const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([l, v]) => `${(v / 1000).toFixed(1)} ${l}`).join('\n      ');
    console.log(`  +${((r.t0 - prof.startTime) / 1000).toFixed(0)} ms, ${((r.t1 - r.t0) / 1000).toFixed(1)} ms\n    inkluzivně:\n      ${top(r.incl, 18)}\n    vlastní:\n      ${top(r.self, 6)}`);
  }
}

const [lx, lz] = toLocal(50.0975, 14.4200);
if (SETTLE) await page.waitForTimeout(SETTLE * 1000);
console.log(`vzdálené bloky: ${await page.evaluate(() => (window.game.world.lodDone ? 'složené' : `ve frontě ${window.game.world.lodPending}`))}`);
const cdp = PROFILE && !ff ? await page.context().newCDPSession(page) : null;
if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); }
for (let f = 0; f < FLIGHTS; f++) {
  if (cdp && f === 0) await cdp.send('Profiler.start');
  await page.evaluate(({ lx, lz }) => {
    const g = window.game;
    const v = g.vehicles.current?.kind === 'plane' ? g.vehicles.current : g.vehicles.vehicles.find((v) => v.kind === 'plane');
    window.__ff.frames = []; window.__ff.t0 = undefined; window.__ff.on = true;
    if (g.vehicles.current !== v) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
    v.heading = 0; v.pos.set(lx, 150, lz);
    v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
    v.vel.set(0, 0, 50); v.airborne = true; v.throttle = 0.8;
    g.rig.target.copy(v.pos); g.rig.snap();
  }, { lx, lz });
  await page.waitForTimeout(500 + SECONDS * 1000);
  const frames = await page.evaluate(() => { const F = window.__ff; F.on = false; return F.frames; });
  if (cdp && f === 0) printTasks((await cdp.send('Profiler.stop')).profile);
  const long = frames.filter((x) => x.dt > 25);
  for (const x of frames) if (x.fresh.length && x.dt <= 25) console.log(`  (nové programy v krátkém snímku: ${x.fresh.join(', ')})`);
  console.log(`\nprůlet ${f + 1}: ${frames.length} snímků, > 25 ms: ${long.length} (${(100 * long.length / Math.max(1, frames.length)).toFixed(2)} %), programů ${frames.at(-1)?.programs}`);
  const fmt = (o, n) => Object.entries(o).filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(1)}${n[k] > 1 ? `×${n[k]}` : ''}`).join(', ');
  frames.forEach((x, i) => { if (x.dt > 25) console.log(`  #${i} @${x.at.toFixed(0)} ms ${x.dt.toFixed(1)} ms [okolí ${x.region}, zástavba ${x.rb}, programů ${x.programs}]: ${fmt(x.t, x.n)}${x.fresh.length ? ` | nové programy: ${x.fresh.join(', ')}` : ''}`); });
  // shrnutí celého průletu
  const sum = {}, cnt = {};
  for (const x of frames) for (const k of Object.keys(x.t)) { sum[k] = (sum[k] ?? 0) + x.t[k]; cnt[k] = (cnt[k] ?? 0) + x.n[k]; }
  console.log(`  celkem: ${fmt(sum, cnt)}`);
  console.log(`  volání compileShader/linkProgram: ${cnt['gl.compile'] ?? 0}`);
  // zpět na zem
  await page.evaluate(() => { const g = window.game, v = g.vehicles.current; if (v) { v.vel.set(0, 0, 0); v.speed = 0; v.airborne = false; g.vehicles.tryExit(); } });
  await page.waitForTimeout(1500);
}
console.log(`\nload average na konci: ${load()}`);
if (errors.length) { console.log('chyby v konzoli:'); for (const e of errors) console.log('  ' + e); }
await browser.close();
