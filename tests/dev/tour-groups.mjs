// Polední výklad k Týnu. --baseline pouze pořídí stejný záběr proti main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 43210; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(-34, 41, 2.06);
    g.rig.update = () => {
      const y = g.terrain.heightAt(-34, 41);
      g.camera.position.set(-34, y + 1.8, 41);
      g.camera.lookAt(-13, y + 2.5, 30);
    };
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => e.style.visibility = 'hidden');
  });
  await page.waitForFunction(() => { const g = window.game; return !g.world.missingAround(-34, 41).missing && !g.world.lodPending && !g.terrain.uploading; }, null, { timeout: 180000 });
  await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
  const baseline = process.argv.includes('--baseline');
  mkdirSync('test-results/tour-groups', { recursive: true });
  await page.screenshot({ path: 'test-results/tour-groups/' + (baseline ? 'pred' : 'po') + '.jpg', type: 'jpeg', quality: 90 });
  if (!baseline) {
    const poses = () => page.evaluate(() => window.game.peds.tours.visible.map(p => [p.x, p.z, p.state, p.guide, p.draw?.id]));
    const stopped = await poses();
    assert.ok(stopped.length >= 9 && stopped.length <= 26);
    assert.equal(stopped.filter(p => p[3]).length, 1);
    assert.ok(stopped.every(p => p[2] === 0 && p[4] >= 0));
    assert.ok(await page.evaluate(() => window.game.peds.view.umbrellas.count === 1));
    await page.evaluate(() => { const g = window.game; g.time.seconds += 90; });
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    const moving = await poses();
    assert.ok(moving.every((p, i) => p[2] === 1 && p[4] === stopped[i][4] && Math.hypot(p[0] - stopped[i][0], p[1] - stopped[i][1]) > 1));
    // Další dva okruhy existují ve světě i po přesunu hráče; na mostě musí
    // všichni stát na mostovce, ne na terénu pod ní.
    for (const [x, z, bridge] of [[-791, 98, true], [-1750, -252, false]]) {
      await page.evaluate(([x, z]) => {
        const g = window.game;
        delete g.rig.update;
        g.time.seconds = 43210;
        g.player.spawn(x, z, 0); g.rig.snap();
      }, [x, z]);
      await page.waitForFunction(([x, z]) => {
        const g = window.game;
        return !g.world.missingAround(x, z).missing && g.peds.tours.visible.length >= 9;
      }, [x, z], { timeout: 90000 });
      assert.ok(await page.evaluate(([x, z, bridge]) => {
        const g = window.game;
        return g.peds.tours.visible.every(p => {
          const ground = g.collision.groundAt(p.x, p.z);
          return Math.hypot(p.x - x, p.z - z) < 25 && !ground.water &&
            (!bridge || (ground.bridge && Math.abs(ground.y - p.y) < 0.1));
        });
      }, [x, z, bridge]));
    }
    await page.evaluate(() => { const g = window.game; g.time.seconds = 19 * 3600; });
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    assert.equal((await poses()).length, 0);
    console.log(stopped.length - 1, 'turistů: výklad, chůze a večerní odchod v pořádku.');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
