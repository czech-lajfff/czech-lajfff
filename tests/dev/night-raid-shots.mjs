// Razie na nočním srazu (#1144): po příjezdu policie lidé utíkají během kolem aut. Dva snímky útěku, snímek přijíždějící policie a kontrola konzole.
// Snímky do test-results/night-raid/. Použití: GAME_URL=… PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/night-raid-shots.mjs [--quality=medium] [--site=4] [--jen=policie]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (name, value) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const quality = arg('quality', 'medium'), site = +arg('site', 4), escape = arg('jen', '') !== 'policie', out = 'test-results/night-raid';
const WALK = 1, RUN = 2; // STATE.WALK a STATE.RUN v src/people/rig.ts
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 5, 15, 21]); // 23 h letního času
  await page.goto(new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  // softwarové WebGL kreslí kolem 1 snímku/s: kreslí se jen pro snímky, jinak běží samotná simulace
  const draw = (on) => page.evaluate((v) => new Promise((done) => {
    const r = window.game.renderer;
    window.drawScene ??= r.render;
    r.render = v ? window.drawScene : () => {};
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)));
  }), on);
  const shot = async (name) => {
    await draw(true);
    await page.screenshot({ path: `${out}/${quality}-${site}-${name}.jpg`, quality: 88, type: 'jpeg' });
    await draw(false);
  };
  await page.evaluate(async (index) => {
    const g = window.game, { MEET_SITES } = await import('/src/racing/raceMeet.ts'), s = MEET_SITES[index];
    g.city.realWeather = false; g.city.weather.force('clear', 48, true);
    g.races.forced = { site: s, from: 0, to: 6, cars: 9, seed: 4242 };
    g.player.spawn(s.x + Math.sin(s.h) * 15, s.z + Math.cos(s.h) * 15, s.h + Math.PI);
    g.rig.yaw = s.h + Math.PI;
  }, site);
  await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
  await draw(false);
  await page.waitForFunction(() => window.game.races.scene?.debug.layout && !window.game.world.pending?.size, null, { timeout: 120000, polling: 250 });
  await waitForSim(page, 6, Math.max(30_000, (6) * 6000));
  const look = () => page.evaluate(() => window.game.races.scene.group.list.map((p) => ({ state: p.state, phase: p.phase, x: p.x, z: p.z })));
  const inCar = (list) => page.evaluate(async (people) => {
    const { hitsCar } = await import('/src/racing/raceFlee.ts');
    return people.filter((p) => window.game.vehicles.vehicles.some((v) => v.carSpec && hitsCar({ x: v.pos.x, z: v.pos.z, h: v.heading, length: v.carSpec.length, width: v.carSpec.width }, p.x, p.z, p.x + 0.001, p.z))).length;
  }, list);
  const before = await look();
  assert.ok(before.length >= 6, 'na srazu jsou lidé');
  await page.evaluate(() => { const s = window.game.races.scene; s.raid(s.debug.meet); });
  // vybíhají postupně zvenčí, aby si drželi rozestupy
  // hráč stojí v obraze stranou, aby nezakrýval, co se děje
  const aside = (px) => page.evaluate((x) => { const c = window.game.camera; if (x) c.setViewOffset(innerWidth, innerHeight, x, 0, innerWidth, innerHeight); else c.clearViewOffset(); }, px);
  await aside(260);
  const nearMe = () => page.evaluate(() => { const g = window.game, { pos } = g.player; return Math.min(...g.races.scene.group.list.filter((p) => p.state === 2).map((p) => Math.hypot(p.x - pos.x, p.z - pos.z))); });
  let summary = null;
  if (escape) {
    await waitForSim(page, 1.2, Math.max(30_000, (1.2) * 6000));
    await shot('utek-1');
    const first = await look();
    await waitForSim(page, 1.6, Math.max(30_000, (1.6) * 6000));
    await shot('utek-2');
    const second = await look(), miss = await nearMe();
    for (const list of [first, second]) {
      assert.equal(list.length, before.length, 'všichni jsou ještě na útěku');
      assert.ok(list.every((p) => p.state !== WALK), 'nikdo neodchází krokem');
      assert.equal(await inCar(list), 0, 'nikdo není uvnitř auta');
    }
    assert.ok(first.filter((p) => p.state === RUN).length * 2 >= first.length, 'aspoň polovina už běží');
    assert.ok(second.every((p) => p.state === RUN), 'všichni běží');
    const gap = Math.min(...second.flatMap((p, i) => second.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.z - q.z))));
    assert.ok(gap >= 0.8, `rozestup ${gap.toFixed(2)} m`);
    assert.ok(miss >= 0.8, `běžící míjí hráče o ${miss.toFixed(2)} m`);
    summary = { rozestup: +gap.toFixed(2), odHrace: +miss.toFixed(2) };
  }
  // policejní vůz s majákem a jeho světlem na zemi: hráč se postaví kousek od něj, kam je od vozu volno
  const police = () => page.evaluate(() => { const d = window.game.races.scene?.patrol?.car; return d ? { state: d.state, beacons: d.car.beacons, x: d.car.x, z: d.car.z } : null; });
  let car = null;
  for (let s = 0; s < 90 && car?.state !== 'arrived'; s++) {
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    car = await police();
  }
  assert.ok(car?.state === 'arrived', 'policejní vůz přijel');
  assert.ok(car?.beacons, 'maják svítí');
  await page.evaluate(async ({ x, z }) => {
    const g = window.game, { hitsCar } = await import('/src/racing/raceFlee.ts'), { site } = g.races.scene.meet, { h } = g.races.scene.patrol.car.car;
    const cars = g.vehicles.vehicles.filter((v) => v.carSpec).map((v) => ({ x: v.pos.x, z: v.pos.z, h: v.heading, length: v.carSpec.length, width: v.carSpec.width }));
    // šikmo zepředu nebo zezadu, raději ze strany od srazu
    const spots = [0.7, -0.7, 2.4, -2.4, 1.2, -1.2].map((a) => ({ a: h + a, x: x + Math.sin(h + a) * 7, z: z + Math.cos(h + a) * 7 }))
      .filter((q) => !cars.some((c) => hitsCar(c, x, z, x + (q.x - x) * 1.8, z + (q.z - z) * 1.8, 0.4))).sort((p, q) => Math.hypot(p.x - site.x, p.z - site.z) - Math.hypot(q.x - site.x, q.z - site.z));
    const q = spots[0] ?? { a: h, x: x + Math.sin(h) * 9, z: z + Math.cos(h) * 9 };
    g.player.spawn(q.x, q.z, q.a + Math.PI);
    g.rig.yaw = q.a + Math.PI;
    g.roads.traffic.view.beaconPhase = 0.05;
  }, car);
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  if (quality === 'ultra') { await draw(true); assert.deepEqual(await waitForUltra(page), [], 'Ultra je celá'); }
  await shot('policie');
  console.log('útěk', JSON.stringify({ lidi: before.length, ...summary, policie: car }));
  console.log('chyby konzole', JSON.stringify(errors));
  assert.deepEqual(errors, [], 'konzole bez chyb');
  console.log('OK');
} finally { await browser.close(); }
