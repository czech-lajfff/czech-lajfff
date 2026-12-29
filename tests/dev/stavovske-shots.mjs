// Stavovské divadlo: pevný den/noc z Ovocného trhu a vstup do Rytířské. MAIN_REF=1 jen pro stav s obecným OSM blokem.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/stavovske';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await fixClock(page, [2026, 6, 15]);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.paused = true;
    g.city.realWeather = false;
    g.hud.notify = () => {};
    g.city.weather.force('clear', 999, true);
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  for (const [name, hour, x, z, height, tx, tz, ty, fov] of [
    ['trh-den', 15, 218, 144, 2.1, 183, 162, 10, 62],
    ['trh-noc', 23, 218, 144, 2.1, 183, 162, 10, 62],
    ['vstup-den', 15, 117, 204, 2.7, 141, 197, 10, 65],
  ]) {
    await page.evaluate(([hour, x, z]) => {
      const g = window.game;
      g.time.seconds = hour * 3600;
      g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
      g.renderer.setAnimationLoop(t => g.frame(t));
    }, [hour, x, z]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.world.pendingApply && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    if (process.env.MAIN_REF !== '1') {
      const placed = await page.evaluate(() => {
        const l = window.game.landmarks;
        return l.sites.some(s => s.name === 'Stavovské divadlo' && s.placed) && l.farProxies.get('estatesTheatre')?.hidden;
      });
      if (!placed) throw Error('Přesný model Stavovského divadla nenahradil zástupce.');
    }
    const stats = await page.evaluate(([x, z, height, tx, tz, ty, fov]) => {
      const g = window.game;
      g.renderer.setAnimationLoop(null);
      g.camera.position.set(x, height + g.terrain.heightAt(x,z), z);
      g.camera.lookAt(tx, ty + g.terrain.heightAt(tx,tz), tz);
      g.camera.fov = fov; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld();
      g.player.avatar.root.visible = false;
      g.city.weather.wet = 0; g.city.weather.snowCover = 0;
      g.renderer.render(g.scene, g.camera);
      return [g.renderer.info.render.calls, g.renderer.info.render.triangles];
    }, [x, z, height, tx, tz, ty, fov]);
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 });
    console.log(name, ...stats);
    if (name === 'trh-noc' && process.env.MAIN_REF !== '1') {
      // Stejný snímek s reflektory a bez: neměří se obloha ani rozsvícená lucerna před fasádou.
      const [lit, off] = await page.evaluate(() => {
        const g = window.game, renderer = g.renderer, gl = renderer.getContext();
        const { width, height } = renderer.domElement;
        const w = Math.round(width * 0.21), h = Math.round(height * 0.34);
        const pixels = new Uint8Array(w * h * 4);
        const luminance = () => {
          renderer.render(g.scene, g.camera);
          gl.readPixels(Math.round(width * 0.51), Math.round(height * 0.40), w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          let l = 0;
          for (let i = 0; i < pixels.length; i += 4) l += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
          return l / (w * h);
        };
        const night = g.flood.uFloodNight;
        const value = night.value;
        const on = luminance();
        try { night.value = 0; return [on, luminance()]; }
        finally { night.value = value; }
      });
      if (!(lit > off + 10)) throw Error(`Tržní průčelí v noci nesvítí: s reflektory ${lit.toFixed(1)}, bez ${off.toFixed(1)}.`);
      console.log(`✓ nasvícení z Ovocného trhu: jas ${lit.toFixed(1)} oproti ${off.toFixed(1)} bez reflektorů`);
    }
  }
  if (errors.length) throw Error(errors.join('\n'));
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
