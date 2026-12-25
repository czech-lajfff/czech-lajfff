// Výkonová trasa: Staroměstské nám. → Karlův most → Malostranské nám. → Václavské nám. → průjezd (streaming
// dlaždic v rychlosti auta) → průlety letadlem nad centrem ve 150, 250 a 600 m → průlet nad okolím z jihozápadu. Poledne a jasno (počasí je jinak náhodné).
//
// Pro každý úsek: doba snímku z razítek rAF (p50/p95/p99, snímky > 20 ms a > 33 ms), interval startů callbacku
// (p95, informativně), CPU snímku (p50/p95/p99), GPU čas render() přes EXT_disjoint_timer_query_webgl2,
// draw cally a trojúhelníky hlavního průchodu (renderer.info) a zvlášť stínového průchodu. S --runs=N projede
// trasu N× ve stejné relaci a vypíše mediány po úsecích. Na konci vyhodnotí rozpočty z CLAUDE.md (pass/fail):
// doba snímku podle src/core/frameBudget.mjs (p95 ≤ cílová perioda + 0,5 ms, vynechané vsync ≤ 1 %, ze všech
// snímků úseku přes běhy), draw cally (centrum a průjezd) a trojúhelníky (centrum, průjezd, průlety).
//
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/perf.mjs [--quality=low|medium|high] [--seconds=6]
//            [--runs=3] [--json=soubor] [--only=center,drive,flights,region] [--hour=21] [--weather=rain]
//   --weather = clear (výchozí), cloudy, fog, rain, snow, wind: cena mraků a srážek
//   --hour = herní hodina na startu (výchozí 12, poledne; 21 = noc se světly aut a vzdáleným provozem)
//   --date = herní datum RRRR-MM-DD (výchozí dnešní; 2026-06-15 = léto se zahrádkami kaváren a olistěním)
//   výchozí Chrome s GPU (referenční iGPU Intel UHD 630, 1280×720); PW_SWIFTSHADER=1 = softwarově; PW_BROWSER=firefox = Firefox s GPU
// Na sdíleném stroji měř A/B proti main ve stejném čase (viz docs/PERF.md) a uváděj load average.
import { startGame } from '../lib/start-game.mjs';
import { writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { toLocal } from '../../tools/lib/proj.mjs';
import { frameBudget } from '../../src/core/frameBudget.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
const quality = arg('quality') ?? process.env.QUALITY ?? 'medium';
url.searchParams.set('quality', quality);
const SEGMENT_S = Number(arg('seconds') ?? 6);
const RUNS = Number(arg('runs') ?? 1);
// --only: jen část trasy (rychlé A/B jednoho úseku)
const ONLY = arg('only');
const HOUR = Number(arg('hour') ?? 12);
const DATE = arg('date')?.split('-').map(Number) ?? null;
const WEATHER = arg('weather') ?? 'clear';
const want = (part) => !ONLY || ONLY.split(',').includes(part);

// body trasy (WGS84) a směr pohledu na startu (rad, 0 = jih, π = sever)
const ROUTE = [
  { name: 'Staroměstské nám.', lat: 50.08745, lon: 14.42095, yaw: Math.PI / 2 },
  { name: 'Karlův most', lat: 50.08648, lon: 14.41135, yaw: -Math.PI / 2 },
  { name: 'Malostranské nám.', lat: 50.08805, lon: 14.40352, yaw: Math.PI },
  { name: 'Václavské nám.', lat: 50.08105, lon: 14.42795, yaw: Math.PI * 0.8 },
];
// průjezd: z Florence přes centrum na Smíchov rychlostí 20 m/s (72 km/h), přes hranice dlaždic
const DRIVE = { name: 'Průjezd 72 km/h', from: [50.0905, 14.4365], to: [50.0745, 14.4035], speed: 20 };
const load = () => loadavg().map((v) => v.toFixed(2)).join(' ');

// PW_BROWSER=firefox: Firefox z Playwrightu (bez WEBGL_multi_draw); PW_HEADED=1 = okno na X displeji
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const loadStart = load();
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
const env = await page.evaluate(([hour, weather, date]) => {
  const g = window.game;
  if (date) g.time.setDate(...date);
  g.time.seconds = hour * 3600; // výchozí poledne: stíny a plné osvětlení
  g.city.weather.force(weather, 48, true);
  const gl = g.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  // měření: CPU snímku (obalení Game.frame) a GPU čas render() (timer query, pokud je)
  const P = (window.__perf = { on: false, cpu: [], gpu: [], raf: [], cb: [], shadowCalls: 0, shadowTris: 0 });
  // renderer.info zahrnuje i stínový průchod; odečítáme jej od celku.
  const sm = g.renderer.shadowMap, smRender = sm.render.bind(sm), info = g.renderer.info;
  sm.render = function (...a) {
    const c0 = info.render.calls, t0 = info.render.triangles;
    smRender(...a);
    P.shadowCalls = info.render.calls - c0; P.shadowTris = info.render.triangles - t0;
  };
  const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending = [];
  if (tq) {
    const render = g.renderer.render;
    g.renderer.render = function (...a) {
      if (!P.on) return render.apply(this, a);
      const q = gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      try { return render.apply(this, a); } finally { gl.endQuery(tq.TIME_ELAPSED_EXT); pending.push(q); }
    };
  }
  const poll = () => {
    while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pending.shift();
      if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) P.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
  };
  const frame = g.frame;
  g.frame = function (t) {
    if (tq) poll();
    const t0 = performance.now();
    try { frame.call(this, t); } finally { if (P.on) { P.cpu.push(performance.now() - t0); P.cb.push(t0); } }
  };
  return { gpu: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), quality: g.settings.quality, pixelRatio: g.renderer.getPixelRatio(), timerQuery: !!tq };
}, [HOUR, WEATHER, DATE]);
console.log(`GPU: ${env.gpu}\nkvalita: ${env.quality}, pixel ratio ${env.pixelRatio}, hodina ${HOUR}, úsek ${SEGMENT_S} s, běhů ${RUNS}, GPU timer ${env.timerQuery ? 'ano' : 'ne'}\nload average na startu: ${loadStart}\n`);

