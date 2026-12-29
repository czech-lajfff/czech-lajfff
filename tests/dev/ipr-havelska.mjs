// MAIN_URL: vydaná D4, GAME_URL: dočasná kopie s jedinou střechou navíc.
// PW_GL=mesa, volitelně --no-multidraw. Postup: docs/IPR-REVIZE-HAVELSKA.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRenderer, describe, engine, launchBrowser, T } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const forced = process.argv.includes('--no-multidraw');
const out = process.env.HAVELSKA_OUT ?? 'test-results/ipr-havelska/' + engine + (forced ? '-nahrada' : '');
const geometry = process.env.HAVELSKA_GEOMETRY && JSON.parse(readFileSync(process.env.HAVELSKA_GEOMETRY));
const date = [2026, 6, 15], key = '0,0', west = '-1,0';
const ridges = { [key]: [[17.7, 23.1, 276.5], [22, 22.4, 280]], [west]: iprRidges[west] };
const path = [[-5, 292], [8, 277.1], [18.1, 265.5], [32.7, 278.6], [16, 297.8], [-1, 317.3]];
const views = [
  ['havelska', [8, null, 271], [17, 18, 279]],
  ['melantrichova', [31, null, 276], [16, 18, 280]],
  ['narozi', [15, null, 253], [17, 16, 277]],
  ['kotce', [34, 36, 290], [16, 19, 280]],
  ['stit', [6, 33, 292], [14, 20, 286]],
  ['d4', [-60, 58, 400], [-2, 23, 308]],
  ['dum526', [-39, 43, 382], [-58, 22, 370]],
  ['veze', [16, 37, 310], [10, 29, 215]],
  ['divadlo', [-11, 62, 301], [103, 33, 217]],
];
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 30_000 * T });
async function visit(page, point) {
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, point);
  await waitForBudgetTiles(page);
  await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
}

// U sdílené dávky jen aktivní rozsah bez rezervy a bez posunu indexů.
async function snapshot(ridges) {
  const b = window.game.buildings;
  const sha = async a => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', a)),
    n => n.toString(16).padStart(2, '0')).join('');
  const result = {};
  for (const [key, peaks] of Object.entries(ridges)) {
    const read = async (g, range, detail) => {
      const { vertexStart: v, vertexCount: n, indexStart: i, indexCount: k } = range ??
        { vertexStart: 0, vertexCount: g.attributes.position.count, indexStart: 0, indexCount: g.index.count };
      const p = window.iprLodSlice(g.attributes.position, v, n);
      const idx = Uint32Array.from(g.index.array.subarray(i, i + k), j => j - v);
      if (idx.some(j => j >= n)) throw Error('Index mimo rozsah ' + key);
      // Konec indexu fasád je pracovní paměť. Měřit zvlášť skutečný
      // drawRange v pevné kameře a kompletní zdroj včetně skrytých detailů.
      const visible = idx.slice(0, Math.min(idx.length, g.drawRange.count));
      if (detail) idx.set(detail.source, detail.start);
      const blind = range ? idx.filter(j => g.attributes.color.getW(j + v) === 0).length : 0;
      const hits = peaks.map(([x, y, z]) => idx.some(j =>
        Math.hypot(p[3 * j] - x, p[3 * j + 2] - z) < .18 && Math.abs(p[3 * j + 1] - y) < .08));
      return { position: await sha(p), index: await sha(idx), visible: await sha(visible), hits, blind };
    };
    const tile = b.tiles.get(key);
    b.updateLod(window.game.camera.position.clone().set(18, 12, 265), 1800, 250);
    const near = await Promise.all(tile.meshes.map(m => read(m.geometry, null,
      tile.details.find(d => d.geo === m.geometry)?.near)));
    const batch = b.lod[0], id = b.lodTiles.find(l => l.key === key).ids[0];
    const far = await read(batch.geometry, batch.getGeometryRangeAt(batch.getGeometryIdAt(id)));
    result[key] = { near, far };
  }
  return result;
}

