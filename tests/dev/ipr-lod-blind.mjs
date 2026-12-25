// Stejná kamera a pixely jako v #663. Po vydání se plná sonda spustí automaticky.
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { installRidgeProbe } from './lib/ipr-ridge.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const before = process.argv.includes('--pred');
const recovery = process.argv.includes('--obnova');
const out = option('out') ?? 'test-results/ipr-lod-blind';
const comparison = option('srovnat');
const key = '-2,-1';
const trial = before || recovery || comparison || process.argv.includes('--strechy') || Object.hasOwn(iprRidges, key);
const file = '/ipr-3d/t_-2_-1.bin';
const ridges = [[-744, 29.6, -395.2], [-755.97, 29.5, -410.59]];
const samples = { dark: [570, 280], wall: [628, 280], bright: [945, 273] };
const mean = rgb => rgb.reduce((sum, channel) => sum + channel, 0) / rgb.length;
const diff = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
const savePng = (name, data) => writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));

mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  await check();
} finally {
  await browser.close();
}

async function check() {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await installIprLodProbe(page);
  await installRidgeProbe(page);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  page.on('console', m => {
    if (m.type() === 'error' && !(recovery && m.location().url.endsWith(file) && m.text().includes('503'))) {
      errors.push(m.text());
      console.error(m.text());
    }
  });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 * T });
  await page.addInitScript(recovery => {
    if (recovery) {
      // Využívá zarážku z ipr-cache.mjs. Časovač dalšího pokusu spustí až po odečtu fallbacku.
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.t === 'init') post.call(this, { t: 'iprProbe', action: 'hold' });
        return post.call(this, message, ...args);
      };
    }
    window.lodState = key => {
      const { world } = window.game;
      const { mesh, id, range } = window.iprLodBlock(key);
      const color = mesh.geometry.attributes.color;
      let blind = 0;
      if (color.itemSize === 4) for (let i = range.vertexStart; i < range.vertexStart + range.vertexCount; i++) {
        if (color.getW(i) === 0) blind++;
      }
      return { id, indices: range.indexCount, blind, itemSize: color.itemSize, colorBytes: color.array.byteLength,
        capacity: color.count, sameWorker: world.worker === window.fallbackWorker };
    };
  }, recovery);
  let requests = 0;
  if (recovery) await page.route(`**${file}`, route => {
    console.log('Požadavek na zkušební D5', requests + 1);
    if (++requests === 1) return route.fulfill({ status: 503, body: '' });
    return route.continue();
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  console.log('Hra spuštěna');
  if (!trial) {
    const issued = Object.entries(iprRidges).filter(([tile]) => tile !== key);
    await until(issued => {
      const { world } = window.game;
      if (!world.lodDone || world.iprQueue.size) return false;
      return issued.every(([tile, ridges]) => {
        const { mesh, range } = window.iprLodBlock(tile);
        return ridges.every(ridge => window.iprHasRidge(mesh.geometry, range, ridge));
      });
    }, issued);
    const batches = await page.evaluate(tiles => tiles.map(tile => window.lodState(tile)), [key, ...issued.map(([tile]) => tile)]);
    assert.ok(batches.every(b => b.itemSize === 4), 'Vydané LOD1 používá čtyřsložkovou barvu.');
    assert.equal(batches[0].blind, 0, 'Bez D5 nemá Klárov slepé výplně IPR.');
    assert.ok(batches.slice(1).some(b => b.blind > 0), 'Vydané střechy používají příznak slepých výplní.');
    assert.deepEqual(errors, []);
    console.log('Vydané střechy LOD1', JSON.stringify(batches));
    return;
  }
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(-762, -399, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.rig.update = () => {
      g.camera.position.set(-771, 27.4, -431.8);
      g.camera.lookAt(-763.5, 23.5, -421.4);
    };
    g.player.avatar.root.visible = false;
    g.time.paused = true;
  });
  let fallback;
  if (recovery) {
    await until(key => {
      const { world, buildings } = window.game;
      return world.lodDone && !world.pendingApply && buildings.tiles.has(key) && buildings.lodTiles.some(t => t.key === key);
    }, key);
    assert.equal(requests, 1, 'Pokus obnovy musí počkat na odečet fallbacku.');
    fallback = await page.evaluate(key => {
      const worker = window.fallbackWorker = window.game.world.worker;
      const state = window.lodState(key);
      worker.postMessage({ t: 'iprProbe', action: 'release' });
      return state;
    }, key);
  }
  await until(({ key, ridges }) => {
    const { world, terrain, buildings } = window.game;
    const near = buildings.tiles.get(key)?.meshes;
    if (!world.isAreaLoaded(-762, -399, 600) || !world.lodDone || world.pendingApply || world.iprQueue.size || terrain.uploading || !near) return false;
    const { mesh: block, range } = window.iprLodBlock(key);
    const has = window.iprHasRidge;
    return ridges.every(ridge => near.some(m => has(m.geometry, null, ridge)) && has(block.geometry, range, ridge));
  }, { key, ridges });
  const batch = await page.evaluate(key => window.lodState(key), key);
  if (!before) assert.ok(batch.itemSize === 4 && batch.blind > 0);
  if (recovery) {
    assert.ok(fallback && requests === 2, `503 a následný požadavek: ${requests}`);
    assert.equal(fallback.id, batch.id);
    assert.equal(fallback.blind, 0);
    assert.ok(batch.indices > fallback.indices && batch.sameWorker);
  }
  console.log('Dávka', JSON.stringify({ fallback, batch, requests }));

  const frames = {};
  for (const [light, hour] of [['den', 13], ['noc', 22]]) {
    await page.evaluate(hour => { window.game.time.seconds = hour * 3600; }, hour);
    await until(night => night ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, light === 'noc');
    for (const mode of ['lod0', 'lod1', 'prolnuti']) {
      const { png, ...observation } = await page.evaluate(({ key, mode, samples }) => {
        const g = window.game, b = g.buildings, c = g.camera, r = g.renderer;
        c.position.set(-771, 27.4, -431.8);
        c.lookAt(-763.5, 23.5, -421.4);
        c.updateMatrixWorld(true);
        const tile = b.tiles.get(key);
        const { rect } = g.world.tiles.get(key);
        const lodCamera = c.position.clone();
        if (mode === 'lod1') lodCamera.y = b.doorEnd + 100;
        if (mode === 'prolnuti') lodCamera.set(rect.minX - b.doorEnd + 14, 32, (rect.minZ + rect.maxZ) / 2);
        b.updateLod(lodCamera, 1800, b.doorEnd);
        const near = tile.meshes.some(m => m.visible), far = window.iprLodBlock(key).visible;
        const blend = b.activeDoors.find(d => d.key === key)?.steps ?? null;
        r.render(g.scene, c);
        const canvas = r.domElement, gl = r.getContext(), pixels = new Uint8Array(8);
        const rgb = Object.fromEntries(Object.entries(samples).map(([label, [x, y]]) => {
          gl.readPixels(x, canvas.height - 1 - y, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          return [label, [[...pixels.slice(0, 3)], [...pixels.slice(4, 7)]]];
        }));
        return { png: canvas.toDataURL('image/png').split(',')[1], near, far, blend, rgb };
      }, { key, mode, samples });
      assert.deepEqual([observation.near, observation.far], [mode !== 'lod1', mode !== 'lod0']);
      if (mode === 'prolnuti') assert.equal(observation.blend, 8);
      const { dark, bright, wall } = observation.rgb;
      // Druhý sousední pixel prolnutí kreslí LOD1, první LOD0.
      for (let i = 0; i < 2; i++) {
        if (before && light === 'noc' && (mode === 'lod1' || (mode === 'prolnuti' && i === 1))) {
          assert.ok(mean(dark[i]) < mean(wall[i]) - 35, `${mode}: původní tmavé okno`);
          assert.ok(mean(bright[i]) > mean(wall[i]) + 55, `${mode}: původní svítící okno`);
        } else {
          assert.ok(diff(dark[i], wall[i]) <= 12, `${light} ${mode}: ${JSON.stringify(observation.rgb)}`);
          assert.ok(diff(bright[i], wall[i]) <= 12, `${light} ${mode}: ${JSON.stringify(observation.rgb)}`);
        }
      }
      const name = `${light}-${mode}`;
      frames[name] = observation;
      savePng(name, png);
      console.log(name, JSON.stringify(observation));
    }
  }

  // Protilehlý chodník, kamera kolmo na západní fasádu čp. 610, výřez pod okapem.
  const facade = await page.evaluate(() => {
    const g = window.game, b = g.buildings, c = g.camera, r = g.renderer;
    c.position.set(-777.3, 17, -402.5);
    c.lookAt(-765.65, 17, -411.9);
    c.updateMatrixWorld(true);
    b.updateLod(c.position.clone().setY(b.doorEnd + 100), 1800, b.doorEnd);
    if (!window.iprLodBlock('-2,-1').visible) throw new Error('Západní fasáda musí být v LOD1.');
    const gl = r.getContext(), canvas = r.domElement;
    const read = lit => {
      b.lit.value.x = lit;
      r.render(g.scene, c);
      const pixels = new Uint8Array(400 * 225 * 4);
      gl.readPixels(440, canvas.height - 475, 400, 225, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const value = b.lit.value.x, dark = read(0), lit = read(1);
    b.lit.value.x = value;
    let windows = 0;
    for (let i = 0; i < lit.length; i += 4) if (lit[i] - dark[i] > 45 && lit[i + 1] - dark[i + 1] > 35) windows++;
    return { windows, png: canvas.toDataURL('image/png').split(',')[1] };
  });
  assert.ok(facade.windows > 1500, `Pod okapem se musí prokazatelně rozsvítit okna: ${facade.windows} px`);
  savePng('noc-fasada', facade.png);
  if (comparison) {
    const reference = JSON.parse(readFileSync(comparison, 'utf8'));
    for (const [name, { rgb }] of Object.entries(frames)) for (let i = 0; i < 2; i++) {
      assert.ok(diff(rgb.wall[i], reference.frames[name].rgb.wall[i]) <= 3, `${name}: omítka a odraz ulic se zachovají.`);
    }
    assert.equal(facade.windows, reference.windows, 'Změna počtu rozsvícených pixelů na běžném průčelí.');
  }
  writeFileSync(join(out, 'sonda.json'), JSON.stringify({ fallback, batch, requests, frames, windows: facade.windows }, null, 2) + '\n');
  console.log('Rozsvícené pixely pod okapem', facade.windows);
  assert.deepEqual(errors, []);
}
