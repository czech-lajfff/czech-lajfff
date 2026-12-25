// Stanice metra ve hře: pohled cestujícího při odjezdu a příjezdu a pohledy z nástupiště, počty hlavního průchodu.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/metro-shots.mjs [výstup] [stanice:linka,…]
//   [--quality=ultra|high|medium|low] [--views=odjezd,tunel,svetlo,prijezd,nastupiste,portal,schody,lavice,stred,tyc,zastena] [--date=2026-12-23] [--hour=10] [--before=1] (podrobná hala se nevyžaduje)
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { arg, pos } from './lib/fixed-views.mjs';

const quality = arg('quality', 'ultra'), out = pos[0] ?? `test-results/metro/${quality}`, stations = (pos[1] ?? 'Hlavní nádraží:C').split(',');
const views = arg('views', 'odjezd,rozjezd,prijezd,nastupiste,portal,schody,lavice').split(',');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true }), errors = [], metrics = [];
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const requests = [];
  page.on('request', (r) => { if (/transit\/ultra\//.test(r.url())) requests.push(r.url()); });
  const [year, month, day] = arg('date', '2026-06-15').split('-').map(Number);
  await fixClock(page, [year, month, day, +arg('hour', '10')]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300000 });
  await startGame(page, { buttonTimeout: 120000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await page.evaluate(async () => {
    const g = window.game;
    g.hud.notify = () => {}; g.economy.buyTicket('24h');
    document.querySelectorAll('#hud, #minimap, .hud, #stream-status').forEach((e) => { e.style.visibility = 'hidden'; });
    await g.view.ready;
    // jízda stojí na zvoleném místě, dokud ji snímek neposune
    const m = g.metro, move = m.updateRide.bind(m);
    m.updateRide = () => {};
    window.__metro = (t) => { m.ride.t = Math.min(t, m.ride.dur * 0.995); move(0.001); };
  });
  assert.equal(requests.length, 0, 'podrobná stanice se smí stáhnout až při jízdě');
  // na pomalém vykreslovači by první jízda na modul nedočkala a jela by s běžnou stanicí
  if (quality === 'ultra') await page.evaluate(() => window.game.metro.fetchKit());
  // místa v souřadnicích haly: x od koleje k nástupišti, z od tunelu ke schodům; ostrovní nástupiště je vlevo od vlaku
  const SIDE = {
    nastupiste: [[3.1, 2.25, -9], [4.2, 1.9, 30]], portal: [[3.3, 2.25, 7], [1.2, 2.1, -15]],
    schody: [[2.6, 2.25, 32], [4.6, 2.2, 52]], lavice: [[3.1, 2.1, 5], [7.4, 1.4, 9.5]],
  }, ISLAND = {
    nastupiste: [[2.9, 2.25, -9], [5.6, 2, 30]], portal: [[3.1, 2.25, 7], [4.6, 2.2, -15]],
    schody: [[6.6, 2.25, 30], [6.9, 2.3, 52]], lavice: [[2.9, 2.1, 3], [7, 1.4, 10]], stred: [[6.6, 2.25, 1.5], [6.9, 2.4, 40]],
  };
  for (const station of stations) {
  const [name, line] = station.split(':'), slug = station.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z]+/g, '-').toLowerCase();
  const spots = name === 'Hlavní nádraží' ? SIDE : Object.fromEntries(Object.entries(ISLAND).map(([k, v]) => [k, v.map(([x, y, z]) => [-x, y, z])]));
  for (const arrive of [false, true]) {
    const list = views.filter((v) => (v === 'prijezd') === arrive);
    if (!list.length) continue;
    await page.evaluate(async ({ name, line, arrive }) => {
      const g = window.game, all = g.transit.metroStations, st = all.find((s) => s.name === name), near = all.filter((s) => s.lines.includes(line) && Math.abs(s.order[line] - st.order[line]) === 1).sort((a, b) => a.lines.length - b.lines.length)[0];
      g.hud.setPrompt = () => {};
      g.metro.start(arrive ? near : st, arrive ? st : near, { minutes: 2, stops: [(arrive ? st : near).name] });
    }, { name, line, arrive });
    await page.waitForFunction(() => !!window.game.metro.scene && !window.game.fading, null, { timeout: 60000 });
    for (const view of list) {
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.evaluate(({ view, spot }) => {
        const g = window.game, m = g.metro, c = m.camera;
        window.__metro(view === 'rozjezd' ? m.ride.dur * 0.3 : view === 'tunel' ? m.ride.dur * 0.5 : view === 'prijezd' ? m.ride.dur * 0.97 : 0);
        if (view === 'svetlo') {
          // vůz zastaví tak, aby svítidlo na stěně bylo v okně před kamerou
          const lights = m.scene.getObjectByName('metro-tunnel-wall-lights'), side = m.ride.left ? -1 : 1, e = lights.instanceMatrix.array;
          for (let t = 0.4; t < 0.7; t += 0.002) {
            window.__metro(m.ride.dur * t);
            const z = m.ride.carriage.position.z - 2.6;
            if (Array.from({ length: lights.count }, (_, i) => i * 16).some((i) => e[i + 12] * side > 0 && Math.abs(e[i + 14] - z) < 0.4)) break;
          }
        }
        c.aspect = 1280 / 720; c.updateProjectionMatrix();
        const car = m.scene.getObjectByName('metro-carriage');
        car.visible = !spot;
        if (view === 'tyc') {
          // zblízka na stojícího, který se drží tyče
          const poles = m.passengerPeople.riders, at = (p) => poles.map((q) => { const dx = q.x - p.x, dz = q.z - p.z; return { q, d: Math.hypot(dx, dz), front: Math.sin(p.heading) * dx + Math.cos(p.heading) * dz }; }).filter((o) => o.d > 0.2 && o.d < 0.55 && o.front > -0.05).sort((a, b) => a.d - b.d)[0];
          const eye = m.passengerCamera.position, held = m.passengers.list.filter((p) => p.state === 0 && at(p)).sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z))[0];
          if (!held) throw new Error('nikdo ve voze se nedrží tyče, zkus jinou hodinu');
          const { q } = at(held), o = car.position, s = Math.sign(-held.x || 1);
          c.position.set(o.x + s * 0.35, o.y + 1.6, o.z + held.z + 1.35); c.lookAt(o.x + (held.x + q.x) / 2, o.y + 1.25, o.z + (held.z + q.z) / 2);
        }
        if (view === 'zastena') {
          // přes skleněnou zástěnu na sedícího, který má u konce lavice obličej za sklem
          const o = car.position, eye = m.passengerCamera.position, pair = m.passengers.list.filter((p) => p.state !== 0).flatMap((p) => m.passengerPeople.riders.filter((q) => q.x * p.x > 0.3 && Math.abs(q.z - p.z) < 0.45).map((q) => ({ p, q }))).sort((a, b) => Math.abs(a.p.z - eye.z) - Math.abs(b.p.z - eye.z))[0];
          if (!pair) throw new Error('nikdo nesedí u zástěny, zkus jinou hodinu');
          const { p, q } = pair, k = Math.sign(q.z - p.z);
          c.position.set(o.x + p.x * 0.8, o.y + 1.3, o.z + q.z + k * 0.75); c.lookAt(o.x + p.x, o.y + 1.1, o.z + p.z);
        }
        if (spot) { c.position.fromArray(spot[0]); c.lookAt(...spot[1]); }
      }, { view, spot: spots[view] });
      // stojící jízda lidi neobnovuje, podrobné postavy se ale musí stihnout načíst
      for (let i = 0; i < 12; i++) { await page.waitForTimeout(500); await page.evaluate(() => { const m = window.game.metro; m.passengerPeople.update(0.05, m.passengerCamera); m.platform?.people.update(0.05, m.camera); }); }
      // odraz v oknech znovu s podrobnými postavami
      await page.evaluate(() => { const m = window.game.metro; m.reflection?.capture(window.game.renderer, m.camera); });
      await page.screenshot({ path: `${out}/${slug}-${view}.jpg`, type: 'jpeg', quality: 94 });
      metrics.push({ station, view, ...await page.evaluate(() => {
        const g = window.game, r = g.renderer;
        r.info.reset(); r.render(g.metro.scene, g.metro.camera);
        return { calls: r.info.render.calls, triangles: r.info.render.triangles, dressed: g.metro.stations?.length ?? 0 };
      }) });
      if (!arg('before', '')) assert.equal(metrics.at(-1).dressed > 0, quality === 'ultra');
      console.log(JSON.stringify(metrics.at(-1)));
      await page.setViewportSize({ width: 320, height: 180 });
    }
    await page.evaluate(() => { const m = window.game.metro; m.disposeRideScene(); m.ride = null; });
  }
  }
  if (quality !== 'ultra') assert.equal(requests.length, 0, 'mimo Ultra se podrobná stanice nesmí stahovat');
  assert.deepEqual(errors, []);
} finally { writeFileSync(`${out}/pocty.json`, JSON.stringify(metrics, null, 1)); await browser.close(); }
console.log('HOTOVO');