// Stejná kamera i při vynucení detailu a poloviny Bayerova přechodu.
// Druhý render bez 0/0 v témže snímku oddělí cenu dlaždice od pohybu v ulicích.
function render({ key, eye: [x, y, z], target, level, probe }) {
  const g = window.game, b = g.buildings, r = g.renderer, cam = g.camera.clone();
  const meshes = b.tiles.get(key).meshes, batch = b.lod[0], id = b.lodTiles.find(l => l.key === key).ids[0];
  const end = b.doorEnd, auto = r.shadowMap.autoUpdate;
  const draw = () => {
    r.render(g.scene, cam);
    return [r.info.render.calls, r.info.render.triangles];
  };
  cam.near = .3;
  cam.far = 5000;
  cam.updateProjectionMatrix();
  cam.position.set(x, y ?? g.terrain.heightAt(x, z) + 1.65, z);
  cam.lookAt(...target);
  try {
    const d = b.tileDist(0, 0, cam.position);
    b.updateLod(cam.position, 1800, level === 'detail' ? end : level === 'prolnuti' ? d + 14 : 0);
    const near = meshes.some(m => m.visible), far = batch.getVisibleAt(id);
    if (near !== (level !== 'blok') || far !== (level !== 'detail') ||
        (near && far && b.activeDoors.find(t => t.key === key)?.steps !== 8)) throw Error('Chybné LOD ' + level);
    const [calls, tris] = draw();
    const image = r.domElement.toDataURL('image/jpeg', .92).split(',')[1];
    r.shadowMap.autoUpdate = false;
    // Neměnit masky ani geometrii. Prokázat závislost dvou sousedních
    // pixelů na podílu rozsvícených oken (obě fáze Bayerova přechodu).
    let light;
    if (probe) {
      const gl = r.getContext(), old = b.lit.value.x;
      const sample = value => {
        b.lit.value.x = value;
        draw();
        return [[530, 400], [698, 290]].map(([x, y]) => {
          const rgb = new Uint8Array(8);
          gl.readPixels(x, r.domElement.height - 1 - y, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgb);
          return [Array.from(rgb.slice(0, 3)), Array.from(rgb.slice(4, 7))];
        });
      };
      try {
        light = { normal: sample(old), off: sample(0), on: sample(1) };
      } finally {
        b.lit.value.x = old;
      }
    }
    meshes.forEach(m => { m.visible = false; });
    batch.setVisibleAt(id, false);
    const [restCalls, restTris] = draw();
    return { image, light, camera: [...cam.matrixWorld.elements, ...cam.projectionMatrix.elements],
      calls: calls - restCalls, tris: tris - restTris };
  } finally {
    r.shadowMap.autoUpdate = auto;
    b.updateLod(g.camera.position, 1800, end);
  }
}

async function shots(page, name) {
  const result = {};
  for (const hour of [13, 23]) {
    await page.evaluate(hour => { window.game.time.seconds = hour * 3600; }, hour);
    await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
    for (const [view, eye, target] of views) {
      for (const level of ['detail', 'blok', 'prolnuti']) {
        const label = [view, hour, level].join('-');
        const { image, ...counts } = await page.evaluate(render, { key, eye, target, level, probe: view === 'stit' });
        writeFileSync(out + '/' + name + '-' + label + '.jpg', Buffer.from(image, 'base64'));
        result[label] = counts;
      }
    }
  }
  return result;
}

async function step(page, point) {
  const steer = ([x, z]) => {
    const g = window.game, p = g.player.pos;
    g.rig.yaw = Math.atan2(x - p.x, z - p.z);
    return Math.hypot(x - p.x, z - p.z) < .7 && Math.abs(p.y - g.collision.groundAt(p.x, p.z, p.y + .5).y) < .3;
  };
  await page.evaluate(steer, point);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  try {
    await until(page, steer, point);
  } catch (cause) {
    throw Error('Nedošlo se k ' + point + ' z ' + await page.evaluate(() => window.game.player.pos.toArray()), { cause });
  } finally {
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
  }
  console.log('Pěšky', point);
}