/** změří úsek: kamera se otáčí dokola (pěšky), hráč jde vpřed; `move` = vlastní pohyb ohniska po snímcích */
const measure = (seconds, drive = null) => page.evaluate(async ({ seconds, drive }) => {
  const g = window.game, P = window.__perf;
  P.cpu = []; P.gpu = []; P.raf = []; P.cb = [];
  let maxCalls = 0, maxTris = 0, sumCalls = 0, n = 0, maxShadowCalls = 0, maxShadowTris = 0;
  const t0 = performance.now();
  P.on = true;
  await new Promise((res) => {
    // razítko rAF je pro všechny callbacky snímku stejné (funguje i pro starší verze hry bez razítka ve frame())
    const step = (ts) => {
      P.raf.push(ts);
      const t = (performance.now() - t0) / 1000;
      if (drive) {
        // ohnisko se posouvá po přímce (bez kolizí), kamera za ním
        const k = Math.min(1, (t * drive.speed) / drive.len);
        const x = drive.x0 + (drive.x1 - drive.x0) * k, z = drive.z0 + (drive.z1 - drive.z0) * k;
        g.player.pos.set(x, g.collision.groundAt(x, z).y, z);
        g.rig.yaw = drive.yaw;
      } else if (g.player.mode === 'foot') g.rig.yaw += (Math.PI * 2 / seconds) / 60;
      const r = g.renderer.info.render;
      const calls = r.calls - P.shadowCalls, triangles = r.triangles - P.shadowTris;
      maxCalls = Math.max(maxCalls, calls); maxTris = Math.max(maxTris, triangles); sumCalls += calls; n++;
      maxShadowCalls = Math.max(maxShadowCalls, P.shadowCalls); maxShadowTris = Math.max(maxShadowTris, P.shadowTris);
      if (t < seconds) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
  P.on = false;
  await new Promise((r) => setTimeout(r, 100)); // dočíst výsledky timer query
  g.renderer.render(g.scene, g.camera);
  const d = (a) => a.slice(1).map((v, i) => v - a[i]);
  return { frame: d(P.raf), callback: d(P.cb), cpu: P.cpu, gpu: P.gpu, avgCalls: sumCalls / n, maxCalls, maxTris, maxShadowCalls, maxShadowTris };
}, { seconds, drive });

const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const summarize = (name, m) => ({
  name,
  fps: 1000 / (m.frame.reduce((a, b) => a + b, 0) / Math.max(1, m.frame.length)),
  p50Ms: pct(m.frame, 50), p95Ms: pct(m.frame, 95), p99Ms: pct(m.frame, 99), maxMs: Math.max(0, ...m.frame),
  over20: m.frame.filter((v) => v > 20).length, over33: m.frame.filter((v) => v > 33.4).length, frames: m.frame.length,
  callbackP95Ms: pct(m.callback, 95),
  cpuP50Ms: pct(m.cpu, 50), cpuP95Ms: pct(m.cpu, 95), cpuP99Ms: pct(m.cpu, 99),
  gpuP50Ms: pct(m.gpu, 50), gpuP95Ms: pct(m.gpu, 95),
  avgCalls: m.avgCalls, maxCalls: m.maxCalls, maxTris: m.maxTris, maxShadowCalls: m.maxShadowCalls, maxShadowTris: m.maxShadowTris,
  intervals: m.frame,
});

const placeAt = async (p) => {
  const [x, z] = toLocal(p.lat, p.lon);
  await page.evaluate(({ x, z, yaw }) => {
    const g = window.game;
    if (g.vehicles.current) { const v = g.vehicles.current; v.airborne = false; v.speed = 0; v.vel?.set(0, 0, 0); g.vehicles.tryExit(); }
    g.player.spawn(x, z, yaw);
    g.rig.yaw = yaw; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { x, z, yaw: p.yaw });
  // načíst dlaždice v okolí (streaming)
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
};

const FLIGHTS = [150, 250, 600];
const flight = async (alt) => {
  const [lx, lz] = toLocal(50.0975, 14.4200);
  await page.evaluate(({ lx, lz, alt }) => {
    const g = window.game;
    const v = g.vehicles.current?.kind === 'plane' ? g.vehicles.current : g.vehicles.vehicles.find((v) => v.kind === 'plane');
    if (g.vehicles.current !== v) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
    v.heading = 0; // jih (+z)
    v.pos.set(lx, alt, lz);
    v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
    v.vel.set(0, 0, 50);
    v.airborne = true;
    v.throttle = 0.8;
    g.rig.target.copy(v.pos); g.rig.snap();
  }, { lx, lz, alt });
  await page.waitForTimeout(500);
  const r = summarize(`Průlet ${alt} m`, await measure(SEGMENT_S));
  const st = await page.evaluate(() => { const v = window.game.vehicles.current; return v ? { y: v.pos.y, airborne: v.airborne } : null; });
  if (!st?.airborne) console.log(`pozn.: letadlo na konci průletu ${alt} m neletělo`, JSON.stringify(st));
  // zpět na zem pro další úsek
  if (alt === FLIGHTS[FLIGHTS.length - 1]) await page.evaluate(() => { const g = window.game, v = g.vehicles.current; if (v) { v.vel.set(0, 0, 0); v.speed = 0; v.airborne = false; g.vehicles.tryExit(); } });
  return r;
};

// průlet 500 m nad okolím z jihozápadu (Hostivice, Řepy) k jihovýchodu s pohledem na Prahu (zástavba okolí, #32)
const regionFlight = async () => {
  await page.evaluate(() => {
    const g = window.game;
    const v = g.vehicles.current?.kind === 'plane' ? g.vehicles.current : g.vehicles.vehicles.find((v) => v.kind === 'plane');
    if (g.vehicles.current !== v) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
    const a = g.airport.airport, h = Math.PI * 0.75;
    const x = a.arrival.x + 2000, z = a.arrival.z + 5500, y = g.collision.groundAt(x, z, 1e4).y + 500;
    v.pos.set(x, y, z); v.heading = h; v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, h);
    v.vel.set(Math.sin(h) * 50, 0, Math.cos(h) * 50); v.airborne = true; v.throttle = 0.8; g.rig.target.copy(v.pos); g.rig.snap();
  });
  await page.waitForFunction(() => window.game.airport.buildings?.state === 'ready', null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const r = summarize('Průlet nad okolím', await measure(SEGMENT_S));
  await page.evaluate(() => { const g = window.game, v = g.vehicles.current; if (v) { v.vel.set(0, 0, 0); v.speed = 0; v.airborne = false; g.vehicles.tryExit(); } });
  return r;
};

const runs = [];
for (let run = 0; run < RUNS; run++) {
  const results = [];
  for (const p of want('center') ? ROUTE : []) {
    await placeAt(p);
    await page.keyboard.down('KeyW');
    results.push(summarize(p.name, await measure(SEGMENT_S)));
    await page.keyboard.up('KeyW');
  }
  // průjezd: ohnisko jede po přímce, dlaždice se načítají za jízdy
  if (want('drive')) {
    const [x0, z0] = toLocal(...DRIVE.from), [x1, z1] = toLocal(...DRIVE.to);
    await placeAt({ lat: DRIVE.from[0], lon: DRIVE.from[1], yaw: Math.atan2(x1 - x0, z1 - z0) });
    const drive = { x0, z0, x1, z1, len: Math.hypot(x1 - x0, z1 - z0), speed: DRIVE.speed, yaw: Math.atan2(x1 - x0, z1 - z0) };
    results.push(summarize(DRIVE.name, await measure(SEGMENT_S * 2, drive)));
  }
  // průlety letadlem: start nad Letnou směrem na jih přes centrum, nízko / střed / vysoko
  if (want('flights')) for (const alt of FLIGHTS) results.push(await flight(alt));
  if (want('region')) results.push(await regionFlight());
  runs.push(results);
}

// mediány po úsecích přes běhy
const med = (a) => pct(a, 50);
const results = runs[0].map((r, i) => {
  const out = { name: r.name };
  for (const k of Object.keys(r)) if (k !== 'name' && k !== 'intervals') out[k] = med(runs.map((x) => x[i][k]));
  // rozpočet doby snímku ze všech snímků úseku přes běhy
  out.budget = frameBudget({ intervals: runs.flatMap((x) => x[i].intervals) });
  return out;
});

const pad = (s, n) => String(s).padEnd(n);
const num = (v, d = 1, w = 6) => v.toFixed(d).padStart(w);
console.log(pad('úsek', 18) + '  FPS  p50   p95   p99  >20 >33 | cb95 | CPU p50  p95  p99 | GPU p50  p95 | draw ⌀ max  tris | stín draw tris');
for (const r of results) {
  console.log(pad(r.name, 18) + num(r.fps, 0, 5) + num(r.p50Ms, 1, 5) + num(r.p95Ms, 1) + num(r.p99Ms, 1) + String(r.over20).padStart(5) + String(r.over33).padStart(4)
    + ' |' + num(r.callbackP95Ms, 1, 5) + ' |' + num(r.cpuP50Ms, 1, 8) + num(r.cpuP95Ms, 1, 5) + num(r.cpuP99Ms, 1, 5)
    + ' |' + num(r.gpuP50Ms, 1, 8) + num(r.gpuP95Ms, 1, 5) + ' |' + num(r.avgCalls, 0, 7) + String(r.maxCalls).padStart(4) + `${(r.maxTris / 1000).toFixed(0)}k`.padStart(6)
    + ' |' + String(r.maxShadowCalls).padStart(10) + `${(r.maxShadowTris / 1000).toFixed(0)}k`.padStart(6));
}
// rozpočty (CLAUDE.md, kvalita medium): doba snímku podle frameBudget všude; draw cally hlavního průchodu
// ≤ 150 v centru a při průjezdu (cíl s rezervou ≤ 120, #30); trojúhelníky hlavního průchodu ≤ 400k všude
const DRAW_BUDGET = 150, DRAW_TARGET = 120, TRIS_BUDGET = 400_000;
const b0 = results[0].budget;
console.log(`\nrozpočet (perioda obnovy ${b0.periodMs.toFixed(2)} ms → cíl ${b0.targetMs.toFixed(2)} ms; p95 ≤ ${b0.p95LimitMs.toFixed(2)} ms, > ${(1.5 * b0.targetMs).toFixed(1)} ms ≤ 1 %; draw ≤ ${DRAW_BUDGET} (cíl ${DRAW_TARGET}); tris ≤ ${TRIS_BUDGET / 1000}k):`);
let fails = 0;
for (const r of results) {
  const ground = !r.name.startsWith('Průlet'); // centrum + průjezd
  const b = r.budget;
  const checks = [
    [`p95 ${b.p95Ms.toFixed(1)}`, b.p95Ok],
    [`vynechané ${b.missed}/${b.frames} (${(100 * b.missedFrac).toFixed(2)} %)`, b.missedOk],
    ...(ground ? [[`draw ${r.maxCalls}${r.maxCalls > DRAW_TARGET ? ' (nad cílem 120)' : ''}`, r.maxCalls <= DRAW_BUDGET]] : []),
    [`tris ${(r.maxTris / 1000).toFixed(0)}k`, quality !== 'medium' || r.maxTris <= TRIS_BUDGET],
  ];
  const ok = checks.every((c) => c[1]);
  if (!ok) fails++;
  console.log(`  ${pad(r.name, 18)} ${ok ? 'OK  ' : 'NE  '} ${checks.map(([t, o]) => (o ? t : `${t} ✗`)).join(', ')}`);
}
console.log(fails ? `rozpočet překročen v ${fails} úsecích` : 'rozpočet splněn ve všech úsecích');
const loadEnd = load();
console.log(`load average na konci: ${loadEnd}`);
if (errors.length) console.log('chyby v konzoli:\n  ' + errors.slice(0, 10).join('\n  '));
const json = arg('json');
const strip = (r) => { const { intervals, budget, ...rest } = r; return budget ? { ...rest, budget: { ...budget, intervals: undefined } } : rest; };
if (json) writeFileSync(json, JSON.stringify({ env, loadStart, loadEnd, runs: RUNS, results: results.map(strip), perRun: runs.map((x) => x.map(strip)) }, null, 2));
await browser.close();
