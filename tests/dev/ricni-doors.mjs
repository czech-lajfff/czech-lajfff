// Nezávislé pokusy od ulice. Všechny cesty musí skončit návratem do ulice.
// Pro D14 použít --strechy nebo --vypadek. Bez přepínače historický základ bez IPR.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const key = '-2,1', date = [2026, 6, 15], out = process.env.RICNI_OUT;
const roofs = process.argv.includes('--strechy'), missing = process.argv.includes('--vypadek');
const sites = [
  { id: 3475171592, house: 30092188, street: [-957, 615.08], approach: [-964.18, 615.25], original: [-965.63, 616.14] },
  { id: 6797087086, house: 30092188, street: [-976.95, 606.7], approach: [-976.42, 613.99], original: [-975.44, 615.23] },
  { id: 3721473749, house: 30092187, street: [-961.45, 663.4], approach: [-961.65, 670.84], original: [-963.23, 670.92] },
];

const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [], tile = '/ipr-3d/t_-2_1.bin';
  let loaded = 0, blocked = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(missing && m.location().url.endsWith(tile) && /404/.test(m.text()))) errors.push(m.text());
  });
  page.on('response', r => { if (r.url().endsWith(tile) && r.ok()) loaded++; });
  if (missing) await page.route('**' + tile, r => { blocked++; return r.fulfill({ status: 404 }); });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 * T });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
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
  }, date);

  const spawn = pos => page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, pos);
  const ready = () => until(() => window.game.world.measurementStatus(-965, 640, 600).ready);
  const survey = () => page.evaluate(async ({ key, sites }) => {
    const { hash01, pointInRing } = await import('/src/core/util.ts');
    const g = window.game, b = g.buildings, c = g.collision, data = g.world.tiles.get(key).data;
    const { mesh: lod, range } = window.iprLodBlock(key);
    const meshes = b.tiles.get(key).meshes;
    const ridges = [[-972.4, 33.6, 621.3], [-970.3, 33.6, 668.5]].map(([x, y, z]) => {
      const has = (raw, start = 0, count = raw.count) => {
        const p = window.iprLodView(raw);
        for (let i = start; i < start + count; i++) {
          if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < .18 && Math.abs(p.getY(i) - y) < .08) return true;
        }
        return false;
      };
      return [meshes.some(m => has(m.geometry.attributes.position)),
        has(lod.geometry.attributes.position, range.vertexStart, range.vertexCount)];
    });
    const doors = sites.map(({ id, house, approach: [ax, az] }) => {
      const seed = 1 + Math.floor(hash01(id) * 1e6);
      const matches = g.places.doors.filter(d => d.tile === key && d.seed === seed);
      const [d] = matches;
      if (matches.length !== 1 || d.type !== 'restaurant' || data.pois.filter(p => p.id === id && p.k === d.type).length !== 1)
        throw Error('Nesouhlasí identita POI ' + id);
      const { x, z, footprint } = d, p = data.buildings.find(b => b.id === house).p;
      let free = 0;
      for (let r = 1; r <= 21; r++) for (let i = 0; i < 64; i++) {
        const a = i * Math.PI / 32;
        if (c.freeSpot(x + .1 * r * Math.cos(a), z + .1 * r * Math.sin(a), .35, 0)) free++;
      }
      const y = c.groundAt(ax, az).y;
      return { id, seed, x, z, footprint, free, inside: pointInRing(x, z, p), approach: {
        outside: !pointInRing(ax, az, p), hit: c.resolve(ax, az, .35, y).hit,
        ray400: c.inside(ax, az, y + .5), ray100: c.inside(ax, az, y + .5, 100),
      } };
    });
    return { doors, ridges };
  }, { key, sites });

  // Zachovat vynucený dosah i při automatickém přepočtu během chůze.
  const level = lod => page.evaluate(lod => {
    const g = window.game, b = g.buildings;
    delete b.updateLod;
    if (lod !== null) {
      const update = b.updateLod.bind(b);
      b.updateLod = (cam, far) => update(cam, far, lod ? 0 : 250);
    }
    b.updateLod(g.camera.position, 1800);
  }, lod);
  const checkLevel = async lod => {
    const visible = await page.evaluate(key => {
      const b = window.game.buildings;
      return [b.tiles.get(key).meshes.some(m => m.visible), window.iprLodBlock(key).visible];
    }, key);
    assert.deepEqual(visible, [!lod, !!lod]);
  };

  const walk = async target => {
    const start = await page.evaluate(([x, z]) => {
      const g = window.game, p = g.player.pos;
      g.rig.yaw = Math.atan2(x - p.x, z - p.z);
      return g.simTime;
    }, target);
    await page.keyboard.down('KeyW');
    try {
      await until(({ target: [x, z], start }) => {
        const g = window.game, p = g.player.pos;
        g.rig.yaw = Math.atan2(x - p.x, z - p.z);
        return (Math.hypot(x - p.x, z - p.z) < .28 && g.player.onGround) || g.simTime - start >= 5;
      }, { target, start });
    } finally {
      await page.keyboard.up('KeyW');
    }
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    return page.evaluate(async ([x, z]) => {
      const { pointInRing } = await import('/src/core/util.ts');
      const g = window.game, p = g.player.pos;
      return { x: p.x, z: p.z, remaining: Math.hypot(x - p.x, z - p.z),
        inside: g.world.tiles.get('-2,1').data.buildings.filter(b => pointInRing(p.x, p.z, b.p)).map(b => b.id) };
    }, target);
  };

  await spawn(sites[0].street);
  await ready();
  const initial = await survey();
  console.log(JSON.stringify(initial));
  assert.deepEqual(initial.ridges, [[roofs, roofs], [roofs, roofs]]);
  for (const [i, d] of initial.doors.entries()) {
    const { original } = sites[i];
    assert.ok(Math.hypot(d.x - original[0], d.z - original[1]) < .01);
    assert.equal(d.inside, true);
    assert.equal(d.free, [24, 23, 129][i]);
    assert.deepEqual(d.approach, { outside: true, hit: false, ray400: false, ray100: false });
  }
  if (out) {
    await page.evaluate(() => {
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    });
    for (const [name, eye, look] of [
      ['blok', [-943, 79, 685], [-983, 27, 644]],
      ['ulice', [-958, 8, 605], [-970, 6, 615]],
    ]) {
      await page.evaluate(([eye, look]) => {
        const g = window.game;
        g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...look); };
      }, [eye, look]);
      await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
      await page.screenshot({ path: out + '/' + name + '.jpg', quality: 92 });
    }
    await page.evaluate(() => { delete window.game.rig.update; });
  }
  await page.setViewportSize({ width: 800, height: 480 });
  const stuck = [];
  for (const lod of [0, 1]) {
    await level(lod);
    await checkLevel(lod);
    assert.deepEqual(await survey(), initial);
    for (const [i, { id, house, street, approach }] of sites.entries()) {
      const { x, z } = initial.doors[i];
      await spawn(street);
      await ready();
      // Kontrolní cesta bez interakce: lze se stejnou cestou vrátit, dokud hráč nestiskne E?
      const there = await walk(approach);
      assert.ok(there.remaining < .45 && Math.hypot(there.x - x, there.z - z) < 2.2);
      assert.deepEqual(there.inside, []);
      const direct = await walk(street);
      assert.ok(direct.remaining < .45);
      assert.deepEqual(direct.inside, []);
      console.log('LOD', lod, id, 'tam a zpět bez E', direct.remaining);
      const from = await walk(approach);
      console.log('LOD', lod, id, 'příchod', from);
      assert.ok(from.remaining < .45 && Math.hypot(from.x - x, from.z - z) < 2.2);
      assert.deepEqual(from.inside, []);
      await checkLevel(lod);
      await until(() => window.game.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0]?.label.startsWith('Vstoupit'));
      await page.evaluate(() => {
        const r = window.game.interiors, enter = r.enter.bind(r);
        r.enter = (...args) => {
          delete r.enter;
          const { pos: { x, y, z }, heading } = window.game.player;
          window.atE = { x, z, heightHint: y, heading: heading + Math.PI, seed: args[4] };
          enter(...args);
        };
      });
      await page.keyboard.press('KeyE');
      await until(() => window.game.interiors.current?.type === 'restaurant' && !window.game.fading);
      const { seed, ...atE } = await page.evaluate(() => window.atE);
      assert.equal(seed, initial.doors[i].seed);
      const exit = await page.evaluate(() => window.game.interiors.exitPos);
      assert.deepEqual(exit, atE);
      await until(() => window.game.offers.some(o => o.label === 'Odejít ven'));
      await page.keyboard.press('KeyE');
      await until(([x, z]) => {
        const g = window.game, p = g.player.pos;
        return g.canTravel && Math.hypot(p.x - x, p.z - z) < .5;
      }, [atE.x, atE.z]);
      const back = await walk(street);
      console.log('LOD', lod, id, 'E dovnitř a ven, návrat', back);
      await checkLevel(lod);
      if (back.remaining >= .45) {
        assert.deepEqual(back.inside, [house]);
        stuck.push([lod, id]);
      } else assert.deepEqual(back.inside, []);
    }
  }
  await level(null);
  assert.ok(await page.evaluate(key => {
    const g = window.game, b = g.buildings, r = g.world.tiles.get(key).rect;
    b.updateLod(g.camera.position.clone().set(r.minX - 236, 32, (r.minZ + r.maxZ) / 2), 1800, 250);
    const fade = b.activeDoors.find(d => d.key === key);
    return fade?.steps > 0 && fade.steps < 16 && b.tiles.get(key).meshes.some(m => m.visible) && window.iprLodBlock(key).visible;
  }, key));
  await spawn([2400, 800]);
  await until(key => {
    const g = window.game;
    return !g.world.tiles.has(key) && !g.buildings.tiles.has(key) && !g.places.doors.some(d => d.tile === key);
  }, key);
  await spawn(sites[0].street);
  await ready();
  assert.deepEqual(await survey(), initial);
  // Vrstva předzahrádek se přepíná událostí změny data, ne ručním vyjmutím kolizí.
  for (const month of [11, 6]) {
    const hits = await page.evaluate(month => {
      const g = window.game, c = g.collision;
      g.time.setDate(2026, month, 15);
      return [[-963.95, 616.04], [-975.87, 613.61]].map(([x, z]) => c.resolve(x, z, .35, c.groundAt(x, z).y).hit);
    }, month);
    assert.deepEqual(hits, [month === 6, month === 6]);
  }
  assert.deepEqual(await survey(), initial);
  console.log('Prolnutí, odnačtení a návrat, IPR:', { loaded, blocked }, 'uvíznutí:', stuck);
  assert.equal(loaded > 0, roofs);
  assert.equal(blocked > 0, missing);
  assert.deepEqual(errors, []);
  assert.deepEqual(stuck, []);
} finally {
  await browser.close();
}