async function enter(page, door) {
  await until(page, ({ x, z }) => {
    const g = window.game, p = g.player.pos;
    const best = g.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0];
    return best?.label.startsWith('Vstoupit') && Math.abs(best.dist - Math.hypot(p.x - x, p.z - z)) < .001;
  }, door);
  await page.keyboard.press('KeyE');
  await until(page, () => {
    const g = window.game;
    return g.interiors.current?.type === 'shop' && !g.fading && g.offers.some(o => o.label === 'Odejít ven');
  });
  await page.keyboard.press('KeyE');
  await until(page, ({ x, z }) => {
    const g = window.game, p = g.player.pos;
    return g.outdoors && g.canTravel && Math.hypot(p.x - x, p.z - z) < .1 && g.player.collision === g.collision;
  }, door);
  const exit = await page.evaluate(() => {
    const g = window.game, { x, y, z } = g.player.pos;
    return { x, z, inside: g.collision.inside(x, z, y + .5), free: !!g.collision.freeSpot(x, z, .35, 0) };
  });
  console.log('Návrat E', door.osm, exit);
  return exit;
}

async function walk(page, { door, shop }) {
  await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
  await page.setViewportSize({ width: 560, height: 315 });
  await visit(page, path[0]);
  for (const p of [...path.slice(1), ...path.slice(0, -1).reverse()]) await step(page, p);
  // Samostatný pěší příchod k opravenému obchodu D4 a odchod do ulice.
  await visit(page, [-37, 382]);
  await step(page, [-43, 388.5]);
  await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
  const d4 = await enter(page, shop);
  assert.ok(d4.free && !d4.inside);
  await step(page, [-37, 382]);
  // Starší sonda čp. 514 používala vzdálenější POI. Odlišit návrat ke
  // značce od návratu na průchozí chodník; tento pokus končí u značky.
  await visit(page, [door.spot.x, door.spot.z]);
  const nearby = await enter(page, door);
  return { d4, nearby };
}

