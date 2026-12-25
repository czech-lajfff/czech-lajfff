// GAME_URL=http://localhost:5173/ node tests/dev/neutralni-povrchy.mjs [adresář] [--only=pankrac]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { installDrawLayers } from '../lib/draw-layers.mjs';

const sites = [
  ['pankrac', 50.051643, 14.440487, 0, -1, 0, -0.02],
  ['pankrac-travnik', 50.051615, 14.438708, 0, 1, 0, 0],
  ['holesovicky-dvur', 50.102904, 14.447302, 1, 0, 0, 0],
  ['dejvicka', 50.100740, 14.393152, 0, -1, 0, 0],
];
const states = [['den', 12, 0.4], ['noc', 22, 0.4], ['den-bez-snehu', 12, 0], ['noc-bez-snehu', 22, 0]];
const date = [2026, 12, 22];
const out = process.argv[2] ?? 'test-results/neutralni-povrchy';
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const selected = only ? sites.filter(([id]) => only.includes(id)) : sites;
assert.equal(selected.length, only?.length ?? sites.length, 'Počet vybraných zastavení');
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({ longRun: true });
const width = Number(process.env.AUDIT_WIDTH ?? 1280);
const height = width * 9 / 16;
const metrics = [];
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width, height }, locale: 'cs-CZ' });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, date);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    g.time.paused = true;
    window.__auditSnow = 0.4;
    Object.defineProperty(g.city.weather, 'snowCover', {
      get: () => window.__auditSnow,
      set: () => {},
    });
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await page.evaluate(installDrawLayers);
  for (const [site, lat, lon, dx, dz, altitude, slope] of selected) {
    const [x, z] = toLocal(lat, lon);
    await page.evaluate(([x, z, date, dx, dz, altitude, slope]) => {
      const g = window.game, w = g.city.weather;
      g.time.setDate(...date);
      g.time.seconds = 12 * 3600;
      g.city.realWeather = false;
      w.force('clear', 999, true);
      w.snowCover = 0.4;
      w.wet = 0;
      g.player.spawn(x, z);
      const support = g.collision.groundAt(x, z, Infinity);
      const y = support.y + (altitude || g.rig.height);
      window.__auditEye = { x, y, z, dx, dz, altitude, slope };
      g.rig.update = () => {
        const { x, y, z, dx, dz, slope } = window.__auditEye;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(x + dx, y + slope, z + dz);
      };
      g.rig.update();
      g.player.avatar.root.visible = false;
    }, [x, z, date, dx, dz, altitude, slope]);
    await page.waitForFunction(() => {
      const g = window.game, { x, z } = window.__auditEye;
      return g.world.missingAround(x, z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    const eye = await page.evaluate(() => {
      const g = window.game, eye = window.__auditEye;
      const support = g.collision.groundAt(eye.x, eye.z, Infinity);
      eye.y = support.y + (eye.altitude || g.rig.height);
      return { x: eye.x, y: eye.y, z: eye.z, water: support.water };
    });
    assert(Number.isFinite(eye.y), `${site}: výška oka ${eye.y}`);
    assert(!eye.water, `${site}: kamera je ve vodě (${JSON.stringify(eye)})`);
    for (const [state, hour, snow] of states) {
      await page.evaluate(async ([hour, snow]) => {
        const g = window.game;
        g.time.seconds = hour * 3600;
        window.__auditSnow = snow;
        await g.waitSim(0.5);
      }, [hour, snow]);
      const data = await page.evaluate(() => {
        const g = window.game, r = g.renderer;
        g.rig.update();
        if (g.time.seconds >= 22 * 3600) {
          const lamps = g.city.lamps;
          lamps.light.invalidate();
          for (let i = 0; i < 2; i++) lamps.updateLight(r, g.camera.position, true, Infinity, g.fires.light);
        }
        r.render(g.scene, g.camera);
        return { calls: r.info.render.calls, layers: window.__drawLayers };
      });
      const file = `${site}-${state}.jpg`;
      await page.screenshot({ path: `${out}/${file}`, type: 'jpeg', quality: 92 });
      metrics.push({ site, state, file, eye, ...data });
    }
    writeFileSync(out + '/metrics.json', JSON.stringify(metrics, null, 2) + '\n');
    console.log(`${site}: ${metrics.length}/${selected.length * states.length}`);
  }
  assert.equal(metrics.length, selected.length * states.length);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
