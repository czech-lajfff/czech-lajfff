// Kamery se stejnou polohou/časem na main (--baseline) a na větvi. První argument je adresář snímků.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'test-results/sv-jakub';
const baseline = process.argv.includes('--baseline');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  if (process.env.SV_JAKUB_NO_MULTIDRAW === '1') url.searchParams.set('multidraw', '0');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 16 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  const views = [
    // Ze Štupartské je průčelí v ostrém úhlu; z Ungeltu je vidět nad východním křídlem dvora.
    ['stupartska', 229.7, -68, 1.8, 235.5, -88, 16, 62],
    ['ungelt', 187, -61.5, 1.8, 237, -86, 23.5, 38],
    ['jakubska', 252, -73, 1.8, 272, -90, 14, 63],
    ['letna', ...toLocal(50.09516, 14.4220), 12, 270, -95, 22, 11],
    ['petrin', ...toLocal(50.08351, 14.39527), 52, 270, -95, 22, 7],
    ['stupartska-noc', 229.7, -68, 1.8, 235.5, -88, 16, 62],
  ];
  for (const [name, x, z, height, tx, tz, ty, fov] of views) {
    await page.evaluate(([x, z, height, tx, tz, ty, fov, name]) => {
      const g = window.game;
      if (name === 'stupartska-noc') g.time.seconds = 23 * 3600;
      g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
      g.player.avatar.root.visible = false;
      g.rig.update = () => {
        g.camera.position.set(x, height + g.terrain.heightAt(x, z), z);
        g.camera.lookAt(tx, ty + g.terrain.heightAt(tx, tz), tz);
        g.camera.fov = fov; g.camera.updateProjectionMatrix();
      };
    }, [x, z, height, tx, tz, ty, fov, name]);
    await page.waitForFunction(() => {
      const g = window.game, w = g.world, p = g.player.pos;
      return w.stats.farMs > 0 && !w.missingAround(p.x, p.z).missing && !w.lodPending && !w.pendingApply && !g.terrain.uploading;
    }, null, { timeout: 90000 * T });
    await waitForSim(page, 1.2, Math.max(30_000, (1.2) * 6000));
    if (name === 'stupartska' && !baseline) {
      const result = await page.evaluate(() => {
        const g = window.game;
        const dist = (ax, az, bx, bz) => g.collision.rayDistance(ax, az, bx, bz, g.terrain.heightAt(ax, az) + 1.15);
        return {
          placed: Number.isFinite(g.landmarks.towerOrigin('svJakub')),
          collision: dist(231, -87, 247, -87),
          street: dist(230.8, -73.3, 229.5, -96.3),
          pavement: dist(233.5, -76.2, 231.7, -96.3),
        };
      });
      console.log('Kolize (m):', result);
      assert(result.placed);
      assert(result.collision > 2 && result.collision < 5, 'fasáda při vstupu do kostela zastaví hráče');
      assert(result.street >= 23 && result.pavement >= 20, 'ulice i chodník zůstávají volné');
    }
    if (name === 'stupartska' && !baseline) {
      const stats = await page.evaluate(() => {
        const g = window.game, lm = g.landmarks;
        const proxy = lm.farProxies.get('svJakub');
        const exact = lm.batches.withLod.find(e => e.matrix.elements[12] === 272.5 && e.matrix.elements[14] === -93);
        const sample = () => {
          g.renderer.render(g.scene, g.camera);
          const { calls, triangles } = g.renderer.info.render;
          return { calls, triangles };
        };
        const shadows = g.renderer.shadowMap.enabled;
        g.renderer.shadowMap.enabled = false;
        const camera = g.camera.clone();
        const diff = () => {
          lm.batches.setVisible(exact, true);
          const on = sample();
          lm.batches.setVisible(exact, false);
          const off = sample();
          return { calls: on.calls - off.calls, tris: on.triangles - off.triangles };
        };
        try {
          const street = diff();
          // Širší pohled: Týn a sv. Jakub současně, matná dávka není prázdná ani bez baziliky.
          g.camera.position.set(260, 240, 280);
          g.camera.lookAt(160, 0, -38);
          g.camera.fov = 75;
          g.camera.updateProjectionMatrix();
          const shared = diff();
          return { proxyHidden: proxy.hidden, sameOrigin: proxy.matrix.elements[13] === exact.matrix.elements[13],
            belowGround: exact.matrix.elements[13] - g.terrain.heightAt(235, -90),
            fallback: !!exact.slots[0].inst[0].batch.mesh.userData.fallbackCompact,
            street, shared };
        } finally {
          lm.batches.setVisible(exact, true);
          g.renderer.shadowMap.enabled = shadows;
          g.camera.copy(camera);
        }
      });
      console.log('Dávka (stejný snímek s modelem a bez něj):', stats);
      assert(stats.proxyHidden && stats.sameOrigin, 'předání zástupce bez změny výšky');
      assert(Math.abs(stats.belowGround) < 3, 'pata modelu v úrovni terénu');
      assert(stats.street.calls >= 0 && stats.street.calls <= 1, 'v ulici se nejvýš naplní dosud prázdná dávka');
      assert.equal(stats.shared.calls, 0, 'model nepřidává draw call do už vykreslované dávky');
      for (const { tris } of [stats.street, stats.shared]) assert(tris > 0 && tris <= 3000);
      if (process.env.SV_JAKUB_NO_MULTIDRAW === '1') assert(stats.fallback);
    }
    if (name === 'stupartska-noc') {
      await page.waitForFunction(() => window.game.city.lamps.on.value > 0.9 && window.game.flood.uFloodNight.value > 0.8);
      const lamps = await page.evaluate(() => window.game.city.lamps.index.query(272.5, -93, 65, [], false)
        .map(l => [l.x, l.z, l.style]).sort());
      assert(lamps.length > 0, 'lampy v okolí baziliky jsou načtené');
      console.log('Lampy (souřadnice a typ):', JSON.stringify(lamps));
    }
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 });
    console.log(name);
  }
  assert.deepEqual(errors, [], 'chyby v konzoli');
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
