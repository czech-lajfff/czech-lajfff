// Přepnutí vysoká → Ultra → vysoká uvnitř místnosti (docs/ULTRA.md): podrobné vybavení přijde a zase zmizí, vysoká se vrátí beze zbytku.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/room-switch.mjs [výstup] [druhy]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { pos } from './lib/fixed-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

/** podrobné postavy se do paměti karty nahrávají při prvních přepnutích, ustálený stav proto dává až několikáté kolo */
const CYCLES = 6;
const out = pos[0] ?? 'test-results/prepnuti', types = (pos[1] ?? 'pub').split(',');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true }), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'high');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300000 });
  await startGame(page, { buttonTimeout: 120000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await page.evaluate(() => { Object.defineProperty(window.game, 'homeKey', { get: () => true }); }); // byt a pokoje i bez nájmu
  const quality = async (patch, dressed) => {
    await page.evaluate((p) => { const g = window.game; g.setSettings({ ...g.settings, ...p }); }, patch);
    await page.waitForFunction((d) => !!window.game.interiors.ultraRooms.dressed === d, dressed, { timeout: 180000 });
    await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000));
  };
  // hosté se hýbou, proto se měří místnost bez nich
  const measure = (name) => page.evaluate(() => {
    const g = window.game, r = g.renderer, scene = g.interiors.scene, people = scene.getObjectByName('people-interior'), shown = people?.visible, auto = r.shadowMap.autoUpdate;
    if (people) people.visible = false;
    r.shadowMap.autoUpdate = false; r.info.autoReset = true; r.render(scene, g.camera); r.shadowMap.autoUpdate = auto;
    if (people) people.visible = shown;
    const lights = []; scene.traverse((o) => { if (o.isLight) lights.push(`${o.type} ${o.intensity.toFixed(3)} ${o.color.getHexString()}`); });
    return { calls: r.info.render.calls, triangles: r.info.render.triangles, geometries: r.info.memory.geometries, textures: r.info.memory.textures, lights: lights.sort(), hidden: scene.children.filter((o) => !o.visible).length, collision: JSON.stringify(g.player.collision.boxes) };
  }).then((m) => { console.log(`${name}: ${m.calls} draw callů, ${m.triangles} trojúhelníků, ${m.geometries} geometrií, ${m.textures} textur`); return m; });
  const room = ({ calls, triangles, lights, hidden, collision }) => ({ calls, triangles, lights, hidden, collision });
  for (const type of types) {
    await page.evaluate((type) => {
      const g = window.game, p = g.player.pos;
      g.time.setDate(2026, 11, 10); g.time.seconds = 19.5 * 3600;
      g.interiors.enter(type, 'Podnik', p.x, p.z, 216);
    }, type);
    await page.waitForFunction(() => window.game.interiors.scene && !window.game.fading, null, { timeout: 240000 });
    await page.evaluate(() => { const g = window.game; g.player.avatar.root.visible = false; g.rig.update = () => { g.camera.position.set(0.9, 1.75, 4); g.camera.lookAt(-0.5, 1.25, -6); }; });
    await waitForSim(page, 0.6, 30_000);
    const seen = [];
    for (let i = 0; i < CYCLES; i++) {
      seen.push(await measure(`${type} vysoká ${i}`));
      if (!i) await page.screenshot({ path: `${out}/${type}-1-vysoka.png` });
      await quality({ quality: 'ultra', ultraEffects: true }, true);
      const ultra = await measure(`${type} Ultra ${i}`);
      assert.ok(ultra.triangles > seen[0].triangles + 10_000, 'Ultra nekreslí podrobné vybavení');
      assert.equal(ultra.collision, seen[0].collision, 'Ultra nesmí změnit kolize');
      if (!i) await page.screenshot({ path: `${out}/${type}-2-ultra.png` });
      await quality({ quality: 'high', ultraEffects: false }, false);
    }
    seen.push(await measure(`${type} vysoká ${CYCLES}`));
    await page.screenshot({ path: `${out}/${type}-3-vysoka.png` });
    for (const m of seen.slice(1)) assert.deepEqual(room(m), room(seen[0]), 'vysoká po návratu z Ultra není stejná');
    const [a, b] = [seen.at(-3), seen.at(-1)];
    assert.ok(b.geometries <= a.geometries && b.textures <= a.textures, 'opakované přepnutí nechává data na kartě');
    await page.evaluate(() => { const g = window.game; delete g.rig.update; g.player.avatar.root.visible = true; return g.interiors.exit(); });
    await page.waitForFunction(() => !window.game.interiors.scene && !window.game.fading, null, { timeout: 120000 });
  }
  assert.deepEqual(errors, []);
  console.log('✓ přepnutí v pořádku, bez chyb v konzoli');
} finally { if (errors.length) console.log(errors.slice(0, 8).join('\n')); await browser.close(); }
