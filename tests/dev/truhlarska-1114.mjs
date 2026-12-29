// GAME_URL ukazuje na jednu oddělenou kopii A/B. Podle #706 b3f4f659; viz docs/IPR-TRUHLARSKA-1114.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const opt = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const read = path => JSON.parse(readFileSync(path));
const variant = opt('variant'), fault = opt('fault'), out = opt('out');
const walk = process.argv.includes('--walk');
const variants = read(opt('report')).variants;
assert.ok(Object.hasOwn(variants, variant));
if (fault) assert.ok(variant !== 'A' && ['404', 'hash'].includes(fault));
const expected = variants[fault ? 'A' : variant].shape;
// Firefox 142 má už na main odlišný otisk pozic jihozápadního
// kvadrantu. Připnout obě reference; ani v něm nepovolit drift vůči A.
// Kandidát leží v severozápadním kvadrantu (0), ne v tomto (2).
if (engine === 'firefox') {
  assert.equal(expected.near[2][0], 'f0fa9ca65c8a8e41cb17b1838989ab5afb76a91abeae94395dfb7d3ebc7eacf7');
  expected.near[2][0] = '1ebb1a25c9c351258b1847edada3097d02dc282283e13f02bd445488842c0089';
}
const file = '/ipr-3d/t_1_-1.bin', key = '1,-1', date = [2026, 6, 15];
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const forced = url.searchParams.get('multidraw') === '0';
const name = [variant, fault, forced && 'nahrada', walk && 'chuze'].filter(Boolean).join('-');
const views = {
  ulice: [[597, 7, -319], [600, 15, -310]],
  dvur: [[603, 42, -284], [601, 21, -301]],
  rez: [[610, 28, -314], [607.35, 25.55, -308.5]],
  styk: [[616, 25, -311], [609.15, 21, -305.9]],
  okna: [[620, 23, -307], [611.8, 17, -301.76]],
};
const doors = [[4316654126, 'restaurant'], [1796362964, 'hotel'], [11438153069, 'shop']];

// Nepřepisovat soubory hry ani v dočasné kopii. B se liší pouze odpověďmi
// na tři žádosti o data a obsahem modulu s výběrem pro worker.
if (process.argv.includes('--serve')) {
  const { createServer } = await import('vite');
  const dir = join(dirname(opt('report')), 'B');
  const registry = resolve('src/data/iprBuildingTiles.json');
  const server = await createServer({
    server: { host: '127.0.0.1', port: Number(opt('port')), strictPort: true },
    plugins: variant === 'A' ? [] : [{
      name: 'truhlarska-1114',
      enforce: 'pre',
      load(id) {
        if (id === registry) return readFileSync(join(dir, 'iprBuildingTiles.json'), 'utf8');
      },
      configureServer(server) {
        for (const f of ['manifest.json', 'osm-links.json', 't_1_-1.bin']) {
          const bytes = readFileSync(join(dir, f));
          server.middlewares.use('/data/ipr-3d/' + f, (_req, res) => {
            res.setHeader('Content-Type', f.endsWith('.json') ? 'application/json' : 'application/octet-stream');
            res.end(bytes);
          });
        }
      },
    }],
  });
  await server.listen();
  server.printUrls();
} else {
  mkdirSync(out, { recursive: true });
  const browser = await launchBrowser({ longRun: walk });
  try {
    console.log(describe(browser), name);
    await run(browser);
  } finally {
    await browser.close();
  }
}

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [], statuses = [];
  let injected = false;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(fault === '404' && m.location().url.endsWith(file) && /404/.test(m.text()))) errors.push(m.text());
  });
  page.on('response', r => { if (r.url().endsWith(file)) statuses.push(r.status()); });
  if (fault === '404') await page.route('**' + file, route => {
    injected = true;
    return route.fulfill({ status: 404, body: '' });
  });
  if (fault === 'hash') await page.route('**/ipr-3d/manifest.json', async route => {
    const response = await route.fetch(), json = await response.json();
    json.tiles.find(t => file.endsWith('/' + t.file)).sha256 = '0'.repeat(64);
    injected = true;
    await route.fulfill({ response, json });
  });
  const until = (fn, arg, sec = 60) => page.waitForFunction(fn, arg, { timeout: sec * 1000 * T });
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await until(() => window.game?.started);
  await clearWeather(page);
  const multi = await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    const { active, forced } = g.multiDrawFallback;
    return { active, forced };
  }, date);
  assert.equal(multi.forced, forced);
  assert.equal(multi.active, forced || engine === 'firefox');
  const spawn = (x, z) => page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, [x, z]);
  async function load() {
    await spawn(597, -315);
    await waitForBudgetTiles(page);
    await until(key => {
      const g = window.game;
      return g.buildings.tiles.has(key) && g.world.lodDone && !g.world.iprQueue.size && !g.terrain.uploading;
    }, key);
    const state = await page.evaluate(snapshot, { key, doors, iprRidges });
    assert.deepEqual(state.shape, expected, 'Jiná geometrie než při offline převodu.');
    return state;
  }
  const initial = await load();
  assert.ok(initial.path.every(p => p[3]), 'Neprůchozí chodník');
  console.log('Dveře', JSON.stringify(initial.doors));
  const result = { initial, multi, statuses, frames: {} };
  const main = variant !== 'A' && read(join(out, forced ? 'A-nahrada.json' : 'A.json'));
  if (main) {
    assert.deepEqual(initial.doors, main.initial.doors);
    assert.deepEqual(initial.fronts, main.initial.fronts);
    assert.deepEqual(initial.path, main.initial.path);
  }
  if (!fault && !walk) {
    for (const [light, hour] of [['den', 13], ['noc', 22]]) {
      await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
      await until(night => night ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, hour > 20);
      for (const [id, view] of Object.entries(views)) for (const level of ['lod0', 'lod1', 'prolnuti']) {
        const label = [light, id, level].join('-');
        const { jpg, ...m } = await page.evaluate(render, { key, view, level });
        assert.deepEqual([m.near, m.far], [level !== 'lod1', level !== 'lod0']);
        if (level === 'prolnuti') assert.equal(m.steps, 8);
        if (main) {
          const a = main.frames[label];
          assert.equal(m.tileCalls, a.tileCalls, label);
          assert.ok(m.tileTris - a.tileTris <= 2000, label);
        }
        result.frames[label] = m;
        writeFileSync(join(out, name + '-' + label + '.jpg'), Buffer.from(jpg, 'base64'));
      }
    }
    await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
  }
  if (walk) result.visits = await visits(page, until, spawn, initial.doors);
  await spawn(-1650, -117);
  await until(key => {
    const g = window.game;
    return !g.world.tiles.has(key) && !g.buildings.tiles.has(key) && !g.places.doors.some(d => d.tile === key);
  }, key);
  assert.deepEqual(await load(), initial, 'Návrat po odnačtení');
  assert.equal(injected, !!fault);
  if (variant === 'A') assert.deepEqual(statuses, []);
  else assert.ok(statuses.length && statuses.every(s => s === (fault === '404' ? 404 : 200)));
  assert.deepEqual(errors, []);
  writeFileSync(join(out, name + '.json'), JSON.stringify(result, null, 2));
  if (walk) assert.deepEqual(result.visits.filter(v => v.back?.inside).map(v => v.id), [],
    'Po odchodu musí být hráč venku, ne za zdí.');
  console.log('✓', name, multi, statuses, 'návrat', Object.keys(result.frames).length);
}

