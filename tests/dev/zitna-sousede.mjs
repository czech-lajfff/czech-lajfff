// Část #550. Pouze proti dočasné kopii podle docs/IPR-ZITNA-SOUSEDE.md (A = main).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const opt = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const mode = opt('mode') ?? 'davka';
const key = '1,2', ridge = [583.7, 64, 1135.5];
const ridges = process.argv.includes('--trojice') ? [ridge, [608.8, 66.5, 1129.4], [586.8, 64, 1106.9]] : [ridge];
if (process.argv.includes('--obnova')) await recovery();
else await checkIprBuildingBatch({
  label: 'zitna-sousede', tile: [1, 2], previous: [], routes: [], ridges,
  views: [
    ['ulice', [562, null, 1146], [583, 55, 1136]],
    ['vychod', [605, 72, 1156], [602.7, 62, 1136.8]],
    ['sever', [585, 73, 1104], [585, 61, 1121]],
    ['dvur', [599, 69, 1124], [596, 60, 1130]],
    ['lom', [601, 66, 1139], [602.65, 63.9, 1136.78]],
  ],
  async inspect(page) {
    const cameras = {};
    if (['main', 'davka'].includes(mode)) {
      const out = opt('out') ?? 'test-results/zitna-sousede';
      for (const [name, eye, look] of [
        ['vychod', [605, 72, 1156], [602.7, 62, 1136.8]],
        ['sever', [585, 73, 1104], [585, 61, 1121]],
        ['hreben', [601.8, 64.07, 1136.84], [602.65, 63.93, 1136.78]],
      ]) {
        for (const level of [0, 1]) {
          const label = name + '-' + level;
          const { image, matrix } = await page.evaluate(({ key, eye, look, level }) => {
            const g = window.game, b = g.buildings, r = g.renderer, cam = g.camera.clone();
            cam.position.set(...eye);
            cam.lookAt(...look);
            const end = b.doorEnd, id = b.lodTiles.find(t => t.key === key).ids[0];
            try {
              b.updateLod(cam.position, 1800, level ? 0 : end);
              if (b.lod[0].getVisibleAt(id) !== !!level || b.tiles.get(key).meshes.some(m => m.visible) === !!level) {
                throw new Error('Nevykresluje se vybraný LOD.');
              }
              r.render(g.scene, cam);
              return { image: r.domElement.toDataURL('image/jpeg', .94).split(',')[1],
                matrix: [...cam.matrixWorld.elements, ...cam.projectionMatrix.elements] };
            } finally { b.updateLod(g.camera.position, 1800, end); }
          }, { key, eye, look, level });
          writeFileSync(out + '/' + mode + '-' + label + '.jpg', Buffer.from(image, 'base64'));
          cameras[label] = matrix;
          if (level) assert.deepEqual(matrix, cameras[name + '-0']);
        }
      }
      if (opt('srovnat')) assert.deepEqual(cameras, JSON.parse(readFileSync(opt('srovnat'))).observation.cameras);
    }
    // Po odjezdu se musí vyměnit blízká dlaždice, nikoli celý svět nebo worker.
    const observation = await page.evaluate(async key => {
      const g = window.game, b = g.buildings, worker = g.world.worker;
      const before = b.tiles.get(key);
      const move = async (x, z) => {
        g.player.spawn(x, z, 0);
        g.rig.update = () => { g.camera.position.set(x, 75, z); g.camera.lookAt(x + 1, 45, z + 10); };
        const timeout = performance.now() + 90_000;
        do {
          await g.waitSim(.15);
          if (performance.now() > timeout) throw new Error('Dlaždice se nevyměnila.');
        } while (!g.world.measurementStatus(x, z, 600).ready);
      };
      await move(-1050, -180);
      if (b.tiles.has(key)) throw new Error('Blízká dlaždice zůstala po odjezdu.');
      await move(601, 1139);
      if (!b.tiles.has(key) || b.tiles.get(key) === before || worker !== g.world.worker) throw new Error('Návrat k Žitné selhal.');
      return { collision: g.collision.groundAt(568, 1134).y, exchanged: true };
    }, key);
    return { ...observation, cameras };
  },
});

// Bez zastavení hodin workeru. Před startem přesunout preload k domu,
// číst skutečnou geometrii bezprostředně po obou stranách výměny.
async function recovery() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await installIprLodProbe(page);
    const errors = [];
    let requests = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !(/503/.test(m.text()) && m.location().url.endsWith('/ipr-3d/t_1_2.bin'))) errors.push(m.text());
    });
    await page.route('**/ipr-3d/t_1_2.bin', async route => {
      console.log('Pokus o načtení 1/2:', ++requests);
      if (requests > 2) return route.continue();
      await new Promise(resolve => setTimeout(resolve, 1200));
      return route.fulfill({ status: 503 });
    });
    await page.addInitScript(({ key, ridges }) => {
      Object.defineProperty(window, 'game', { configurable: true, set(g) {
        Object.defineProperty(window, 'game', { value: g, configurable: true, writable: true });
        // Oba LOD musí být vyžádány už při výpadku, nikoli až po
        // zahřátí shaderů. Po startu udržet blízkou dlaždici načtenou.
        const preload = g.preload.bind(g), start = g.start.bind(g);
        g.preload = (_x, _z, progress) => {
          const pending = preload(585, 1118, progress);
          g.world.loadFar();
          return pending;
        };
        g.start = save => {
          start(save);
          g.player.spawn(585, 1118, 0);
          g.rig.target.copy(g.player.pos);
          g.rig.snap();
        };
        const b = g.buildings, upgrade = b.upgradeIpr.bind(b), worker = g.world.worker;
        function shape() {
          const meshes = b.tiles.get(key).meshes;
          const lod = b.lod[0], id = b.lodTiles.find(t => t.key === key).ids[0];
          const range = lod.getGeometryRangeAt(lod.getGeometryIdAt(id));
          function hit(ridge, raw, start, count) {
            const p = window.iprLodView(raw);
            for (let i = start; i < start + count; i++) {
              if (Math.hypot(p.getX(i) - ridge[0], p.getY(i) - ridge[1], p.getZ(i) - ridge[2]) < .08) return true;
            }
            return false;
          }
          return ridges.map(ridge => [
            meshes.some(m => hit(ridge, m.geometry.attributes.position, 0, m.geometry.attributes.position.count)),
            hit(ridge, lod.geometry.attributes.position, range.vertexStart, range.vertexCount),
          ]);
        }
        b.upgradeIpr = (tile, near, lod) => {
          if (tile !== key) return upgrade(tile, near, lod);
          const before = shape(), success = upgrade(tile, near, lod);
          window.zitna = { before, success, after: shape(), sameWorker: worker === g.world.worker };
          return success;
        };
      } });
    }, { key, ridges });
    await fixClock(page, [2026, 6, 15]);
    const url = gameUrl();
    url.searchParams.set('quality', 'medium');
    await page.goto(url.href);
    await checkRenderer(page);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60_000 * T });
    await startGame(page);
    await page.waitForFunction(() => window.zitna, null, { timeout: 30_000 }).catch(error => {
      console.error('Chyby před výměnou:', errors);
      throw error;
    });
    const result = await page.evaluate(() => window.zitna);
    console.log(describe(browser), requests, result);
    assert.deepEqual(result, { before: ridges.map(() => [false, false]), success: true,
      after: ridges.map(() => [true, true]), sameWorker: true });
    assert.equal(requests, 3);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
