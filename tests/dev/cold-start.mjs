// Studený start produkčního buildu (#1224): `npm run build` → `vite preview` → nový BrowserContext
// (prázdná cache a localStorage) pro každý běh. Měří čas do úvodní nabídky, do prvního herního
// snímku a do první skutečné reakce na W, dále počet a objem stažených souborů (včetně Web Workerů).
// W: wDownMs je první stisk, wPressesMs časy všech stisků, wAttempts jejich počet a wLatencyMs doba od
// úspěšného (posledního) stisku k pohybu. Nepohne-li se postava, skript tiskne znovu po 2 s; wAttempts > 1
// je nález (zahozený stisk), běh skončí s kódem 1 a časy do ovládání obsahují čekání na další pokusy.
// Výchozí profil: 3 běhy bez omezení a 3 běhy na 20 Mb/s download / 40 ms RTT (upload 5 Mb/s).
// Standardní výstup je JSON; průběh jde na stderr jen s --verbose.
//
// Použití:
//   node tests/dev/cold-start.mjs --runs=3 --out=test-results/cold-start.json
//   GAME_URL=http://localhost:4173/ node tests/dev/cold-start.mjs --skip-build
//   PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/cold-start.mjs
//   --url=...        měřit už běžící server místo buildu a vite preview
//   --skip-build     přeskočit npm run build (použije existující dist/)
//   --port=4173      port pro vite preview (výchozí volný port)
//   --quality=medium kvalita hry v parametru adresy (výchozí = automatická podle zařízení)
//   --defer=0|1      stahovat data Ultra hned (0), nebo až po základu (1); výchozí = podle změřené rychlosti
//   --viewport=1280x720
//   --cpu=4          zpomalit procesor stránky (CDP), slabý stroj
//   --mobile         dotykový telefon (412×860, DPR 2)
//   --choice         jako nový návštěvník: volba kvality, klepnutí na Výkon
//   --weather=clear  vynutit počasí (clear, cloudy, fog, rain, snow, wind); při srovnání dvou verzí vždy
//   --profiles=unlimited,20mbps,5mbps
//   --out=FILE       zapsat JSON i do souboru
//   --verbose        průběh měření na stderr (stdout zůstává jen JSON)
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { launchBrowser, describe, checkRenderer, engine, gl } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, fallback = '') => {
  const prefix = `--${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
};
const hasFlag = (name) => process.argv.includes(`--${name}`);

const RUNS = Math.max(1, Number.parseInt(arg('runs', '3'), 10) || 3);
const QUALITY = arg('quality', '');
const DEFER = arg('defer', '');
const VIEWPORT = (() => {
  const [width, height] = arg('viewport', process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height)) throw new Error('Neplatný --viewport, čekám ŠxV.');
  return { width, height };
})();
const CPU = Math.max(1, Number(arg('cpu', '1')) || 1);
const MOBILE = hasFlag('mobile');
const CHOICE = hasFlag('choice');
const WEATHER = arg('weather', '');
const WEATHER_TYPES = ['clear', 'cloudy', 'fog', 'rain', 'snow', 'wind'];
if (WEATHER && !WEATHER_TYPES.includes(WEATHER)) throw new Error(`Neznámé počasí „${WEATHER}“ (povolené: ${WEATHER_TYPES.join(', ')}).`);
const OUT = arg('out', arg('json', ''));
const URL_OVERRIDE = arg('url', process.env.GAME_URL ?? '');
const SKIP_BUILD = hasFlag('skip-build');
const VERBOSE = hasFlag('verbose');
const PORT_ARG = arg('port', '');
const TIMEOUT_MS = Math.max(10_000, Number(arg('timeout', '300000')) || 300_000);
const MOVE_THRESHOLD = 0.05;

if (engine !== 'chromium') throw new Error('cold-start.mjs měří síť a Workery v Chromiu (CDP throttling); použij PW_BROWSER=chromium (výchozí).');

const PROFILES = {
  unlimited: {
    id: 'unlimited',
    label: 'bez omezení',
    throttling: null,
  },
  '20mbps': {
    id: '20mbps',
    label: '20 Mb/s / 40 ms RTT',
    // 20 Mb/s = 2 500 000 B/s, upload 5 Mb/s; stejná jednotka jako CDP Network.emulateNetworkConditions.
    throttling: { latency: 40, downloadThroughput: 2_500_000, uploadThroughput: 625_000 },
  },
  '5mbps': {
    id: '5mbps',
    label: '5 Mb/s / 60 ms RTT',
    throttling: { latency: 60, downloadThroughput: 625_000, uploadThroughput: 125_000 },
  },
};
const PROFILE_IDS = arg('profiles', 'unlimited,20mbps').split(',').map((s) => s.trim()).filter(Boolean);
for (const id of PROFILE_IDS) if (!PROFILES[id]) throw new Error(`Neznámý profil „${id}“ (povolené: ${Object.keys(PROFILES).join(', ')}).`);

const log = (...args) => { if (VERBOSE) console.error('[cold-start]', ...args); };
const round = (value, digits = 1) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null);
const median = (values) => {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
};
const stat = (values) => {
  const list = values.filter(Number.isFinite);
  if (!list.length) return { median: null, min: null, max: null };
  return { median: round(median(list)), min: round(Math.min(...list)), max: round(Math.max(...list)) };
};
const fmtMs = (value) => (Number.isFinite(value) ? `${Math.round(value)} ms` : '—');
const fmtMB = (bytes) => `${(bytes / 1e6).toFixed(2)} MB`;
const pathOf = (url) => {
  try { return new URL(url).pathname; } catch { return url; }
};

function runCommand(command, args, { cwd = ROOT } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const append = (chunk) => {
      const text = chunk.toString();
      output = (output + text).slice(-20_000);
      if (VERBOSE) process.stderr.write(text);
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${command} ${args.join(' ')} selhal (kód ${code ?? '?'}${signal ? `, signál ${signal}` : ''}):\n${output}`));
    });
  });
}