async function snapshot({ key, doors, iprRidges }) {
  const g = window.game, b = g.buildings, lod = b.lod[0], t = g.world.tiles.get(key);
  const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    v => v.toString(16).padStart(2, '0')).join('');
  const range = k => lod.getGeometryRangeAt(lod.getGeometryIdAt(b.lodTiles.find(q => q.key === k).ids[0]));
  const position = window.iprLodView(lod.geometry.attributes.position), { color } = lod.geometry.attributes;
  for (const [k, points] of Object.entries(iprRidges)) {
    const r = range(k);
    for (const [x, y, z] of points) {
      let found = false;
      for (let i = r.vertexStart; i < r.vertexStart + r.vertexCount; i++) {
        if (Math.hypot(position.getX(i)-x, position.getZ(i)-z) < .18 && Math.abs(position.getY(i)-y) < .08) found = true;
      }
      if (!found) throw new Error('Chybí starší hřeben ' + k);
    }
  }
  const { vertexStart: v, vertexCount: vertices, indexStart: i, indexCount: indices } = range(key);
  let blind = 0;
  for (let j = v; j < v + vertices; j++) if (color.getW(j) === 0) blind++;
  const tile = b.tiles.get(key);
  const near = await Promise.all(tile.meshes.map(async ({ geometry: geo }) => {
    // Aktivní přípona indexu závisí na kameře. Obnovit její zdroj v kopii.
    const suffix = tile.details.find(d => d.geo === geo)?.near;
    const index = geo.index.array.slice();
    if (suffix) index.set(suffix.source, suffix.start);
    return [await sha(geo.attributes.position.array), await sha(index)];
  }));
  const far = [await sha(window.iprLodSlice(lod.geometry.attributes.position, v, vertices)),
    await sha(Uint32Array.from(lod.geometry.index.array.subarray(i, i+indices), id => id-v))];
  const { hash01 } = await import('/src/core/util.ts');
  const path = [[585.6,-304.65], [593.8,-312.9], [597,-315], [604,-319.7]].map(([x,z]) =>
    [x, z, g.collision.groundAt(x,z).y, !!g.collision.freeSpot(x,z,.35,0)]);
  return {
    shape: { near, far, vertices, indices, blind }, path,
    fronts: { shops: t.shops, signs: t.signs },
    doors: doors.map(([id, type]) => {
      const door = g.places.doors.find(d => d.tile === key && d.type === type && d.seed === 1 + Math.floor(hash01(id) * 1e6));
      if (!door) throw new Error('Chybí dveře ' + id);
      const { x, z } = door;
      return { id, type, x, z, y: g.terrain.heightAt(x,z), free: !!g.collision.freeSpot(x,z,.35,0) };
    }),
  };
}

