// Jediná relace na variantu: obě střechy současně, včetně výpadku právě jedné.
// MAIN_URL = A, GAME_URL = pokus B. Postup a meze: docs/IPR-PETRIN-STRAHOV-AB.md.
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

assert.ok(process.env.MAIN_URL && process.env.GAME_URL, 'Zadej MAIN_URL a GAME_URL pro pokusnou kopii.');
const forced = process.argv.includes('--no-multidraw');
const out = `test-results/ipr-petrin-strahov/${engine}-${forced ? 'nahrada' : 'auto'}`;
const date = [2026, 6, 15];
const border = [[-1995.5, 187.9], [-2004.2, 189.2]]; // pěšina 130525176
const houses = [
  {
    name: 'petrin', failure: '404', tx: -4, ridge: [-1633.2, 95.3, 408.8],
    path: [[-1625.2, 393.7], [-1625, 403], [-1625.7, 415], [-1625.6, 424]],
    osm: 4440184291, type: 'restaurant',
    views: [
      ['stezka', [-1622, null, 432], [-1633, 90, 419]],
      ['valba', [-1618, 118, 424], [-1633, 89, 408]],
      ['lic', [-1624, 89.9, 410], [-1626.74, 90.2, 410]],
      ['rub', [-1629, 89.9, 410], [-1626.74, 90.2, 410]],
      ['hreben', [-1633.5, 95.921, 411.9], [-1633.2, 95.321, 411.9]],
    ],
  },
  {
    name: 'strahov', failure: 'otisk', tx: -5, ridge: [-2172.7, 112.3, 165.4],
    path: [[-2193, 139.2], [-2177.9, 159.2], [-2174, 156], [-2170.6, 160.7]],
    osm: 3393811969, type: 'cafe',
    views: [
      ['zahrada', [-2187, 115, 177], [-2174, 109, 164]],
      ['valba', [-2159, 133, 149], [-2174, 109, 164]],
      ['lic', [-2173.149, 109.666, 169.791], [-2173.606, 109.666, 169.197]],
      ['rub', [-2174.063, 109.666, 168.603], [-2173.606, 109.666, 169.197]],
      ['hreben', [-2174.417, 112.891, 162.811], [-2174.65, 112.291, 163]],
    ],
  },
].map(h => ({ ...h, key: h.tx + ',0', file: tileFile(h.tx, 0) }));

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

// Otisky obou vrstev, u sdíleného BatchedMesh bez absolutního posunu indexů.
async function snapshot(page) {
  return page.evaluate(async houses => {
    const b = window.game.buildings;
    const sha = async a => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', a)),
      n => n.toString(16).padStart(2, '0')).join('');
    const result = {};
    for (const { key, ridge: [x, y, z] } of houses) {
      const meshes = b.tiles.get(key).meshes;
      const { mesh: batch, range } = window.iprLodBlock(key);
      const read = async (g, start = 0, count = g.attributes.position.count, first = 0, length = g.index.count) => {
        const pos = window.iprLodSlice(g.attributes.position, start, count);
        const indices = Uint32Array.from(g.index.array.subarray(first, first + length), i => i - start);
        const ridge = indices.some(i => Math.hypot(pos[i * 3] - x, pos[i * 3 + 2] - z) < .18 && Math.abs(pos[i * 3 + 1] - y) < .08);
        return { pos: await sha(pos), index: await sha(indices), ridge };
      };
      const near = await Promise.all(meshes.map(m => read(m.geometry)));
      const far = await read(batch.geometry, range.vertexStart, range.vertexCount, range.indexStart, range.indexCount);
      result[key] = { near, far };
    }
    return result;
  }, houses);
}

