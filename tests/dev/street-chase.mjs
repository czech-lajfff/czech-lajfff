// Street chase across currently loaded pedestrian paths in Letná, Kampa and Vyšehrad.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const screenshots = process.env.CHASE_SHOTS ?? 'test-results/street-chase-shots';
await mkdir(screenshots, { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'low');
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, reducedMotion: 'reduce' });
  await fixClock(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const sim = (s) => page.evaluate(([s, timeout]) => Promise.race([
    window.game.waitSim(s),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Simulace se nerozběhla')), timeout)),
  ]), [s, 18_000 * T]);

  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await clearWeather(page);
  await sim(0.15);

  const sites = [
    { id: 'letna', label: 'Letná', center: toLocal(50.0967, 14.4164) },
    { id: 'kampa', label: 'Kampa', center: toLocal(50.0825, 14.408) },
    { id: 'vysehrad', label: 'Vyšehrad', center: toLocal(50.0647, 14.4174) },
  ];
  const pathPoint = async ({ center: [x, z] }) => page.evaluate(async ([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    await new Promise(resolve => {
      const deadline = performance.now() + 30_000;
      const poll = () => g.world.isAreaLoaded(x, z, 90) || performance.now() > deadline ? resolve() : setTimeout(poll, 50);
      poll();
    });
    let best = null;
    for (const tile of g.world.tilesNear(x, z, 300)) for (const r of tile.data.roads) {
      if (!['footway', 'pedestrian', 'path', 'steps'].includes(r.t) || r.tunnel) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], dx = r.p[i + 2] - ax, dz = r.p[i + 3] - az;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const px = ax + dx * u, pz = az + dz * u, d = Math.hypot(x - px, z - pz);
        if (!best || d < best.d) best = { x: px, z: pz, d, way: r.id };
      }
    }
    if (!best || best.d > 120) throw new Error('No mapped pedestrian path found near the location.');
    g.player.spawn(best.x, best.z, Math.atan2(-0.15, 1));
    return best;
  }, [x, z]);

  // Player flow: interaction → role selection → visible animated runner → touch and record.
  await pathPoint(sites[0]);
  await sim(0.3);
  await page.evaluate(() => document.querySelector('#hud-notify')?.replaceChildren());
  await page.screenshot({ path: `${screenshots}/honička-před.png` });
  await page.waitForFunction(() => document.querySelector('#hud-prompt')?.classList.contains('show'), null, { timeout: 10_000 * T });
  // Choose through the same Key E prompt and role dialog used by the player.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('#dialog:not(.hidden)', { timeout: 10_000 * T });
  await page.locator('#dialog button').nth(0).click();
  await page.waitForFunction(() => window.game.streetChase.active && window.game.streetChase.runnerPosition !== null);
  await sim(0.15);
  assert.equal(await page.evaluate(() => window.game.scene.getObjectByName('street-chase-runner').visible), true);
  const initialRunner = await page.evaluate(() => ({ ...window.game.streetChase.runnerPosition }));
  await page.screenshot({ path: `${screenshots}/honička-po.png` });
  await sim(1.25);
  const movedRunner = await page.evaluate(() => ({ ...window.game.streetChase.runnerPosition }));
  assert.ok(Math.hypot(movedRunner.x - initialRunner.x, movedRunner.z - initialRunner.z) > 0.5,
    'runner did not move along the pedestrian network');
  assert.equal(await page.evaluate(() => window.game.streetChase.active), true);

  await page.evaluate(() => {
    const g = window.game, p = g.player, r = g.streetChase.runnerPosition;
    p.pos.set(r.x, r.y, r.z); p.vel.set(0, 0, 0); p.sync();
  });
  await sim(0.1);
  const caught = await page.evaluate(() => ({ active: window.game.streetChase.active, records: window.game.sport.serialize() }));
  assert.equal(caught.active, false, 'touching the runner did not finish the attempt');
  assert.ok(caught.records.routeTimes['honicka-letna-catch'] > 0);
  assert.equal(caught.records.disciplineScores['honicka-catch'], 1);
  assert.equal(await page.evaluate(() => window.game.save()), true);

  // The opposite role is playable, and cancelling it does not add a false record.
  await pathPoint(sites[0]);
  await sim(0.15);
  await page.waitForFunction(() => document.querySelector('#hud-prompt')?.classList.contains('show'));
  await page.keyboard.press('KeyE');
  await page.waitForSelector('#dialog:not(.hidden)');
  await page.locator('#dialog button').nth(1).click();
  await page.waitForFunction(() => window.game.streetChase.active && window.game.streetChase.runnerPosition !== null);
  await sim(0.2);
  assert.ok(await page.evaluate(() => window.game.streetChase.runnerPosition !== null));
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => !window.game.streetChase.active);
  assert.deepEqual(await page.evaluate(() => window.game.sport.serialize()), caught.records);

  // Each location must provide a reachable route from one of its loaded pedestrian paths.
  for (const site of sites) {
    const point = await pathPoint(site);
    await sim(0.15);
    const started = await page.evaluate(id => window.game.streetChase.start('catch', id), site.id);
    assert.equal(started, true, `no route graph for ${site.label} (start way ${point.way}, path distance ${point.d.toFixed(1)} m)`);
    await page.evaluate(() => window.game.streetChase.cancel(true));
  }
  assert.deepEqual(errors, []);
  console.log('✓ Playable chase: OSM pedestrian routes in three locations, both UI roles, moving runner, touch without shove, SportSession record and clean console');
} finally {
  await browser.close();
}
