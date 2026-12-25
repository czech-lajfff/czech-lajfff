// FPS metr, panel rychlé volby kvality a pojistka startu. Funkční kontroly a snímky ve dne a v noci.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/fps-meter.mjs <složka> [ovladani,pc,telefon,uzky,sirka,pojistka,konec,vyzva,pismo,anglictina,let,ultra]
// konec = proces stránky v Ultra ukončí prohlížeč (CDP Page.crash); jen Chromium, bez karty i několik minut.
// vyzva = vzhled zprávy po náhlém konci na počítači a telefonu; pád nahrazuje značka v úložišti.
// Snímky „ukazka-*“ mají dosazené hodnoty FPS (kvůli vzhledu stavů), ostatní ukazují skutečné číslo ze softwarového WebGL.
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';

const [out = 'test-results/fps-meter', only = 'ovladani,pc,telefon,uzky,sirka,pojistka,pismo,anglictina,let'] = process.argv.slice(2);
const want = only.split(',');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ allowContextLoss: true });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };

async function open(options, params, before, same) {
  const context = same ?? await browser.newContext({ locale: 'cs-CZ', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000 * T);
  page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
  await fixClock(page, [2026, 6, 15]);
  if (before) await page.addInitScript(before);
  const url = gameUrl();
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  await startGame(page, { input: options.hasTouch ? 'touch' : 'keyboard' });
  await clearWeather(page);
  return page;
}

const boxes = (page) => page.evaluate(() => {
  const box = (s) => { const el = document.querySelector(s), b = el?.getBoundingClientRect(); return b?.width ? b : null; };
  // číslo rozšiřuje plochu hodin, rozhoduje proto celá plocha
  const cross = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom - .5 && a.bottom > b.top + .5;
  const hits = ['#hud-vitals', '#hud-mission', '#minimap', '.touch-top', '#first-start', '#hud-prompt', '#hud-speedometer:not(.hidden)', '#hud-ride', '#hud-notify'].filter((s) => cross(box('#hud-now'), box(s)));
  if (cross(box('#hud-vitals'), box('.touch-top'))) hits.push('#hud-vitals × .touch-top');
  return hits;
});

/** dosadí vzorek metru; skutečné měření tím stojí */
const sample = (page, fps, state) => page.evaluate(([fps, state]) => {
  const g = window.game, frames = g.telemetry.frames, ms = 1000 / fps;
  g.fps.counter.add = () => ({ fps, worstMs: ms, state });
  if (state !== 'slow') g.fps.counter.slowMs = 0; // stroj bez karty už mohl nasčítat vlastní zpomalení
  frames.stats = () => ({ fps, avgMs: ms, p95Ms: ms * 1.12, frames: 300 });
}, [fps, state]);

async function shots(page, name) {
  const hour = (h) => page.evaluate((h) => { window.game.time.seconds = h * 3600; window.game.city.weather.force('clear', 480, true); }, h);
  const shot = async (id) => { await page.waitForTimeout(1500); await page.screenshot({ path: `${out}/${name}-${id}.png` }); };
  await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, hudFull: true }); g.economy.buyTicket('90'); });
  await hour(13);
  await shot('skutecne-den');
  const hit = await boxes(page);
  check(!hit.length, `${name}: hodiny s číslem nic nepřekrývají${hit.length ? ` (${hit})` : ''}`);
  for (const [time, h] of [['den', 13], ['noc', 22.5]]) {
    await hour(h);
    for (const [state, fps] of [['smooth', 60], ['uneven', 44], ['slow', 23]]) { await sample(page, fps, state); await shot(`ukazka-${time}-${state}`); }
    await page.evaluate(() => window.game.fps.toggle(true));
    await sample(page, 60, 'smooth');
    await shot(`ukazka-${time}-panel`);
    const fits = await page.evaluate(() => { const b = document.getElementById('fps-panel').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; });
    check(fits, `${name} ${time}: panel se vejde na obrazovku`);
    if (time === 'den') {
      check(!await page.locator('.fps-wanted').count(), `${name}: plynulý obraz benchmark nezvýrazní`);
      for (const [n, unit] of [[1, 'snímek/s'], [3, 'snímky/s'], [5, 'snímků/s']]) {
        await page.evaluate(() => { window.game.fps.counter.slowMs = 20_000; });
        await sample(page, n, 'slow');
        await page.waitForFunction((n) => document.querySelector('[data-out="fps"]').textContent === String(n), n);
        check(await page.textContent('[data-out="unit"]') === unit, `${name}: ${n} ${unit}`);
      }
      check(await page.locator('.fps-wanted').isVisible(), `${name}: dlouho pomalý obraz zvýrazní benchmark`);
      await shot('ukazka-dlouho-pomale');
    }
    await page.evaluate(() => window.game.fps.toggle(false));
  }
}