// Stejná projekce i pro zvětšený detail LOD1. Měníme pouze práh kreslení budov.
// Rozdíl dvou vykreslení v témže snímku oddělí dlaždici od zbytku scény.
function render({ key, eye: [x, y, z], target }) {
  const g = window.game, b = g.buildings, r = g.renderer, cam = g.camera.clone();
  // Hra upravuje vzdálenou rovinu podle scény. Pro přesné A/B ji zafixujeme.
  cam.near = .3;
  cam.far = 5000;
  cam.updateProjectionMatrix();
  const meshes = b.tiles.get(key).meshes, block = window.iprLodBlock(key);
  const end = b.doorEnd, auto = r.shadowMap.autoUpdate;
  const draw = () => {
    r.render(g.scene, cam);
    return { calls: r.info.render.calls, tris: r.info.render.triangles };
  };
  try {
    cam.position.set(x, y ?? g.terrain.heightAt(x, z) + 1.65, z);
    cam.lookAt(...target);
    const dist = b.tileDist(b.tiles.get(key).tx, 0, cam.position);
    b.updateLod(cam.position, 1800, dist + 14);
    const fade = b.activeDoors.find(d => d.key === key);
    if (!fade || !(fade.steps > 0 && fade.steps < 16) || !meshes.some(m => m.visible) || !block.visible)
      throw new Error('Chybí prolnutí ' + key);
    return [0, 1].map(level => {
      b.updateLod(cam.position, 1800, level ? 0 : end);
      if (meshes.some(m => m.visible) !== !level || block.visible !== !!level)
        throw new Error('Chybné přepnutí LOD ' + key);
      const full = draw();
      const image = r.domElement.toDataURL('image/jpeg', .92).split(',')[1];
      r.shadowMap.autoUpdate = false;
      meshes.forEach(m => { m.visible = false; });
      block.visible = false;
      const rest = draw();
      r.shadowMap.autoUpdate = auto;
      return { image, camera: [...cam.matrixWorld.elements, ...cam.projectionMatrix.elements],
        calls: full.calls - rest.calls, tris: full.tris - rest.tris };
    });
  } finally {
    r.shadowMap.autoUpdate = auto;
    b.updateLod(g.camera.position, 1800, end);
  }
}

async function walk(page, path) {
  await visit(page, path[0]);
  for (const point of [...path.slice(1), ...path.slice(0, -1).reverse()]) {
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(([x, z]) => {
        const g = window.game, p = g.player.pos;
        g.rig.yaw = Math.atan2(x - p.x, z - p.z);
        return Math.hypot(x - p.x, z - p.z) < 1 && Math.abs(p.y - g.collision.groundAt(p.x, p.z, p.y + .5).y) < .3;
      }, point, { timeout: 18_000 * T });
    } finally {
      await page.keyboard.up('KeyW');
      await page.keyboard.up('ShiftLeft');
    }
  }
  console.log('Tam a zpět:', path);
}

// Ani jedna valba nemá vlastní interiér. Zkoušíme konkrétní sousední POI.
async function enter(page, house) {
  const door = await page.evaluate(async ({ osm, type }) => {
    const { hash01 } = await import('/src/core/util.ts');
    const g = window.game;
    const d = g.places.doors.find(d => d.type === type && d.seed === 1 + Math.floor(hash01(osm) * 1e6));
    if (!d) throw new Error('Chybí dveře ' + osm);
    for (const radius of [0, .5, 1, 1.5, 2, 2.15]) for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16;
      const spot = g.collision.freeSpot(d.x + radius * Math.cos(a), d.z + radius * Math.sin(a), .35, 0);
      if (spot && !g.places.doors.some(o => o !== d && Math.hypot(o.x - spot.x, o.z - spot.z) < radius))
        return { x: d.x, z: d.z, y: g.terrain.heightAt(d.x, d.z), spot };
    }
    throw new Error('Neprůchozí vstup ' + osm);
  }, house);
  await visit(page, [door.spot.x, door.spot.z]);
  await page.waitForSelector('#hud-prompt.show:has-text("Vstoupit")');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(type => window.game.interiors.current?.type === type && !window.game.fading, house.type);
  await page.evaluate(() => window.game.interiors.exit());
  await page.waitForFunction(({ x, z }) => {
    const g = window.game;
    return g.outdoors && g.canTravel && Math.hypot(g.player.pos.x - x, g.player.pos.z - z) < 4;
  }, door);
  console.log('Vstup a návrat', house.osm, door);
  return door;
}

