// Ultra → střední → 2 minuty bez Ultra (posunuté hodiny ultraMode) → Ultra: postavy se uvolní z karty a vrátí se
// bez stahování. Vypíše počty textur a geometrií, čas do zobrazení podrobných postav a chyby v konzoli.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-people-return.mjs [složka]
// Na softwarovém WebGL ověřuje jen funkci; časy platí jen ze skutečné karty.
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const [out = 'test-results/ultra-people-return'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };

const page = await (await browser.newContext({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } })).newPage();
page.setDefaultTimeout(180_000 * T);
page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' || /WebGL: INVALID|THREE\.WebGLProgram/.test(m.text())) check(false, `konzole: ${m.text().slice(0, 300)}`); });
/** stažené soubory postav; psi (dogs.bin) sdílejí složku, ale po vypnutí Ultra si je `city/dogs.ts` načítá znovu */
const fetched = [];
page.on('request', (r) => { if (/\/people-ultra\//.test(r.url()) && !r.url().endsWith('/dogs.bin')) fetched.push(r.url()); });
await fixClock(page, [2026, 6, 15]);
const url = gameUrl();
url.searchParams.set('quality', 'ultra');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
await checkRenderer(page);
await startGame(page, { input: 'keyboard' });
await clearWeather(page);

const info = () => page.evaluate(() => {
  const g = window.game;
  let people = 0;
  g.scene.getObjectByName('people-ultra')?.children.forEach((c) => { if (c.visible) people++; });
  return { people, ...g.renderer.info.memory };
});
/** přepne úroveň stejně jako nabídka */
const setQuality = (quality) => page.evaluate(async (quality) => {
  const g = window.game, { applyPreset } = await import('/src/settings/Settings.ts');
  g.setSettings({ ...applyPreset(g.settings, quality), autoQuality: false, qualityChosen: true });
}, quality);
/** ms do chvíle, kdy je vidět aspoň `want` podrobných postav */
const shown = async (want) => {
  const t = Date.now();
  await page.waitForFunction((want) => (window.game.scene.getObjectByName('people-ultra')?.children.filter((c) => c.visible).length ?? 0) >= want, want, { polling: 50 });
  return Date.now() - t;
};
const frames = (n) => page.evaluate(async (n) => {
  const start = window.game.renderer.info.render.frame;
  while (window.game.renderer.info.render.frame < start + n) await new Promise(requestAnimationFrame);
}, n);

try {
  await page.evaluate(async () => { const { ultraMode } = await import('/src/render/ultraMode.ts'); await ultraMode.settled(); });
  await shown(1);
  await page.waitForTimeout(10_000);
  const first = await info(), want = Math.max(1, Math.floor(first.people * 0.8));
  console.log('Ultra', JSON.stringify(first));
  await page.screenshot({ path: `${out}/1-ultra.png` });

  await setQuality('medium');
  await frames(10);
  const medium = await info();
  console.log('střední', JSON.stringify(medium));
  check(medium.people === 0, 've střední nejsou podrobné postavy');

  await page.evaluate(async () => {
    const { ultraMode } = await import('/src/render/ultraMode.ts'), real = ultraMode.now;
    ultraMode.now = () => real() + 130_000; // za KEEP_MS
  });
  await frames(10);
  const released = await info();
  console.log('po 2 minutách', JSON.stringify(released));
  check(released.textures < medium.textures && released.geometries < medium.geometries, `uvolněno: textury ${medium.textures} → ${released.textures}, geometrie ${medium.geometries} → ${released.geometries}`);

  const before = fetched.length;
  await setQuality('ultra');
  const ms = await shown(want);
  await page.waitForTimeout(10_000);
  const back = await info();
  console.log('znovu Ultra', JSON.stringify(back));
  check(true, `${want} postav za ${ms} ms`);
  const again = fetched.slice(before).filter((u) => fetched.indexOf(u) < before);
  check(!again.length, `nic se nestáhlo podruhé${again.length ? `: ${again.slice(0, 5).join(' ')}` : ''}`);
  await page.screenshot({ path: `${out}/2-znovu-ultra.png` });
} catch (e) {
  check(false, String(e).slice(0, 600));
}
await browser.close();
process.exit(failed ? 1 : 0);
