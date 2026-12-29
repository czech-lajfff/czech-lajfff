// A = --puvodni, B = tato větev. Po #638 přidat --obrysy (vyžaduje přesný freeSpot).
// Z Rytířské LOD0, z V Kotcích LOD1. S --obracene v opačném pořadí.
// Výpadek #628 = --vypadek, historický main bez doplňku = --pred-d4.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// Historické sestavy před zobecněním návratu po E používaly značku dveří.
const markerExit = process.argv.includes('--pred-navratem');
const contours = process.argv.includes('--obrysy');
let far = process.argv.includes('--obracene');
const linked = !process.argv.includes('--puvodni'), d4 = !process.argv.includes('--pred-d4');
const missing = process.argv.includes('--vypadek'), out = process.env.RYTIRSKA_OUT;
assert.ok(!missing || d4);
const key = '-1,0', file = '/ipr-3d/t_-1_0.bin', date = [2026, 6, 15];
const sites = [
  { id: 4202172995, house: 30279218, old: [-44.565, 386.412], front: [-43.950, 388.372], size: [16.2, 16.4] },
  { id: 4209679910, house: 30279217, old: [-38.022, 377.440], front: [-29.590, 373.137], size: [15.4, 15.6] },
  { id: 13659159850, house: 30279213, old: [-8.984, 349.064], size: [12.9, 12.4] },
  { id: 4209679909, house: 30279217, old: [-40.111, 368.712], size: [15.4, 15.6] },
];
const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser), { linked, contours, far, missing, markerExit });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [];
  let loaded = 0, blocked = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(missing && m.text().includes('404'))) errors.push(m.text());
  });
  page.on('response', r => { if (r.url().endsWith(file) && r.ok()) loaded++; });
  if (missing) await page.route('**' + file, route => { blocked++; return route.fulfill({ status: 404 }); });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 * T });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, date);
  await page.goto(url.href);
  async function start() {
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60_000 * T });
    await until(() => window.game?.started);
    await clearWeather(page);
    await page.evaluate(date => {
      const g = window.game, b = g.buildings;
      g.time.setDate(...date);
      g.time.seconds = 13 * 3600;
      g.time.paused = true;
      g.city.weather.snowCover = g.city.weather.wet = 0;
      window.updateLod = b.updateLod.bind(b);
      // Zaznamenat skutečně vybrané dveře a kde hráč potvrdil E, nikoli nabídku.
      const enter = g.interiors.enter.bind(g.interiors);
      g.interiors.enter = (...args) => {
        const { pos: { x, y, z }, heading } = g.player;
        window.confirmed = { x, z, heightHint: y, heading: heading + Math.PI, seed: args[4] };
        return enter(...args);
      };
    }, date);
  }
  await start();

  const ready = () => until(() => {
    const w = window.game.world;
    return w.isAreaLoaded(-40, 375, 600) && !w.pendingApply && w.lodDone;
  });

  async function setLevel(coarse) {
    await page.evaluate(coarse => {
      const g = window.game, b = g.buildings;
      b.updateLod = (cam, distance) => window.updateLod(cam, distance, coarse ? 0 : 250);
      b.updateLod(g.camera.position, 1800);
    }, coarse);
    await checkLevel(coarse);
  }

  async function checkLevel(coarse = far) {
    const visible = await page.evaluate(key => {
      const b = window.game.buildings;
      return [b.tiles.get(key).meshes.some(m => m.visible), b.lod[0].getVisibleAt(b.lodTiles.find(t => t.key === key).ids[0])];
    }, key);
    assert.deepEqual(visible, [!coarse, coarse]);
  }

  // Jen začátky tras a odnačtení. U čp. 1023 zůstává značka uvnitř obrysu.
  const spawn = (x, z) => page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, [x, z]);

  async function inspect() {
    await ready();
    const data = await page.evaluate(async ({ key, sites }) => {
      const { hash01, pointInRing } = await import('/src/core/util.ts');
      const g = window.game, t = g.world.tiles.get(key), c = g.collision, b = g.buildings;
      const doors = sites.map(({ id }) => {
        const seed = 1 + Math.floor(hash01(id) * 1e6);
        const matches = g.places.doors.filter(d => d.tile === key && d.seed === seed);
        const [d] = matches, poi = t.data.pois.find(p => p.id === id);
        if (matches.length !== 1 || d.type !== poi.k) throw Error('Nesouhlasí identita ' + id);
        const { x, z, type, footprint } = d, y = c.groundAt(x, z).y;
        return {
          id, x, z, seed, type, footprint, y, hit: c.resolve(x, z, .35, y).hit,
          inside: t.data.buildings.filter(b => pointInRing(x, z, b.p)).map(b => b.id),
          free: c.freeSpot(x, z, .35, 2.15),
        };
      });
      const lod = b.lod[0], entry = b.lodTiles.find(l => l.key === key);
      const range = lod.getGeometryRangeAt(lod.getGeometryIdAt(entry.ids[0]));
      const near = b.tiles.get(key).meshes;
      const ridges = [[-41.1, 29.5, 376], [-33.7, 29.6, 367.6]].map(([x, y, z]) => {
        function has(raw, start = 0, count = raw.count) {
          const p = window.iprLodView(raw);
          for (let i = start; i < start + count; i++) {
            if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < .18 && Math.abs(p.getY(i) - y) < .08) return true;
          }
          return false;
        }
        return [near.some(m => has(m.geometry.attributes.position)),
          has(lod.geometry.attributes.position, range.vertexStart, range.vertexCount)];
      });
      // Před vynucením úrovně prověřit i skutečné prolnutí s hranicí ve 250 m.
      window.updateLod(g.camera.position.clone().set(t.rect.minX - 236, 32, 250), 1800, 250);
      const fade = b.activeDoors.find(d => d.key === key);
      const blend = !!fade && fade.steps > 0 && fade.steps < 16 && lod.getVisibleAt(fade.id) && near.some(m => m.visible);
      const walls = [c.rayDistance(-36, 383, -45, 369, 11), c.rayDistance(-43, 354, -39, 373, 11)];
      return { doors, blend, ridges, walls };
    }, { key, sites });
    console.log(JSON.stringify(data));
    assert.ok(data.blend && data.walls[0] < 16 && data.walls[1] < 19);
    assert.deepEqual(data.ridges.flat(), Array(4).fill(d4 && !missing));
    for (const [i, d] of data.doors.entries()) {
      const { old, front, size, house } = sites[i];
      const [x, z] = linked && front ? front : old;
      assert.ok(Math.hypot(x - d.x, z - d.z) < .002);
      assert.deepEqual(d.footprint.map(v => +v.toFixed(1)), size);
      assert.deepEqual(d.inside, linked && front ? [] : [house]);
      assert.equal(d.hit, false);
      // Nevyžadovat falešné zamítnutí dřívějším krátkým paprskem.
      if (front && linked && contours) assert.deepEqual(d.free, { x: d.x, z: d.z });
      if (front && !linked) assert.notDeepEqual(d.free, { x: d.x, z: d.z });
    }
    await setLevel(far);
    return data;
  }

  await spawn(-20, 375.5);
  const initial = await inspect();
  if (out) {
    await page.evaluate(() => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.set(-29, 11.6, 393); g.camera.lookAt(-37, 12, 380); };
    });
    for (const coarse of [!far, far]) {
      await setLevel(coarse);
      await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
      await checkLevel(coarse);
      await page.screenshot({ path: out + '/rytirska-lod' + Number(coarse) + '.jpg', quality: 92 });
    }
    await page.evaluate(() => { delete window.game.rig.update; });
  }
  await page.setViewportSize({ width: 560, height: 315 });
  async function walk(x, z) {
    const steer = ([x, z]) => {
      const g = window.game, p = g.player.pos;
      g.rig.yaw = Math.atan2(x - p.x, z - p.z);
      return Math.hypot(x - p.x, z - p.z) < .28 && g.player.onGround;
    };
    await page.evaluate(steer, [x, z]);
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(steer, [x, z], { timeout: 30_000 * T });
    } catch (cause) {
      throw Error('Nelze dojít na ' + [x, z] + ' z ' + await page.evaluate(() => window.game.player.pos.toArray()), { cause });
    } finally {
      await page.keyboard.up('KeyW');
    }
    await waitForSim(page, .6, Math.max(30_000, (.6) * 6000));
    const [px, y, pz] = await page.evaluate(() => window.game.player.pos.toArray());
    console.log('Pěšky', 'LOD' + Number(far), [px, y, pz]);
    assert.ok(Math.hypot(x - px, z - pz) < .5);
    await checkLevel();
  }

  async function outside({ x, z }, money) {
    await until(() => window.game.canTravel && window.game.player.onGround);
    const at = await page.evaluate(() => {
      const g = window.game, { x, z } = g.player.pos;
      if (g.interiors.current || g.player.collision !== g.collision || g.rig.collision !== g.collision)
        throw Error('Neobnovila se venkovní scéna a kolize');
      return { x, z, money: g.economy.money, free: !!g.collision.freeSpot(x, z, .35, 0) };
    });
    console.log('Venku', at);
    assert.ok(Math.hypot(at.x - x, at.z - z) < .1);
    if (!markerExit) assert.equal(at.free, true, 'Návrat musí být na volném místě.');
    assert.equal(at.money, money);
  }

  async function visit({ id, type, x, z, seed }, reload = false) {
    const money = await page.evaluate(() => window.game.economy.money);
    console.log('Kontrola E', 'LOD' + Number(far), id, await page.evaluate(() => window.game.offers.map(o => [o.label, o.dist])));
    await until(([x, z]) => {
      const g = window.game, p = g.player.pos;
      const best = g.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0];
      return best?.label.startsWith('Vstoupit') && Math.abs(best.dist - Math.hypot(p.x - x, p.z - z)) < .001;
    }, [x, z]);
    await page.keyboard.press('KeyE');
    await until(type => window.game.interiors.current?.type === type && !window.game.fading, type);
    const from = await page.evaluate(() => {
      const g = window.game, c = g.player.collision;
      if (!g.interiors.scene || c === g.collision || g.rig.collision !== c || g.canTravel)
        throw Error('Chybí interiérová scéna nebo kolize');
      return window.confirmed;
    });
    const { seed: actualSeed, ...position } = from;
    assert.equal(actualSeed, seed);
    const target = markerExit ? { x, z } : position;
    if (!markerExit) assert.deepEqual(await page.evaluate(() => window.game.interiors.exitPos), position);
    const distance = Math.hypot(from.x - x, from.z - z);
    assert.ok(distance < 2.2);
    console.log('Potvrzení E', from, distance);
    // Uvnitř save drží poslední místo venku, ne značku nebo souřadnice místnosti.
    const saved = await page.evaluate(async () => {
      const { loadSave } = await import('/src/save/Save.ts');
      if (!window.game.save()) throw Error('Neuloženo');
      return loadSave({ pos: [0, 0], heading: 0, money: 0 }).pos;
    });
    assert.ok(Math.hypot(saved[0] - from.x, saved[1] - from.z) < .05);
    // Ceník přečíst bez nákupu; samotný vstup i odchod vždy hráčovým E.
    await page.evaluate(() => window.game.interiors.spots[1].action());
    await until(() => window.game.hud.dialogOpen && !window.game.input.locked);
    const prices = await page.evaluate(() => {
      const labels = [...document.querySelectorAll('#dialog button:not(.secondary)')].map(b => b.textContent);
      return labels.map(text => Number(text.match(/(\d+)\s*Kč/)?.[1]));
    });
    const menu = { cafe: [59, 79, 95, 85, 89], shop: [45, 22, 99, 399, 89], fast_food: [120, 140, 130, 55] };
    assert.deepEqual(prices, menu[type]);
    console.log('Ceník', type, prices);
    await page.keyboard.press('Escape');
    await until(() => !window.game.hud.dialogOpen && window.game.offers.some(o => o.label === 'Odejít ven'));
    await page.keyboard.press('KeyE');
    await outside(target, money);
    assert.ok(await page.evaluate(async () => {
      const { loadSave, SAVE_VERSION } = await import('/src/save/Save.ts');
      const g = window.game, { x, z } = g.player.pos;
      if (!g.save()) return false;
      const save = loadSave({ pos: [0, 0], heading: 0, money: 0 });
      return save?.v === SAVE_VERSION && save.pos[0] === x && save.pos[1] === z && save.money === g.economy.money;
    }));
    if (reload) {
      await page.reload();
      await start();
      await ready();
      await setLevel(far);
      await outside(target, money);
      console.log('✓ Obnovení stránky', id);
    }
    console.log('✓ E, interiér, ceník, návrat a save', id, type, prices);
  }

  const [shop, cafe, neighbor] = initial.doors;
  await walk(...sites[1].front);
  if (linked) {
    await visit(cafe);
    await walk(-37, 382);
    await walk(-43, 388.5);
    await visit(shop);
    await walk(-37, 382);
  } else assert.ok(await page.evaluate(({ x, z }) => {
    const g = window.game, p = g.player.pos;
    return Math.hypot(p.x - x, p.z - z) > 2.2 && !g.offers.some(o => o.label.startsWith('Vstoupit'));
  }, cafe));
  await walk(-20, 375.5);
  await walk(-6.5, 354);
  await walk(-8.1, 350.2);
  await visit(neighbor);

  await spawn(2400, 800);
  await until(key => {
    const g = window.game;
    return !g.world.tiles.has(key) && !g.buildings.tiles.has(key) && !g.places.doors.some(d => d.tile === key);
  }, key);
  far = !far;
  await spawn(-30, 350.5);
  assert.deepEqual(await inspect(), initial);
  await walk(-54, 378);
  await walk(-56.6, 380.9);
  await walk(-46.4, 390.5);
  await walk(...sites[0].front);
  await visit(shop, linked && !missing);
  if (linked) {
    await walk(-38, 384);
    await walk(-30, 374.1);
    await visit(cafe, !missing);
    await walk(-20, 375.5);
  }
  assert.equal(loaded > 0, d4 && !missing);
  assert.equal(blocked > 0, missing);
  assert.deepEqual(errors, []);
  console.log('✓ Obě trasy, prolnutí, odnačtení a návrat', { loaded, blocked });
} finally {
  await browser.close();
}