async function run(browser, name, broken) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [], requests = [];
  const url = name === 'A' ? new URL(process.env.MAIN_URL) : gameUrl();
  url.searchParams.set('title', '0');
  url.searchParams.set('quality', 'medium');
  if (forced) url.searchParams.set('multidraw', '0');
  console.log(name, url.href);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(broken?.failure === '404' && m.location().url.endsWith('/ipr-3d/' + broken.file) && /404/.test(m.text())))
      errors.push(m.text());
  });
  page.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (path.includes('/ipr-3d/')) requests.push(path.split('/').pop());
  });
  let blocked = 0;
  if (broken) {
    const { file } = broken;
    await page.route('**/ipr-3d/' + file, async route => {
      blocked++;
      if (broken.failure === '404') return route.fulfill({ status: 404 });
      const response = await route.fetch();
      const body = await response.body();
      body[body.length - 1] ^= 1;
      await route.fulfill({ response, body });
    });
  }
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await page.waitForFunction(() => window.game?.started);
  const fallback = await page.evaluate(() => {
    const { active, forced } = window.game.multiDrawFallback;
    return { active, forced };
  });
  assert.equal(fallback.forced, forced);
  if (forced) assert.ok(fallback.active);
  await clearWeather(page);
  await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    window.initialWorker = g.world.worker;
  }, date);
  await visit(page, border[0]);
  const shape = await snapshot(page);
  const views = {}, doors = {};
  for (const h of houses) {
    const active = name !== 'A' && h !== broken;
    assert.deepEqual([shape[h.key].near.some(m => m.ridge), shape[h.key].far.ridge], [active, active], h.name);
  }
  if (broken) assert.equal(blocked, 1);
  else {
    await walk(page, border);
    for (const h of houses) {
      await walk(page, h.path);
      doors[h.name] = await enter(page, h);
      await visit(page, h.path.at(-1));
      for (const [view, eye, target] of h.views) {
        const shots = await page.evaluate(render, { key: h.key, eye, target });
        for (const [level, { image, ...values }] of shots.entries()) {
          const label = `${h.name}-${view}-${level}`;
          writeFileSync(`${out}/${name}-${label}.jpg`, Buffer.from(image, 'base64'));
          views[label] = values;
        }
      }
    }
  }
  const keys = houses.map(h => h.key);
  const cold = requests.length;
  await visit(page, [2600, 700]);
  await page.waitForFunction(keys => keys.every(k => !window.game.world.tiles.has(k)), keys);
  await visit(page, border[0]);
  assert.ok(await page.evaluate(() => window.initialWorker === window.game.world.worker));
  assert.deepEqual(await snapshot(page), shape, 'Po návratu musí sedět oba LOD.');
  for (const h of houses) assert.equal(requests.filter(f => f === h.file).length, name === 'A' ? 0 : 1, h.file);
  assert.equal(requests.length, cold, 'Při návratu se nesmí znovu načíst doplněk ani katalog.');
  const result = { shape, views, doors, requests, fallback };
  writeFileSync(`${out}/${name}.json`, JSON.stringify(result, null, 2));
  await page.close();
  assert.deepEqual(errors, []);
  console.log('✓', name, requests);
  return result;
}

mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const a = await run(browser, 'A'), b = await run(browser, 'B');
  assert.deepEqual(b.doors, a.doors);
  for (const [label, v] of Object.entries(b.views)) {
    const base = a.views[label];
    assert.deepEqual(v.camera, base.camera, label);
    console.log(label, v.calls, v.tris - base.tris);
    assert.equal(v.calls, base.calls, label);
    assert.ok(v.tris - base.tris <= 2000, label);
  }
  for (const h of houses) {
    const fallback = await run(browser, 'bez-' + h.name, h);
    for (const other of houses) assert.deepEqual(fallback.shape[other.key], (other === h ? a : b).shape[other.key], other.name);
  }
} finally {
  await browser.close();
}
