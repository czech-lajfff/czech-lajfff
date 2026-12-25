// Sněhový pluh při práci (#200): skutečná směna v ulici, radlice na vozovce, odhrnutý pruh s hrabancem za vozem.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/plough-shots.mjs [VÝSTUP] [--quality=ultra|medium] [--misto=50.0772,14.4435]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { checkQuality, fixClock } from '../lib/fixed-scene.mjs';
import { fullShot, setBlind } from '../lib/blind-run.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/plough';
const quality = process.argv.find(a => a.startsWith('--quality='))?.split('=')[1] ?? 'ultra';
// klidná obytná ulice, kde na vozovce zůstává souvislá vrstva sněhu
const [lat, lon] = (process.argv.find(a => a.startsWith('--misto='))?.split('=')[1] ?? '50.0772,14.4435').split(',').map(Number);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await startGame(page, { buttonTimeout: 240_000 });
  await checkRenderer(page); await checkQuality(page, quality);
  await setBlind(page, true);
  const run = (fn, a) => page.evaluate(fn, a);
  const loaded = () => page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && g.world.pendingApply === 0; }, null, { timeout: 240_000 });
  await run(async ([x, z]) => {
    const g = window.game;
    await g.roads.ready;
    g.roads.traffic.maxCars = 0;
    g.player.spawn(x, z, 0);
    g.time.setDate(2026, 12, 10); g.time.seconds = 12 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true); g.city.weather.snowCover = 0.8;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  }, toLocal(lat, lon));
  await loaded();

  const state = await run(async () => {
    const g = window.game, m = g.roads.maintenance;
    await g.waitSim(1);
    m.offer = m.plan();
    if (!m.offer) throw Error('Trasa údržby není dostupná');
    m.start();
    const w = m.work, v = w.truck, { ploughUniforms } = await import('/src/world/ploughTrack.ts');
    if (v.maintenance !== 'plough') throw Error(`Místo pluhu přijel vůz ${v.maintenance}`);
    g.vehicles.enter(v);
    if (!m.driving) throw Error('Hráč neřídí pluh');
    const before = v.blade.up;
    // Řidič jede po své straně 5 m/s, dokud nemá za sebou aspoň 45 m a není uprostřed rovného úseku.
    let gone = 0, down = 0, done = false;
    for (const s of w.route.segments) {
      const side = Math.max(0, Math.min(1.5, s.radius - 1.75)), n = Math.ceil(s.length / 0.25);
      for (let i = 0; i <= n && !done; i++) {
        const d = s.length * i / n;
        v.pos.x = s.x + s.dx * d - s.dz * side; v.pos.z = s.z + s.dz * d + s.dx * side;
        v.heading = Math.atan2(s.dx, s.dz); v.speed = 5;
        m.update(0.05);
        gone += s.length / n;
        if (v.blade.up === 0) down += s.length / n;
        done = gone > 30 && d > 12 && s.length - d > 6;
      }
      if (done) break;
    }
    if (!done) throw Error('Na trase není dost dlouhý rovný úsek');
    v.speed = 0;
    v.pos.y = g.collision.groundAt(v.pos.x, v.pos.z, v.pos.y + 2).y;
    window.plough = { v, m };
    await g.waitSim(0.3);
    return { before, up: v.blade.up, lift: v.blade.lift, gone, down, swaths: ploughUniforms.uPloughN.value, covered: w.covered, ulice: w.route.steps.map(x => g.roads.graph.className(x.edge)).join(' ') };
  });
  console.log(JSON.stringify(state));
  assert.equal(state.before, 1, 'při přistavení je radlice nahoře');
  assert.equal(state.up, 0, 'na neodhrnutém úseku je radlice dole');
  assert(state.down > 20 && state.swaths > 0, 'za pluhem zůstává odhrnutý pruh');

  /** kamera v souřadnicích vozu: vpravo, nahoru, dopředu; totéž pro cíl */
  const shot = async (name, eye, at) => {
    await run(([eye, at]) => {
      const g = window.game, { v } = window.plough, s = Math.sin(v.heading), c = Math.cos(v.heading);
      const world = ([r, u, f]) => [v.pos.x - c * r + s * f, v.pos.y + u, v.pos.z + s * r + c * f];
      g.rig.update = () => { g.camera.position.set(...world(eye)); g.camera.lookAt(...world(at)); };
    }, [eye, at]);
    await run(() => window.game.waitSim(0.3));
    await fullShot(page, `${out}/${quality}-${name}.jpg`, true);
    console.log('snímek', name);
  };
  await shot('za-pluhem', [2.6, 3.0, -13], [0.4, 0.2, -2]);
  if (quality === 'ultra') {
    await shot('pred-pluhem', [-1.6, 2.1, 9.5], [0.2, 0.4, 0]);
    await shot('radlice', [-1.9, 0.9, 6], [0.2, 0.25, 2.4]);
    await shot('hrabanec', [-0.6, 1.5, -10], [1.1, 0, -5]);
  }

  // Po znovunačtení stránky pruh za vozem zůstane.
  const swaths = () => run(() => window.game.roads.maintenance.serialize().plough.swaths);
  const before = await swaths();
  assert(before.length >= 5, 'pruh se neukládá');
  assert.equal(await run(() => window.game.save()), true, 'uložení selhalo');
  await page.reload();
  await startGame(page, { buttonTimeout: 240_000 });
  await setBlind(page, true);
  await page.waitForFunction(() => window.game?.roads.maintenance.work, null, { timeout: 120_000 });
  await run(() => {
    const g = window.game, m = g.roads.maintenance;
    g.roads.traffic.maxCars = 0;
    g.city.weather.force('clear', 999, true); g.city.weather.snowCover = 0.8;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    window.plough = { v: m.work.truck, m };
  });
  await loaded();
  await shot('po-nacteni', [2.6, 3.0, -13], [0.4, 0.2, -2]);
  assert.deepEqual(await swaths(), before, 'pruh po načtení nesedí');
  assert(await run(async () => (await import('/src/world/ploughTrack.ts')).ploughUniforms.uPloughN.value) > 0, 'pruh po načtení není vidět');

  // Bez sněhu radlice nahoru a pruh pryč.
  const dry = await run(async () => {
    const g = window.game, { v, m } = window.plough, { ploughUniforms } = await import('/src/world/ploughTrack.ts');
    g.city.weather.snowCover = 0;
    v.blade.up = 0;
    const path = [];
    for (let i = 0; i < 44; i++) { m.update(0.05); path.push(v.blade.up); }
    return { path, swaths: ploughUniforms.uPloughN.value };
  });
  assert(dry.path[19] > 0.4 && dry.path[19] < 0.6 && dry.path.at(-1) === 1, 'zvednutí trvá asi 2 s');
  assert.equal(dry.swaths, 0);
  assert.deepEqual(errors, []);
  console.log('✓ radlice dole na neodhrnutém úseku, pruh za vozem i po znovunačtení, bez sněhu nahoře; bez chyb v konzoli');
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
