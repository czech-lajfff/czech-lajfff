// Dvě vyhlídky: na referenčním main ještě nejsou v katalogu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const reference = process.argv.includes('--reference');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await checkRenderer(page);
  for (const [id, lat, lon, fee] of [
    ['jindrisska', 50.085154, 14.430021, 190],
    ['novomestska', 50.078149, 14.421321, 100],
  ]) {
    const lm = await runInPage(page, ({ id, landmarkId }) => {
      window.__pageJob.start(id);
      import('/src/data/landmarks.ts').then(({ LANDMARKS }) => window.__pageJob.ok(id, LANDMARKS.find(l => l.id === landmarkId)), (error) => window.__pageJob.fail(id, error));
    }, { landmarkId: id });
    if (reference) assert.equal(lm, undefined);
    else assert.equal(lm.kind, 'viewpoint');
    const balance = await page.evaluate(([x, z]) => {
      game.time.setDate(2026, 6, 16); game.time.paused = true; game.time.seconds = 14 * 3600;
      game.city.weather.force('clear', 999, true); game.city.weather.snowCover = 0; game.city.weather.wet = 0;
      game.player.spawn(x, z + 10, -1.6);
      game.rig.yaw = -1.6; game.rig.pitch = 0.02; game.rig.target.copy(game.player.pos); game.rig.snap();
      return game.economy.money;
    }, toLocal(lat, lon));
    await page.waitForFunction(() => !game.world.missingAround(game.player.pos.x, game.player.pos.z).missing);
    await waitForSim(page, 1, 60_000 * T);
    if (process.env.TOWER_SHOT) {
      await page.screenshot({ path: process.env.TOWER_SHOT + '-' + id + '.jpg' });
    }
    if (reference) continue;
    await page.evaluate(() => { game.time.seconds = 8 * 3600; });
    const use = async label => {
      await page.waitForFunction(label => game.offers.filter(o => o.key === 'KeyE').sort((a,b) => a.dist - b.dist)[0]?.label.includes(label), label, { timeout: 15000 * T });
      await page.keyboard.down('KeyE'); await waitForSim(page, 0.15, 30_000 * T); await page.keyboard.up('KeyE');
    };
    await use('Pokladna zavřená');
    assert.equal(await page.evaluate(() => game.economy.money), balance);
    await page.evaluate(() => { game.time.seconds = 14 * 3600; });
    await use('Vystoupat na vyhlídku: ' + lm.name);
    await page.waitForFunction(() => game.places.inViewpoint && !game.fading);
    assert.equal(await page.evaluate(() => game.economy.money), balance - fee);
    assert.equal(await page.evaluate(() => { const p = game.camera.position; return game.collision.inside(p.x, p.z, p.y); }), false);
    await use('Sestoupit');
    await page.waitForFunction(() => !game.places.inViewpoint && !game.fading);
  }
  assert.deepEqual(errors, []);
  console.log(reference ? 'Main: obě vyhlídky v katalogu chybí.' : 'Obě pokladny, vyhlídky a návraty v pořádku.');
} finally { await browser.close(); }
