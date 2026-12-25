// Společné spuštění prohlížeče pro testy (#260).
//
// PW_BROWSER = chromium (výchozí) | firefox | webkit
// PW_GL      = jak Chromium kreslí WebGL:
//   gpu         Chrome s GPU (channel 'chrome', výchozí lokálně; referenční iGPU UHD 630)
//   mesa        přibalené Chromium s oknem pod Xvfb, WebGL přes ANGLE a systémovou Mesu (llvmpipe); bez GPU
//               asi 5–10× rychlejší než SwiftShader, počty draw callů a trojúhelníků stejné (CI, cloud)
//   swiftshader přibalené Chromium bez okna, WebGL přes SwiftShader (nejpomalejší, nepotřebuje X displej)
//   PW_SWIFTSHADER=1 bez PW_GL znamená swiftshader (dřívější přepínač).
// PW_CHANNEL přepíše kanál Chromia, PW_HEADED=1 otevře okno i pro gpu a swiftshader.
// PW_GPU_BACKEND=egl|gl|vulkan volí cestu ANGLE pro GPU Chromium na linuxovém hostiteli.
// Firefox kreslí WebGL vždy přes systémovou Mesu a bez X displeje WebGL nemá (spouštět pod `xvfb-run -a`).
//
// `soft` = bez GPU (delší timeouty T, menší okno, nižší kvalita podle testu). Po načtení stránky ověří
// `checkRenderer(page)`, že WebGL opravdu kreslí zvolený vykreslovač: tichý návrat Chromia na SwiftShader by bránu
// zpomalil bez povšimnutí.
//
// Každá stránka z `launchBrowser()` má hlídač `webglcontextlost`: když prohlížeč ztratí WebGL kontext (např. po
// pádu GPU procesu nebo vyčerpání paměti), test hned skončí kódem 1 s příčinou, vykreslovačem, verzí Mesy, volnou
// pamětí, kódem konce GPU procesu a koncem stderr prohlížeče (`browser-log.mjs`). Ztrátu neskrývá ani neopakuje. Testy, které ztrátu kontextu vyvolávají záměrně a ověřují reakci hry
// nebo obnovu (`tile-failure.mjs`, `multi-draw-lifecycle.mjs`), předají `allowContextLoss: true`.
import { browserLogReport, releaseDebugEnv } from './browser-log.mjs'; // musí být před Playwrightem
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { chromium, errors, firefox, webkit } from '@playwright/test';

releaseDebugEnv();

export const engine = process.env.PW_BROWSER ?? 'chromium';
const GLS = ['gpu', 'mesa', 'swiftshader'];
export const gl = process.env.PW_GL ?? (process.env.PW_SWIFTSHADER ? 'swiftshader' : 'gpu');
if (!GLS.includes(gl)) throw new Error(`PW_GL=${gl}: povolené ${GLS.join(', ')}`);
/** bez GPU: Firefox a WebKit v Playwrightu kreslí softwarově vždy */
export const soft = engine !== 'chromium' || gl !== 'gpu';
/** násobek timeoutů pro softwarové WebGL */
export const T = soft ? 4 : 1;

/** vykreslovač zjištěný při `checkRenderer` pro diagnostiku ztráty kontextu */
const renderers = new WeakMap();
const watchedPages = new WeakSet();
/** události stránek a zprávy klienta Vite pro výpis při pádu testu */
const pageEvents = [], viteMessages = [];
const livePages = new Set();
let fatalWatched = false;

