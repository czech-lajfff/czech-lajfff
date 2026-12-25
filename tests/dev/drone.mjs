// Dron z telefonu: půjčení, vzlet, oblet Týnského chrámu, fotka do alba, FPV mezi domy, ztráta signálu, slabá baterie,
// zakázaná zóna, vzdálené přistání, uložení. Postava musí po celou dobu zůstat stát na svém místě.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser, soft, T } from '../lib/browser.mjs';

const shots = process.env.DRONE_SHOT_DIR;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: soft ? { width: 960, height: 540 } : { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(gameUrl().href);
  await checkRenderer(page);
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(r => /DroneMode/.test(r.name))), false, 'dron se nesmí stahovat při startu');
  await startGame(page);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const until = (fn, arg, ms = 60_000) => page.waitForFunction(fn, arg ?? null, { timeout: ms * T, polling: 100 });
  const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
  const step = name => console.log('·', name);
  // Zkoušky závisejí na klidném vzduchu a dostatku peněz.
  await ev(() => { const g = window.game; g.city.weather.force('clear'); Object.defineProperty(g.city.weather, 'windNow', { get: () => 2, set() {} }); g.economy.money = 60_000; });
  const body = await ev(() => { const p = window.game.player.pos; return [p.x, p.y, p.z]; });
  const stands = async label => {
    const p = await ev(() => { const q = window.game.player.pos; return [q.x, q.y, q.z]; });
    assert.ok(Math.hypot(...p.map((v, i) => v - body[i])) < 0.6, `${label}: postava se pohnula z ${body} na ${p}`);
  };
  const phone = async () => { await page.keyboard.press('KeyP'); await page.locator('#phone [data-a="drone"]').click({ timeout: 60_000 * T }); };
  const choose = async text => { await page.locator('#dialog .opts button', { hasText: text }).first().click({ timeout: 60_000 * T }); };
  const flying = () => until(() => window.game.droneFlight?.mode.phase === 'flying');

  step('půjčení a vzlet');
  await phone();
  await choose('Půjčit');
  await until(() => window.game.droneState !== null);
  assert.equal(await ev(() => window.game.economy.money), 59_010, 'půjčení stojí 990 Kč');
  await page.locator('#drone-hud .stats').waitFor({ state: 'visible' });
  await flying();
  const near = await ev(() => { const g = window.game, p = g.droneState.position, c = g.camera.position; return Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z); });
  assert.ok(near < 6, `kamera drží dron do 6 m: ${near}`);
  await shot('1-vzlet');

  // DRONE_FROM=navrat vynechá zeď a oblet (na softwarovém WebGL trvají přes deset minut)
  if (process.env.DRONE_FROM !== 'navrat') {
  step('zeď');
  const wall = await ev(() => {
    const g = window.game, f = g.droneFlight, p = f.state.position; let best = null;
    for (let i = 0; i < 72; i++) {
      const a = i * Math.PI / 36, x = Math.sin(a), z = Math.cos(a), d = g.collision.rayDistance3d(p.x, p.y, p.z, p.x + 40 * x, p.y, p.z + 40 * z);
      if (d !== null && d > 3 && (!best || d < best.d)) best = { x, z, d, a };
    }
    if (!best) return null;
    const s = best.d - 0.8;
    f.state = { ...f.state, position: { x: p.x + best.x * s, y: p.y, z: p.z + best.z * s }, velocity: { x: 0, y: 0, z: 0 }, yaw: best.a };
    return { ...best, start: { ...f.state.position } };
  });
  assert.ok(wall, 'u náměstí musí být zeď');
  await page.keyboard.down('KeyW');
  await ev(() => window.game.waitSim(3));
  await page.keyboard.up('KeyW');
  const hit = await ev(() => window.game.droneState.position);
  const advance = (hit.x - wall.start.x) * wall.x + (hit.z - wall.start.z) * wall.z;
  // U šikmé zdi dron sklouzne podél ní, rozhoduje proto poloha před stěnou, ne vzdálenost po původním směru.
  const crossed = await ev(([a, b]) => { const c = window.game.collision; return c.rayDistance3d(a.x, a.y, a.z, b.x, b.y, b.z) !== null || c.inside(b.x, b.z, b.y); }, [wall.start, hit]);
  assert.ok(advance > 0.1 && !crossed, `dron se zastaví před zdí: ${advance}`);
  await stands('po letu ke zdi');

  step('oblet Týnského chrámu a fotka');
  // Nabídka dává přednost památkám před dronem; od zdi by zůstal otočený k chrámu (103, −31) zády.
  await ev(() => { const g = window.game, f = g.droneFlight, h = f.home, x = h.x + 40, z = h.z + 20; f.state = { ...f.state, position: { x, y: h.y + 30, z }, velocity: { x: 0, y: 0, z: 0 }, yaw: Math.atan2(103 - x, -31 - z) }; });
  await page.keyboard.press('KeyF');
  await choose('Týnský chrám');
  await until(() => window.game.drone.plan?.started, null, 120_000);
  await until(() => window.game.drone.plan?.travelled > 1.2, null, 120_000);
  const before = await ev(() => window.game.drone.photos);
  await shot('2-oblet');
  // Automatické rozlišení má automatický prohlížeč vypnuté; tady ho zkouška snižuje na polovinu, fotka ale musí být celá.
  await ev(() => {
    const g = window.game, d = g.drone, after = d.afterRender.bind(d);
    Object.defineProperty(g, 'autoScale', { get: () => true, configurable: true });
    g.resolution.add = () => false; g.resolution.scale = 0.5; g.applyResolution();
    d.afterRender = () => { if (d.photoPending) window.photoWidth = g.renderer.domElement.width; after(); };
  });
  const [half, full] = await ev(() => { const g = window.game; return [g.renderer.domElement.width, Math.floor(innerWidth * Math.min(devicePixelRatio, g.settings.pixelRatio))]; });
  assert.ok(half < full * 0.6, `rozlišení je snížené: ${half} z ${full}`);
  await page.keyboard.press('KeyC');
  await until(n => window.game.drone.photos > n, before);
  assert.equal(await ev(() => window.photoWidth), full, 'fotka z dronu má plné rozlišení');
  await until((w) => window.game.renderer.domElement.width === w, half);
  await ev(() => { const g = window.game; g.resolution.scale = 1; g.applyResolution(); delete g.autoScale; delete g.resolution.add; delete g.drone.afterRender; });
  assert.ok(await ev(() => window.game.photo.taken.has('tyn')), 'snímek z obletu patří do fotopasu');
  // Zbytek kruhu trvá minuty simulovaného času: na softwarovém WebGL stačí ověřit jeho konec.
  await ev(() => { const p = window.game.drone.plan; if (p) p.travelled = Math.max(p.travelled, Math.PI * 2 - 0.15); });
  await until(() => window.game.drone.plan === null, null, 240_000);
  await stands('po obletu');
  }

  step('návrat domů s vyhnutím střechám');
  // Těsně nad startem by návrat přešel rovnou do přistání, takže vždy začíná opodál.
  await ev(() => { const g = window.game, f = g.droneFlight, h = f.home; f.state = { ...f.state, position: { x: h.x + 40, y: h.y + 30, z: h.z + 20 }, velocity: { x: 0, y: 0, z: 0 } }; });
  await page.keyboard.press('KeyG');
  await until(() => window.game.droneFlight?.mode.phase === 'returning');
  await until(() => window.game.droneState === null, null, 240_000);
  assert.equal(await page.locator('#drone-hud').count(), 0);
  assert.equal(await ev(() => window.game.drone.garage.parked), null, 'po návratu je dron sbalený');
  await stands('po návratu');

  step('FPV průlet ulicí');
  await phone();
  await flying();
  // Při jednotkách snímků za sekundu by dvě stisknutí splynula do jednoho.
  for (let i = 0; i < 3 && await ev(() => window.game.drone.view) !== 'fpv'; i++) {
    const seen = await ev(() => window.game.drone.view);
    await page.keyboard.press('KeyV');
    await until((v) => window.game.drone.view !== v, seen);
  }
  await until(() => window.game.droneFlight.acro !== null);
  await ev(() => { window.game.drone.garage.fpv.acro = false; });
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 6; i++) {
    await ev(() => window.game.waitSim(0.5));
    const at = await ev(() => { const g = window.game, p = g.droneState?.position; return p && { ground: g.collision.groundAt(p.x, p.z, p.y).y, y: p.y, inside: g.collision.inside(p.x, p.z, p.y), loaded: g.world.isAreaLoaded(p.x, p.z, 60) }; });
    if (!at) break;
    assert.ok(at.y > at.ground && !at.inside && at.loaded, `FPV propadlo: ${JSON.stringify(at)}`);
  }
  await shot('3-fpv');
  await page.keyboard.up('KeyW');
  await ev(() => { const g = window.game; if (g.droneFlight?.crashed) g.droneFlight.crashed = false; g.drone.garage.broken = false; g.drone.view = 'camera'; });

  step('ztráta signálu daleko od postavy a její zem');
  if (!(await ev(() => window.game.droneState))) { await ev(() => { window.game.drone.garage.parked = null; }); await phone(); await flying(); }
  await ev(() => { const f = window.game.droneFlight, h = f.home; f.state = { ...f.state, position: { x: h.x + 1500, y: h.y + 90, z: h.z + 300 }, velocity: { x: 0, y: 0, z: 0 } }; f.mode = { phase: 'flying', offerReturn: false, reason: null }; });
  await until(() => { const g = window.game, p = g.droneState?.position; return p && g.world.isAreaLoaded(p.x, p.z, 400); }, null, 120_000);
  assert.ok(await ev(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 60); }), 'zem pod postavou zůstává načtená');
  await stands('dron 1,5 km daleko');
  await shot('4-daleko');
  await ev(() => { window.game.drone.signal = 0; Object.defineProperty(window.game.drone, 'blocked', { get: () => true, set() {}, configurable: true }); });
  await until(() => window.game.droneFlight?.mode.phase === 'returning');

  step('slabá baterie a přistání daleko');
  await ev(() => { delete window.game.drone.blocked; window.game.drone.blocked = false; window.game.droneFlight.charge = 0.04; });
  await until(() => window.game.droneFlight === null || window.game.droneFlight.mode.phase === 'landing');
  await until(() => window.game.droneFlight === null, null, 240_000);
  const parked = await ev(() => window.game.drone.garage.parked);
  assert.ok(parked, 'dron leží tam, kde přistál');
  await until(() => !window.game.drone.piloting, null, 60_000);
  await stands('po přistání daleko');
  await until(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 300); });

  step('uložení a načtení');
  assert.ok(await ev(() => window.game.save()));
  await page.reload();
  await startGame(page);
  await until(() => window.game.drone !== null);
  const again = await ev(() => window.game.drone.garage.parked);
  assert.ok(Math.hypot(again.x - parked.x, again.z - parked.z) < 0.01, 'poloha dronu přežije načtení');
  await stands('po načtení');
  assert.deepEqual(errors, []);
  console.log('drone: půjčení, zeď, oblet, fotka, návrat, FPV, signál, baterie, uložení');
} finally { await browser.close(); }