async function freePort() {
  return await new Promise((resolvePromise, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolvePromise(port));
    });
  });
}

async function startPreview(port) {
  const viteBin = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(viteBin)) throw new Error(`Chybí ${viteBin}; nejdřív nainstaluj závislosti (npm ci).`);
  let output = '';
  const child = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const append = (chunk) => {
    const text = chunk.toString();
    output += text;
    if (output.length > 20_000) output = output.slice(-20_000);
    if (VERBOSE) process.stderr.write(text);
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  let exited = null;
  child.on('exit', (code, signal) => { exited = { code, signal }; });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 150; i++) {
    if (exited) throw new Error(`vite preview skončil před spuštěním (kód ${exited.code}, signál ${exited.signal}):\n${output}`);
    try {
      const response = await fetch(url, { method: 'HEAD' });
      if (response.ok) {
        return {
          url, port,
          close: async () => {
            if (exited) return;
            child.kill('SIGTERM');
            for (let j = 0; j < 20 && !exited; j++) await delay(100);
            if (!exited) child.kill('SIGKILL');
          },
        };
      }
    } catch { /* server ještě neposlouchá */ }
    await delay(200);
  }
  child.kill('SIGKILL');
  throw new Error(`vite preview do 30 s nenaběhl na ${url}:\n${output}`);
}