function render({ key, view: [eye, target], level }) {
  const g = window.game, b = g.buildings, c = g.camera, r = g.renderer;
  const meshes = b.tiles.get(key).meshes, lod = b.lod[0], id = b.lodTiles.find(t => t.key === key).ids[0];
  const animated = [g.people.mesh, g.player.avatar.root, g.peds.view.umbrellas, g.roads.traffic.view.group,
    g.transitSys.group, g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
  const visible = animated.map(o => o.visible);
  const camera = c.position.clone(), rotation = c.quaternion.clone();
  try {
    c.position.set(...eye);
    c.lookAt(...target);
    const selector = c.position.clone();
    if (level === 'lod1') selector.y = b.doorEnd + 100;
    if (level === 'prolnuti') selector.set(500 - b.doorEnd + 14, 32, -250);
    b.updateLod(selector, 1800, b.doorEnd);
    animated.forEach(o => { o.visible = false; });
    const steps = b.activeDoors.find(d => d.key === key)?.steps;
    const near = meshes.some(m => m.visible), far = lod.getVisibleAt(id);
    r.render(g.scene, c);
    const { calls, triangles: tris } = r.info.render;
    const jpg = r.domElement.toDataURL('image/jpeg', .94).split(',')[1];
    meshes.forEach(m => { m.visible = false; });
    lod.setVisibleAt(id, false);
    r.render(g.scene, c);
    return { jpg, steps, near, far, calls, tris, tileCalls: calls - r.info.render.calls, tileTris: tris - r.info.render.triangles };
  } finally {
    animated.forEach((o, i) => { o.visible = visible[i]; });
    c.position.copy(camera);
    c.quaternion.copy(rotation);
    b.updateLod(camera, 1800, b.doorEnd);
  }
}

async function visits(page, until, spawn, entrances) {
  await page.setViewportSize({ width: 480, height: 270 });
  const position = () => page.evaluate(() => {
    const { x, y, z } = window.game.player.pos;
    return { x, y, z, inside: window.game.collision.inside(x, z, y + .5) };
  });
  async function approach([x, z], door) {
    await page.evaluate(([x, z]) => {
      const { rig, player: { pos } } = window.game;
      rig.yaw = Math.atan2(x - pos.x, z - pos.z);
    }, [x, z]);
    if (!door) await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    try {
      await until(([x, z, radius]) => {
        const g = window.game, p = g.player.pos;
        g.rig.yaw = Math.atan2(x - p.x, z - p.z);
        return Math.hypot(x - p.x, z - p.z) < radius && Math.abs(g.collision.groundAt(p.x,p.z,p.y+.5).y - p.y) < .3;
      }, [x, z, door ? 1.65 : 1], 18);
    } catch (cause) {
      throw new Error('Nedosažen cíl ' + [x,z] + ' z ' + JSON.stringify(await position()), { cause });
    } finally {
      await page.keyboard.up('KeyW');
      if (!door) await page.keyboard.up('ShiftLeft');
    }
  }
  const route = [[585.6,-304.65], [593.8,-312.9], [604,-319.7]];
  const visits = [];
  for (const [i, door] of entrances.entries()) {
    const start = [[597,-315], [591,-310], [606,-320]][i];
    await spawn(...start);
    await approach([door.x, door.z], true);
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    const at = await position();
    const distance = Math.hypot(at.x-door.x, at.z-door.z);
    console.log(door.id, at, distance);
    assert.ok(!at.inside && distance < 2.2);
    const reception = door.type === 'hotel';
    await until(label => document.querySelector('#hud-prompt.show')?.textContent.includes(label),
      reception ? 'Recepce' : 'Vstoupit', 10);
    if (reception) {
      visits.push({ id: door.id, at, reception });
      continue;
    }
    await page.keyboard.press('KeyE');
    await until(type => window.game.interiors.current?.type === type && !window.game.fading, door.type, 15);
    await until(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Odejít ven'), null, 10);
    await page.keyboard.press('KeyE');
    await until(() => window.game.outdoors && window.game.canTravel, null, 15);
    const back = await position();
    assert.ok(Math.hypot(back.x-door.x, back.z-door.z) < 2.2);
    console.log('Návrat', door.id, back);
    let after;
    if (back.inside) {
      // Nezakrýt chybu dalším spawnem. Ověřit pokus vyjít směrem k místu
      // potvrzení; ostatní dveře změřit také a test shodit až po zápisu.
      await page.evaluate(({ x, z }) => {
        const { player: { pos }, rig } = window.game;
        rig.yaw = Math.atan2(x-pos.x, z-pos.z);
      }, at);
      await page.keyboard.down('KeyW');
      try {
        await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
        after = await position();
      } finally {
        await page.keyboard.up('KeyW');
      }
      console.log('Po W', after);
    } else await approach(start);
    visits.push({ id: door.id, at, back, after });
  }
  {
    const path = route;
    await spawn(...path[0]);
    for (const end of [...path.slice(1), ...path.slice(0,-1).reverse()]) await approach(end);
    console.log('✓ Pěšky tam a zpět', path[0], path.at(-1));
  }
  return visits;
}