async function controls(page) {
  const g = (fn, arg) => page.evaluate(fn, arg);
  const changes = await g(() => new Promise((done) => {
    let n = 0; const o = new MutationObserver(() => n++);
    o.observe(document.querySelector('#hud-fps'), { childList: true, characterData: true, subtree: true });
    setTimeout(() => { o.disconnect(); done(n); }, 5000);
  }));
  check(/^\d+\u00a0FPS$/.test(await page.textContent('#hud-fps')), 'číslo ukazuje i při pomalém kreslení');
  check(changes <= 10, `číslo se za 5 s změnilo ${changes}× (nejvýš 10×)`);
  await page.keyboard.press('KeyL');
  await page.waitForSelector('#fps-panel:not([hidden])');
  check(await g(() => window.game.input.uiOpen && document.getElementById('fps-panel').contains(document.activeElement)), 'klávesa L otevře panel a přesune do něj fokus');
  await page.click('[data-level="low"]');
  check(await g(() => window.game.settings.quality === 'low' && window.game.settings.qualityChosen && !window.game.renderer.shadowMap.enabled), 'Nízká platí hned');
  await page.click('#fps-panel [data-act="undo"]');
  check(await g(() => window.game.settings.quality === 'medium' && document.querySelector('#fps-panel [data-act="undo"]').hidden), 'Vrátit zpět obnoví Střední');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check(await g(() => document.getElementById('fps-panel').hidden && !window.game.paused && !window.game.input.uiOpen), 'Esc zavře jen panel, pauza se neotevře');
  // při zamčené myši patří klik obrazu, číslo jde stisknout s volným kurzorem
  await g(() => window.game.input.unlock());
  await page.click('#hud-fps');
  await page.click('#fps-panel [data-act="details"]');
  check(await g(() => window.game.settingsMenu.open && !document.getElementById('set-graphics-details').hidden && document.getElementById('fps-panel').hidden), 'Podrobné nastavení otevře rozbalenou grafiku');
  check(await g(() => !document.pointerLockElement), 'v nastavení je kurzor volný');
  await g(() => document.querySelector('[data-toggle="showFps"]').scrollIntoView({ block: 'center' }));
  await page.click('[data-toggle="showFps"]');
  await page.click('#settings [data-act="close"]');
  await page.waitForFunction(() => document.getElementById('hud-fps').hidden);
  check(true, 'v nastavení jde číslo vypnout');
  await g(() => { const { game } = window; game.setSettings({ ...game.settings, showFps: true }); game.setPaused(true); });
  await page.click('#pause [data-act="perf"]');
  check(await g(() => !window.game.paused && window.game.fps.open), 'panel jde otevřít z pauzy');
  await g(() => window.game.fps.toggle(false));
  await g(() => window.game.photo.toggle());
  await page.waitForFunction(() => document.getElementById('hud-fps').hidden);
  check(true, 's fotoaparátem je číslo skryté');
  await g(() => window.game.photo.toggle());
}

