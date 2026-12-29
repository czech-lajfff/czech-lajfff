// GAME_URL ukazuje na pilot. --reference použije stejné body a kamery na main pro rozpočet.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { clickMapPoint } from '../lib/map-click.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const reference = process.argv.includes('--reference');
const out = process.env.SHOT_DIR ?? 'test-results/mission-entrances';
mkdirSync(out, { recursive: true });
const routes = [
  { id: 'uvn', osm: 11244416469, start: [-4191.5, -187.5], end: [-4202.75, -172.3], look: [-4202.67, -170.68], text: /bezbariérový vstup/ },
  { id: 'tyn', osm: 315528563, start: [35, -3], end: [74.4, -16], look: [75.77, -16.35], text: /vstup se schody/ },
];
const url = gameUrl();
url.searchParams.set('quality', 'medium');
url.searchParams.set('lang', 'cs');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1120, height: 680 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 50_000 * T });
  await until(() => window.game.started && window.game.roads.graph);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 12.5 * 3600; g.time.paused = true;
    g.roads.nav.voice = false;
  });
  const results = {};
  for (const { id, osm, start, end, look, text } of routes) {
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.maps.waypoint = null;
      g.player.spawn(x, z);
      g.rig.target.copy(g.player.pos); g.rig.snap();
    }, start);
    await until(([x, z]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 450) && g.world.pendingApply === 0 && g.world.lodDone && !g.terrain.uploading;
    }, start);
    if (reference) {
      await page.evaluate(([x, z]) => { window.game.maps.waypoint = { x, z, keep: true, label: 'Referenční bod' }; }, end);
    } else {
      await page.keyboard.press('KeyM');
      await until(() => window.game.maps.bigOpen && !document.pointerLockElement);
      await clickMapPoint(page, id === 'tyn' ? toLocal(50.08778, 14.42275) : end);
      await until(([x, z]) => window.game.maps.waypoint?.x === x && window.game.maps.waypoint.z === z, end);
      await page.keyboard.press('KeyM');
      await until(() => !window.game.maps.bigOpen);
    }
    await until(([x, z]) => {
      const g = window.game, r = g.roads.nav.route?.points;
      return g.roads.nav.mode === 'foot' && r && Math.hypot(r.at(-2) - x, r.at(-1) - z) < .3;
    }, end);
    if (!reference) {
      const place = await page.evaluate(osm => {
        const g = window.game, door = g.places.missionDoors.get(osm), point = g.maps.waypoint;
        return { matched: door?.x === point.x && door.z === point.z, label: point.label };
      }, osm);
      assert.ok(place.matched, `Cíl ${id} se musí shodovat s dveřmi v Places`);
      assert.match(place.label, text);
    }

    const arrived = await page.evaluate(() => {
      const g = window.game, p = g.player, { points } = g.roads.nav.route;
      let i = 2;
      g.input.setVirtual('KeyW', 1);
      try {
        for (let k = 0; k < 1500 && i < points.length; k++) {
          const x = points[i], z = points[i + 1];
          if (Math.hypot(x - p.pos.x, z - p.pos.z) < .48) { i += 2; continue; }
          p.update(.05, Math.atan2(x - p.pos.x, z - p.pos.z));
        }
      } finally { g.input.setVirtual('KeyW', 0); }
      return { x: p.pos.x, z: p.pos.z, visited: i / 2, total: points.length / 2 };
    });
    assert.ok(Math.hypot(arrived.x - end[0], arrived.z - end[1]) < .65, `${id}: ${JSON.stringify(arrived)}`);
    if (!reference) {
      await until(() => /vstup/.test(document.querySelector('#nav-panel')?.textContent ?? ''));
      assert.match(await page.locator('#nav-panel').innerText(), text);
    }

    await page.evaluate(({ start, end, look }) => {
      const g = window.game;
      const route = g.roads.nav.route.points;
      const [x0, z0] = route.length >= 4 ? route.slice(-4, -2) : start;
      const [x, z] = end, l = Math.hypot(x0 - x, z0 - z) || 1;
      const cx = x + (x0 - x) * 2.4 / l, cz = z + (z0 - z) * 2.4 / l;
      const y = g.terrain.heightAt(cx, cz) + 1.65;
      g.player.avatar.root.visible = false;
      g.rig.update = () => { g.camera.position.set(cx, y, cz); g.camera.lookAt(look[0], y, look[1]); };
    }, { start, end, look });
    await waitForSim(page, .22, Math.max(30_000, (.22) * 6000));
    results[id] = await page.evaluate(() => {
      const g = window.game, renderer = g.renderer, line = g.roads.nav.line;
      const previous = renderer.shadowMap.autoUpdate;
      const visible = line.visible;
      const moving = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group, g.vehicles.group];
      const visibility = moving.map(mesh => mesh.visible);
      const render = () => { renderer.render(g.scene, g.camera); return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; };
      try {
        renderer.shadowMap.autoUpdate = false;
        const all = render();
        line.visible = false;
        const rest = render();
        line.visible = visible;
        // Počet vozidel a chodců v záběru závisí na okamžiku příchodu.
        moving.forEach(mesh => { mesh.visible = false; });
        const fixed = render();
        return { ...all, fixed, navCalls: all.calls - rest.calls, navTris: all.tris - rest.tris };
      } finally {
        moving.forEach((mesh, i) => { mesh.visible = visibility[i]; });
        line.visible = visible;
        renderer.shadowMap.autoUpdate = previous;
      }
    });
    if (!reference) await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 87 });
    await page.evaluate(() => { delete window.game.rig.update; });
    console.log(id, { visited: arrived.visited, total: arrived.total, ...results[id] });
  }
  if (!reference) {
    await page.evaluate(async () => {
      const g = window.game, { setLanguage } = await import('/src/i18n/index.ts');
      setLanguage('en');
      const d = g.places.missionDoors.get(315528563);
      if (!d) throw new Error('Dveře Týna chybí po návratu');
      g.player.spawn(d.x, d.z);
    });
    await until(() => /entrance with steps/.test(document.querySelector('#hud-prompt')?.textContent ?? ''));
    await page.evaluate(() => window.game.player.spawn(-4244.9, -170.1));
    await until(() => /accessibility unverified/.test(document.querySelector('#hud-prompt')?.textContent ?? ''));
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${out}/${reference ? 'main' : 'pilot'}.json`, JSON.stringify(results, null, 2));
} finally { await browser.close(); }
