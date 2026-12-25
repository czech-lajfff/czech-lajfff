// Karta, která program podrobné země v Ultra neunese (málo uniformů nebo textur): zem musí zůstat běžná, ne černá.
// Neúspěch se jen předstírá: programy se značkou ULTRA_GROUND hlásí LINK_STATUS = false.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ground-fallback.mjs [--out=soubor.jpg]
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { setBlind } from '../lib/blind-run.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
const browser = await launchBrowser();
console.log('prohlížeč:', describe(browser));
let failed = false, warned = 0;
const step = (name) => console.log(`${process.uptime().toFixed(0)} s: ${name}`);
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const page = await (await browser.newContext({ locale: 'cs-CZ', viewport: { width: 320, height: 180 } })).newPage();
page.setDefaultTimeout(120_000 * T);
page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
page.on('console', (m) => {
  if (/podrobnou zem grafická karta neunese/.test(m.text())) warned++;
  if (m.type() === 'error' || /WebGL: INVALID/.test(m.text())) check(false, `konzole: ${m.text().slice(0, 400)}`);
});
await page.addInitScript(() => {
  const P = WebGL2RenderingContext.prototype, { shaderSource, attachShader, getProgramParameter } = P, marked = new WeakSet(), bad = new WeakSet();
  window.__failed = 0;
  P.shaderSource = function (s, text) { if (text.includes('#define ULTRA_GROUND')) marked.add(s); return shaderSource.call(this, s, text); };
  P.attachShader = function (p, s) { if (marked.has(s)) bad.add(p); return attachShader.call(this, p, s); };
  P.getProgramParameter = function (p, what) { if (what === this.LINK_STATUS && bad.has(p)) { window.__failed++; return false; } return getProgramParameter.call(this, p, what); };
});
const url = gameUrl();
url.searchParams.set('quality', 'ultra');
try {
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  step('nabídka');
  await checkRenderer(page);
  await startGame(page, { input: 'keyboard' });
  step('hra běží');
  // bez kreslení se doplňky Ultra připraví na softwarovém WebGL v řádu minut, programy země se sestavují i tak
  await setBlind(page, true);
  const r = await page.evaluate(async () => {
    const g = window.game;
    await g.view.ready;
    await (await import('/src/render/ultraMode.ts')).ultraMode.settled();
    g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true);
    await g.waitSim(1);
    const programs = [];
    g.scene.traverse((o) => { for (const m of [o.material].flat()) if (m?.customProgramCacheKey?.().includes('|ultra-zeme')) programs.push(m.name || o.name); });
    return { failed: window.__failed, programs, ultra: !!g.view.ultra };
  });
  step('Ultra připravená');
  check(r.ultra, 'hra běží v Ultra');
  check(r.failed > 0, `podrobná zem se odmítla sestavit (${r.failed}×)`);
  check(warned === 1, `jedno upozornění v konzoli (${warned})`);
  check(!r.programs.length, `žádný materiál nekreslí podrobnou zem (${r.programs.join(', ') || 'žádný'})`);
  await setBlind(page, false);
  // pruh pod středem obrazu zabírá hlavně zem
  const shot = await page.screenshot({ type: 'jpeg', quality: 90, ...(out ? { path: out } : {}) });
  const light = await page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob()), c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
    c.drawImage(bmp, 0, 0);
    const y = Math.round(bmp.height * 0.6), h = Math.round(bmp.height * 0.2), d = c.getImageData(0, y, bmp.width, h).data;
    let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 24) dark++;
    return dark / (d.length / 4);
  }, shot.toString('base64'));
  check(light < 0.2, `země není černá (černých bodů ${(light * 100).toFixed(1)} %)`);
} catch (e) { check(false, 'výjimka: ' + String(e).slice(0, 600)); }
await browser.close();
process.exit(failed ? 1 : 0);
