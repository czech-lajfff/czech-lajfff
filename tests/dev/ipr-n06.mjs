// Krátký vzorek dlaždice -1/3 (Praha 2, oddíl p2-06): den, noc, dálka, průlet letadlem,
// hranice dlaždice, chůze přes hranici, vstup do obchodu a výpadek (404 / chybný otisk).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const key = '-1,3';
const file = '/ipr-3d/t_-1_3.bin';
const date = [2026, 6, 15];
const out = process.env.IPR_N06_OUT ?? 'test-results/ipr-n06';
const fault = process.argv.includes('--fault=404') ? '404' : process.argv.includes('--fault=hash') ? 'hash' : null;
const lateOnly = process.argv.includes('--late-only');
mkdirSync(out, { recursive: true });

const views = {
  'den-ulice': [[-280, null, 1780], [-250, 18, 1730]],
  'den-dalka': [[700, 90, 1750], [-250, 20, 1750]],
  'den-letadlo': [[-250, 320, 1750], [-250, 0, 1750]],
  'den-hranice': [[-15, null, 1940], [15, 15, 1915]],
};

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [];
  let injected = false;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(fault === '404' && m.location().url.endsWith(file) && /404/.test(m.text()))) errors.push(m.text());
  });
  if (fault === '404') await page.route('**' + file, route => {
    injected = true;
    return route.fulfill({ status: 404, body: '' });
  });
  if (fault === 'hash') await page.route('**/ipr-3d/manifest.p2-06.json', async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.tiles.find(t => t.file.endsWith('/' + file.split('/').pop()) || file.endsWith('/' + t.file)).sha256 = '0'.repeat(64);
    injected = true;
    await route.fulfill({ response, json });
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  const until = (fn, arg, sec = 60) => page.waitForFunction(fn, arg, { timeout: sec * 1000 * T });
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await until(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  }, date);
  const spawn = (x, z) => page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, [x, z]);

  await spawn(-250, 1750);
  await waitForBudgetTiles(page);
  await until(() => {
    const g = window.game;
    return g.world.isAreaLoaded(-250, 1750, 600) && g.world.lodDone && !g.world.iprQueue.size && !g.terrain.uploading;
  });

  const counts = {};
  if (lateOnly) {
    const previousCounts = process.env.IPR_N06_PRIOR_COUNTS;
    assert(previousCounts, '--late-only vyžaduje IPR_N06_PRIOR_COUNTS.');
    Object.assign(counts, JSON.parse(readFileSync(previousCounts, 'utf8')));
  } else for (const [view, [eye, look]] of Object.entries(views)) {
    await page.evaluate(([eye, look]) => {
      const g = window.game;
      g.player.spawn(eye[0], eye[2], 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      const eyeY = eye[1] ?? g.terrain.heightAt(eye[0], eye[2]) + 1.65;
      g.rig.update = () => { g.camera.position.set(eye[0], eyeY, eye[2]); g.camera.lookAt(...look); };
      g.player.avatar.root.visible = false;
    }, [eye, look]);
    await until(([x, z]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has('-1,3') && !g.terrain.uploading;
    }, [eye[0], eye[2]]);
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    await page.screenshot({ path: `${out}/${view}.jpg`, type: 'jpeg', quality: 87 });
    counts[view] = await page.evaluate(key => {
      const g = window.game, r = g.renderer, b = g.buildings;
      const render = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
      const tile = b.tiles.get(key);
      if (!tile) return { calls: 0, tris: 0, tileCalls: 0, tileTris: 0 };
      const meshes = tile.meshes, visible = meshes.map(m => m.visible);
      const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
        g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
      const animationVisibility = animated.map(o => o.visible);
      r.shadowMap.autoUpdate = false;
      try {
        animated.forEach(o => { o.visible = false; });
        const [calls, tris] = render();
        meshes.forEach(m => { m.visible = false; });
        const [restCalls, restTris] = render();
        return { calls, tris, tileCalls: calls - restCalls, tileTris: tris - restTris };
      } finally {
        meshes.forEach((m, i) => { m.visible = visible[i]; });
        animated.forEach((o, i) => { o.visible = animationVisibility[i]; });
        r.shadowMap.autoUpdate = true;
      }
    }, key);
  }
  if (!lateOnly) writeFileSync(`${out}/counts.json`, JSON.stringify(counts, null, 2));

  const baselinePath = process.env.IPR_N06_BASELINE;
  if (!lateOnly && !fault && baselinePath) {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    for (const [view, current] of Object.entries(counts)) {
      const before = baseline[view];
      assert(before, `Chybí výchozí měření ${view}.`);
      assert.ok(current.tileCalls <= before.tileCalls,
        `${view}: nárůst ${current.tileCalls - before.tileCalls} draw callů (limit +0).`);
      assert.ok(current.tileTris - before.tileTris <= 2000,
        `${view}: nárůst ${current.tileTris - before.tileTris} trojúhelníků (limit +2 000).`);
    }
  }

  const countTile = () => page.evaluate(key => {
    const g = window.game, r = g.renderer, b = g.buildings;
    const render = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
    const tile = b.tiles.get(key);
    if (!tile) return { calls: 0, tris: 0, tileCalls: 0, tileTris: 0 };
    const meshes = tile.meshes, visible = meshes.map(m => m.visible);
    const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
      g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
    const animationVisibility = animated.map(o => o.visible);
    r.shadowMap.autoUpdate = false;
    try {
      animated.forEach(o => { o.visible = false; });
      const [calls, tris] = render();
      meshes.forEach(m => { m.visible = false; });
      const [restCalls, restTris] = render();
      return { calls, tris, tileCalls: calls - restCalls, tileTris: tris - restTris };
    } finally {
      meshes.forEach((m, i) => { m.visible = visible[i]; });
      animated.forEach((o, i) => { o.visible = animationVisibility[i]; });
      r.shadowMap.autoUpdate = true;
    }
  }, key);

  if (fault) {
    assert.equal(injected, true, 'Výpadek musí zasáhnout požadavek workeru.');
    assert.deepEqual(errors, [], 'Chyby prohlížeče při výpadku');
  } else {
    if (!lateOnly) {
      // Noc: stejný pohled ulice, herní čas 22 h.
      await page.evaluate(() => { window.game.time.seconds = 22 * 3600; });
      await until(() => window.game.buildings.night.value > .7);
      await page.evaluate(([eye, look]) => {
        const g = window.game;
        g.player.spawn(eye[0], eye[2], 0);
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
        const eyeY = eye[1] ?? g.terrain.heightAt(eye[0], eye[2]) + 1.65;
        g.rig.update = () => { g.camera.position.set(eye[0], eyeY, eye[2]); g.camera.lookAt(...look); };
        g.player.avatar.root.visible = false;
      }, views['den-ulice']);
      await until(([x, z]) => {
        const g = window.game;
        return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
          g.buildings.tiles.has('-1,3') && !g.terrain.uploading;
      }, [-280, 1780]);
      await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
      await page.screenshot({ path: `${out}/noc-ulice.jpg`, type: 'jpeg', quality: 87 });
    }
    await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
    // Chůze přes hranici dlaždice x = 0 tam a zpět.
    const crossing = await page.evaluate(() => {
      const g = window.game;
      for (let z = 1500; z < 2000; z += 2) {
        let clear = true;
        for (let x = -12; x <= 12; x += 1) {
          if (!g.collision.freeSpot(x, z, .35, 0)) { clear = false; break; }
        }
        if (clear) return { z, left: [-12, z], right: [12, z] };
      }
      throw new Error('Nenašel se volný pěší koridor přes hranici x = 0.');
    });
    writeFileSync(`${out}/hranice.json`, JSON.stringify(crossing));
    await page.evaluate(([x, z]) => {
      const g = window.game;
      delete g.rig.update;
      g.player.avatar.root.visible = true;
      g.player.spawn(x, z, Math.PI / 2);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, crossing.left);
    for (const [end, direction] of [[crossing.right, 1], [crossing.left, -1]]) {
      await page.keyboard.down('ShiftLeft');
      await page.keyboard.down('KeyW');
      try {
        await until(([x, z, direction]) => {
          const g = window.game, p = g.player.pos;
          g.rig.yaw = Math.atan2(x - p.x, z - p.z);
          const ground = g.collision.groundAt(p.x, p.z, p.y + .5);
          const passedX = direction > 0 ? p.x > 1 : p.x < -1;
          return passedX && Math.abs(p.z - z) < 4 && Math.abs(ground.y - p.y) < .3;
        }, [...end, direction], 18).catch(async cause => {
          const state = await page.evaluate(() => {
            const { player, collision } = window.game;
            const { x, y, z } = player.pos;
            return { x, y, z, ground: collision.groundAt(x, z, y + .5) };
          });
          throw new Error(`Nepřešla se hranice směrem k bodu ${end}, stav ${JSON.stringify(state)}.`, { cause });
        });
      } finally {
        await page.keyboard.up('KeyW');
        await page.keyboard.up('ShiftLeft');
      }
    }

    // Vstup do prvního dostupného obchodu uvnitř cílové dlaždice a návrat ven.
    const door = await page.evaluate(() => {
      const g = window.game;
      const doors = g.places.doors.filter(d => d.type === 'shop' && d.x >= -500 && d.x < 0 && d.z >= 1500 && d.z < 2000);
      for (const d of doors) {
        let spot = g.collision.freeSpot(d.x, d.z, .35, 0);
        for (const radius of [.5, 1, 1.5, 2]) {
          if (spot) break;
          for (let i = 0; i < 16; i++) {
            const angle = i * Math.PI / 8;
            const x = d.x + radius * Math.cos(angle), z = d.z + radius * Math.sin(angle);
            if (g.places.doors.some(o => o !== d && Math.hypot(o.x - x, o.z - z) < radius)) continue;
            spot = g.collision.freeSpot(x, z, .35, 0);
            if (spot) break;
          }
        }
        if (!spot) continue;
        g.player.spawn(spot.x, spot.z, 0);
        g.rig.target.copy(g.player.pos); g.rig.snap();
        return { x: d.x, z: d.z };
      }
      throw new Error('V dlaždici -1/3 není dostupný obchod s volným místem před dveřmi.');
    });
    await until(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'));
    await page.screenshot({ path: `${out}/vstup-dvere.jpg`, type: 'jpeg', quality: 87 });
    await page.keyboard.press('KeyE');
    await until(() => window.game.interiors.current?.type === 'shop' && !window.game.fading);
    await page.screenshot({ path: `${out}/vstup-interier.jpg`, type: 'jpeg', quality: 87 });
    await page.evaluate(() => window.game.interiors.exit());
    await until(({ x, z }) => {
      const g = window.game, p = g.player.pos;
      return g.outdoors && g.canTravel && Math.hypot(p.x - x, p.z - z) < 4;
    }, door);

    // Skutečný let: fyzika posune letadlo vpřed přes cílovou dlaždici.
    const start = await page.evaluate(() => {
      const g = window.game;
      delete g.rig.update;
      const v = g.vehicles.current?.kind === 'plane' ? g.vehicles.current : g.vehicles.vehicles.find(v => v.kind === 'plane');
      if (!v) throw new Error('Chybí letadlo pro průlet nad Prahou 2.');
      if (g.vehicles.current !== v) {
        g.player.spawn(v.pos.x + 3, v.pos.z);
        g.vehicles.enter(v);
      }
      v.heading = 0;
      v.pos.set(-250, 150, 1600);
      v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
      v.vel.set(0, 0, 50); v.airborne = true; v.throttle = 0.8;
      g.rig.target.copy(v.pos); g.rig.snap();
      return { x: v.pos.x, z: v.pos.z };
    });
    await until(({ x, z }) => {
      const g = window.game, v = g.vehicles.current;
      return v?.kind === 'plane' && Math.hypot(v.pos.x - x, v.pos.z - z) > 80 &&
        g.world.isAreaLoaded(v.pos.x, v.pos.z, 600) && g.world.pendingApply === 0 && g.world.lodDone;
    }, start, 35);
    const flight = await page.evaluate(() => {
      const g = window.game, v = g.vehicles.current;
      return { x: v.pos.x, y: v.pos.y, z: v.pos.z, speed: v.vel.length(), tile: g.world.isAreaLoaded(-250, 1750, 600) };
    });
    assert.ok(Math.hypot(flight.x - start.x, flight.z - start.z) > 80, 'Letadlo neproletělo nad cílovou oblastí.');
    assert.ok(flight.speed > 1, 'Letadlo se během vzorku nepohybovalo.');
    assert.ok(flight.tile, 'Při průletu nebyla načtena cílová dlaždice.');
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    await page.screenshot({ path: `${out}/prulet-letadlem.jpg`, type: 'jpeg', quality: 87 });
    counts['průlet-letadlem'] = await countTile();
    writeFileSync(`${out}/counts.json`, JSON.stringify(counts, null, 2));
    assert.deepEqual(errors, [], 'Chyby prohlížeče');
    console.log('✓', 'dávka', JSON.stringify(counts));
  }
} finally {
  await browser.close();
}
