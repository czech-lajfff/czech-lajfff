// Jedna pevná kamera v souřadnicích vozu: reprodukovatelné i nad main bez CabinPeople.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const out = process.env.SHOT_DIR ?? 'test-results/cabin';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T06:00:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  for (const [mode, hour] of [['tram', 8], ['bus', 8], ['tram', 22], ['bus', 22]]) {
    const n = await page.evaluate(async ([mode, hour]) => {
      const g = window.game, sys = g.transitSys;
      g.time.setDate(2026, 6, 15); g.time.seconds = hour * 3600; g.time.paused = true;
      g.city.weather.force('clear', 999, true);
      const car = sys.cars.find(c => mode === 'tram' ? c.line.route.short === '9' : c.kind === 'bus');
      const i = Math.floor(car.line.stopS.length / 2);
      car.s = car.line.stopS[i]; car.speed = 0; car.stoppedAt = i; car.next = i + 1; car.dwell = 9999; car.temp = true;
      const [x,z] = car.line.track.sample(car.s - car.partLen / 2);
      g.player.spawn(x,z); g.player.setVisible(false);
      document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
      g.rig.update = () => {
        const { position: p, rotation: {y:h} } = car.mesh;
        g.camera.position.set(p.x + 5.2*Math.cos(h) + Math.sin(h), p.y + 2.1, p.z - 5.2*Math.sin(h) + Math.cos(h));
        g.camera.lookAt(p.x, p.y + 1.65, p.z);
      };
      await g.waitSim(2);
      if (!car.mesh.visible) throw Error('Vůz není vidět');
      return g.cabinPeople?.cabins.get(car.mesh)?.riders.length ?? 0;
    }, [mode, hour]);
    if (hour === 8 && !process.env.REFERENCE) assert.ok(n > 0, 'V kabině chybějí postavy');
    await page.screenshot({path: `${out}/${mode}-${hour}.jpg`, quality: 92});
    console.log(mode, hour, n);
    if (hour === 8 && !process.env.REFERENCE) {
      // Srovnání v jednom snímku: stejný vůz, lidé v ulici, provoz, světlo i kamera.
      const pair = await page.evaluate(() => {
        const g = window.game;
        const render = () => {
          g.people.update(0, g.camera);
          g.renderer.render(g.scene, g.camera);
          const { calls, triangles } = g.renderer.info.render;
          return { calls, triangles, cabins: g.cabinPeople.cabins.size };
        };
        const before = render();
        g.cabinPeople.update(g.transitSys.cars, g.camera.position, g.time.hours, g.peds.dress, g.stopPeople.cabinLoad, true);
        return [before, render()];
      });
      console.log('S cestujícími / bez cestujících:', pair);
      assert.ok(pair[0].cabins > 0 && pair[1].cabins === 0);
      assert.ok(pair.every(m => m.triangles <= 400000));
    }
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