function capturePageMarks(moveThreshold) {
  const marks = window.__cold = { marks: {} };
  const now = () => performance.now();
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') marks.marks.fcpMs ??= entry.startTime;
        if (entry.name === 'first-paint') marks.marks.firstPaintMs ??= entry.startTime;
      }
    }).observe({ type: 'paint', buffered: true });
  } catch { /* starší prohlížeč bez observeru paint */ }

  let clicked = false;
  const checkTitle = () => {
    if (clicked) return true;
    const choice = document.querySelector('#quality-choice [data-choice="performance"]');
    if (choice) {
      marks.marks.choiceMs ??= now();
      choice.click();
    }
    const button = document.querySelector('#start-btn');
    const loading = document.querySelector('#loading');
    const list = document.querySelector('#title-modes');
    if (!button || !loading || !list || button.classList.contains('hidden') || button.disabled || typeof button.onclick !== 'function') return false;
    const style = getComputedStyle(button);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    clicked = true;
    marks.marks.titleReadyMs = now();
    marks.marks.titleReadyInfo = {
      cards: list.querySelectorAll('.title-card').length,
      loadingReady: loading.classList.contains('title-ready'),
      buttonLabel: button.textContent ?? '',
    };
    if (window.game?.loadStats) {
      marks.marks.loadStatsAtTitle = { ...window.game.loadStats };
      marks.marks.quality = window.game.settings?.quality ?? null;
    }
    marks.marks.clickMs = now();
    button.click();
    return true;
  };
  const observer = new MutationObserver(() => { if (checkTitle()) observer.disconnect(); });
  observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'disabled', 'hidden'] });
  document.addEventListener('DOMContentLoaded', () => { if (checkTitle()) observer.disconnect(); }, { once: true });

  let game;
  Object.defineProperty(window, 'game', {
    configurable: true, enumerable: true,
    get: () => game,
    set: (value) => {
      game = value;
      marks.marks.gameCreatedMs = now();
      // Automatický klik nemá uživatelské gesto; pointer lock není pro měření ovládání potřeba.
      try { value.input.lock = () => {}; } catch { /* ignore */ }
      const start = value.start;
      if (typeof start === 'function') {
        value.start = function (...args) {
          marks.marks.gameStartCalledMs = now();
          const result = start.apply(this, args);
          marks.marks.gameStartReturnedMs = now();
          return result;
        };
      }
      const render = value.renderer.render;
      value.renderer.render = function (...args) {
        const result = render.apply(this, args);
        if (marks.marks.firstFrameMs == null && value.started && value.canTravel && !value.paused) {
          marks.marks.firstFrameMs = now();
          marks.marks.firstFrameInfo = {
            calls: this.info.render.calls,
            triangles: this.info.render.triangles,
            frame: this.info.render.frame,
            canTravel: value.canTravel,
            paused: value.paused,
          };
        }
        return result;
      };
    },
  });

  addEventListener('keydown', (event) => {
    if (event.code !== 'KeyW' || event.repeat || marks.marks.firstControllableMs != null || marks.marks.firstFrameMs == null) return;
    (marks.marks.wPressesMs ??= []).push(now());
    if (marks.marks.wDownMs != null) return; // pohyb už sledujeme od prvního stisku
    marks.marks.wDownMs = now();
    const g = window.game;
    const x0 = g.player.pos.x, z0 = g.player.pos.z;
    const tick = () => {
      const p = g.player.pos;
      const distance = Math.hypot(p.x - x0, p.z - z0);
      if (distance > moveThreshold) {
        marks.marks.firstControllableMs = now();
        marks.marks.moveDistance = distance;
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, true);
}

// jen prohlížeč spuštěný tímto skriptem (potomci procesu): cizí okna se nepočítají, ať je to Chromium, nebo Chrome
function chromiumRssMB() {
  try {
    const rows = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,comm='], { encoding: 'utf8', maxBuffer: 1 << 24 })
      .trim().split('\n').map((row) => row.trim().split(/\s+/));
    const mine = new Set([String(process.pid)]);
    for (let size = 0; size !== mine.size;) { size = mine.size; for (const [pid, ppid] of rows) if (mine.has(ppid)) mine.add(pid); }
    const own = rows.filter(([pid, , , ...comm]) => mine.has(pid) && /chrom|headless/i.test(comm.join(' ')));
    return own.length ? round(own.reduce((sum, [, , rss]) => sum + Number(rss), 0) / 1024) : null;
  } catch { return null; }
}

async function captureRenderer(page) {
  let line = '';
  const original = console.log;
  console.log = (...args) => { line = args.map(String).join(' '); };
  try { await checkRenderer(page); } finally { console.log = original; }
  return line.replace(/^WebGL:\s*/, '') || null;
}

async function measureRun(browser, index, profile, baseUrl) {
  const context = await browser.newContext({
    viewport: MOBILE ? { width: 412, height: 860 } : VIEWPORT, locale: 'cs-CZ', serviceWorkers: 'block', reducedMotion: 'no-preference',
    colorScheme: 'no-preference', ...(MOBILE ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });

  // Síť sbírá Playwright na úrovni kontextu: zachytí i požadavky Web Workerů a jejich počáteční skripty.
  // Throttling jde přes CDP stránky; v Chromiu platí i pro dedicated workery (ověřeno dobou roads.bin).
  const network = [];
  const byRequest = new Map();
  let seq = 0;
  const entryOf = (request) => {
    let entry = byRequest.get(request);
    if (!entry) {
      entry = {
        seq: ++seq, request, url: request.url(), type: request.resourceType(),
        status: null, encoding: '', sizes: null, timing: null, failed: null, done: false, finish: null,
      };
      byRequest.set(request, entry);
      network.push(entry);
    }
    return entry;
  };
  const finalize = (entry, request) => {
    if (entry.finish) return;
    entry.finish = (async () => {
      try {
        entry.sizes = await request.sizes();
        entry.timing = request.timing();
        const response = await request.response();
        if (response) {
          entry.status = response.status();
          const headers = await response.allHeaders().catch(() => response.headers());
          const key = Object.keys(headers).find((name) => name.toLowerCase() === 'content-encoding');
          entry.encoding = key ? String(headers[key]) : '';
        }
      } catch (error) {
        entry.error = error instanceof Error ? error.message : String(error);
      }
      entry.done = true;
    })();
  };
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) entryOf(request);
  });
  context.on('requestfinished', (request) => {
    const entry = entryOf(request);
    finalize(entry, request);
  });
  context.on('requestfailed', (request) => {
    const entry = entryOf(request);
    entry.failed = request.failure()?.errorText ?? 'failed';
    entry.done = true;
    if (!entry.finish) entry.finish = Promise.resolve();
  });

  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable', { maxTotalBufferSize: 4_000_000 });
  // Nový kontext má prázdnou cache; pro jistotu ji ještě vyčisti. Během běhu zůstává cache zapnutá
  // (opakované požadavky jsou vidět jako malé odpovědi), stejně jako u skutečného prvního načtení.
  await cdp.send('Network.clearBrowserCache').catch(() => {});
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await cdp.send('Performance.enable');
  const throttling = profile.throttling;
  if (throttling) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: throttling.latency,
      downloadThroughput: throttling.downloadThroughput, uploadThroughput: throttling.uploadThroughput,
    });
  }

  await fixClock(page);
  // Stabilní počasí a ostatní náhoda mezi běhy (stejný LCG seed jako v jiných měřicích skriptech).
  await page.addInitScript(() => {
    let seed = 0x1224;
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
  });
  // Počasí mění dohled, a tím i výšku úvodního pohledu a co se při startu načte.
  if (WEATHER) {
    await page.addInitScript((type) => {
      const timer = setInterval(() => {
        const weather = window.game?.city?.weather;
        if (!weather) return;
        weather.force(type, 48, true);
        clearInterval(timer);
      }, 5);
    }, WEATHER);
  }
  await page.addInitScript(capturePageMarks, MOVE_THRESHOLD);
  const url = new URL(baseUrl);
  url.searchParams.set('title', '1');
  url.searchParams.set('lang', 'cs');
  if (QUALITY) url.searchParams.set('quality', QUALITY);
  if (DEFER) url.searchParams.set('defer', DEFER);
  if (CHOICE) url.searchParams.set('choice', '1');

  let renderer = null;
  try {
    const startedAt = performance.now();
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
    await page.waitForFunction(() => window.__cold?.marks?.titleReadyMs != null, null, { timeout: TIMEOUT_MS, polling: 25 });
    await page.waitForFunction(() => window.__cold?.marks?.firstFrameMs != null, null, { timeout: TIMEOUT_MS, polling: 10 });
    await page.keyboard.down('KeyW');
    // Dokud se postava nepohne, mačkej po 2 s znovu, aby se běh dal doměřit. Každý další pokus je nález (viz níž).
    const controlDeadline = performance.now() + TIMEOUT_MS;
    for (;;) {
      try { await page.waitForFunction(() => window.__cold?.marks?.firstControllableMs != null, null, { timeout: 2000, polling: 10 }); break; }
      catch (error) { if (error.name !== 'TimeoutError' || performance.now() >= controlDeadline) throw error; await page.keyboard.up('KeyW'); await page.keyboard.down('KeyW'); }
    }
    await page.keyboard.up('KeyW');
    // halda jen hlavního vlákna; RSS = součet procesů Chromia (Linux), na Mese včetně bufferů kreslení
    const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const memory = { jsHeapUsedMB: round(metrics.JSHeapUsedSize / 1e6), rssMB: chromiumRssMB() };
    await delay(50); // doběhnout doručení událostí requestfinished z posledních snímků

    const pageData = await page.evaluate(() => {
      const g = window.game;
      return {
        marks: { ...window.__cold.marks },
        loadStats: { ...g.loadStats },
        timeOrigin: performance.timeOrigin,
        quality: g.settings.quality,
        gameMode: g.gameMode,
        playerMode: g.player.mode,
        outdoors: g.outdoors,
        canTravel: g.canTravel,
      };
    });
    const firstControllableMs = pageData.marks.firstControllableMs;
    // Požadavky vyžádané do první ovladatelné chvíle mohou na 20 Mb/s ještě dobíhat (např. WASM fyziky);
    // počkej na jejich dokončení, ať je objem souborů vyžádaných startem úplný. Později spuštěné filtrujeme časem startu.
    const snapshot = [...network];
    for (let waited = 0; waited < 15_000 && snapshot.some((entry) => !entry.done); waited += 100) await delay(100);
    await Promise.allSettled(snapshot.map((entry) => entry.finish ?? Promise.resolve()));
    await Promise.allSettled(network.map((entry) => entry.finish ?? Promise.resolve()));
    renderer = await captureRenderer(page).catch(() => null);
    const perfResources = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => ({
      name: entry.name, initiatorType: entry.initiatorType, startTime: entry.startTime, responseEnd: entry.responseEnd,
      transferSize: entry.transferSize, encodedBodySize: entry.encodedBodySize, decodedBodySize: entry.decodedBodySize,
    })));
    const perfByUrl = new Map(perfResources.map((entry) => [entry.name, entry]));

    const marks = pageData.marks;
    // Úspěšný je poslední stisk před pohybem; dřívější hra zahodila.
    const wPresses = (marks.wPressesMs ?? []).filter((time) => time <= marks.firstControllableMs);
    const wPressMs = wPresses.at(-1);
    if (wPresses.length > 1) {
      const finding = `NÁLEZ: W zabralo až na ${wPresses.length}. pokus, dřívější stisk se zahodil`;
      errors.push(finding);
      console.error(`[cold-start] ${finding} (běh ${index + 1}, ${profile.id})`);
    }
    const titleReadyMs = marks.titleReadyMs;
    const firstFrameMs = marks.firstFrameMs;
    const clickMs = marks.clickMs;
    const resources = network.map((entry) => {
      const timing = entry.timing;
      const startMs = timing ? timing.startTime - pageData.timeOrigin : null;
      const endMs = timing && timing.responseEnd >= 0 ? startMs + timing.responseEnd : null;
      let bodyBytes = 0, headerBytes = 0, bytes = 0;
      if (entry.sizes) {
        bodyBytes = Math.max(0, entry.sizes.responseBodySize ?? 0);
        headerBytes = Math.max(0, entry.sizes.responseHeadersSize ?? 0);
        bytes = bodyBytes + headerBytes;
      }
      // Worker skripty hlásí Playwrightu nulové tělo; doplň skutečnou velikost z Resource Timing stránky.
      const perf = perfByUrl.get(entry.url);
      if (perf && bodyBytes === 0 && (perf.encodedBodySize ?? 0) > 0) {
        bodyBytes = perf.encodedBodySize;
        bytes = perf.transferSize || (perf.encodedBodySize + (perf.transferSize > perf.encodedBodySize ? perf.transferSize - perf.encodedBodySize : 0));
        if (!headerBytes && perf.transferSize > bodyBytes) headerBytes = perf.transferSize - bodyBytes;
      }
      return {
        seq: entry.seq,
        source: entry.type === 'script' && /worker/iu.test(entry.url) ? 'worker-script' : 'page/worker',
        path: pathOf(entry.url),
        url: entry.url,
        type: entry.type,
        status: entry.status,
        encoding: entry.encoding,
        bytes,
        bodyBytes,
        headerBytes,
        startMs: round(startMs),
        endMs: round(endMs),
        durationMs: startMs != null && endMs != null ? round(endMs - startMs) : null,
        failed: entry.failed,
        error: entry.error,
      };
    }).filter((entry) => entry.startMs != null && entry.startMs >= -50).sort((a, b) => a.startMs - b.startMs || a.seq - b.seq);

    const scopeOf = (predicate) => resources.filter(predicate);
    const summarize = (list) => ({
      requests: list.length,
      files: new Set(list.map((r) => r.path)).size,
      bytes: list.reduce((sum, r) => sum + (r.bytes ?? 0), 0),
      failed: list.filter((r) => r.failed || (r.status != null && r.status >= 400)).length,
    });
    const collectFiles = (list) => {
      const map = new Map();
      for (const resource of list) {
        const item = map.get(resource.path) ?? { path: resource.path, requests: 0, bytes: 0, encodings: [], types: [] };
        item.requests++;
        item.bytes += resource.bytes ?? 0;
        const encoding = resource.encoding || 'identity';
        if (!item.encodings.includes(encoding)) item.encodings.push(encoding);
        if (!item.types.includes(resource.type)) item.types.push(resource.type);
        map.set(resource.path, item);
      }
      return [...map.values()].sort((a, b) => b.bytes - a.bytes);
    };
    const collectTypes = (list) => {
      const map = new Map();
      for (const resource of list) {
        const item = map.get(resource.type) ?? { type: resource.type, requests: 0, bytes: 0 };
        item.requests++;
        item.bytes += resource.bytes ?? 0;
        map.set(resource.type, item);
      }
      return [...map.values()].sort((a, b) => b.bytes - a.bytes);
    };
    const doneBy = (time) => resources.filter((r) => r.endMs != null && r.endMs <= time);
    const byTitle = doneBy(titleReadyMs);
    const byControl = doneBy(firstControllableMs);
    const startedByControl = resources.filter((r) => r.startMs != null && r.startMs <= firstControllableMs);
    const finishedAfterControl = resources.filter((r) => r.endMs != null && r.endMs > firstControllableMs);
    const filesStartedByControl = collectFiles(startedByControl);
    const failed = resources.filter((r) => r.failed || (r.status != null && r.status >= 400));
    if (failed.length) errors.push(`chybné požadavky: ${failed.slice(0, 5).map((r) => `${r.path} (${r.failed ?? r.status})`).join(', ')}`);

    return {
      profile: profile.id,
      profileLabel: profile.label,
      run: index + 1,
      url: url.href,
      durationMs: round(performance.now() - startedAt),
      quality: pageData.quality,
      gameMode: pageData.gameMode,
      errors,
      renderer,
      memory,
      marks: {
        choiceMs: round(marks.choiceMs),
        fcpMs: round(marks.fcpMs),
        titleReadyMs: round(titleReadyMs),
        clickMs: round(clickMs),
        titleReadyInfo: marks.titleReadyInfo ?? null,
        gameCreatedMs: round(marks.gameCreatedMs),
        gameStartCalledMs: round(marks.gameStartCalledMs),
        gameStartReturnedMs: round(marks.gameStartReturnedMs),
        firstFrameMs: round(firstFrameMs),
        firstFrameInfo: marks.firstFrameInfo ?? null,
        wDownMs: round(marks.wDownMs),
        wAttempts: wPresses.length,
        wPressesMs: wPresses.map((time) => round(time)),
        firstControllableMs: round(firstControllableMs),
        moveDistance: marks.moveDistance != null ? round(marks.moveDistance, 3) : null,
      },
      timings: {
        titleReadyMs: round(titleReadyMs),
        titleReadyToClickMs: round(clickMs - titleReadyMs),
        clickToFirstFrameMs: round(firstFrameMs - clickMs),
        clickToControlMs: round(firstControllableMs - clickMs),
        firstFrameToControlMs: round(firstControllableMs - firstFrameMs),
        wLatencyMs: wPressMs != null ? round(firstControllableMs - wPressMs) : null,
        firstFrameMs: round(firstFrameMs),
        firstControllableMs: round(firstControllableMs),
      },
      loadStats: Object.fromEntries(Object.entries(pageData.loadStats).map(([key, value]) => [key, typeof value === 'number' ? round(value) : value])),
      transfer: {
        byTitle: summarize(byTitle),
        byControl: summarize(byControl),
        startedByControl: summarize(startedByControl),
        finishedAfterControl: summarize(finishedAfterControl),
        totalObserved: summarize(resources),
        filesByControl: collectFiles(byControl),
        filesStartedByControl,
        typesByControl: collectTypes(byControl),
        typesStartedByControl: collectTypes(startedByControl),
      },
      resources,
    };
  } catch (error) {
    // Kde běh uvázl: bez toho je z vypršení vidět jen název čekání. Stránka sama nemusí odpovídat.
    const state = await Promise.race([delay(5000, 'stránka neodpovídá', { ref: false }), page.evaluate(() => {
      const g = window.game, button = document.querySelector('#start-btn');
      return {
        marks: window.__cold?.marks, choice: !!document.querySelector('#quality-choice'),
        button: button && { class: button.className, disabled: button.disabled, onclick: typeof button.onclick },
        game: g && { started: g.started, paused: g.paused, canTravel: g.canTravel, quality: g.settings.quality, frame: g.renderer.info.render.frame },
        body: document.body.className, status: document.querySelector('#loading')?.innerText.slice(0, 200),
      };
    }).catch((e) => `stav nelze přečíst: ${e.message}`)]);
    const detail = ` · stav: ${JSON.stringify(state)}${errors.length ? ` · chyby: ${errors.slice(0, 5).join(' | ')}` : ''}`;
    console.error(`[cold-start] běh ${index + 1} (${profile.id}) selhal: ${error.message.split('\n')[0]}${detail}`);
    error.message += detail;
    throw error;
  } finally {
    await context.close().catch(() => {});
  }
}

