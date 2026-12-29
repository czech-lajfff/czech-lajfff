// GAME_URL=http://localhost:5173/ node tests/dev/hacking-signals.mjs [output-dir]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, soft, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/hacking-signals';
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('mode', 'sports');
url.searchParams.set('title', '1');
if (soft) url.searchParams.set('quality', 'low');
const browser = await launchBrowser();
const viewport = soft ? { width: 960, height: 540 } : { width: 1280, height: 720 };
const page = await browser.newPage({ viewport, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });

try {
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { buttonTimeout: 30_000, ready: false });
  await page.waitForFunction(() => window.game?.roads?.traffic?.signalStops.length, null, { timeout: 180_000 * T });
  const [x, z] = toLocal(50.0794, 14.4376);
  const target = await page.evaluate(({ x, z }) => {
    const g = window.game, traffic = g.roads.traffic;
    const junction = traffic.nearestSignalizedJunction(x, z, 220);
    if (!junction) throw new Error('Zkušební křižovatka chybí.');
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 24, true);
    for (const distance of [12, 16, 20]) {
      for (let i = 0; i < 16; ++i) {
        const yaw = i * Math.PI / 8;
        const px = junction.x - Math.sin(yaw) * distance, pz = junction.z - Math.cos(yaw) * distance;
        const y = g.terrain.heightAt(px, pz);
        if (g.collision.inside(px, pz, y + 0.8) ||
            g.collision.rayDistance(px, pz, junction.x, junction.z, y + 1.55) < distance - 0.25 ||
            traffic.nearestSignalizedJunction(px, pz, 30)?.ctrl !== junction.ctrl) continue;
        g.player.spawn(px, pz, yaw);
        g.rig.yaw = yaw;
        g.rig.pitch = 0.12;
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
        return junction;
      }
    }
    throw new Error('Křižovatka nemá viditelné místo pro otevření terminálu.');
  }, { x, z });
  await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 200), target, { timeout: 90_000 * T });
  const screen = name => page.screenshot({ path: `${out}/${name}.png` });
  const colors = () => page.evaluate(ctrl => {
    const traffic = window.game.roads.traffic;
    return [...new Set(traffic.signalStops.filter(s => s.ctrl === ctrl).map(s => traffic.colorOf(s)))].sort();
  }, target.ctrl);
  await screen('baseline');
  // Pozoruj skutečná čela vozů v každém kroku, nejen obrázek po zastavení.
  await page.evaluate(() => {
    const g = window.game, sys = g.transitSys;
    const previous = new Map(), violations = [];
    const update = sys.update.bind(sys);
    window.__signalTransitViolations = violations;
    sys.update = dt => {
      const current = g.roads.traffic.signalOverride;
      const signal = current?.state;
      const junction = current?.junction;
      const checked = junction && signal?.phase === 'active' && signal.action === 'all-red';
      if (checked) {
        for (const car of sys.cars) {
          if (!['tram', 'bus', 'trolleybus'].includes(car.kind) || !car.mesh.visible) continue;
          const projection = car.line.track.project(junction.x, junction.z);
          if (projection.d > junction.radius + 5) continue;
          previous.set(car, { s: car.s, stop: projection.s - junction.radius - 1.5 });
        }
      } else previous.clear();
      update(dt);
      if (checked) for (const [car, sample] of previous) {
        if (sample.s <= sample.stop && car.s > sample.stop + 0.05 && car.s - sample.s < 20)
          violations.push({ kind: car.kind, from: sample.s, to: car.s, stop: sample.stop });
      }
      previous.clear();
    };
  });


  for (const mode of ['direction', 'all-red', 'flash']) {
    console.log(`Křižovatka ${target.node}: ${mode}`);
    await page.evaluate(() => window.game.phone.toggle(true));
    await page.locator('#phone [data-a="terminal"]').click();
    await page.locator(`#phone button[data-a="hack:select"][data-v$="|${mode}"]`).click();
    const pattern = (await page.locator('#phone [data-pattern]').getAttribute('data-pattern')).split(',').map(Number);
    const slots = page.locator('#phone .hack-slot');
    for (let i = 0; i < pattern.length; ++i) {
      const field = slots.nth(i);
      const current = Number(await field.getAttribute('data-choice'));
      const moves = (pattern[i] - current + 4) % 4;
      for (let j = 0; j < moves; ++j) await field.click();
    }
    await page.locator('#phone [data-a="hack:submit"]').click();
    assert.equal(await page.evaluate(() => window.game.roads.traffic.terminalSignalBusy()), true);
    await page.evaluate(() => window.game.phone.toggle(false));
    await page.waitForFunction(() => window.game.roads.traffic.signalOverride?.state.phase === 'active',
      null, { timeout: 35_000 * T });
    const first = await colors();
    if (mode === 'direction') assert.deepEqual(first, ['green', 'red']);
    if (mode === 'all-red') assert.deepEqual(first, ['red']);
    if (mode === 'flash') assert.ok(first.length === 1 && ['amber', 'off'].includes(first[0]));
    for (let i = 0; i < 8; ++i) {
      await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
      await screen(`${mode}-${i + 1}`);
    }
    // Skip only the steady hold on software WebGL. Entry and exit clearance still run frame by frame.
    await page.evaluate(() => {
      const traffic = window.game.roads.traffic;
      const active = traffic.signalOverride?.state;
      if (active?.phase === 'active') traffic.t = active.since + 60;
    });
    await page.waitForFunction(() => !window.game.roads.traffic.terminalSignalBusy(), null, { timeout: 45_000 * T });
  }
  const transitViolations = await page.evaluate(() => window.__signalTransitViolations);
  assert.deepEqual(transitViolations, [], 'MHD přejela stopčáru při všech červených.');
  assert.deepEqual(errors, []);
  console.log('Všechny tři režimy terminálu převzaly křižovatku a obnovily běžný cyklus.');
} catch (error) {
  console.error(await page.evaluate(() => {
    const traffic = window.game?.roads?.traffic;
    const takeover = traffic?.signalOverride;
    return { time: traffic?.t, phase: takeover?.state, clear: takeover && traffic.terminalJunctionClear(takeover.junction, takeover.approaches) };
  }).catch(() => null));
  throw error;
} finally {
  await browser.close();
}
