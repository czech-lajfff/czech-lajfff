// Prvky Ultra po jednom: vypnutí a zapnutí za běhu, počet průchodů a volání, chyby WebGL, nabídka s hledáním.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-parts.mjs <složka> [prvek,prvek…]
// Na softwarovém WebGL ověřuje jen funkci; ceny prvků měří benchmark na skutečné kartě.
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const [out = 'test-results/ultra-parts', only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
/** průchody obrazu, které vypnutím ubudou; ostatní prvky mění scénu, ne obraz */
const PASSES = { ao: 3, reflections: 1, air: 1, bloom: 1, grade: 1 };

const page = await (await browser.newContext({ locale: 'cs-CZ', viewport: { width: 320, height: 180 } })).newPage();
page.setDefaultTimeout(120_000 * T);
page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' || /WebGL: INVALID|THREE\.WebGLProgram/.test(m.text())) check(false, `konzole: ${m.text().slice(0, 300)}`); });
await fixClock(page, [2026, 1, 15]);
const url = gameUrl();
url.searchParams.set('quality', 'ultra');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
await checkRenderer(page);
await startGame(page, { input: 'keyboard' });
await clearWeather(page);

const state = (off) => page.evaluate(async (off) => {
  const g = window.game, { ultraMode } = await import('/src/render/ultraMode.ts');
  // úroveň přepočítává nabídka, stejně jako po klepnutí
  const { matchPreset } = await import('/src/settings/Settings.ts'), next = { ...g.settings, ultraOff: off };
  g.setSettings({ ...next, quality: matchPreset(next) });
  g.view.reflective = () => true; // za sucha se průchod odrazů vynechává a počty by se mezi prvky lišily
  await g.view.ready;
  await ultraMode.settled();
  // dva celé snímky po změně
  const start = g.renderer.info.render.frame;
  while (g.renderer.info.render.frame < start + 4) await new Promise(requestAnimationFrame);
  const { passes, targets } = g.view.info, sun = [];
  g.scene.traverse((o) => { if (o.name.startsWith('ultra:stíny')) sun.push(o.name); });
  return { passes, samples: targets[0].samples, cascades: sun.length, error: g.renderer.getContext().getError(), live: g.view.ultra,
    has: off.map((id) => ultraMode.has(id)), calls: g.renderer.info.render.calls, quality: g.settings.quality };
}, off);

try {
  const ids = only?.split(',') ?? await page.evaluate(async () => (await import('/src/settings/graphicsParts.ts')).PART_IDS);
  const base = await state([]);
  console.log('vše zapnuto', JSON.stringify(base));
  check(base.live && base.samples === 4 && base.cascades === 2 && !base.error, 'Ultra běží se vším');
  for (const id of ids) {
    const t = Date.now(), off = await state([id]);
    const image = PASSES[id] ? off.passes < base.passes : id === 'antialias' ? off.samples === 0 : id === 'fineShadows' ? off.cascades === 0 : off.passes === base.passes;
    check(off.live && !off.error && !off.has[0] && image && off.quality === 'custom', `${id}: vypnuto (${off.passes} průchodů, ${off.samples} vzorků, ${off.cascades} kaskád, chyba ${off.error}, ${Math.round((Date.now() - t) / 100) / 10} s)`);
  }
  if (!only) {
    const none = await state(ids);
    check(none.live && !none.error && none.passes <= 2, `vše vypnuto: ${none.passes} průchody`);
    await page.screenshot({ path: `${out}/vse-vypnuto.png` });
  }
  const back = await state([]);
  check(back.live && !back.error && back.passes === base.passes && back.samples === 4 && back.cascades === 2 && back.quality === 'ultra', 'po zapnutí všeho je zase Ultra');
  await page.screenshot({ path: `${out}/vse-zapnuto.png` });
} catch (e) {
  check(false, String(e).slice(0, 600));
}
await browser.close();
process.exit(failed ? 1 : 0);