async function run(browser, name) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [], requests = [];
  const url = new URL(name === 'A' ? process.env.MAIN_URL : process.env.GAME_URL);
  url.searchParams.set('title', '0');
  url.searchParams.set('quality', 'medium');
  if (forced) url.searchParams.set('multidraw', '0');
  const failure = name === '404' || name === 'otisk', file = '/ipr-3d/t_0_0.bin';
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(name === '404' && m.location().url.endsWith(file) && /404/.test(m.text())))
      errors.push(m.text());
  });
  page.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (path.includes('/ipr-3d/')) requests.push(path);
  });
  let blocked = 0;
  if (name === '404') await page.route('**' + file, route => {
    blocked++;
    return route.fulfill({ status: 404 });
  });
  // Poslat platnou geometrii, pouze otisk v katalogu má být jiný.
  if (name === 'otisk') await page.route('**/ipr-3d/manifest.json', async route => {
    blocked++;
    const response = await route.fetch();
    const json = await response.json();
    json.tiles.find(t => file.endsWith('/' + t.file)).sha256 = '0'.repeat(64);
    await route.fulfill({ response, json });
  });
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await until(page, () => window.game?.started);
  await clearWeather(page);
  const fallback = await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    window.initialWorker = g.world.worker;
    const { active, forced } = g.multiDrawFallback;
    return { active, forced };
  }, date);
  assert.equal(fallback.forced, forced);
  if (forced) assert.ok(fallback.active);
  await visit(page, path[2]);
  const shape = await page.evaluate(snapshot, ridges);
  for (const tile of [key, west]) {
    const { near, far } = shape[tile];
    if (geometry) {
      const expected = geometry.lod1[tile === west ? 2 : Number(name === 'B')];
      assert.deepEqual([far.position, far.index], [expected.position, expected.index], 'LOD1 proti offline řezu ' + tile);
    }
    for (const [i, hit] of far.hits.entries()) {
      const expected = name === 'B' || tile === west;
      assert.deepEqual([near.some(m => m.hits[i]), hit], [expected, expected], name + ' ' + tile);
    }
  }
  assert.equal(shape[key].far.blind, name === 'B' ? 26 * 3 : 0);
  // Manifest čtou odděleně mosty a worker budov.
  const manifests = requests.filter(p => p.endsWith('/ipr-3d/manifest.json')).length;
  assert.ok(manifests > 0);
  assert.equal(blocked, name === 'otisk' ? manifests : Number(name === '404'));
  const collision = await page.evaluate(async path => {
    const { hash01 } = await import('/src/core/util.ts');
    const g = window.game, c = g.collision;
    const shop = osm => {
      const d = g.places.doors.find(d => d.type === 'shop' && d.seed === 1 + Math.floor(hash01(osm) * 1e6));
      return { osm, x: d.x, z: d.z, y: g.terrain.heightAt(d.x, d.z), spot: c.freeSpot(d.x, d.z, .35, 2.15) };
    };
    return { door: shop(9993301860), shop: shop(4202172995), ground: path.map(([x, z]) => c.groundAt(x, z)),
      walls: [[8, 277.1], [25, 272], [22, 291]].map(([x, z]) => c.rayDistance(x, z, 16, 281, 11)) };
  }, path);
  assert.ok(collision.shop.spot && collision.door.spot && collision.ground.every(p => !p.water));
  assert.ok(collision.walls.every(d => d > 0 && d < 9), JSON.stringify(collision));
  const cold = requests.length;
  await visit(page, [2600, 700]);
  await until(page, keys => keys.every(k => !window.game.world.tiles.has(k) && !window.game.buildings.tiles.has(k)), [key, west]);
  await visit(page, path[2]);
  assert.ok(await page.evaluate(() => window.initialWorker instanceof Worker && window.initialWorker === window.game.world.worker));
  assert.deepEqual(await page.evaluate(snapshot, ridges), shape, 'Po návratu oba LOD včetně D4');
  assert.equal(requests.filter(p => p.endsWith(file)).length, Number(name !== 'A'));
  assert.equal(requests.length, cold);
  console.log(name, 'Odnačtení a návrat', fallback);
  const counts = failure ? {} : await shots(page, name);
  const exits = !failure && !forced ? await walk(page, collision) : undefined;
  const result = { shape, exits, collision, counts, requests, fallback };
  writeFileSync(out + '/' + name + '.json', JSON.stringify(result, null, 2));
  await page.close();
  assert.deepEqual(errors, []);
  return result;
}

mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser));
  const a = await run(browser, 'A'), b = await run(browser, 'B');
  assert.deepEqual(b.collision, a.collision);
  assert.deepEqual(b.exits, a.exits);
  assert.deepEqual(b.shape[west], a.shape[west]);
  for (const [label, v] of Object.entries(b.counts)) {
    const base = a.counts[label];
    assert.deepEqual(v.camera, base.camera, label);
    assert.equal(v.calls, base.calls, label);
    assert.ok(v.tris - base.tris <= 2000, label);
    if (v.light) {
      const changed = light => light.on.map((pair, j) => pair.filter((rgb, i) =>
        rgb.every((value, k) => value > light.off[j][i][k] + 50)).length);
      // Reprodukce vady, ne akceptační test vydání. Po opravě očekávat nuly i v B.
      const bad = label === 'stit-23-blok' ? 2 : label === 'stit-23-prolnuti' ? 1 : 0;
      console.log(label, JSON.stringify(v.light));
      assert.deepEqual(changed(base.light), [0, 0], label);
      assert.deepEqual(changed(v.light), [bad, bad], label);
    }
    console.log(label, v.calls, v.tris - base.tris);
  }
  for (const name of ['404', 'otisk']) {
    const backup = await run(browser, name);
    assert.deepEqual(backup.shape, a.shape, name);
    assert.deepEqual(backup.collision, a.collision, name);
  }
} finally {
  await browser.close();
}