/** verze nainstalovaných balíčků Mesa (na Debianu/Ubuntu přes dpkg-query) */
function mesaVersion() {
  const packages = ['libgl1-mesa-dri', 'libglx-mesa0', 'libegl-mesa0', 'libglapi-mesa'];
  try {
    const out = execFileSync('dpkg-query', ['-W', '-f=${Package} ${Version}\n', ...packages], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (out) return out.split('\n').join(', ');
  } catch (error) {
    const out = String(error.stdout ?? '').trim();
    if (out) return out.split('\n').join(', ');
  }
  return 'nezjištěna (dpkg-query nemá záznam)';
}

/** volná paměť pro diagnostiku; přednost má MemAvailable z /proc/meminfo */
function freeMemory() {
  try {
    const values = new Map();
    for (const line of readFileSync('/proc/meminfo', 'utf8').split('\n')) {
      const match = line.match(/^([^:]+):\s+(\d+) kB/);
      if (match) values.set(match[1], Number(match[2]) * 1024);
    }
    if (values.has('MemAvailable')) {
      const gib = (bytes) => `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
      const swap = values.get('SwapTotal')
        ? `${gib(values.get('SwapFree') ?? 0)} z ${gib(values.get('SwapTotal'))}`
        : 'bez swapu';
      return `MemAvailable ${gib(values.get('MemAvailable'))}, MemFree ${gib(values.get('MemFree') ?? 0)}, `
        + `volný swap ${swap} (celkem ${gib(values.get('MemTotal') ?? 0)})`;
    }
  } catch { /* jiný systém než Linux */ }
  return `volných ${(os.freemem() / 1024 ** 3).toFixed(2)} GiB z ${(os.totalmem() / 1024 ** 3).toFixed(2)} GiB`;
}

/** skript stránky: zachytí `webglcontextlost` a předá ho Node části; událost nemění ani nezastavuje */
function installContextLossProbe({ binding }) {
  if (window.__pragueContextLossProbe) return;
  window.__pragueContextLossProbe = true;
  window.addEventListener('webglcontextlost', (event) => {
    try {
      const target = event.target;
      window[binding]?.({
        statusMessage: typeof event.statusMessage === 'string' ? event.statusMessage : '',
        tag: target?.tagName ?? '',
        id: target?.id ?? '',
        url: location.href,
      });
    } catch { /* diagnostika nesmí změnit průběh události */ }
  }, true);
}

/** vykreslovač po ztrátě kontextu, když ho test předtím nezjistil přes `checkRenderer` */
async function probeRenderer(page) {
  try {
    const value = await Promise.race([
      page.evaluate(() => {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2') ?? c.getContext('webgl');
        if (!gl) return '';
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      }),
      new Promise((resolve) => setTimeout(() => resolve(''), 1500)),
    ]);
    return value || '(nezjištěn)';
  } catch {
    return '(nezjištěn)';
  }
}

/** okamžité ukončení testu při `webglcontextlost` s jasnou diagnostikou prostředí */
async function watchContextLoss(page) {
  if (watchedPages.has(page)) return;
  watchedPages.add(page);
  await reportNavigation(page);
  const binding = '__pragueContextLost';
  await page.exposeFunction(binding, async (info) => {
    const renderer = renderers.get(page) || await probeRenderer(page);
    await new Promise((resolve) => setTimeout(resolve, 500)); // výpis prohlížeče se do souboru zapisuje průběžně
    const lines = [
      '✗ ZTRÁTA WEBGL KONTEXTU (webglcontextlost): test okamžitě končí nenulovým kódem.',
      `  příčina: událost webglcontextlost — stránka přišla o WebGL kontext${info?.statusMessage ? ` (statusMessage: „${info.statusMessage}“)` : ''}`
        + ` na ${info?.tag || 'canvas'}${info?.id ? '#' + info.id : ''} (${info?.url || '?'})`,
      `  vykreslovač: ${renderer}`,
      `  Mesa: ${mesaVersion()}`,
      `  volná paměť: ${freeMemory()}`,
      ...browserLogReport(),
      '  test ztrátu neskrývá, sám ji neopakuje a nezkouší znovu.',
    ];
    process.stderr.write(lines.join('\n') + '\n');
    process.exit(1);
  });
  await page.addInitScript(installContextLossProbe, { binding });
  // addInitScript platí až pro další navigaci; aktuální dokument (např. před setContent) pokryjeme zvlášť.
  await page.evaluate(installContextLossProbe, { binding }).catch(() => {});
}

/** skript stránky: ohlásí každé vyžádané načtení i s místem v kódu; událost `navigate` přichází ještě uvnitř volání */
function installNavigationProbe() {
  if (window !== window.top || window.__pragueNavigationProbe || !window.navigation) return;
  window.__pragueNavigationProbe = true;
  window.navigation.addEventListener('navigate', (event) => {
    if (event.hashChange || event.destination?.sameDocument) return;
    const stack = String(new Error().stack ?? '').split('\n').slice(2, 8).map((line) => line.trim()).join(' ← ');
    console.debug(`[navigace] ${event.navigationType} ${event.destination?.url ?? ''} ${stack || '(bez kódu stránky)'}`);
  });
}

/**
 * Zapisuje, proč se stránka znovu načetla nebo zmizela. Playwright hlásí jen „Execution context was destroyed“, klient
 * Vite při ztrátě spojení načte hru znovu bez záznamu ve `vite.log` a při pádu procesu stránky dorazí jeho událost
 * až po chybě testu; proto výpis před koncem ještě chvíli počká (`reportFatal`). Výsledek testu nemění.
 */
async function reportNavigation(page) {
  const say = (text) => {
    const line = `[stránka ${new Date().toISOString()}] ${text}`;
    pageEvents.push(line);
    process.stderr.write(line + '\n');
  };
  let loads = 0;
  livePages.add(page);
  page.on('close', () => livePages.delete(page));
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame() && frame.url() !== 'about:blank' && ++loads > 1) say(`${loads}. načtení: ${frame.url()}`);
  });
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('[navigace] ')) { if (loads) say(text); }
    else if (/^\[vite\]/.test(text)) {
      viteMessages.push(`${new Date().toISOString()} ${text.slice(0, 300)}`);
      if (/^\[vite\] (server connection lost|page reload|failed to connect)/.test(text)) say(text);
    }
  });
  page.on('websocket', (socket) => {
    socket.on('socketerror', (error) => say(`WebSocket ${socket.url()}: ${error}`));
    socket.on('close', () => { if (!page.isClosed()) say(`WebSocket ${socket.url()} se zavřel`); });
  });
  reportFatal();
  page.on('crash', () => {
    livePages.delete(page);
    say(`proces stránky spadl (${freeMemory()})`);
    // Playwright rozdělaný evaluate po pádu neukončí a test by visel až do časového limitu;
    // test s vlastním zpracováním pádu (long-run, budget) si konec řídí sám
    if (page.listenerCount('crash') === 1) setImmediate(() => { throw new Error('Page crashed: proces stránky spadl'); });
  });
  if (engine !== 'chromium') return;
  await page.addInitScript(installNavigationProbe);
  // důvod od samotného Chromia, i když navigaci nevyvolal kód stránky
  const cdp = await page.context().newCDPSession(page);
  const main = (await cdp.send('Page.getFrameTree')).frameTree.frame.id;
  cdp.on('Page.frameRequestedNavigation', (event) => {
    if (loads && event.frameId === main) say(`Chromium: navigace „${event.reason}“ na ${event.url}`);
  });
  cdp.on('Inspector.targetCrashed', () => say('Chromium: pád procesu stránky'));
  await cdp.send('Page.enable');
}

/**
 * Stav stránek po chybě testu. Playwright hlásí jako navigaci i jiné chyby protokolu (např. příslib uklizený z paměti);
 * stránka načtená dávno před chybou, která dál odpovídá, znamená, že k navigaci nedošlo.
 */
async function pageStates(failedAt) {
  const states = await Promise.all([...livePages].map(async (page) => {
    const state = await Promise.race([
      page.evaluate(() => ({ from: performance.timeOrigin, sim: window.game?.simTime })).catch((error) => String(error.message).split('\n')[0]),
      new Promise((resolve) => setTimeout(() => resolve('neodpověděla do 2 s'), 2000)),
    ]);
    if (typeof state === 'string') return `stránka po chybě: ${state}`;
    const age = (failedAt - state.from) / 1000;
    return `stránka po chybě odpovídá, dokument vznikl ${Math.abs(age).toFixed(1)} s ${age > 0 ? 'před chybou' : 'po chybě'}`
      + (state.sim === undefined ? ', simulace neběží' : `, simulovaný čas ${Number(state.sim).toFixed(1)} s`);
  }));
  return states.length ? states : ['žádná stránka není otevřená'];
}

/** Nezachycená chyba testu: počká na opožděné události prohlížeče, vypíše je a skončí kódem 1 jako předtím. */
function reportFatal() {
  if (fatalWatched) return;
  fatalWatched = true;
  let failed = false;
  process.on('uncaughtException', (error) => {
    console.error(error);
    if (failed) return;
    failed = true;
    const failedAt = Date.now();
    process.on('exit', () => { process.exitCode = 1; }); // ani dobíhající skript nesmí chybu přepsat úspěchem
    const lost = /context was destroyed|crashed|has been closed|Target closed/i.test(String(error?.message));
    setTimeout(async () => {
      try {
        if (lost) {
          const states = await pageStates(failedAt);
          process.stderr.write([
            '--- proč stránka zmizela ---',
            ...(pageEvents.length ? pageEvents.slice(-10) : ['prohlížeč nehlásil navigaci, zavření WebSocketu ani pád stránky']),
            ...states,
            `poslední zprávy Vite: ${viteMessages.length ? '' : 'žádné'}`, ...viteMessages.slice(-5),
            `volná paměť: ${freeMemory()}`, ...browserLogReport(),
          ].join('\n') + '\n');
        }
      } finally {
        process.exit(1);
      }
    }, lost ? 3000 : 0);
  });
}

/** na každou stránku z `launchBrowser()` pověsí hlídač ztráty WebGL kontextu */
function attachContextLossWatch(browser) {
  if (typeof browser.newPage === 'function') {
    const newPage = browser.newPage.bind(browser);
    browser.newPage = async (...args) => {
      const page = await newPage(...args);
      await watchContextLoss(page);
      return page;
    };
  }
  if (typeof browser.newContext === 'function') {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...args) => {
      const context = await newContext(...args);
      if (typeof context.newPage === 'function') {
        const newPage = context.newPage.bind(context);
        context.newPage = async (...pageArgs) => {
          const page = await newPage(...pageArgs);
          await watchContextLoss(page);
          return page;
        };
      }
      return context;
    };
  }
  return browser;
}

/**
 * Čisté rozhodnutí, zda na dané verzi balíčku Mesa (libgl1-mesa-dri) vypnout anizotropní filtrování.
 * Vrací novou hodnotu MESA_EXTENSION_OVERRIDE, nebo null (neměnit prostředí). Prázdná ani nečíselná verze
 * se nemění; na Mese > 22 také ne.
 */
export function mesa22ExtensionOverride(version, currentOverride) {
  const match = /^(\d+)(?:\.|$)/.exec(String(version ?? '').trim());
  if (!match) return null;
  const major = Number(match[1]);
  if (!Number.isFinite(major) || major > 22) return null;
  const flag = '-GL_EXT_texture_filter_anisotropic';
  const parts = String(currentOverride ?? '').split(',').map(part => part.trim()).filter(Boolean);
  if (parts.includes(flag)) return null;
  return [...parts, flag].join(',');
}

/**
 * Mesa 22 llvmpipe na Debianu 12 zasekne GPU proces při anizotropním filtrování textur terénu (EXT_texture_filter_anisotropic):
 * v budgetu pak watchdog ukončí GPU proces (webglcontextlost), nebo čekání vyprší. Na Mese 22 proto výslovně
 * vypneme jen toto rozšíření; na novější Mese se prostředí nemění. Ověření a rozbor: docs/audit/mesa-22.md.
 */
function mesa22Environment() {
  let version = '';
  try {
    version = execFileSync('dpkg-query', ['-W', '-f=${Version}', 'libgl1-mesa-dri'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch (error) {
    version = String(error.stdout ?? '').trim();
  }
  const override = mesa22ExtensionOverride(version, process.env.MESA_EXTENSION_OVERRIDE);
  return override === null ? null : { ...process.env, MESA_EXTENSION_OVERRIDE: override };
}

const CHROMIUM_ARGS = {
  gpu: ['--enable-gpu', '--ignore-gpu-blocklist'],
  // Bez hlídače zatuhnutí: softwarové kreslení na přetíženém stroji mu vypadá jako zaseknutá karta a GPU proces ukončí
  // (exit_code=512, #1383). Skutečnou ztrátu kontextu test pozná dál.
  mesa: ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--disable-gpu-watchdog'],
  swiftshader: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
};

/**
 * Spustí prohlížeč podle PW_BROWSER a PW_GL.
 * @param {{ args?: string[], firefoxUserPrefs?: Record<string, unknown>, longRun?: boolean, allowContextLoss?: boolean }} [o] args = přepínače
 *   Chromia navíc; longRun = dlouhý funkční skript: se SwiftShaderem bez GPU kompozice (s ní proces prohlížeče roste
 *   o stovky MB za minutu, dokud nespadne; vypne ale WEBGL_multi_draw, proto ne u měření kreslení);
 *   allowContextLoss = test ztrátu WebGL kontextu vyvolává záměrně a ověřuje ji (jinak test okamžitě skončí kódem 1)
 */
export async function launchBrowser(o = {}) {
  const finish = (browser) => o.allowContextLoss ? browser : attachContextLossWatch(browser);
  const mesaEnv = engine === 'chromium' && gl !== 'mesa' ? null : mesa22Environment();
  if (engine === 'firefox') {
    return finish(await firefox.launch({
      headless: !process.env.PW_HEADED,
      firefoxUserPrefs: {
        'webgl.force-enabled': true,
        // Opakované načtení téže adresy bez kliknutí Firefox označí za sledování přesměrováním: píše varování do konzole
        // a smazal by i data stránky. Se hrou to nesouvisí (pád smoke 22. 12., #1383).
        'privacy.bounceTrackingProtection.mode': 0,
        ...o.firefoxUserPrefs,
      },
      ...(mesaEnv ? { env: mesaEnv } : {}),
    }));
  }
  if (engine === 'webkit') return finish(await webkit.launch(mesaEnv ? { env: mesaEnv } : {}));
  if (gl === 'mesa' && !process.env.DISPLAY) {
    throw new Error('PW_GL=mesa potřebuje X displej (spusť pod `xvfb-run -a -s "-screen 0 1400x900x24"`)');
  }
  const options = {
    channel: process.env.PW_CHANNEL || (gl === 'gpu' ? 'chrome' : undefined),
    // Mesa jen s oknem: bez něj `--use-angle=gl` tiše spadne zpět na SwiftShader
    headless: gl === 'mesa' ? false : !process.env.PW_HEADED,
    ...(mesaEnv ? { env: mesaEnv } : {}),
    args: [
      ...CHROMIUM_ARGS[gl],
      ...(gl === 'gpu' && process.env.PW_GPU_BACKEND === 'egl' ? ['--use-gl=angle', '--use-angle=egl'] : []),
      ...(gl === 'gpu' && process.env.PW_GPU_BACKEND === 'gl' ? ['--use-gl=angle', '--use-angle=gl', '--disable-software-rasterizer'] : []),
      ...(gl === 'gpu' && process.env.PW_GPU_BACKEND === 'vulkan' ? ['--use-gl=angle', '--use-angle=vulkan'] : []),
      ...(o.longRun && gl === 'swiftshader' ? ['--disable-gpu-compositing'] : []),
      ...(o.args ?? []),
    ],
  };
  if (gl !== 'mesa') return finish(await chromium.launch(options));

  // Po lhůtě Playwright ukončí vznikající proces. Nový pokus se týká jen
  // startu Chromia, ještě před vytvořením kontextu nebo stránky.
  const timeout = 45_000;
  for (const attempt of [1, 2]) {
    try {
      return finish(await chromium.launch({ ...options, timeout }));
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
      const stderr = error.message.split('\n').filter(line => /\[pid=\d+\]\[err\]/.test(line));
      const message = `Chyba prostředí: Chromium na Mese pod Xvfb neodpovědělo do ${timeout / 1000} s (pokus ${attempt}/2).`;
      console.error(message, stderr.length ? '\n' + stderr.join('\n') : 'Playwright nepřiložil stderr Chromia.');
      if (attempt === 2) throw new Error(message, { cause: error });
    }
  }
}

/** popis prohlížeče a vykreslovače do logu */
export function describe(browser) {
  return `${engine} ${browser.version()}${engine === 'chromium' ? `, PW_GL=${gl}` : ''}`;
}

/** očekávaný vykreslovač WebGL (UNMASKED_RENDERER) podle PW_GL; null = nekontroluje se */
const EXPECT = { mesa: /llvmpipe|Mesa/i, swiftshader: /SwiftShader/i };

/**
 * Vypíše vykreslovač WebGL stránky a u Chromia s PW_GL=mesa|swiftshader ověří, že odpovídá; jinak vyhodí chybu.
 * Volat po `page.goto` (na libovolné stránce téhož prohlížeče).
 * @returns {Promise<string>} řetězec vykreslovače
 */
export async function checkRenderer(page) {
  const r = await page.evaluate((isFirefox) => {
    const c = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
    if (!c) return '';
    const ext = isFirefox ? null : c.getExtension('WEBGL_debug_renderer_info');
    return String(c.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : c.RENDERER));
  }, engine === 'firefox');
  console.log('WebGL:', r || '(bez WebGL)');
  if (r) renderers.set(page, r);
  const want = engine === 'chromium' ? EXPECT[gl] : null;
  if (want && !want.test(r)) throw new Error(`PW_GL=${gl}, ale WebGL kreslí „${r || 'nic'}“`);
  if (process.env.PW_REQUIRE_NVIDIA === '1' && !/NVIDIA/i.test(r))
    throw new Error(`Je vyžadována grafická karta NVIDIA, ale WebGL kreslí „${r || 'nic'}“`);
  if (gl === 'gpu' && engine === 'chromium' && /SwiftShader|llvmpipe/i.test(r)) {
    console.warn('pozor: PW_GL=gpu, ale WebGL kreslí softwarově');
  }
  return r;
}

/** Noční scénáře na Mese mají pokrýt i střední detaily. Běžné CI a místní běhy si nechají své nastavení. */
export function isNightlyScenario() {
  return process.env.GITHUB_JOB === 'long-e2e' && process.env.GITHUB_WORKFLOW_REF?.includes('/.github/workflows/nightly.yml@');
}

export function scenarioUrl(base, quality = 'medium') {
  const url = new URL(base);
  if (isNightlyScenario() && !url.searchParams.has('quality')) url.searchParams.set('quality', quality);
  return url;
}

/** Standardní test má stabilní start bez průletu. Staré skripty bez parametru
 * používají stejný výchozí režim podle navigator.webdriver. */
export function gameUrl({ title = false } = {}) {
  const url = scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('title', title ? '1' : '0');
  return url;
}

/** Kvalita z `?quality=…` skutečně platí; bez grafické karty je výchozí nízká a snímek by klamal. */
export async function checkQuality(page, want) {
  const quality = await page.evaluate(() => window.game.settings.quality);
  console.log('Kvalita:', quality);
  if (quality !== want) throw new Error(`Stránka má kvalitu „${quality}“ místo „${want}“`);
  return quality;
}
