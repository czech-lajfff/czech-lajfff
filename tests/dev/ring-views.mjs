// Stejné kamery na main i s tunelem; --blanka přepne na Malovanku, Troju a vnitřek Blanky.
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const dir = process.argv[2] ?? 'test-results/okruh';
mkdirSync(dir, { recursive: true });
const winter = process.argv.includes('--noc-a-snih');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 640 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await fixClock(page, winter ? [2026, 1, 15] : [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL);
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.roads.graph);
  const blanka = process.argv.includes('--blanka');
  if (blanka && url.searchParams.has('okruh-preview'))
    assert.equal(await page.evaluate(() => window.game.vehicles.bores.filter(b => b.id === 179857263 || b.id === 448973499).length), 2);
  const views = blanka ? [
    ['malovanka', -2830, 89.2, -125, -2790, 88, -157, 0],
    ['troja', 1065, 0.2, -2928, 1024, -0.5, -2930, 0],
    ['blanka-uvnitr', -648, 15.55, -1152.2, -598, 14.6, -1155, 179857263],
  ] : [
    ['mrazovka', -1653, 26, 1790, -1651, 22, 1824, 0],
    ['strahov', -1664, 36, 1650, -1664, 29, 1615, 0],
    ['uvnitr', -1671, 22.9, 1870, -1662, 22, 1940, 792303863],
  ];
  for (const [key, x, y, z, tx, ty, tz, id] of views) {
    await page.evaluate(
      ([x, y, z, tx, ty, tz, id, winter]) => {
        const g = window.game;
        const bore = g.vehicles.bores?.find((b) => b.id === id);
        g.player.spawn(x, z, 0, y, bore);
        g.time.setDate(...(winter ? [2026, 1, 15] : [2026, 6, 15]));
        g.time.seconds = (winter ? 23 : 13) * 3600;
        g.time.paused = true;
        g.city.realWeather = false;
        g.city.weather.force('clear', 999, true);
        g.city.weather.snowCover = winter ? 0.9 : 0;
        g.player.avatar.root.visible = false;
        g.roads.traffic.enabled = false;
        document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
        g.rig.update = () => {
          g.camera.position.set(x, y, z);
          g.camera.lookAt(tx, ty, tz);
        };
        g.rig.update();
        g.roads.updateCull(g.camera.position);
      },
      [x, y, z, tx, ty, tz, id, winter]
    );
    await page.waitForFunction(
      () => {
        const g = window.game,
          p = g.player.pos;
        return !g.world.missingAround(p.x, p.z).missing && !g.terrain.uploading;
      },
      null,
      { timeout: 90000 }
    );
    await page.waitForFunction(() => window.game.world.stats.farMs > 0 && window.game.world.pendingApply === 0, null, { timeout: 90000 });
    await page.waitForTimeout(800);
    console.log(
      key,
      await page.evaluate(() => {
        const g = window.game,
          r = g.renderer;
        r.shadowMap.autoUpdate = false;
        r.info.autoReset = true;
        r.render(g.scene, g.camera);
        return [
          r.info.render.calls,
          r.info.render.triangles,
          (g.roads.tunnelModels ?? [])
            .filter((m) => m.mesh.visible)
            .map((m) => [m.mesh.name, m.mesh.geometry.index.count / 3]),
        ];
      })
    );
    await page.screenshot({ path: dir + '/' + key + '.jpg', quality: 90 });
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
