// Uvolnění dat po nahrání na kartu (render/releaseBatch.ts, render/uploadOnce.ts) nesmí změnit obraz.
// Test si uvolňovaná pole nechá stranou. Se zastavenou simulací pak každý záběr vykreslí třikrát: tak, jak běží simulace,
// potom s geometrií nově nahranou z uložených polí (jako před úpravou) a znovu původně. Obrazy se musí shodovat na bajt;
// první a třetí kreslení ukazuje, jestli se obraz neliší sám od sebe (za mokra). Nakonec totéž s texturami.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-same.mjs [složka na snímky] [--jen=mhd,ulice]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { VIEWS, aim } from './lib/ultra-views.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';

const out = process.argv[2]?.startsWith('--') ? undefined : process.argv[2], only = process.argv.find((a) => a.startsWith('--jen='))?.slice(6).split(',');
if (out) mkdirSync(out, { recursive: true });
/** [záběr, hodina, mokro] */
const SHOTS = [['ulice', 13, 0], ['ulice', 18, 0], ['ulice', 13, 1], ['mhd', 13, 0], ['mhd', 18, 1], ['namesti', 13, 0], ['namesti', 18, 1], ['kostky', 13, 1]].filter(([n]) => !only || only.includes(n));
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, locale: 'cs-CZ' }), errors = [];
  page.setDefaultTimeout(180_000 * T);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: INVALID/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  await fixClock(page, [2026, 12, 10]);
  for (const [file, from, to] of [
    ['releaseBatch', 'a.array = placeholder(', '(window.__kept ??= new Map()).set(a, a.array), a.array = placeholder('],
    ['uploadOnce', 'texture.onUpdate = null;', 'texture.onUpdate = null; (window.__images ??= new Map()).set(texture, [texture.image, ...(texture.mipmaps ?? [])].map((l) => [l, l.data]));'],
  ]) await page.route(`**/src/render/${file}.ts*`, async (route) => {
    const response = await route.fetch(), body = await response.text();
    if (body.split(from).length !== 2) throw new Error(`${file}.ts: místo uvolnění se změnilo, uprav test`);
    await route.fulfill({ response, body: body.replace(from, to) });
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'ultra');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 * T });
  check((await waitForUltra(page, { timeoutMs: 180_000 * T })).length === 0, 'Ultra je kompletní');
  await page.waitForFunction(() => window.game.scene.getObjectByName('ultra-mhd'));
  await page.evaluate(() => {
    const g = window.game, r = g.renderer, gl = r.getContext();
    g.hud.notify = () => {};
    // smyčku vede test: `stepFrame` zastaví vlastní smyčku simulace
    window.__step = async (n) => { for (let i = 0; i < n; i++) { g.stepFrame(1000 / 30); await new Promise((ok) => setTimeout(ok, 0)); } };
    window.__draw = () => {
      for (let i = 0; i < 2; i++) { r.shadowMap.needsUpdate = true; g.view.render(g.scene, g.camera); }
      const px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    };
    window.__differ = (a, b) => { let n = 0, max = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d) { n++; if (d > max) max = d; } } return { n, max }; };
    const clones = new Map();
    /** vymění uvolněné geometrie za nově nahrané z uložených polí; vrací návrat zpět */
    window.__restore = () => {
      const undo = [], names = new Set();
      g.scene.traverse((o) => {
        const from = o.geometry, all = from && [...Object.values(from.attributes), ...(from.index ? [from.index] : [])];
        if (!all?.some((a) => window.__kept.has(a))) return;
        let geometry = clones.get(from);
        if (!geometry) {
          // `clone` by četl uvolněná pole
          const copy = (a) => Object.assign(new a.constructor(window.__kept.get(a) ?? a.array, a.itemSize, a.normalized), { gpuType: a.gpuType });
          geometry = new from.constructor();
          for (const [name, a] of Object.entries(from.attributes)) geometry.setAttribute(name, copy(a));
          if (from.index) geometry.setIndex(copy(from.index));
          geometry.groups = from.groups; geometry.drawRange = from.drawRange; geometry.boundingSphere = from.boundingSphere; geometry.boundingBox = from.boundingBox;
          clones.set(from, geometry);
        }
        undo.push([o, from]); names.add(o.name || o.parent?.name); o.geometry = geometry;
      });
      return { names: [...names], back: () => { for (const [o, from] of undo) o.geometry = from; } };
    };
  });
  const shots = [];
  for (const [name, hour, wet] of SHOTS) {
    const view = VIEWS.find((v) => v.name === name) ?? VIEWS.find((v) => v.name === 'namesti');
    await page.evaluate(async ([a, hour, wet]) => {
      const g = window.game;
      g.time.setDate(2026, 12, 10); g.time.seconds = hour * 3600;
      g.city.realWeather = false; g.city.weather.force(wet ? 'rain' : 'clear', 48, true);
      g.player.spawn(a[0], a[1], 0);
      while (!g.world.isAreaLoaded(a[0], a[1], 250)) await window.__step(1);
    }, [view.a, hour, wet]);
    if (name === 'mhd') await page.evaluate(async () => {
      // nejbližší jedoucí tramvaj zboku; stojí na místě, protože simulace stojí
      const g = window.game;
      await window.__step(4);
      const p = g.player.pos, cars = g.transitSys.lines.length && g.transitSys.cars.filter((c) => c.kind === 'tram' && c.mesh.visible);
      if (!cars?.length) throw new Error('v okolí nejede tramvaj');
      const { x, z } = cars.sort((a, b) => a.mesh.position.distanceTo(p) - b.mesh.position.distanceTo(p))[0].mesh.position;
      g.player.spawn(x + 6, z + 6, 0);
      while (!g.world.isAreaLoaded(x, z, 250)) await window.__step(1);
      g.rig.update = () => { const y = g.terrain.heightAt(x, z); g.camera.position.set(x + 9, y + 2.4, z + 7); g.camera.lookAt(x, y + 1.5, z); };
    });
    else await page.evaluate(aim, view);
    await page.evaluate(() => window.__step(6));
    const r = await page.evaluate(() => {
      const first = window.__draw(), { names, back } = window.__restore(), full = window.__draw();
      back();
      return { names, change: window.__differ(first, full), self: window.__differ(first, window.__draw()) };
    });
    const label = `${name}-${hour}h${wet ? '-dest' : ''}`;
    // když se obraz mění sám od sebe, smí se lišit jen stejně málo
    check(r.names.length > 0 && (r.change.n === 0 || (r.self.n > 0 && r.change.n <= r.self.n * 1.5 && r.change.max <= r.self.max * 1.5)), `${label}: geometrie ${JSON.stringify(r.change)}, totéž kreslení dvakrát ${JSON.stringify(r.self)}, vyměněno ${r.names.length}: ${r.names.slice(0, 8).join(', ')}`);
    if (out) await page.screenshot({ path: `${out}/${label}.png` });
    shots.push(label);
  }
  // textury: jednosměrně na posledním záběru
  const textures = await page.evaluate(() => {
    const first = window.__draw(), self = window.__differ(first, window.__draw());
    for (const [texture, levels] of window.__images) {
      for (const [level, data] of levels) Object.defineProperty(level, 'data', { value: data, writable: true, configurable: true });
      texture.needsUpdate = true;
    }
    return { names: [...window.__images.keys()].map((t) => t.name), change: window.__differ(first, window.__draw()), self };
  });
  check(textures.names.length >= 6 && (textures.change.n === 0 || (textures.self.n > 0 && textures.change.n <= textures.self.n * 1.5)), `textury ${JSON.stringify(textures.change)}, totéž kreslení dvakrát ${JSON.stringify(textures.self)}, znovu nahráno: ${textures.names.join(', ')}`);
  check(!errors.length, `konzole bez chyb ${[...new Set(errors)].slice(0, 5).join(' | ')}`);
} catch (e) { check(false, e.stack ?? e.message); }
await browser.close();
process.exit(failed ? 1 : 0);
