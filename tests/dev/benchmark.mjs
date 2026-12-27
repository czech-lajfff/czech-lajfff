// Benchmark nastavení: přerušení, celý rychlý běh, výsledek, hlášení a uložení doporučení.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/benchmark.mjs <složka> [uvod|vysledek|pamet|beh|dotyk]
// vysledek = obrazovka výsledku a hlášení nad hotovými čísly, bez měření.
// dotyk = v Chromiu klepnutím zkopíruje stejný vložený výsledek ve čtyřech rozměrech.
// pamet = start stránky bez Ultra a nabídka po ukončení stránky během měření Ultra a po obrazovce pádu.
// Bez grafické karty ověřuje jen průběh; naměřená čísla nic neříkají. Celý běh pak trvá i 10 minut.
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/benchmark', part = process.argv[3] ?? 'uvod';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const url = gameUrl();
url.search = '?benchmark=1&back=%3Ftitle%3D1';
const settings = { v: 4, quality: 'low', qualityChosen: true, muted: true, treeDensity: 0.4 };
const open = async (options, stored = settings, before = {}) => {
  const page = await (await browser.newContext({ locale: 'cs-CZ', ...options })).newPage();
  page.setDefaultTimeout(60_000 * T);
  page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') check(false, `konzole: ${m.text()}`); });
  await page.addInitScript(([s, extra]) => { if (!localStorage.getItem('prague-life-settings')) for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v); performance.setResourceTimingBufferSize(3000); if (!localStorage.getItem('prague-life-settings')) localStorage.setItem('prague-life-settings', JSON.stringify(s)); localStorage.setItem('prague-life-save', 'zkouska'); }, [stored, before]);
  await page.goto(url.href);
  await page.waitForSelector('#benchmark [data-act="start"]', { timeout: 300_000 * T });
  await checkRenderer(page);
  return page;
};
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-settings')));

