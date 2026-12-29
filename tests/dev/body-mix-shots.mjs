// Stejné losy a auto na stejném místě ve dne i v noci; skript lze spustit i proti main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const dir = process.env.SHOT_DIR ?? 'test-results/body-mix';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: {width: 1000, height: 600} });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  for (const [r,expected] of [[0.78,'mpv'], [0.89,'liftback']]) {
    const body = await page.evaluate(async r => {
      const { passengerBody } = await import('/src/vehicles/carSpecs.ts');
      const g = window.game, vm = g.vehicles;
      const body = passengerBody(r), V = vm.vehicles[0].constructor;
      const plane = vm.vehicles.find(v => v.kind === 'plane');
      const x = plane.home.x - 280, z = plane.home.z + 370;
      g.player.spawn(x + 2, z, 0); g.player.setVisible(false);
      if (window.__testCar) vm.removeVehicle(window.__testCar);
      const car = new V('car', x, z, 0, '#4b83a6', true, body);
      window.__testCar = car; vm.addVehicle(car);
      g.time.setDate(2026, 6, 15); g.time.paused = true;
      g.city.weather.force('clear', 999, true);
      document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
      g.rig.update = () => {
        g.camera.position.set(x + 5.4, car.pos.y + 1.65, z - 3.2);
        g.camera.lookAt(x, car.pos.y + 0.75, z);
      };
      return car.carSpec.body;
    }, r);
    if (!process.env.REFERENCE) assert.equal(body, expected);
    await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return !g.world.missingAround(p.x,p.z).missing && !g.world.lodPending; });
    for (const h of [13,23]) {
      await page.evaluate(h => { const g = window.game; g.time.seconds = h * 3600; }, h);
      await waitForSim(page, 1.5, 30_000);
      await page.screenshot({path: `${dir}/${expected}-${h}.jpg`, quality: 92});
    }
    console.log(r, body);
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
