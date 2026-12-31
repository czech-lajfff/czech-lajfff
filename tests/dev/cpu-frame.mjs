// Procesorový čas snímku po systémech bez vlivu vykreslovače: volání kreslení WebGL se zahazují, takže softwarové GPU
// nebrzdí hlavní vlákno a `render` ukazuje jen práci JavaScriptu a volání ovladače. O době GPU neříká nic.
// Snímky se krokují přes `game.stepFrame` (pevný krok 1/60 s, semínko náhody), verze se střídají A B B A na stejném stroji.
//
// Použití (sestavení s čitelnými jmény: `npx vite build --minify false --outDir /tmp/a`):
//   node tests/dev/cpu-frame.mjs --dist=main:/tmp/a --dist=vetev:/tmp/b [--runs=2] [--quality=medium] [--at=old,drive,air150]
//     [--frames=600] [--date=2026-12-15] [--hour=12] [--weather=clear] [--top=16] [--json=soubor.json]
//     [--profile]  self time funkcí (CDP, jen Chromium)     [--alloc]  alokace po funkcích na snímek (CDP, jen Chromium)
//     [--layers]   draw cally a trojúhelníky po vrstvách a průchodech, materiály hledající program znovu každý snímek
//     [--blocks=50]  obě sestavení otevřená naráz, střídají se po blocích N snímků A B B A: výkyvy sdíleného stroje dopadnou
//                  na obě stejně; vypíše i medián rozdílů dvojic bloků (jen Firefox, bez --layers, --profile a --alloc)
//     [--draw]     kreslení nezahazovat                      [--query=multidraw=0]  další parametry adresy
//   PW_BROWSER=firefox funguje také (bez --profile a --alloc).
import { createReadStream, existsSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { toLocal } from '../../tools/lib/proj.mjs';
import { engine, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const args = (k) => process.argv.filter((a) => a.startsWith(`--${k}=`)).map((a) => a.slice(k.length + 3));
const arg = (k, d) => args(k)[0] ?? d;
const flag = (k) => process.argv.includes(`--${k}`);
const quality = arg('quality', 'medium'), FRAMES = Number(arg('frames', 600)), RUNS = Number(arg('runs', 2)), TOP = Number(arg('top', 16));
const date = arg('date', '2026-12-15').split('-').map(Number), hour = Number(arg('hour', 12)), weather = arg('weather', 'clear');
const dists = args('dist').map((d) => { const i = d.indexOf(':'); return { name: d.slice(0, i), dir: d.slice(i + 1) }; });
if (!dists.length) throw new Error('chybí --dist=jméno:adresář');
if (args('blocks').length && (dists.length !== 2 || flag('layers') || flag('profile') || flag('alloc'))) throw new Error('--blocks potřebuje dvě sestavení a neumí --layers, --profile ani --alloc');
// Chromium druhé, zakryté okno brzdí: okolí se v něm nenačte a porovnávaly by se různé scény (chybí většina draw callů)
if (args('blocks').length && engine === 'chromium') throw new Error('--blocks umí jen Firefox, v Chromiu měř střídavými běhy (--runs)');
if (engine !== 'chromium' && (flag('profile') || flag('alloc'))) throw new Error('--profile a --alloc umí jen Chromium');

// [lat, lon, natočení, výška letadla, cíl přesunu, rychlost přesunu m/s (20)]
const PLACES = {
  old: [50.08745, 14.42095, Math.PI / 2], bridge: [50.08648, 14.41135, -Math.PI / 2], mala: [50.0883, 14.4043, -1],
  wenc: [50.08105, 14.42795, Math.PI * 0.8], manes: [50.08933, 14.41343, -1.86], letna: [50.0955, 14.4165, 0], petrin: [50.0835, 14.3985, 1.2],
  drive: [50.0905, 14.4365, 0, 0, [50.0745, 14.4035]],
  // chůze centrem: Staroměstské náměstí, Václavské náměstí, nábřeží u Národního divadla
  walkOld: [50.0875, 14.421, 0, 0, [50.0869, 14.4232], 1.5], walkWenc: [50.0815, 14.4272, 0, 0, [50.0800, 14.4293], 1.5],
  walkQuay: [50.0826, 14.4133, 0, 0, [50.0801, 14.4138], 1.5],
  air150: [50.0975, 14.42, 0, 150], air250: [50.0975, 14.42, 0, 250], air600: [50.0975, 14.42, 0, 600],
};
const places = arg('at', 'old,wenc,drive,air150').split(',');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
/** statický server s izolací původu: `performance.now()` má pak rozlišení 5 µs místo 100 µs */
function serve(dir) {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    let file = join(dir, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cache-Control': 'no-store' };
    if (!existsSync(file)) { res.writeHead(404, headers); res.end(); return; }
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': statSync(file).size });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

/** běží před skripty stránky: semínko náhody a zahazování kreslení */
function prepare({ draw }) {
  let s = 0x2f6e2b1;
  window.__seed = (v) => { s = v; };
  Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  if (draw) return;
  const p = WebGL2RenderingContext.prototype, none = () => {};
  for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer', 'generateMipmap']) p[n] = none;
  const get = p.getExtension;
  p.getExtension = function (n) {
    const e = get.call(this, n);
    if (e && n === 'WEBGL_multi_draw') for (const k of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) e[k] = none;
    return e;
  };
}

/** obalí metody systémů volané ze snímku; čas vnořené měřené metody se odečítá od nadřazené */
function instrument() {
  const g = window.game, P = (window.__cpu = { on: false, stack: [], cur: null, frames: [] });
  const NAMES = ['update', 'updateLod', 'updateStatics', 'updateCull', 'updateVisibility', 'updateLight', 'updateDoors', 'updateView', 'pump', 'pumpUploads', 'follow', 'render', 'drawMini', 'frame', 'end', 'beginMoving', 'simulate', 'place', 'pose', 'onBeforeRender'];
  const seen = new WeakSet();
  const wrap = (o, n, label) => {
    const f = o[n];
    if (typeof f !== 'function' || f.__cpu) return;
    const w = function (...a) {
      if (!P.cur) return f.apply(this, a);
      const e = { t: performance.now(), child: 0 };
      P.stack.push(e);
      try { return f.apply(this, a); } finally {
        const d = performance.now() - e.t;
        P.stack.pop();
        if (P.stack.length) P.stack[P.stack.length - 1].child += d;
        P.cur[label] = (P.cur[label] ?? 0) + d - e.child;
      }
    };
    w.__cpu = true;
    o[n] = w;
  };
  const visit = (o, label, depth) => {
    if (!o || typeof o !== 'object' || seen.has(o) || ArrayBuffer.isView(o) || Array.isArray(o) || o instanceof Element || o instanceof Map || o instanceof Set) return;
    if (o.isObject3D || o.isMaterial || o.isBufferGeometry || o.isTexture || o === g) return;
    seen.add(o);
    for (const n of NAMES) if (typeof o[n] === 'function') wrap(o, n, n === 'update' ? label : `${label}.${n}`);
    if (depth > 0) for (const k of Object.keys(o)) { let v; try { v = o[k]; } catch { continue; } visit(v, `${label}.${k}`, depth - 1); }
  };
  for (const k of Object.keys(g)) visit(g[k], k, 0);
  for (const k of ['roads', 'city', 'transitSys', 'attractions', 'peds', 'maps', 'airport', 'physics', 'sky', 'landmarks', 'vehicles', 'places', 'view', 'water']) if (g[k]) for (const j of Object.keys(g[k])) visit(g[k][j], `${k}.${j}`, 0);
  for (const n of ['updateHud', 'resolveInteractions', 'updateDetail', 'updateSeason', 'updateBeams', 'applyViewLighting', 'touchContext']) wrap(g, n, `game.${n}`);
  g.world.onTileLoaded.forEach((f, i, a) => { const o = { f }; wrap(o, 'f', `dlaždice#${i}`); a[i] = o.f; });
}

/** součty kreslení po vrstvách a průchodech a materiály, kvůli kterým three.js znovu hledá program (`getProgram`) */
function countLayers() {
  const g = window.game, r = g.renderer, L = (window.__layers = { on: false, rows: {}, programs: {} });
  const label = new Map();
  for (const [sk, sys] of Object.entries(g)) {
    if (!sys || typeof sys !== 'object') continue;
    if (sys.isObject3D) label.set(sys, sk);
    else for (const [fk, v] of Object.entries(sys)) if (v?.isObject3D && !label.has(v)) label.set(v, `${sk}.${fk}`);
  }
  const nameOf = (o) => { for (let p = o; p && p !== g.scene; p = p.parent) { const n = p.name || label.get(p); if (n) return n.replace(/[-\d,.]{2,}/g, '*'); } return o.type; };
  const seen = new WeakSet();
  let now = '';
  const orig = r.renderBufferDirect;
  r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    if (!L.on) return orig.call(this, camera, scene, geometry, material, object, group);
    const pass = camera.isOrthographicCamera ? (r.getRenderTarget() && camera.right > 5 ? `stín ${Math.round(camera.right)}` : 'obraz') : camera === g.camera ? 'hlavní' : 'zrcadlo';
    const layer = nameOf(object);
    if (!seen.has(material)) {
      seen.add(material);
      const key = material.customProgramCacheKey;
      material.customProgramCacheKey = function () { if (L.on) { L.programs[now] = (L.programs[now] ?? 0) + 1; } return key.call(this); };
    }
    now = `${layer} | ${object.type}${object.isInstancedMesh ? '[inst]' : ''} | ${material.name || material.type}${material.transparent ? ' průhl.' : ''}${material.side === 2 ? ' obě strany' : ''} | ${pass}`;
    const c = r.info.render.calls, t = r.info.render.triangles, at = performance.now();
    orig.call(this, camera, scene, geometry, material, object, group);
    const row = L.rows[`${pass.padEnd(9)} ${layer}`] ??= [0, 0, 0];
    row[2] += performance.now() - at;
    row[0] += r.info.render.calls - c; row[1] += r.info.render.triangles - t;
  };
  // výběr instancí a plány kreslení dávek běží před renderBufferDirect
  L.prep = {}; L.gl = {}; L.glMs = {};
  let proto = null;
  g.scene.traverse((o) => { if (!proto && o.isBatchedMesh) { proto = o; while (proto && !Object.hasOwn(proto, 'setMatrixAt')) proto = Object.getPrototypeOf(proto); } });
  for (const n of ['onBeforeRender', 'onBeforeShadow']) {
    const f = proto?.[n];
    if (f) proto[n] = function (...a) {
      if (!L.on || L.inside) return f.apply(this, a);
      const at = performance.now(), k = `${n === 'onBeforeShadow' ? 'stín  ' : 'hlavní'} ${nameOf(this)}`;
      L.inside = true;
      try { return f.apply(this, a); } finally { L.inside = false; L.prep[k] = (L.prep[k] ?? 0) + performance.now() - at; }
    };
  }
  const gl = r.getContext();
  for (const n in gl) {
    if (typeof gl[n] !== 'function' || n === 'getContextAttributes') continue;
    const f = gl[n];
    gl[n] = function (...a) {
      if (!L.on) return f.apply(this, a);
      const at = performance.now();
      try { return f.apply(this, a); } finally { L.gl[n] = (L.gl[n] ?? 0) + 1; L.glMs[n] = (L.glMs[n] ?? 0) + performance.now() - at; }
    };
  }
}

async function openPage(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  await page.addInitScript(prepare, { draw: flag('draw') });
  const url = new URL(base);
  url.searchParams.set('quality', quality);
  for (const [k, v] of new URLSearchParams(arg('query', ''))) url.searchParams.set(k, v);
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.evaluate(({ date, hour, weather }) => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = hour * 3600; g.city.weather.force(weather, 999, true);
  }, { date, hour, weather });
  await page.evaluate(instrument);
  await page.evaluate(() => { // stepFrame zastaví smyčku hry: mezi měřeními ji krokuje tahle
    window.__idle = true;
    const loop = () => { if (window.__idle) window.game.stepFrame(1000 / 60); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  return { page, errors };
}

async function place(page, name) {
  const [lat, lon, yaw, alt, to, speed = 20] = PLACES[name];
  const [x, z] = toLocal(lat, lon), end = to ? toLocal(...to) : null;
  await page.evaluate(({ x, z, yaw, alt, end, hour, speed }) => {
    const g = window.game;
    if (g.vehicles.current) { const v = g.vehicles.current; v.airborne = false; v.speed = 0; v.vel?.set(0, 0, 0); g.vehicles.tryExit(); }
    window.__seed(12345);
    g.time.seconds = hour * 3600;
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
    if (alt) {
      const v = g.vehicles.vehicles.find((o) => o.kind === 'plane');
      g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v);
      v.heading = 0; v.pos.set(x, alt, z); v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
      v.vel.set(0, 0, 50); v.airborne = true; v.throttle = 0.8; g.rig.target.copy(v.pos); g.rig.snap();
    }
    const yaw1 = end ? Math.atan2(end[0] - x, end[1] - z) : 0, len = end ? Math.hypot(end[0] - x, end[1] - z) : 1;
    let n = 0;
    window.__move = () => {
      n++;
      if (end) {
        const k = Math.min(1, n * (speed / 60) / len), px = x + (end[0] - x) * k, pz = z + (end[1] - z) * k;
        g.player.pos.set(px, g.collision.groundAt(px, pz).y, pz); g.rig.yaw = yaw1;
      } else if (!alt) g.rig.yaw = yaw + n * Math.PI * 2 / 600; // otočka dokola za 10 s
    };
  }, { x, z, yaw, alt: alt ?? 0, end, hour, speed });
  if (!alt) await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600); }, null, { timeout: 60_000 * T }).catch(() => console.log(`  ${name}: okolí se nenačetlo celé`));
  if (!alt) await page.waitForTimeout(6000); // dostavba okolí, postavy a modely Ultra
}

/** N snímků v tempu rAF; `measure` zapisuje časy */
const run = (page, frames, measure) => page.evaluate(async ({ frames, measure }) => {
  const g = window.game, P = window.__cpu;
  P.frames = [];
  window.__idle = false;
  let calls = 0, tris = 0, maxCalls = 0, maxTris = 0;
  for (let i = 0; i < frames; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    window.__move();
    const c = {};
    P.cur = measure ? c : null;
    const t = performance.now();
    g.stepFrame(1000 / 60);
    const d = performance.now() - t;
    P.cur = null;
    if (!measure) continue;
    P.frames.push([d, c]);
    const r = g.renderer.info.render;
    calls += r.calls; tris += r.triangles; maxCalls = Math.max(maxCalls, r.calls); maxTris = Math.max(maxTris, r.triangles);
  }
  window.__idle = true;
  return { frames: P.frames, calls: calls / frames, tris: tris / frames, maxCalls, maxTris };
}, { frames, measure });

const label = (f) => `${f.functionName || '(anon)'} ${f.url.split('/').pop().replace(/-[\w-]{8}\.js$/, '')}:${f.lineNumber + 1}`;
function profileRows(profile, frames) {
  const by = new Map(profile.nodes.map((n) => [n.id, label(n.callFrame)])), m = new Map();
  profile.samples.forEach((id, i) => m.set(by.get(id), (m.get(by.get(id)) ?? 0) + profile.timeDeltas[i] / 1000 / frames));
  return [...m].sort((a, b) => b[1] - a[1]);
}
function allocRows(profile, frames) {
  const m = new Map();
  const walk = (n) => { const b = n.selfSize; if (b) m.set(label(n.callFrame), (m.get(label(n.callFrame)) ?? 0) + b / 1024 / frames); n.children.forEach(walk); };
  walk(profile.head);
  return [...m].sort((a, b) => b[1] - a[1]);
}

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)] ?? 0; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const results = Object.fromEntries(dists.map((d) => [d.name, Object.fromEntries(places.map((p) => [p, []]))]));
const servers = await Promise.all(dists.map((d) => serve(d.dir)));
const order = Array.from({ length: RUNS }, (_, r) => (r % 2 ? [...dists.keys()].reverse() : [...dists.keys()])).flat();
const BLOCK = Number(arg('blocks', 0)), pairs = Object.fromEntries(places.map((p) => [p, []]));
if (BLOCK) {
  const open = [];
  for (const s of servers) { const browser = await launchBrowser({ firefoxUserPrefs: { 'privacy.reduceTimerPrecision': false } }); open.push({ browser, ...(await openPage(browser, s.url)) }); }
  const idle = (o, on) => o.page.evaluate((v) => { window.__idle = v; }, on);
  for (const o of open) await idle(o, false);
  for (const name of places) {
    for (const o of open) { await idle(o, true); await place(o.page, name); await run(o.page, 60, false); await idle(o, false); }
    const sum = open.map(() => ({ frames: [], calls: 0, tris: 0, maxCalls: 0, maxTris: 0 })), blocks = Math.round(FRAMES * RUNS / BLOCK);
    for (let b = 0; b < blocks; b++) {
      const got = [];
      for (const i of b % 2 ? [1, 0] : [0, 1]) {
        const r = await run(open[i].page, BLOCK, true), t = sum[i];
        await idle(open[i], false);
        t.frames.push(...r.frames); t.calls += r.calls / blocks; t.tris += r.tris / blocks; t.maxCalls = Math.max(t.maxCalls, r.maxCalls); t.maxTris = Math.max(t.maxTris, r.maxTris);
        got[i] = mean(r.frames.map((f) => f[0]));
      }
      pairs[name].push(got);
    }
    sum.forEach((r, i) => { r.errors = open[i].errors.splice(0); if (r.errors.length) console.log(`chyby ${dists[i].name}: ${r.errors.slice(0, 2).join(' | ')}`); results[dists[i].name][name].push(r); });
    console.log(`${name}: ${blocks} dvojic bloků`);
  }
  for (const o of open) await o.browser.close();
}
for (const i of BLOCK ? [] : order) {
  const browser = await launchBrowser({ firefoxUserPrefs: { 'privacy.reduceTimerPrecision': false } });
  const { page, errors } = await openPage(browser, servers[i].url);
  for (const name of places) {
    await place(page, name);
    await run(page, 60, false);
    const r = await run(page, FRAMES, true);
    r.errors = errors.splice(0);
    if (flag('layers')) {
      await page.evaluate(countLayers);
      await place(page, name);
      await page.evaluate(() => { window.__layers.rows = {}; window.__layers.programs = {}; window.__layers.prep = {}; window.__layers.gl = {}; window.__layers.glMs = {}; window.__layers.on = true; });
      await run(page, FRAMES, false);
      r.layers = await page.evaluate((n) => { const L = window.__layers; L.on = false; const per = (o) => Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? [v[0] / n, v[1] / n / 1000, v[2] / n] : v / n]); return { rows: per(L.rows), programs: per(L.programs), prep: per(L.prep), gl: per(L.gl), glMs: per(L.glMs) }; }, FRAMES);
    }
    if (flag('profile') || flag('alloc')) {
      const cdp = await page.context().newCDPSession(page);
      if (flag('profile')) {
        await place(page, name);
        await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
        await run(page, FRAMES, false);
        r.self = profileRows((await cdp.send('Profiler.stop')).profile, FRAMES).slice(0, 60);
      }
      if (flag('alloc')) {
        await place(page, name);
        await cdp.send('HeapProfiler.enable');
        await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
        await run(page, FRAMES, false);
        r.alloc = allocRows((await cdp.send('HeapProfiler.stopSampling')).profile, FRAMES);
      }
      await cdp.detach();
    }
    results[dists[i].name][name].push(r);
    const t = r.frames.map((f) => f[0]);
    console.log(`${dists[i].name} ${name}: CPU ⌀ ${mean(t).toFixed(2)} p50 ${pct(t, 50).toFixed(2)} p95 ${pct(t, 95).toFixed(2)} max ${Math.max(...t).toFixed(1)} ms, draw ⌀ ${r.calls.toFixed(0)} max ${r.maxCalls}, tris ⌀ ${(r.tris / 1000).toFixed(0)}k max ${(r.maxTris / 1000).toFixed(0)}k${r.errors.length ? `, chyby: ${r.errors.slice(0, 2).join(' | ')}` : ''}`);
  }
  await browser.close();
}
servers.forEach((s) => s.server.close());

