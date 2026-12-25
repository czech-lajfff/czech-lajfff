// Mánesova: stejné stání v obou verzích, pohled z vozovky a podél řady.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/contact-shots.mjs [adresář] [--provoz]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const out = process.argv[2] ?? 'test-results/contact';
mkdirSync(out, { recursive: true });
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1100, height: 640 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.paused = true;
    g.player.spawn(1471, 1080, 0); g.player.setVisible(false);
    g.city.weather.force('clear', 999, true); g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
  });
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x,p.z).missing === 0 && !g.terrain.uploading && !g.world.lodPending; }, null, {timeout: 180000});
  if (process.argv.includes('--provoz')) {
    // Tentýž vůz k nastoupení v reálném stání: dávka kreslí LOD0, nikoli statickou kulisu v LOD1.
    await page.evaluate(() => {
      const g = window.game, vm = g.vehicles;
      const slots = [];
      for (const t of g.world.tilesNear(1469, 1076, 40)) {
        const a = t.data.cars;
        if (a) for (let i = 0; i < a.length; i += 3) slots.push([a[i], a[i+1], a[i+2]]);
      }
      const dist = ([x,z]) => Math.hypot(x - 1468.9, z - 1076.1);
      const [x,z,h] = slots.sort((a,b) => dist(a) - dist(b))[0];
      const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
      if (!vm.vehicles.some(v => v.slot === key)) {
        const V = vm.vehicles[0].constructor;
        const v = new V('car', x, z, h, '#a63b37', true, 'hatchback');
        v.slot = key;
        vm.addVehicle(v);
      }
    });
  }
  for (const [name, hour, cx, cz, eye, tx, tz, up] of [
    ['detail-den', 13, 1473.6, 1079.3, 1.15, 1468.9, 1076.1, 0.62],
    ['detail-noc', 23, 1473.6, 1079.3, 1.15, 1468.9, 1076.1, 0.62],
    ['rada', 13, 1477.4, 1079.7, 1.8, 1455, 1075.2, 0.72],
  ]) {
    await page.evaluate(async ([hour, cx, cz, eye, tx, tz, up]) => {
      const g = window.game;
      g.time.seconds = hour * 3600;
      g.rig.update = () => {
        g.camera.position.set(cx, g.terrain.heightAt(cx,cz) + eye, cz);
        g.camera.lookAt(tx, g.terrain.heightAt(tx,tz) + up, tz);
      };
      await g.waitSim(1.6);
    }, [hour, cx, cz, eye, tx, tz, up]);
    await page.screenshot({path: `${out}/${name}.jpg`, quality: 94});
  }
  if (process.argv.includes('--provoz')) {
    // Tentýž úsek, poloha i barva vozu na main a na větvi; pohled z pravého chodníku.
    await page.evaluate(async () => {
      const g = window.game, gr = g.roads.graph, p = g.player.pos;
      const edges = gr.edgesNear(p.x, p.z, 110, e => (gr.d.edges.flags[e] & 1) !== 0 && gr.d.edges.len[e] > 28);
      const pt = { x: 0, z: 0, h: 0 };
      const distance = e => {
        gr.pointAt(e, gr.d.edges.len[e] / 2, pt);
        return Math.hypot(pt.x - p.x, pt.z - p.z);
      };
      const e = edges.sort((a, b) => distance(a) - distance(b) || a - b)[0];
      if (e === undefined) throw Error('Chybí úsek silnice');
      const car = g.roads.traffic.spawnAt(e, true, gr.d.edges.len[e] - 3.5, 0, 0, 'estate');
      car.stunned = 1e9;
      const {x, z, h} = car;
      const cx = x + 4.2 * Math.sin(h) - 3.7 * Math.cos(h);
      const cz = z + 4.2 * Math.cos(h) + 3.7 * Math.sin(h);
      g.player.spawn(cx, cz, 0); g.player.setVisible(false);
      g.rig.update = () => {
        g.camera.position.set(cx, g.terrain.heightAt(cx,cz) + 1.65, cz);
        g.camera.lookAt(x, car.y + 0.72, z);
      };
      await g.waitSim(2);
    });
    await page.screenshot({path: `${out}/provoz.jpg`, quality: 94});
  }
  if (errors.length) throw Error(errors.join('\n'));
} finally { await b.close(); }
