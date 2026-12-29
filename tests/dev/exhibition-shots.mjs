// Pevné záběry #215 a kontrola předání zástupce → přesný model.
// GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/exhibition-shots.mjs [--baseline] [--out=…]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const day = [2026, 10, 2];
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const baseline = process.argv.includes('--baseline');
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/exhibition';
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
const errors = [], rows = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, day);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.evaluate(day => {
    const g = window.game;
    g.time.setDate(...day);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  }, day);
  if (!baseline) {
    // Palác za dosahem streamingu: dole v centru neposílá draw, z vyhlídky ano.
    const proxy = await page.evaluate(async () => {
      const g = window.game, e = g.landmarks.farProxies.get('industrialPalace');
      const drawn = () => !!e?.slots.some(s => s.inst[0]?.batch.mesh.getVisibleAt(s.inst[0].id));
      const placed = () => g.landmarks.sites.find(s => s.name === 'Průmyslový palác')?.placed;
      const rigUpdate = g.rig.update;
      const setHeight = async y => {
        g.rig.update = () => { g.camera.position.set(0, y, 0); g.camera.lookAt(611, 40, -2121); };
        await g.waitSim(0.65);
      };
      try {
        await setHeight(12);
        const low = drawn();
        await setHeight(90);
        return { low, high: drawn(), placed: placed() };
      } finally {
        g.rig.update = rigUpdate;
      }
    });
    assert.deepEqual(proxy, { low: false, high: true, placed: null }, 'dohled zástupce mimo streaming');
  }

  for (const [name, key, label, eyeX, eyeY, eyeZ, atX, atY, atZ] of [
    ['vystaviste', 'industrialPalace', 'Průmyslový palác', 680, 5, -2002, 620, 16, -2116],
    ['letenska-plan', 'hanauPavilion', 'Hanavský pavilon', -280, 4, -920, -622, 6, -686],
    ['pavilon-zblizka', 'hanauPavilion', 'Hanavský pavilon', -634, 2.8, -713, -622, 7, -686],
  ]) {
    await page.evaluate(([x, y, z, tx, ty, tz]) => {
      const g = window.game, gy = (u, v) => g.collision.groundAt(u, v).y;
      g.player.spawn(x, z, 0);
      g.player.avatar.root.visible = false;
      g.rig.update = () => {
        g.camera.position.set(x, y + gy(x, z), z);
        g.camera.lookAt(tx, ty + gy(tx, tz), tz);
      };
    }, [eyeX, eyeY, eyeZ, atX, atY, atZ]);
    await page.waitForFunction(([key, label, baseline]) => {
      const g = window.game, { x, z } = g.player.pos, w = g.world;
      const proxy = g.landmarks.farProxies.get(key);
      const site = g.landmarks.sites.find(s => s.name === label);
      const exact = site && g.landmarks.batches.withLod.find(e => e.matrix.elements[12] === site.x && e.matrix.elements[14] === site.z);
      const ready = baseline || (site?.placed && proxy?.hidden && exact?.slots
        .some(s => s.inst.some(i => i && i.batch.mesh.getVisibleAt(i.id))));
      return ready && w.stats.farMs > 0 && w.isAreaLoaded(x, z, 600) && w.pendingApply === 0 && w.lodPending === 0 && !g.terrain.uploading;
    }, [key, label, baseline], { timeout: 60_000 * T });
    await waitForSim(page, 0.65, Math.max(30_000, (0.65) * 6000));
    const metrics = await page.evaluate(() => {
      const g = window.game, r = g.renderer;
      r.setAnimationLoop(null);
      r.render(g.scene, g.camera);
      const { calls, triangles } = r.info.render;
      return { calls, triangles };
    });
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92 });
    await page.evaluate(() => { const g = window.game; g.renderer.setAnimationLoop(t => g.frame(t)); });
    console.log(`${name}: ${metrics.calls} draw, ${metrics.triangles} tris`);
    rows.push({ name, ...metrics });
  }
  if (!baseline) {
    // Po návštěvě zůstává přesný model v dávce, ale po návratu dolů nekreslí.
    const reentry = await page.evaluate(async () => {
      const g = window.game;
      const proxy = g.landmarks.farProxies.get('hanauPavilion');
      const exact = g.landmarks.batches.withLod.find(e => e.matrix.elements[12] === -621 && e.matrix.elements[14] === -685);
      const drawn = e => !!e?.slots.some(s => s.inst.some(i => i && i.batch.mesh.getVisibleAt(i.id)));
      const setHeight = async y => {
        g.rig.update = () => { g.camera.position.set(0, y, 0); g.camera.lookAt(-621, 46, -685); };
        await g.waitSim(0.65);
        return { proxy: drawn(proxy), exact: drawn(exact) };
      };
      return { low: await setHeight(12), high: await setHeight(90) };
    });
    assert.deepEqual(reentry, { low: { proxy: false, exact: false }, high: { proxy: false, exact: true } },
      'skrytí a opětovné zobrazení po předání přesnému modelu');
  }
  writeFileSync(`${out}/metrics.json`, JSON.stringify(rows, null, 2));
  assert.deepEqual(errors, [], 'bez chyb v konzoli');
  console.log('✓ bez chyb v konzoli');
} finally {
  await browser.close();
}