function summarizeProfile(list, profileDef) {
  if (!list.length) return { id: profileDef.id, label: profileDef.label, throttling: profileDef.throttling, runs: 0 };
  const medianOf = (getter) => stat(list.map(getter));
  const resourceKeys = [
    'fcpMs', 'choiceMs', 'titleReadyMs', 'clickMs', 'gameCreatedMs', 'gameStartCalledMs', 'gameStartReturnedMs',
    'firstFrameMs', 'wDownMs', 'firstControllableMs',
  ];
  const timingKeys = ['titleReadyMs', 'titleReadyToClickMs', 'clickToFirstFrameMs', 'clickToControlMs', 'firstFrameToControlMs', 'wLatencyMs', 'firstFrameMs', 'firstControllableMs'];
  const loadKeys = ['preloadMs', 'tilesMs', 'detailMs', 'warmupMs', 'peopleMs', 'interiorWarmupMs', 'bootMs'];
  const transferKeys = ['requests', 'files', 'bytes', 'failed'];
  const transferScope = (run, scope) => scope === 'startedByControl' ? run.transfer.startedByControl : run.transfer[scope];
  const filePaths = new Set();
  for (const run of list) for (const file of run.transfer.filesStartedByControl) filePaths.add(file.path);
  const fileRows = [...filePaths].map((path) => {
    const entries = list.map((run) => run.transfer.filesStartedByControl.find((file) => file.path === path) ?? null);
    const present = entries.filter(Boolean);
    const types = [...new Set(present.flatMap((file) => file.types))];
    const encodings = [...new Set(present.flatMap((file) => file.encodings))];
    return {
      path,
      bytesMedian: round(median(entries.map((file) => file?.bytes ?? 0))),
      requestsMedian: round(median(entries.map((file) => file?.requests ?? 0))),
      runs: list.length,
      seen: present.length,
      types, encodings,
    };
  }).sort((a, b) => (b.bytesMedian ?? 0) - (a.bytesMedian ?? 0) || b.seen - a.seen);
  const types = new Set();
  for (const run of list) for (const row of run.transfer.typesStartedByControl) types.add(row.type);
  const typeRows = [...types].map((type) => {
    const entries = list.map((run) => run.transfer.typesStartedByControl.find((row) => row.type === type) ?? null);
    return {
      type,
      bytesMedian: round(median(entries.map((row) => row?.bytes ?? 0))),
      requestsMedian: round(median(entries.map((row) => row?.requests ?? 0))),
      runs: entries.filter(Boolean).length,
    };
  });
  return {
    id: profileDef.id,
    label: profileDef.label,
    throttling: profileDef.throttling,
    runs: list.length,
    memory: { jsHeapUsedMB: medianOf((run) => run.memory.jsHeapUsedMB), rssMB: medianOf((run) => run.memory.rssMB) },
    marks: Object.fromEntries(resourceKeys.map((key) => [key, medianOf((run) => run.marks[key] ?? null)])),
    timings: Object.fromEntries(timingKeys.map((key) => [key, medianOf((run) => run.timings[key])])),
    loadStats: Object.fromEntries(loadKeys.map((key) => [key, medianOf((run) => run.loadStats[key])])),
    transfer: {
      byTitle: Object.fromEntries(transferKeys.map((key) => [key, medianOf((run) => transferScope(run, 'byTitle')[key] ?? 0)])),
      byControl: Object.fromEntries(transferKeys.map((key) => [key, medianOf((run) => transferScope(run, 'byControl')[key] ?? 0)])),
      startedByControl: Object.fromEntries(transferKeys.map((key) => [key, medianOf((run) => transferScope(run, 'startedByControl')[key] ?? 0)])),
      finishedAfterControl: Object.fromEntries(['requests', 'files', 'bytes'].map((key) => [key, medianOf((run) => transferScope(run, 'finishedAfterControl')[key] ?? 0)])),
      filesStartedByControl: fileRows,
      typesStartedByControl: typeRows.sort((a, b) => (b.bytesMedian ?? 0) - (a.bytesMedian ?? 0)),
    },
    errors: list.flatMap((run) => run.errors),
    runsWithRepeatedW: list.filter((run) => run.marks.wAttempts > 1).length,
    runsUnder10s: list.filter((run) => run.marks.firstControllableMs != null && run.marks.firstControllableMs <= 10_000).length,
  };
}