try {
  if (want.includes('ovladani')) {
    const page = await open({ viewport: { width: 800, height: 450 } }, { quality: 'medium', fps: '1' });
    await controls(page);
    await page.context().close();
  }
  if (want.includes('pc')) {
    const page = await open({ viewport: { width: 1280, height: 720 } }, { quality: 'medium', fps: '1' });
    await shots(page, 'pc');
    await page.context().close();
  }
  for (const [name, viewport] of [['telefon', { width: 390, height: 844 }], ['uzky', { width: 320, height: 640 }], ['sirka', { width: 844, height: 390 }]]) {
    if (!want.includes(name)) continue;
    const page = await open({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, { quality: 'low', fps: '1', touch: '1' });
    await page.tap('#hud-fps');
    await page.waitForSelector('#fps-panel:not([hidden])');
    await page.tap('#fps-panel [data-act="close"]');
    check(await page.evaluate(() => document.getElementById('fps-panel').hidden), `${name}: klepnutí otevře a zavře panel`);
    await shots(page, name);
    await page.context().close();
  }
  // jen vzhled: větší písmo a angličtina na telefonu i počítači, let; `ultra` má skutečné hodnoty a trvá dlouho
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, desk = { viewport: { width: 1280, height: 720 } };
  for (const [name, options, params, prepare] of [
    ['pismo', phone, { quality: 'low', touch: '1' }, { largeText: true, hudFull: true }],
    ['pismo', desk, { quality: 'low' }, { largeText: true, hudFull: true }],
    ['anglictina', { ...phone, locale: 'en-GB' }, { quality: 'low', touch: '1' }, { hudFull: true }],
    ['let', phone, { quality: 'low', touch: '1' }, {}],
    ['let', desk, { quality: 'low' }, {}],
    ['ultra', phone, { quality: 'ultra', touch: '1' }, {}],
    ['ultra', desk, { quality: 'ultra' }, {}],
  ]) {
    if (!want.includes(name)) continue;
    const page = await open(options, { fps: '1', ...params }), id = `${name}-${options.hasTouch ? 'telefon' : 'pc'}`;
    await page.evaluate((s) => { const g = window.game; g.setSettings({ ...g.settings, ...s }); g.time.seconds = 13 * 3600; }, prepare);
    if (name === 'let') await page.evaluate(() => { const g = window.game, v = g.vehicles.vehicles.find((v) => v.kind === 'plane'); g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); v.throttle = 1; });
    if (name === 'ultra') { await page.evaluate(async () => { await window.game.view.ready; const { ultraMode } = await import('/src/render/ultraMode.ts'); await ultraMode.settled(); }); await page.waitForTimeout(20_000); }
    else await sample(page, 144, 'smooth');
    await page.waitForTimeout(4000);
    const hit = await boxes(page);
    check(!hit.length, `${id}: hodiny s číslem nic nepřekrývají${hit.length ? ` (${hit})` : ''}`);
    await page.screenshot({ path: `${out}/${id}.png`, timeout: 120_000 });
    await page.evaluate(() => window.game.fps.toggle(true));
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `${out}/${id}-panel.png`, timeout: 120_000 });
    const cut = await page.evaluate(() => { const p = document.getElementById('fps-panel'), b = p.getBoundingClientRect(); return b.right > innerWidth || b.bottom > innerHeight || [...p.querySelectorAll('button')].some((x) => x.scrollWidth > x.clientWidth + 1); });
    check(!cut, `${id}: panel i popisky tlačítek se vejdou`);
    await page.context().close();
  }
  if (want.includes('pojistka')) {
    // jako člověk: automatický prohlížeč pojistku nemá
    const page = await open({ viewport: { width: 800, height: 450 } }, {}, () => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      if (localStorage.getItem('prague-life-settings') !== null) return;
      localStorage.setItem('prague-life-settings', JSON.stringify({ v: 4, quality: 'medium', weather: 'climate' }));
      localStorage.setItem('prague-life-start', JSON.stringify({ level: 'medium', state: 'failed' }));
    });
    const state = () => page.evaluate(() => ({
      now: window.game.settings.quality, stored: JSON.parse(localStorage.getItem('prague-life-settings')).quality,
      record: JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('prague-life-start:')) ?? '') ?? 'null'), note: document.getElementById('hud-notify').textContent,
    }));
    const s = await state();
    check(s.now === 'low' && s.stored === 'medium', `po selhání běží ${s.now}, uložená volba zůstala ${s.stored}`);
    check(/Minulé spuštění/.test(s.note), 'snížení úrovně se vysvětlí');
    await page.screenshot({ path: `${out}/pojistka.png` });
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('prague-life-start:') && localStorage.getItem(k).includes('running')), null, { timeout: 60_000 * T });
    check(true, 'po deseti sekundách běhu je úroveň ověřená');
    await page.evaluate(() => window.game.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
    await page.waitForSelector('#crash:not(.hidden)');
    const after = await state();
    check(after.record?.state === 'lost' && after.record.level === 'low', 'ztráta grafiky se zapíše pro příští start');
    await page.context().close();
  }
  if (want.includes('konec')) {
    const small = { viewport: { width: 480, height: 270 } };
    const human = () => {
      if (location.protocol === 'about:') return;
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      if (localStorage.getItem('prague-life-settings') === null) localStorage.setItem('prague-life-settings', JSON.stringify({ v: 4, quality: 'ultra', qualityChosen: false, weather: 'climate', muted: true }));
    };
    const state = (page) => page.evaluate(() => ({
      now: window.game.settings.quality, stored: JSON.parse(localStorage.getItem('prague-life-settings')).quality, marks: Object.keys(localStorage).filter((k) => k.startsWith('prague-life-start')).map((k) => JSON.parse(localStorage.getItem(k))),
      falls: JSON.parse(localStorage.getItem('prague-life-falls') ?? '{"times":[],"hold":null}'), note: document.querySelector('#perf-prompt:not([hidden]) p')?.textContent ?? '',
    }));
    const kill = async (page) => {
      const crashed = page.waitForEvent('crash'), cdp = await page.context().newCDPSession(page);
      cdp.send('Page.crash').catch(() => {});
      await crashed;
      await page.close();
    };
    const running = (page) => page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('prague-life-start:') && localStorage.getItem(k).includes('running')), null, { timeout: 900_000 });
    let page = await open(small, {}, human);
    const context = page.context();
    await running(page);
    check((await state(page)).now === 'ultra', 'Ultra běží a po ověření má značku');
    // běžné obnovení stránky není pád
    await page.goto('about:blank'); await page.close();
    page = await open(small, {}, human, context);
    let s = await state(page);
    check(s.now === 'ultra' && !s.falls.times.length, 'odchod ze stránky se jako pád nepočítá');
    await running(page);
    await kill(page);
    page = await open(small, {}, human, context);
    await page.waitForSelector('#perf-prompt:not([hidden])');
    s = await state(page);
    console.log(JSON.stringify(s));
    check(s.now === 'high' && s.stored === 'ultra' && s.falls.times.length === 1 && s.falls.hold === null, `po ukončení procesu běží ${s.now}, uložená volba zůstala ${s.stored}`);
    check(/nečekaně skončil/.test(s.note) && await page.isVisible('[data-perf="ultra"]') && !await page.isVisible('[data-perf="lower"]'), 'zpráva to vysvětlí a nabídne „Vrátit Ultra“');
    check(s.marks.length === 1, 'zůstala jen značka běžící stránky');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${out}/konec-pc.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${out}/konec-uzky.png` });
    // myš je zamčená v obraze, výzva se ovládá klávesnicí
    await page.keyboard.press('Tab');
    check(await page.evaluate(() => document.activeElement?.dataset.perf) === 'benchmark', 'Tab nejdřív vybere benchmark');
    await page.keyboard.press('Tab');
    check(await page.evaluate(() => document.activeElement?.dataset.perf) === 'ultra', 'další Tab „Vrátit Ultra“');
    await page.keyboard.press('Enter');
    s = await state(page);
    check(s.now === 'ultra' && s.stored === 'ultra' && !s.falls.times.length, 'tlačítko vrátí Ultra a počítání pádů začne znovu');
    await context.close();
  }
  if (want.includes('vyzva')) {
    const fallen = () => {
      if (location.protocol === 'about:') return;
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      if (localStorage.getItem('prague-life-settings') !== null) return;
      localStorage.setItem('prague-life-settings', JSON.stringify({ v: 4, quality: 'ultra', qualityChosen: false, weather: 'climate', muted: true }));
      localStorage.setItem('prague-life-start:zkouska', '{"level":"ultra","state":"running"}');
    };
    const touch = { hasTouch: true, isMobile: true };
    for (const [name, options] of [['pc', { viewport: { width: 1280, height: 720 } }], ['telefon', { viewport: { width: 390, height: 844 }, ...touch }], ['maly', { viewport: { width: 375, height: 667 }, ...touch }], ['nizky', { viewport: { width: 740, height: 360 }, ...touch }], ['sirka', { viewport: { width: 844, height: 390 }, ...touch }]]) {
      const page = await open(options, {}, fallen);
      await page.waitForSelector('#perf-prompt:not([hidden])');
      for (const [lang, largeText, long] of [['cs', false], ['en', false], ['cs', true], ['cs', true, 'dlouhy'], ['cs', false, 'patrani'], ['cs', true, 'patrani']]) {
        const label = `${name} ${lang}${largeText ? ' větší písmo' : ''}${long === 'patrani' ? ', peníze, jízdenka a pátrání' : long ? ', delší text' : ''}`;
        await page.evaluate(([language, largeText]) => { const g = window.game; g.setSettings({ ...g.settings, language, largeText }); }, [lang, largeText]);
        // cedule s místem po startu; oznámení přidá test, aby bylo vidět vždy
        await page.waitForTimeout(2000);
        // text po druhém pádu do týdne je delší
        if (long === 'patrani') await page.evaluate(() => {
          const g = window.game, p = g.player.pos, wanted = g.hud.setWanted.bind(g.hud);
          g.setSettings({ ...g.settings, hudFull: true });
          if (!g.economy.ticketMinutes) g.economy.buyTicket('90');
          g.maps.waypoint = { x: p.x + 900, z: p.z, label: 'Náměstí Jiřího z Poděbrad' };
          g.hud.setWanted = () => {};
          wanted({ level: 3, watched: false });
        });
        if (long) await page.evaluate(() => { document.querySelector('#perf-prompt p').textContent = 'Běh v úrovni Ultra znovu nečekaně skončil. Úroveň Vysoká zůstane, dokud Ultra znovu nezapneš.'; });
        await page.evaluate(() => window.game.hud.notify('Zkušební oznámení', 'info', 60_000));
        await page.waitForTimeout(1000);
        const s = await page.evaluate(() => {
          const el = document.getElementById('perf-prompt'), b = el.getBoundingClientRect(), shown = [...el.querySelectorAll('button')].filter((x) => x.offsetWidth);
          const over = ['#hud-place', '#first-start', '#hud-notify', '#minimap', '#hud-vitals', '#hud-wanted', '#hud-mission', '#nav-panel', '#stream-status', '#hud-now', '#hud-help', '.touch-top', '.touch-stick-base', ...document.querySelectorAll('.touch-pad .touch-btn')].filter((q) => { const o = (typeof q === 'string' ? document.querySelector(q) : q)?.getBoundingClientRect(); return o?.width && o.height && o.left < b.right && o.right > b.left && o.top < b.bottom && o.bottom > b.top; });
          const bg = (x) => getComputedStyle(x).backgroundColor;
          return { labels: shown.map((x) => x.textContent), first: shown[0].dataset.perf, accent: bg(shown[0]) !== bg(shown[1]) && bg(shown[1]) === bg(shown[2]), over: over.map((q) => q.dataset?.touch ?? q), cut: shown.some((x) => { const r = x.getBoundingClientRect(); return r.top < b.top || r.bottom > b.bottom || r.left < b.left || r.right > b.right; }), fits: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight };
        });
        check(s.labels.at(-1) === { cs: 'Ponechat Vysokou', en: 'Keep High' }[lang] && s.first === 'benchmark' && s.accent, `${label}: ${s.labels.join(' | ')}, zvýrazněný je benchmark`);
        check(s.fits && !s.over.length, `${label}: výzva se vejde a nic nepřekrývá${s.over.length ? ` (${s.over})` : ''}`);
        if (long === 'patrani') {
          const met = await hudOverlaps(page, { stick: !!options.hasTouch }), seen = await page.evaluate(() => ['hud-money', 'hud-ticket'].every((id) => document.getElementById(id).checkVisibility()) && ['hud-wanted', 'hud-wanted-mini'].some((id) => document.getElementById(id).checkVisibility()));
          check(seen, `${label}: údaje jsou vidět`);
          check(!met.length, `${label}: panely se nepřekrývají${met.length ? ` (${met})` : ''}`);
        }
        check(!s.cut, `${label}: tlačítka jsou celá`);
        await page.screenshot({ path: `${out}/vyzva-${name}-${lang}${largeText ? '-vetsi' : ''}${long ? `-${long}` : ''}.png` });
        if (name === 'maly' && long === 'patrani' && largeText) {
          await page.evaluate(() => { window.game.time.seconds = 22.5 * 3600; });
          await page.waitForTimeout(3000);
          await page.screenshot({ path: `${out}/vyzva-${name}-noc.png` });
        }
      }
      await page.context().close();
    }
  }
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
