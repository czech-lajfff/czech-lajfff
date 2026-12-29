// Potraviny na velké mapě: z dálky jen nejbližší, po přiblížení všechny; cíl vede k opravdovým dveřím, ukazuje stejnou otevírací dobu a dá se vejít.
// GAME_URL=http://localhost:5173/ node tests/dev/map-groceries.mjs [složka snímků]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/map-groceries', T = +(process.env.TIMEOUT_SCALE ?? 1);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 120_000 * T });
  await clearWeather(page);
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 120_000 * T });
  await page.evaluate(() => { window.game.player.spawn(0, 0); });
  await until(() => window.game.terrain.overview && !window.game.world.missingAround(0, 0).missing && window.game.places.doors.some(d => d.type === 'shop'));
  console.log('okolí načtené');
  // ověření dveří jede po 1 ms na snímek; bez GPU by trvalo minuty, proto se fronta zpracuje najednou
  await page.evaluate(async () => {
    const p = window.game.places;
    p.checkRadius = Infinity;
    for (let end = performance.now() + 60_000; p.pendingDoorChecks && performance.now() < end;) {
      for (let i = 0; i < 50; i++) p.processChecks();
      await new Promise(r => setTimeout(r));
    }
  });
  console.log('dveře ověřené, čeká', await page.evaluate(() => window.game.places.pendingDoorChecks));
  await page.evaluate(() => { window.game.maps.toggleBig(true); });
  await until(() => window.game.maps.services.shops.length > 500);
  const shot = async (name, view) => {
    const r = await page.evaluate(([x, z, zoom]) => {
      const m = window.game.maps, s = m.services;
      m.pan = { x, z }; m.zoom = zoom; m.settle(); m.drawBig();
      return { shown: s.shown.length, nearest: s.nearest[0].door.map(Math.round), total: s.shops.length };
    }, view);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 });
    console.log(name, JSON.stringify(r));
    return r;
  };
  assert.equal((await shot('cela-praha', [0, 0, 1])).shown, 0, 'z dálky jen nejbližší');
  assert.equal((await shot('vychozi', [0, 0, 5])).shown, 0);
  assert.ok((await shot('centrum', [0, 0, 8])).shown > 20, 'po přiblížení jsou vidět i ostatní');
  assert.ok((await shot('centrum-blizko', [0, 0, 13])).shown > 10);
  // cíl z mapy = skutečné dveře; vejít jde nabídkou E
  const target = await page.evaluate(() => {
    const g = window.game, m = g.maps, door = m.services.nearest[0].door;
    m.chooseWaypointAt(...door);
    const w = m.waypoint, d = g.places.doors.filter(o => o.type === 'shop').map(o => Math.hypot(o.x - w.x, o.z - w.z));
    m.toggleBig(false);
    // příchod skončí cíl i u zavřených dveří a hlášení nese jen název místa
    g.time.setDate(2026, 12, 25); g.time.seconds = 3 * 3600;
    window.said = []; const notify = g.hud.notify; g.hud.notify = function (text, ...rest) { window.said.push(text); return notify.call(this, text, ...rest); };
    g.player.spawn(w.x + 6, w.z);
    return { label: w.label, walk: w.walk, gap: Math.min(...d) };
  });
  console.log('cíl', JSON.stringify(target));
  assert.ok(target.walk && target.gap < 0.1, 'cíl leží u dveří obchodu');
  await until(() => window.game.roads.nav.panelActive);
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000) * T);
  assert.deepEqual(await page.evaluate(() => [!!window.game.maps.waypoint, document.querySelector('#hud-mission').textContent]), [true, ''], 'vzdálenost ukazuje jen panel navigace');
  await page.screenshot({ path: `${out}/cil.jpg`, type: 'jpeg', quality: 90 });
  await page.evaluate(() => { const g = window.game, w = g.maps.waypoint; g.player.spawn(w.x, w.z); });
  await until(() => !window.game.maps.waypoint);
  assert.deepEqual(await page.evaluate(() => window.said.filter(s => s.startsWith('Jsi v cíli'))), ['Jsi v cíli: Potraviny']);
  await page.evaluate(() => { const g = window.game; g.time.setDate(2026, 12, 21); g.time.seconds = 12 * 3600; });
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  // dveře a mapa říkají totéž; zavřený obchod nepustí dovnitř
  const said = await page.evaluate(() => {
    const g = window.game, s = g.maps.services, door = g.places.doors.filter(d => d.type === 'shop')
      .sort((a, b) => Math.hypot(a.x - g.player.pos.x, a.z - g.player.pos.z) - Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z))[0];
    return { poi: door.poi, map: s.hoursOf(door.poi)() };
  });
  const prompt = async text => { await until(t => document.querySelector('#hud-prompt').textContent.includes(t), text); console.log('výzva:', text); };
  await prompt(said.map);
  await page.evaluate(() => { const g = window.game; g.time.setDate(2026, 12, 25); g.time.seconds = 3 * 3600; });
  const night = await page.evaluate(poi => window.game.maps.services.hoursOf(poi)(), said.poi);
  assert.match(night, /zavřeno/);
  await prompt(night);
  assert.ok(await page.evaluate(() => !document.querySelector('#hud-prompt kbd') && !window.game.offerKeys.e), 'zavřené dveře jsou jen text bez klávesy');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/zavreno.jpg`, type: 'jpeg', quality: 90 });
  await page.keyboard.press('KeyE');
  assert.equal(await page.evaluate(() => window.game.interiors.current?.type ?? null), null, 'zavřený obchod nepustí dovnitř');
  await page.evaluate(() => { const g = window.game; g.time.setDate(2026, 12, 21); g.time.seconds = 12 * 3600; });
  await prompt('otevřeno');
  await page.keyboard.press('KeyE');
  await until(() => window.game.interiors.current?.type === 'shop' && !window.game.fading);
  await page.waitForTimeout(3000); // roztmívání
  await page.screenshot({ path: `${out}/uvnitr.jpg`, type: 'jpeg', quality: 85 });
  assert.deepEqual(errors, []);
  console.log('✓ Potraviny na mapě: v pořádku.');
} finally { await browser.close(); }
