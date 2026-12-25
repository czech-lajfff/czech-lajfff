// GAME_URL=http://localhost:5173/ node tests/dev/prohlidka-20c.mjs [adresář] [--only=krizikova,andel]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { installDrawLayers } from '../lib/draw-layers.mjs';

// WGS 84, vždy místo na pěší trase vedle orientačního bodu.
const sites = [
  ['krizikova', 50.092600, 14.451901],
  ['karlinske-namesti', 50.092496, 14.444269],
  ['florenc-nabrezi', 50.094060, 14.438364],
  ['husinecka', 50.085181, 14.446625],
  ['olsanske-namesti', 50.083362, 14.456516],
  ['jiriho-z-podebrad', 50.078162, 14.449359],
  ['namesti-miru', 50.075233, 14.437082],
  ['vrsovicke-namesti', 50.070902, 14.458881],
  ['namesti-bratri-synku', 50.065716, 14.441492],
  ['pankrac', 50.051615, 14.438708],
  ['andel', 50.071816, 14.403970],
  ['smichovske-nadrazi', 50.061410, 14.409095],
  ['janackovo-nabrezi', 50.078659, 14.407672],
  ['podolska-vodarna', 50.058928, 14.419990],
  ['podoli-pristav', 50.055912, 14.416981],
  ['delnicka', 50.102650, 14.449870],
  ['vystaviste', 50.105179, 14.430377],
  ['letenske-namesti', 50.098900, 14.424193],
  ['dejvicka', 50.100740, 14.393152],
  ['troja-zoo', 50.116921, 14.411787],
  ['vysehrad-operak', 50.064175, 14.417718],
  ['hlavni-nadrazi-valce', 50.083125, 14.433393],
];

const directions = [['s', 0, -1], ['v', 1, 0], ['j', 0, 1], ['z', -1, 0]];
const states = [['den', 12], ['noc', 22]];
const date = [2026, 12, 22];
const out = process.argv[2] ?? 'test-results/prohlidka-20c';
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const selected = only ? sites.filter(([id]) => only.includes(id)) : sites;
assert.equal(selected.length, only?.length ?? sites.length, 'Počet vybraných zastavení');
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({ longRun: true });
const width = Number(process.env.AUDIT_WIDTH ?? 960);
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
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await page.evaluate(installDrawLayers);
  for (const [site, lat, lon] of selected) {
    const [x, z] = toLocal(lat, lon);
    await page.evaluate(([x, z, date]) => {
      const g = window.game, w = g.city.weather;
      g.time.setDate(...date);
      g.time.seconds = 12 * 3600;
      g.city.realWeather = false;
      w.force('clear', 999, true);
      w.snowCover = 0.4;
      w.wet = 0;
      g.player.spawn(x, z);
      const support = g.collision.groundAt(x, z, Infinity);
      const y = support.y + g.rig.height;
      window.__auditEye = { x, y, z, dx: 0, dz: -1 };
      g.rig.update = () => {
        const { x, y, z, dx, dz } = window.__auditEye;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(x + dx, y, z + dz);
      };
      g.rig.update();
      g.player.avatar.root.visible = false;
    }, [x, z, date]);
    await page.waitForFunction(() => {
      const g = window.game, { x, z } = window.__auditEye;
      return g.world.missingAround(x, z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    const eye = await page.evaluate(() => {
      const g = window.game, eye = window.__auditEye;
      const support = g.collision.groundAt(eye.x, eye.z, Infinity);
      eye.y = support.y + g.rig.height;
      return { x: eye.x, y: eye.y, z: eye.z, water: support.water };
    });
    assert(Number.isFinite(eye.y), `${site}: výška oka ${eye.y}`);
    assert(!eye.water, `${site}: kamera je ve vodě (${JSON.stringify(eye)})`);
    for (const [state, hour] of states) {
      await page.evaluate(async hour => {
        const g = window.game;
        g.time.seconds = hour * 3600;
        await g.waitSim(0.35);
        // Před snímkem doplníme stejnou pokrývku po skoku hodin mezi polednem a nocí.
        g.city.weather.snowCover = 0.4;
        await g.waitSim(0.15);
      }, hour);
      for (const [direction, dx, dz] of directions) {
        const data = await page.evaluate(([dx, dz]) => {
          const g = window.game, r = g.renderer;
          Object.assign(window.__auditEye, { dx, dz });
          g.rig.update();
          if (g.time.seconds >= 22 * 3600) {
            const lamps = g.city.lamps;
            lamps.light.invalidate();
            for (let i = 0; i < 2; i++) lamps.updateLight(r, g.camera.position, true, Infinity, g.fires.light);
          }
          r.render(g.scene, g.camera);
          return { calls: r.info.render.calls, layers: window.__drawLayers };
        }, [dx, dz]);
        const file = `${site}-${state}-${direction}.jpg`;
        await page.screenshot({ path: `${out}/${file}`, type: 'jpeg', quality: 87 });
        metrics.push({ site, state, direction, file, eye, ...data });
      }
    }
    writeFileSync(out + '/metrics.json', JSON.stringify(metrics, null, 2) + '\n');
    console.log(`${site}: ${metrics.length}/${selected.length * 8}`);
  }
  assert.equal(metrics.length, selected.length * 8);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
