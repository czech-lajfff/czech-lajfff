// Dohled stínů, ostrost textur a světlo lamp za běhu: snímky krajních hodnot, chyby WebGL a skutečný dopad na obraz.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/graphics-options.mjs <složka> [ultra|medium]
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const [out = 'test-results/graphics-options', quality = 'ultra'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const page = await (await browser.newContext({ locale: 'cs-CZ', viewport: { width: 640, height: 360 } })).newPage();
page.setDefaultTimeout(120_000 * T);
page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' || /WebGL: INVALID|THREE\.WebGLProgram/.test(m.text())) check(false, `konzole: ${m.text().slice(0, 300)}`); });
await fixClock(page, [2026, 6, 21]);
const url = gameUrl();
url.searchParams.set('quality', quality);
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
await checkRenderer(page);
await startGame(page, { input: 'keyboard' });
await clearWeather(page);

/** nastaví volbu, počká na čtyři snímky a vrátí stav; `frames` = kolik ještě dokreslit (lampy) */
const set = (patch) => page.evaluate(async (patch) => {
  const g = window.game;
  g.setSettings({ ...g.settings, ...patch, quality: 'custom' });
  await g.view.ready;
  const start = g.renderer.info.render.frame;
  while (g.renderer.info.render.frame < start + 8) await new Promise(requestAnimationFrame);
  const gl = g.renderer.getContext(), ext = gl.getExtension('EXT_texture_filter_anisotropic');
  // největší anizotropie mezi právě navázanými texturami
  const active = gl.getParameter(gl.ACTIVE_TEXTURE);
  let aniso = 0;
  for (let i = 0; ext && i < 16; i++) {
    gl.activeTexture(gl.TEXTURE0 + i);
    for (const [target, bound] of [[gl.TEXTURE_2D, gl.TEXTURE_BINDING_2D], [gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BINDING_2D_ARRAY]]) {
      if (gl.getParameter(bound)) aniso = Math.max(aniso, gl.getTexParameter(target, ext.TEXTURE_MAX_ANISOTROPY_EXT));
    }
  }
  gl.activeTexture(active);
  return { error: gl.getError(), aniso: ext ? aniso : null, half: g.sky.sun.shadow.camera.right, texel: g.sky.sun.shadow.mapSize.x };
}, patch);
const shot = (name) => page.screenshot({ path: `${out}/${quality}-${name}.png` });

try {
  for (const shadowRange of [40, 90, 200]) {
    const s = await set({ shadowRange });
    check(!s.error && Math.abs(s.half - shadowRange) < 1, `dohled stínů ${shadowRange} m: mapa ±${s.half} m, chyba ${s.error}`);
    await shot(`stiny-${shadowRange}`);
  }
  await set({ shadowRange: 90 });
  for (const textureSharpness of [16, 4, 1, 16]) {
    const s = await set({ textureSharpness });
    // Mesa bez karty filtr neumí, volba tam jen nesmí vadit; se SwiftShaderem (PW_GL=swiftshader) se ověří i hodnota
    if (s.aniso === null) { check(!s.error, `ostrost ${textureSharpness}: vykreslovač filtr neumí, bez chyby`); continue; }
    check(!s.error && s.aniso <= textureSharpness && (textureSharpness === 1 || s.aniso > 1), `ostrost ${textureSharpness}: nejvýš ${s.aniso}×, chyba ${s.error}`);
    await shot(`ostrost-${textureSharpness}`);
  }
  await page.evaluate(() => { const g = window.game; g.time.seconds = 23 * 3600; });
  for (const lampDetail of ['high', 'low']) {
    const s = await set({ lampDetail });
    check(!s.error, `lampy ${lampDetail}: chyba ${s.error}`);
    await shot(`lampy-${lampDetail}`);
  }
} catch (e) { check(false, e.message); }
await browser.close();
process.exit(failed ? 1 : 0);
