// Dev server, průjezd svozu od západu včetně obou nájezdů.
import assert from 'node:assert/strict';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 864, height: 486 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300000, timeout: 300000 });
  await page.waitForFunction(() => !!window.game.roads?.graph);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(-386, -679.36, 0, -Infinity);
  });
  await page.waitForFunction(() => !window.game.world.missingAround(-386, -679.36).missing, null, { timeout: 180000 });
  const result = await page.evaluate(drive);
  console.log(result);
  assert.deepEqual(errors, []);
  assert.ok(result.remaining <= 0.5 && result.deviation < 1);
  assert.ok(result.step <= 0.15 && result.covered > 0 && result.reserve > 0);
} finally {
  await browser.close();
}

async function drive() {
  const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const { Polyline, angleDiff } = await import('/src/core/util.ts');
  const { collision, vehicles, input } = window.game;
  const path = new Polyline([-386, -679.36, -359.3, -692.3, -320.7, -710.3, -312.4, -712.8, -291.4, -717.9]);
  const [x, z, yaw] = path.sample(0);
  const truck = new Vehicle('van', x, z, yaw, '#dc842f', true, 'wasteTruck');
  truck.paid = true;
  vehicles.grip = 1;
  vehicles.wind.set(0, 0, 0);
  vehicles.addVehicle(truck);
  vehicles.enter(truck);
  const { width, height, length } = truck.carSpec;
  const p = truck.pos;
  let step = 0, reserve = Infinity, covered = 0, deviation = 0, remaining = path.length;
  for (let k = 0; k < 1500; k++) {
    if (vehicles.current !== truck) throw Error('Řidič není ve voze.');
    const { s, d } = path.project(p.x, p.z);
    remaining = path.length - s;
    deviation = Math.max(deviation, d);
    if (remaining <= 0.5) break;
    const [tx, tz] = path.sample(s + 5), before = p.y;
    const steer = angleDiff(truck.heading, Math.atan2(tx - p.x, tz - p.z)) * 1.5;
    input.setVirtual('KeyW', truck.speed < 8 ? 1 : 0);
    input.setVirtual('KeyA', steer);
    input.setVirtual('KeyD', -steer);
    vehicles.drive(truck, 0.05);
    step = Math.max(step, Math.abs(p.y - before));
    if (p.y < 6.9 || p.y > 8.1) throw Error('Vůz opustil spodní vozovku.');
    const dx = Math.sin(truck.heading), dz = Math.cos(truck.heading);
    for (const a of [-length / 2, 0, length / 2]) for (const b of [-width / 2, 0, width / 2]) {
      const bottom = collision.soffitAt(p.x + a * dx + b * dz, p.z + a * dz - b * dx, p.y);
      if (bottom === undefined) continue;
      covered++;
      reserve = Math.min(reserve, bottom - p.y - height - 0.056);
    }
  }
  return { width, height, length, remaining, deviation, step, covered, reserve };
}
