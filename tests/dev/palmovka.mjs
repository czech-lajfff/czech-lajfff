// Kamera 09 z auditu III (#521) + pěší vstup od Ronkovy. Na main PALMOVKA_BASELINE=1.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.env.PALMOVKA_BASELINE === '1';
const out = process.env.PALMOVKA_SHOTS;
if (out) mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  if (await page.locator('#title-modes').isHidden()) await page.click('[aria-controls="title-modes"]');
  await page.click('[data-mode="real-life"]');
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = g.city.weather.wet = 0;
  });

  async function camera(x, z, azimuth) {
    await page.evaluate(([x, z, azimuth]) => {
      const g = window.game;
      const yaw = (180 - azimuth) * Math.PI / 180;
      g.player.spawn(x, z, yaw);
      g.player.setVisible(false);
      g.rig.yaw = yaw;
      g.rig.update = () => {
        const eyeY = g.terrain.heightAt(x, z) + 1.7;
        g.camera.position.set(x, eyeY, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, eyeY, z + Math.cos(yaw) * 10);
      };
    }, [x, z, azimuth]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.camera.position;
      const { missing, total } = g.world.missingAround(p.x, p.z);
      return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
    }, null, { timeout: 60000 * T });
    await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
  }

  await camera(...toLocal(50.104861, 14.477250), 275);
  if (out) await page.screenshot({ path: `${out}/09-palmovka.png` });

  // Dva rendery stejného snímku bez kroku simulace: rozdíl po skrytí všech dávek budov
  // oddělí změnu geometrie od proměnlivého počtu chodců a vozů.
  const metrics = await page.evaluate(() => {
    const g = window.game, r = g.renderer, sm = r.shadowMap;
    const groups = ['buildings', 'buildings-lod'].map(name => g.scene.getObjectByName(name));
    const visible = groups.map(group => group.visible);
    let shadowCalls, shadowTris;
    const original = sm.render;
    sm.render = function (...args) {
      const { calls, triangles } = r.info.render;
      original.apply(this, args);
      shadowCalls = r.info.render.calls - calls;
      shadowTris = r.info.render.triangles - triangles;
    };
    const render = () => {
      sm.needsUpdate = true;
      r.render(g.scene, g.camera);
      const { calls, triangles: tris } = r.info.render;
      return { calls, tris, shadowCalls, shadowTris };
    };
    try {
      const scene = render();
      for (const group of groups) group.visible = false;
      const other = render();
      const buildings = Object.fromEntries(Object.keys(scene).map(key => [key, scene[key] - other[key]]));
      return { scene, buildings };
    } finally {
      sm.render = original;
      groups.forEach((group, i) => { group.visible = visible[i]; });
      sm.needsUpdate = true;
    }
  });
  console.log('09 Palmovka:', JSON.stringify(metrics));

  // Pohled z Ronkovy na východní konec desky, ještě před nejbližší budkou.
  await camera(3973.2, -1935.3, 270);
  if (out) await page.screenshot({ path: `${out}/ronkova.png` });

  const approach = await page.evaluate(() => {
    const { buildings, collision: c, terrain } = window.game;
    const y = (x, z) => terrain.heightAt(x, z);
    const infos = buildings.infosNear(3960, -1935.3, 30);
    const roof = infos.find(({ rec }) => rec.id === 7213206);
    const end = { x: 3957.4, z: -1935.3 };
    return {
      roof: roof?.rec.t, under: c.inside(end.x, end.z, y(end.x, end.z) + 0.5),
      building: c.inside(3949, -1935, y(3949, -1935) + 0.5),
    };
  });
  assert.equal(approach.roof, 'roof', 'nenačetla se střecha terminálu');
  assert.equal(approach.building, true, 'samostatná stavba musí zůstat neprůchozí');
  assert.equal(approach.under, baseline, 'lze stát na nástupišti pod deskou jen s otevřenou geometrií');

  if (!baseline) {
    async function walk(key, fromX, toX) {
      const direction = Math.sign(toX - fromX);
      await page.evaluate(() => {
        const g = window.game;
        window.__palmovkaFall = 0;
        const update = g.rig.update;
        g.rig.update = (...args) => {
          update(...args);
          const { x, y, z } = g.player.pos;
          window.__palmovkaFall = Math.max(window.__palmovkaFall, g.terrain.heightAt(x, z) - y);
        };
      });
      await page.keyboard.down(key);
      try {
        await page.waitForFunction(([x, dir]) => dir * (window.game.player.pos.x - x) >= 0,
          [toX, direction], { timeout: 30000 * T });
      } finally {
        await page.keyboard.up(key);
      }
      const { z, fall } = await page.evaluate(() => ({ z: window.game.player.pos.z, fall: window.__palmovkaFall }));
      assert.ok(Math.abs(z + 1935.3) < 0.25, 'hráč byl vytlačen z pěší osy');
      assert.ok(fall < 0.2, `hráč se propadl pod terén o ${fall} m`);
    }
    await walk('w', 3973.2, 3957.4);
    await walk('s', 3957.4, 3971);
    console.log('✓ Hráč pěšky prošel od Ronkovy pod desku a z nástupiště zpět, bez propadnutí.');

    // Skutečné trasy systému Pedestrians, obě strany osy. Sledujeme jen nové kolize.
    const paths = await page.evaluate(async () => {
      const g = window.game, peds = g.city.peds;
      const { Collision } = await import('/src/world/Collision.ts');
      const { isOpenCanopy } = await import('/src/world/openCanopy.ts');
      const { FOOT_ROADS } = await import('/src/city/pedLogic.ts');
      const tile = g.world.tiles.get('7,-4');
      const roofs = tile.infos.filter(({ rec }) => isOpenCanopy(rec));
      const posts = new Collision(g.terrain, { walls: [] });
      posts.addTile(tile.key, roofs, tile.data.roads);
      const sources = peds.sources.query(3900, -1928, 80).filter(s => s.road && FOOT_ROADS.has(s.road.t));
      const used = new Set();
      const hits = new Set();
      for (const source of sources) for (const path of peds.build(source)) {
        used.add(source.road.id);
        for (let s = 0; s <= path.len; s += 0.15) {
          const pt = peds.sample(path, s);
          const dx = pt.bx - pt.ax, dz = pt.bz - pt.az, len = Math.hypot(dx, dz) || 1;
          for (const lat of [-0.9, 0, 0.9]) {
            const x = pt.x - dz / len * lat, z = pt.z + dx / len * lat;
            if (posts.resolve(x, z, 0.35, g.terrain.heightAt(x, z)).hit) hits.add(source.road.id);
          }
        }
      }
      return { postEdges: posts.segmentCount, used: [...used], hits: [...hits] };
    });
    assert.ok(paths.postEdges > 0 && paths.used.includes(1179762189), 'chybí podpěry nebo trasa nástupiště');
    assert.deepEqual(paths.hits, [], 'trasa chodců protíná podpěru');
    console.log(`✓ ${paths.used.length} pěších tras v okolí bez kolize s podpěrami.`);
  }

  assert.deepEqual(errors, [], 'chyby v konzoli');
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