let preview = null;
let browser = null;
const report = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  args: process.argv.slice(2),
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    browser: null,
    engine,
    gl,
    renderer: null,
    viewport: VIEWPORT,
    quality: QUALITY || 'auto',
    detectedQuality: null,
    locale: 'cs-CZ',
    profileDefinitions: PROFILES,
  },
  method: {
    titleReadyMs: 'performance.now() when #start-btn is visible/enabled with click handler and #title-modes is rendered; start is clicked immediately',
    firstFrameMs: 'first renderer.render after game.started && game.canTravel && !game.paused',
    firstControllableMs: 'first horizontal player movement > 0.05 m after Playwright keydown KeyW following firstFrameMs',
    transfer: 'Playwright context request events (including dedicated Web Workers) + Resource Timing for worker script bodies; bytes = encoded response body + response headers (wire bytes bez hlaviček požadavku). Headline files/bytes = requests started by firstControllableMs, waited to finish; byTitle/byControl = completed strictly before that mark',
    cache: 'new BrowserContext per run (empty HTTP cache, localStorage, no service worker); cache enabled during run, Network.clearBrowserCache before navigation',
    quality: QUALITY || 'browser/provider default',
    throttling: 'CDP Network.emulateNetworkConditions on page (Chromium applies it to dedicated workers too); 20 Mb/s = 2 500 000 B/s download, 5 Mb/s upload, 40 ms RTT',
    determinism: 'fixClock 2026-12-10 11:00 UTC and deterministic Math.random LCG seed 0x1224; browser context is new per run',
  },
  server: null,
  runs: [],
  summary: {},
};

