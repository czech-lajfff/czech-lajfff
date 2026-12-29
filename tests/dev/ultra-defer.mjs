// Odložené stahování Ultra: konečný obraz je stejný jako bez odkladu, údaj v panelu FPS, spořič dat a video výměny.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-defer.mjs <složka> [postup]
// `postup` = jen běh s odkladem do nasazení všech dat (údaj v panelu, pořadí, video), bez porovnání obrazu.
// Dva běhy bez odkladu určí, o kolik se obraz liší sám od sebe; běh s odkladem se smí lišit jen podobně.
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/ultra-defer', short = process.argv[3] === 'postup';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const size = { width: 640, height: 360 };

async function run(name, defer) {
  const context = await browser.newContext({ locale: 'cs-CZ', viewport: size, ...(defer ? { recordVideo: { dir: out, size } } : {}) });
  const page = await context.newPage(), opened = Date.now();
  page.setDefaultTimeout(240_000 * T);
  page.on('pageerror', (e) => check(false, `${name}: chyba stránky: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || /WebGL: INVALID|Ultra: .*nepodařilo/.test(m.text())) check(false, `${name}: konzole: ${m.text().slice(0, 200)}`); });
  await fixClock(page, [2026, 6, 15]);
  await page.addInitScript(() => {
    let seed = 0x1537;
    Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    if (location.search.includes('defer=1')) Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
  });
  const url = gameUrl();
  for (const [k, v] of Object.entries({ quality: 'ultra', fps: '1', defer: defer ? '1' : '0' })) url.searchParams.set(k, v);
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  if (defer) {
    const early = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /textures\/ultra|people-ultra|models\/ultra/.test(e.name)).length);
    check(early === 0, `${name}: do úvodní obrazovky se data Ultra nestahují (${early})`);
  }
  // zápis od začátku: na místním serveru se data stáhnou dřív, než se pořídí snímky panelu
  await page.evaluate(async () => {
    const { ultraMode } = await import('/src/render/ultraMode.ts'), steps = window.steps = [];
    // po změně souborů za běhu dá vývojový server testu jinou kopii modulu, než má simulace
    if (!ultraMode.entries.size) throw new Error('jiná kopie ultraMode, restartuj vývojový server');
    window.ultraMode = ultraMode;
    window.stepTimer = setInterval(() => { const p = ultraMode.progress; if (p !== null && steps.at(-1) !== p) steps.push(p); }, 20);
  });
  await startGame(page, { input: 'keyboard' });
  await clearWeather(page);
  if (defer) {
    await page.evaluate(() => window.game.fps.toggle(true));
    await page.waitForFunction(() => /Stahuji podrobnosti Ultra, \d+/.test(document.querySelector('.fps-note')?.textContent ?? ''));
    check(await page.isVisible('[data-act="saver"]'), `${name}: spořič dat nabízí nižší úroveň`);
    check(await page.evaluate(() => window.game.settings.quality === 'ultra'), `${name}: úroveň se sama nepřepnula`);
    await page.screenshot({ path: `${out}/panel.png` });
    await page.evaluate(() => window.game.fps.toggle(false));
    await page.screenshot({ path: `${out}/pred-vymenou.png` });
  }
  const steps = await page.evaluate(async () => {
    while (window.ultraMode.loading) await new Promise((r) => setTimeout(r, 50));
    clearInterval(window.stepTimer);
    return window.steps;
  });
  if (defer) check(steps.length > 3 && steps.every((p, i) => !i || p >= steps[i - 1]), `${name}: postup jen roste (${steps.map((p) => Math.round(p * 100)).join(', ')} %)`);
  const programs = await page.evaluate(() => [...window.ultraMode.entries].map((e) => `${e.feature.name}:${e.applied}`).sort().join(' '));
  if (defer) console.log(`  ${name}: vše nasazené ${((Date.now() - opened) / 1000).toFixed(0)} s od začátku videa`);
  const video = page.video(), close = async () => { await context.close(); if (video) await video.saveAs(`${out}/vymena.webm`); };
  if (short) {
    await page.waitForFunction(() => !window.game.ultraLandmarks?.pending, null, { timeout: 180_000 * T });
    await waitForSim(page, 1, 60_000 * T);
    await page.screenshot({ path: `${out}/po-vymene.png` });
    return { programs, close };
  }
  // stejné místo, čas i pohled; lidé a auta se hýbou, proto se schovají
  await page.evaluate(async () => {
    const g = window.game;
    await g.waitSim(3);
    while (!g.view.ultra || g.ultraLandmarks?.pending) await new Promise((r) => setTimeout(r, 200));
    document.querySelector('#hud').style.visibility = 'hidden';
    g.time.seconds = 13 * 3600;
    const p = g.player.pos;
    g.player.spawn(p.x, p.z, 0.6);
    g.rig.yaw = 0.6; g.rig.pitch = 0; g.rig.firstPerson = true; g.rig.target.copy(g.player.pos); g.rig.snap();
    g.people.mesh.visible = false; g.people.crowd && (g.people.crowd.group.visible = false);
    g.setSettings({ ...g.settings, pedDensity: 0, trafficCars: 10 });
    await g.waitSim(6);
    const f = g.renderer.info.render.frame;
    while (g.renderer.info.render.frame < f + 8) await new Promise(requestAnimationFrame);
  });
  const png = await page.screenshot({ path: `${out}/${name}.png` });
  return { png: png.toString('base64'), programs, close };
}

/** průměrný rozdíl kanálu (0–255) a podíl pixelů s rozdílem nad 24 */
const compare = (page, a, b) => page.evaluate(async ([a, b]) => {
  const data = await Promise.all([a, b].map(async (x) => {
    const image = new Image(); image.src = `data:image/png;base64,${x}`; await image.decode();
    const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
    c.drawImage(image, 0, 0); return c.getImageData(0, 0, image.width, image.height).data;
  }));
  let sum = 0, big = 0;
  for (let i = 0; i < data[0].length; i += 4) {
    let m = 0;
    for (let k = 0; k < 3; k++) { const d = Math.abs(data[0][i + k] - data[1][i + k]); sum += d; m = Math.max(m, d); }
    if (m > 24) big++;
  }
  const n = data[0].length / 4;
  return { mean: sum / n / 3, big: big / n };
}, [a, b]);

try {
  if (short) {
    const r = await run('odlozene', true);
    await r.close();
    check(r.programs.length > 0 && !r.programs.includes('false'), `všechna odložená data jsou nasazená: ${r.programs}`);
    await browser.close();
    process.exit(failed ? 1 : 0);
  }
  const results = [];
  for (const [name, defer] of [['hned-1', false], ['hned-2', false], ['odlozene', true]]) { const r = await run(name, defer); await r.close(); results.push(r); }
  const page = await browser.newPage(), [a, b, c] = results;
  const noise = await compare(page, a.png, b.png), diff = await compare(page, a.png, c.png), text = (d) => `průměr ${d.mean.toFixed(2)}, výrazně jiných ${(d.big * 100).toFixed(2)} % pixelů`;
  check(a.programs.length > 0 && a.programs === c.programs, `nasazené doplňky jsou stejné: ${c.programs}`);
  check(diff.mean <= noise.mean * 1.5 + 0.5 && diff.big <= noise.big * 1.5 + 0.005, `konečný obraz je stejný (${text(diff)}; dva běhy bez odkladu: ${text(noise)})`);
} catch (e) { check(false, e.message); }
await browser.close();
process.exit(failed ? 1 : 0);