/** nahradí měření hotovými čísly; `scale` < 1 je slabší stroj */
const stub = (page, scale) => page.evaluate(async (scale) => {
    // tentýž modul, který si načetla stránka: po úpravě souboru má u Vite v adrese čas
    const { Runner } = await import(performance.getEntriesByType('resource').find((r) => r.name.includes('/src/benchmark/Runner.ts')).name);
    const row = (n) => { const fps = n * scale; return ({ frames: 300, fps, low1: fps * 0.71, p50: 1000 / fps, p95: 1180 / fps, p99: 1400 / fps, cpu: 420 / fps, gpu: 910 / fps }); };
    Runner.prototype.run = async function () {
      const { quality, qualityChosen, ...low } = this.original;
      const graphics = Object.fromEntries(['shadows', 'shadowMapSize', 'pixelRatio', 'drawDistance', 'treeDensity', 'pedDensity', 'trafficCars', 'streetRange', 'particles', 'autoResolution', 'roofDetail'].map((k) => [k, low[k]]));
      return { kind: 'quick', goal: 60, refresh: 60, held: true, unsteady: true, gpuTimer: true, loadSeconds: 12.34, memoryMb: 812, quality: 'custom',
        graphics: { ...graphics, shadows: true, pixelRatio: 1.25, ultraEffects: true, ultraOff: ['ao', 'fineShadows', 'trees'] }, route: row(61.234),
        levels: { ultra: row(38.71), high: row(84.2), medium: row(143.9), low: row(201.05) }, parts: { ao: 2.345, fineShadows: 4.1, trees: 5.27, air: 0.1, clouds: 1.94, people: 1.2 } };
    };
}, scale);
const SIZES = [['pc', { viewport: { width: 1280, height: 720 } }], ['telefon', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]];
const result = async (page, name) => {
  check(!/NaN|undefined|bench\./.test(await page.innerText('.bench-panel')), `${name}: výsledek má všechny texty a čísla`);
  check(await page.evaluate(() => document.querySelector('.bench-panel').scrollWidth <= innerWidth), `${name}: výsledek se vejde na šířku`);
  check(await page.evaluate(() => [...document.querySelectorAll('.bench-panel [data-act]')].every((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })), `${name}: tlačítka výsledku jsou vidět bez posouvání`);
  check(await page.evaluate(() => { const tops = [...document.querySelectorAll('.bench-choice button')].map((b) => Math.round(b.getBoundingClientRect().top)); return new Set(tops).size === (innerWidth > 600 ? 1 : 2) && tops[1] === tops[2]; }), `${name}: tlačítka výsledku mají správné řádky`);
  await page.screenshot({ path: `${out}/${name}-vysledek.png` });
  await page.click('[data-act="report"]');
  check(await page.evaluate(() => document.querySelector('#report-text details').open === false), `${name}: technické údaje jsou sbalené`);
  const text = await page.evaluate(() => [...document.querySelectorAll('#report-text pre')].map((p) => p.textContent).join('\n\n'));
  check(!/fineShadows|\d\.\d\d/.test(text.split('<details>')[0]), `${name}: shrnutí má názvy prvků a zaokrouhlená čísla`);
  writeFileSync(`${out}/${name}-hlaseni.txt`, text);
  const data = JSON.parse(/```json\n(.*)\n```/.exec(text)[1]);
  check(data.v === 1 && data.route.fps > 0 && Object.keys(data.levels).length === 4, `${name}: hlášení obsahuje trasu a čtyři úrovně`);
  check(!/Mozilla|14\.4\d|50\.0\d/.test(text), `${name}: hlášení neobsahuje userAgent ani polohu`);
  check(await page.innerText('#report-title') === 'Výsledek benchmarku', `${name}: hlášení má vlastní nadpis`);
  await page.screenshot({ path: `${out}/${name}-hlaseni.png` });
  await page.click('#report [data-act="close"]');
  await page.click('[data-act="apply"]');
  await page.waitForURL((u) => u.search === '?title=1');
  const s = await stored(page);
  check(s.quality === data.quality && s.qualityChosen && s.muted === true && s.pixelRatio === data.graphics.pixelRatio && String(s.ultraOff) === String(data.ultraOff), `${name}: doporučení je uložené (${s.quality}), ostatní nastavení zůstalo`);
};
if (part === 'uvod') for (const [name, options] of SIZES) {
  const page = await open(options);
  check(await page.evaluate(() => { const d = new Date(); return d.getFullYear() === 2026 && d.getMonth() === 11 && d.getDate() === 10; }), `${name}: stálé datum`);
  check(await page.evaluate(() => document.getElementById('benchmark').querySelector('.menu-panel').scrollWidth <= innerWidth), `${name}: úvod se vejde na šířku`);
  await page.screenshot({ path: `${out}/${name}-uvod.png` });
  await page.click('[data-act="start"]');
  await page.waitForFunction(() => window.game.director && document.querySelector('.bench-scene')?.textContent);
  await page.waitForTimeout(3000);
  check(await page.evaluate(() => window.game.settings.quality === 'high' && !window.game.player.avatar.root.visible), `${name}: první se měří Vysoká a kamera jede po trase`);
  await page.screenshot({ path: `${out}/${name}-prubeh.png` });
  const mark = () => page.evaluate(() => localStorage.getItem('prague-life-benchmark-run'));
  check(JSON.parse(await mark())?.level === 'high', `${name}: běžící měření má značku`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-act="back"]');
  check(await page.evaluate(() => window.game.settings.quality === 'low' && !window.game.paused), `${name}: Esc vrátí původní nastavení a neotevře pauzu`);
  check(await mark() === '', `${name}: přerušení značku smaže`);
  check(JSON.stringify(await stored(page)) === JSON.stringify(settings), `${name}: uložené nastavení se nezměnilo`);
  await page.click('[data-act="back"]');
  await page.waitForURL((u) => u.search === '?title=1');
  check(await page.evaluate(() => localStorage.getItem('prague-life-save') === 'zkouska'), `${name}: uložený postup zůstal`);
  await page.context().close();
} else if (part === 'pamet') for (const [name, options] of SIZES) {
  // výchozí Ultra a značka, která po ukončené stránce zůstala
  const ultra = { v: 4, quality: 'ultra', qualityChosen: false, muted: true };
  const page = await open(options, ultra, { 'prague-life-benchmark-run': '{"level":"ultra","state":"pending"}', 'prague-life-benchmark': '{"failed":null,"safe":{"quality":"medium","fps":57.6}}' });
  check(await page.evaluate(() => window.game.settings.quality !== 'ultra' && !window.game.view.ultra), `${name}: stránka nestartuje v Ultra`);
  check(JSON.stringify(await stored(page)) === JSON.stringify(ultra), `${name}: uložené nastavení se nezměnilo`);
  const text = await page.innerText('.bench-panel');
  check(/Ultra zavřela/.test(text) && /Střední tu minule běžela 58\u00a0FPS/.test(text) && !/bench\.|\{/.test(text), `${name}: úvod vysvětlí pád a nabídne minulé doporučení`);
  check(await page.evaluate(() => { const p = document.querySelector('.bench-panel'); return p.scrollWidth <= innerWidth && [...p.querySelectorAll('[data-act]')].every((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }); }), `${name}: úvod se vejde a tlačítka jsou vidět`);
  await page.screenshot({ path: `${out}/${name}-po-padu.png` });
  await page.check('input[name="all"]');
  await page.click('[data-act="safe"]');
  await page.waitForURL((u) => u.search === '?title=1');
  const s = await stored(page);
  check(s.quality === 'medium' && s.qualityChosen && !s.ultraEffects && s.muted, `${name}: minulé doporučení je uložené`);
  await page.context().close();
  // obrazovka pádu při měření: obnovení stránky na něj nesmí zapomenout
  const fallen = await open(options);
  await fallen.click('[data-act="start"]');
  await fallen.waitForFunction(() => JSON.parse(localStorage.getItem('prague-life-benchmark-run') || 'null')?.state === 'pending');
  await fallen.evaluate(() => window.game.world.onFatal('zkouška'));
  await fallen.waitForSelector('#crash:not(.hidden)');
  await fallen.reload();
  await fallen.waitForSelector('#benchmark [data-act="start"]', { timeout: 300_000 * T });
  check(/Vysoká zavřela/.test(await fallen.innerText('.bench-panel')), `${name}: po obrazovce pádu a obnovení stránky úvod pád připomene`);
  await fallen.context().close();
} else if (part === 'vysledek' || part === 'dotyk') for (const [name, options] of SIZES) {
  if (part === 'dotyk' && !options.hasTouch) continue;
  const page = await open(options);
  await stub(page, 1);
  if (part === 'dotyk') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.origin });
    await page.tap('[data-act="start"]');
    await page.waitForSelector('[data-act="apply"]');
    for (const [device, w, h] of [['pixel', 360, 808], ['legion', 800, 1280]]) {
      for (const [dir, width, height] of [['vyska', w, h], ['sirka', h, w]]) {
        const label = device + '-' + dir;
        await page.setViewportSize({ width, height });
        await page.screenshot({ path: `${out}/${label}-vysledek.png` });
        await page.tap('#benchmark [data-act="report"]');
        const copy = page.locator('#report [data-act="copy"]');
        await copy.waitFor();
        await page.screenshot({ path: `${out}/${label}-kopie.png` });
        await page.evaluate(() => navigator.clipboard.writeText(''));
        await copy.tap();
        await page.waitForFunction(() => !!document.querySelector('#report [role="status"]').textContent);
        const ok = await page.evaluate(async () => {
          const content = await navigator.clipboard.readText();
          const [summary, data] = [...document.querySelectorAll('#report-text pre')].map(p => p.textContent);
          return !!data && content.startsWith(summary) && content.endsWith(data);
        });
        check(ok, label + ': ve schránce je shrnutí i strojová část');
        await page.tap('#report [data-act="close"]');
      }
    }
  } else {
    await page.click('[data-act="start"]');
    await page.waitForSelector('[data-act="apply"]');
    await result(page, name);
    check((await stored(page)).autoQuality === false, `${name}: stroj s rezervou Auto nedostane`);
    // slabý stroj: trasa pod 30 FPS, nabídne se i Auto a uloží se s doporučením
    const weak = await open(options);
    await stub(weak, 0.4);
    await weak.click('[data-act="start"]');
    await weak.waitForSelector('[data-act="apply"]');
    check(await weak.isChecked('input[name="auto"]'), `${name}: slabý stroj má Auto nabídnuté a zaškrtnuté`);
    check(await weak.evaluate(() => document.querySelector('.bench-panel').scrollWidth <= innerWidth), `${name}: nabídka Auta se vejde na šířku`);
    await weak.screenshot({ path: `${out}/${name}-slaby-vysledek.png` });
    await weak.click('[data-act="apply"]');
    await weak.waitForURL((u) => u.search === '?title=1');
    check((await stored(weak)).autoQuality === true, `${name}: Auto je uložené s doporučením`);
    await weak.context().close();
  }
  await page.context().close();
} else {
  const page = await open({ viewport: { width: 640, height: 360 } });
  const t0 = Date.now();
  await page.click('[data-act="start"]');
  let last = '';
  while (!(await page.$('[data-act="apply"]'))) {
    if (Date.now() - t0 > 1_500_000 || await page.$('[data-act="start"]')) { check(false, 'benchmark se nedokončil'); break; }
    const now = await page.evaluate(() => `${document.querySelector('.bench-step')?.textContent} · ${document.querySelector('.bench-scene')?.textContent} · ${document.querySelector('.bench-fps')?.textContent}`);
    if (now !== last) console.log(`${Math.round((Date.now() - t0) / 1000)} s ${last = now}`);
    await page.waitForTimeout(2000);
  }
  if (!failed) {
    console.log(`doba ${Math.round((Date.now() - t0) / 1000)} s\n${await page.innerText('.bench-panel')}`);
    await page.setViewportSize({ width: 1280, height: 720 });
    await result(page, 'beh');
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