try {
  let baseUrl = URL_OVERRIDE;
  if (baseUrl) {
    log(`Server: existující ${baseUrl} (build ani vite preview se nespouští)`);
    report.server = { mode: 'existing', url: baseUrl };
  } else {
    if (!SKIP_BUILD || !existsSync(join(ROOT, 'dist', 'index.html'))) {
      log('Spouštím npm run build…');
      await runCommand('npm', ['run', 'build']);
    } else {
      log('Přeskakuji npm run build (--skip-build, používám existující dist/).');
    }
    if (!existsSync(join(ROOT, 'dist', 'index.html'))) throw new Error('Chybí dist/index.html – spusť npm run build.');
    const port = PORT_ARG ? Number(PORT_ARG) : await freePort();
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Neplatný port: ${PORT_ARG}`);
    preview = await startPreview(port);
    baseUrl = preview.url;
    report.server = { mode: 'vite-preview', url: baseUrl, port };
    log(`vite preview: ${baseUrl}`);
  }

  browser = await launchBrowser();
  report.environment.browser = describe(browser);
  report.environment.browserVersion = browser.version();
  log(`Prohlížeč: ${report.environment.browser}; ${RUNS} běhů na profil (${PROFILE_IDS.join(', ')}), viewport ${VIEWPORT.width}×${VIEWPORT.height}, kvalita ${QUALITY || 'výchozí'}`);

  for (const profileId of PROFILE_IDS) {
    const profile = PROFILES[profileId];
    for (let run = 0; run < RUNS; run++) {
      const label = `${profile.id} ${run + 1}/${RUNS}`;
      try {
        const result = await measureRun(browser, run, profile, baseUrl);
        if (!report.environment.renderer && result.renderer) report.environment.renderer = result.renderer;
        if (!report.environment.detectedQuality && result.quality) report.environment.detectedQuality = result.quality;
        report.runs.push(result);
        const t = result.transfer.startedByControl;
        log(`${label}: nabídka ${fmtMs(result.marks.titleReadyMs)} · 1. snímek ${fmtMs(result.marks.firstFrameMs)} · ovládání W ${fmtMs(result.marks.firstControllableMs)} · ${t.files} souborů / ${t.requests} požadavků / ${fmtMB(t.bytes)}${result.errors.length ? ` · CHYBY: ${result.errors.join(' | ')}` : ''}`);
      } catch (error) {
        const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
        log(`CHYBA ${label}: ${message}`);
        report.runs.push({ profile: profile.id, profileLabel: profile.label, run: run + 1, error: message });
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
      }
    }
  }
} catch (error) {
  report.fatalError = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
  console.error(`[cold-start] CHYBA: ${report.fatalError}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (preview) await preview.close().catch(() => {});
}


report.summary = {
  profiles: PROFILE_IDS.map((id) => summarizeProfile(
    report.runs.filter((run) => run.profile === id && !run.error), PROFILES[id],
  )),
  okRuns: report.runs.filter((run) => !run.error).length,
  failedRuns: report.runs.filter((run) => run.error).length,
  totalRuns: report.runs.length,
};
for (const profile of report.summary.profiles) {
  if (!profile.runs) continue;
  log(`Souhrn ${profile.id} (medián od navigace): nabídka ${fmtMs(profile.timings.titleReadyMs?.median)} · 1. snímek ${fmtMs(profile.timings.firstFrameMs?.median)} · ovládání W ${fmtMs(profile.timings.firstControllableMs?.median)} · po kliku: snímek ${fmtMs(profile.timings.clickToFirstFrameMs?.median)}, ovládání ${fmtMs(profile.timings.clickToControlMs?.median)} · soubory ${profile.transfer.startedByControl.files?.median} / ${fmtMB(profile.transfer.startedByControl.bytes?.median)}`);
}
if (report.fatalError || report.summary.failedRuns > 0 || report.summary.profiles.some((profile) => profile.errors?.length)) process.exitCode = 1;

const json = JSON.stringify(report, null, 2);
if (OUT) {
  const target = resolve(ROOT, OUT);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, json + '\n');
  log(`JSON: ${target}`);
}
process.stdout.write(json + '\n');