const f2 = (v) => v.toFixed(2).padStart(8);
for (const name of places) {
  console.log(`\n=== ${name} (${quality}, ${engine}, ${FRAMES} snímků × ${RUNS}; bez kreslení, neměří GPU) ===`);
  console.log(''.padEnd(34) + dists.map((d) => d.name.slice(0, 14).padStart(15)).join(''));
  const F = dists.map((d) => results[d.name][name].flatMap((r) => r.frames));
  const line = (n, vals) => console.log(n.padEnd(34) + vals.map((v) => f2(v).padStart(15)).join('') + (vals.length === 2 && vals[0] ? `  ${((vals[1] / vals[0] - 1) * 100).toFixed(0)} %` : ''));
  if (pairs[name].length) {
    const d = pairs[name].map(([a, b]) => (b / a - 1) * 100);
    console.log(`medián rozdílu dvojic bloků: ${pct(d, 50).toFixed(1)} % (kvartily ${pct(d, 25).toFixed(1)} až ${pct(d, 75).toFixed(1)} %), ${dists[1].name} rychlejší v ${d.filter((v) => v < 0).length} z ${d.length}`);
  }
  line('CPU snímku ⌀', F.map((x) => mean(x.map((f) => f[0]))));
  for (const p of [50, 95, 99]) line(`CPU snímku p${p}`, F.map((x) => pct(x.map((f) => f[0]), p)));
  line('snímky > 12 ms [%]', F.map((x) => 100 * x.filter((f) => f[0] > 12).length / x.length));
  line('draw cally ⌀', dists.map((d) => mean(results[d.name][name].map((r) => r.calls))));
  line('trojúhelníky ⌀ [tis.]', dists.map((d) => mean(results[d.name][name].map((r) => r.tris / 1000))));
  if (flag('alloc')) line('alokace [kB/snímek]', dists.map((d) => mean(results[d.name][name].map((r) => r.alloc.reduce((a, x) => a + x[1], 0)))));
  const keys = [...new Set(F.flatMap((x) => x.flatMap((f) => Object.keys(f[1]))))];
  const rows = keys.map((k) => [k, F.map((x) => mean(x.map((f) => f[1][k] ?? 0)))]).sort((a, b) => Math.max(...b[1]) - Math.max(...a[1])).slice(0, TOP);
  for (const [k, v] of rows) line('  ' + k, v);
  for (const [key, title] of [['self', 'self time [ms/snímek]'], ['alloc', 'alokace [kB/snímek]']]) if (flag(key === 'self' ? 'profile' : key)) for (const d of dists) {
    console.log(`  ${title}, ${d.name}:`);
    for (const [l, v] of results[d.name][name][0][key].slice(0, 25)) console.log(`   ${f2(v)}  ${l}`);
  }
  if (flag('layers')) for (const d of dists) {
    const { rows, programs, prep, gl, glMs } = results[d.name][name][0].layers;
    console.log(`  vrstvy, ${d.name}: draw cally a tisíce trojúhelníků na snímek`);
    for (const [k, [c, t]] of rows.sort((a, b) => b[1][1] - a[1][1]).slice(0, 30)) console.log(`   ${c.toFixed(1).padStart(7)} ${t.toFixed(0).padStart(7)}  ${k}`);
    console.log(`  nejvíc draw callů, ${d.name}:`);
    for (const [k, [c, t]] of rows.sort((a, b) => b[1][0] - a[1][0]).slice(0, 16)) console.log(`   ${c.toFixed(1).padStart(7)} ${t.toFixed(0).padStart(7)}  ${k}`);
    const top = (l, n, unit, digits) => l.sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k.trim()} ${v.toFixed(digits)}`).join(', ') + ` ${unit}`;
    const sum = (l) => l.reduce((a, x) => a + x[1], 0);
    const cost = rows.map(([k, v]) => [k, v[2]]);
    console.log(`  kreslení po vrstvách, ${d.name}: celkem ${sum(cost).toFixed(2)} ms: ${top(cost, 24, 'ms', 2)}`);
    console.log(`  příprava dávek, ${d.name}: celkem ${sum(prep).toFixed(2)} ms: ${top(prep, 16, 'ms', 2)}`);
    console.log(`  volání WebGL na snímek, ${d.name}: celkem ${sum(gl).toFixed(0)}: ${top(gl, 18, '', 0)}`);
    console.log(`  čas volání WebGL, ${d.name}: celkem ${sum(glMs).toFixed(2)} ms: ${top(glMs, 14, 'ms', 3)}`);
    console.log(`  hledání programu na snímek, ${d.name}: ${programs.reduce((a, x) => a + x[1], 0).toFixed(1)}`);
    for (const [k, v] of programs.sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`   ${v.toFixed(1).padStart(7)}  ${k}`);
  }
  for (const [i, d] of dists.entries()) {
    const worst = [...F[i]].sort((a, b) => b[0] - a[0]).slice(0, 4);
    console.log(`  nejdelší ${d.name}: ` + worst.map(([t, c]) => `${t.toFixed(1)} (${Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')})`).join('; '));
  }
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(results, (k, v) => (k === 'frames' ? undefined : v)));
