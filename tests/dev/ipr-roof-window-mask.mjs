// Vydaná D4; --pokus pouze proti dočasné sestavě z #697. Postup A/B: docs/IPR-OKNA-KRYTINA.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const opt = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const trial = process.argv.includes('--pokus'), before = process.argv.includes('--pred');
const out = opt('out') ?? 'test-results/ipr-roof-window-mask';
const status = Number(opt('chyba') ?? 0);
assert.ok([0, 404, 503].includes(status));
const site = trial ? {
  tile: [-1, 1], spawn: [-418, 843], box: [-464, -432, 826, 844, 24.17], count: 7,
  views: [
    ['sever', [-451, 29, 817], [-448, 26, 829], [608, 199]],
    ['jih', [-445, 29, 852], [-448, 26, 841], [357, 254]],
    ['fasada', [-424, 18, 830], [-433.55, 18, 831.85]],
  ],
} : {
  tile: [-1, 0], spawn: [-20, 375.5], box: [-54, -29, 364, 389, 22.2], count: 3,
  views: [
    ['strecha', [-34, 32, 370], [-41, 27, 376], [501, 410]],
    ['fasada', [-34, 17, 391], [-41.3, 17, 384.3]],
  ],
};
const key = site.tile.join(','), path = '/ipr-3d/' + tileFile(...site.tile);

// Skutečné indexy, nikoli nevyužitá rezerva BatchedMesh. V detailu se kontroluje
// stejná krytina přes aFac, v LOD1 povolení oken na všech třech vrcholech.
function geometry({ key, box: [west, east, north, south, low] }) {
  const b = window.game.buildings, batch = b.lod[0];
  const id = b.lodTiles.find(t => t.key === key).ids[0];
  const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(id));
  function read(g, start = 0, count = g.index.count) {
    const { position: p, normal, color, aFac } = g.attributes;
    const result = [];
    for (let i = start; i < start + count; i += 3) {
      const ids = g.index.array.subarray(i, i + 3);
      const y = Math.abs(normal.getY(ids[0]));
      if (!y || y >= .3) continue;
      const points = Array.from(ids, v => [p.getX(v), p.getY(v), p.getZ(v)]);
      if (!points.every(([x, y, z]) => x >= west && x <= east && z >= north && z <= south && y >= low)) continue;
      result.push({ points, flags: Array.from(ids, v => aFac ? aFac.getZ(v) : color.getW(v)) });
    }
    return result;
  }
  const g = batch.geometry, meshes = b.tiles.get(key).meshes;
  if (!meshes.some(m => m.geometry.index.count)) throw new Error('Prázdný detail ' + key);
  return { near: meshes.flatMap(m => read(m.geometry)),
    far: read(g, range.indexStart, range.indexCount), indices: range.indexCount,
    colorBytes: g.attributes.color.array.byteLength, components: g.attributes.color.itemSize };
}

// Volíme práh LOD, ne polohu oka. Shodné pixely změříme bez pohybu hry i světel.
function frame({ key, view: [name, eye, target, sample], level, strips }) {
  const g = window.game, b = g.buildings, r = g.renderer, cam = g.camera.clone();
  const tile = b.tiles.get(key), end = b.doorEnd, light = b.lit.value.x, darkness = b.night.value;
  cam.position.set(...eye);
  cam.lookAt(...target);
  cam.near = .3;
  cam.far = 5000;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  try {
    const d = b.tileDist(tile.tx, tile.tz, cam.position);
    b.updateLod(cam.position, 1800, level === 'lod0' ? end : level === 'lod1' ? 0 : d + 14);
    const near = tile.meshes.some(m => m.visible);
    const far = b.lod[0].getVisibleAt(b.lodTiles.find(t => t.key === key).ids[0]);
    const blend = b.activeDoors.find(t => t.key === key)?.steps;
    r.render(g.scene, cam);
    const canvas = r.domElement, { width, height } = canvas;
    const image = canvas.toDataURL('image/png').split(',')[1];
    const camera = [...cam.matrixWorld.elements, ...cam.projectionMatrix.elements];
    const read = lit => {
      b.lit.value.x = lit;
      r.render(g.scene, cam);
      const gl = r.getContext(), pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const off = read(0), on = read(1);
    const lit = i => on[i] - off[i] > 45 && on[i + 1] - off[i + 1] > 35;
    let windows = 0, lodWindows = 0, reflected = 0, pixel;
    if (name === 'fasada') {
      // Uprostřed průčelí pod okapem. V LOD1 mimo sklo mění uNight pouze odraz ulic.
      b.night.value = 0;
      const noBounce = read(0);
      for (let y = 290; y < 430; y++) for (let x = 490; x < 790; x++) {
        const i = 4 * (y * width + x);
        const pane = lit(i);
        if (pane) windows++;
        // SCREEN_DOOR: při 8/16 má LOD1 právě sudé x+y (počátek WebGL vlevo dole).
        // LOD0 má vlastní osvětlení lampami, jeho jas do odrazu LOD1 nepočítat.
        if (level === 'lod0' || (level === 'prolnuti' && (x + y) % 2)) continue;
        if (pane) lodWindows++;
        else if (off[i] > noBounce[i] + 2 && off[i + 1] > noBounce[i + 1]) reflected++;
      }
    } else {
      // Tentýž pixel je v polovině prolnutí v LOD1. Kontrola i zhasnutého skla.
      const [x, y] = sample, offset = 4 * ((height - 1 - y) * width + x);
      pixel = [off, on].map(rgb => [...rgb.subarray(offset, offset + 3)]);
      // Mřížka z #697: počet vzorků v projekci, ne počet různých nebo nezakrytých pixelů.
      for (const { points } of strips) {
        const [a, b, c] = points.map(p => cam.position.clone().set(...p));
        if (b.clone().sub(a).cross(c.clone().sub(a)).dot(cam.position.clone().sub(a)) <= 0) continue;
        for (let j = 1; j < 20; j++) for (let k = 1; j + k < 20; k++) {
          const p = a.clone().multiplyScalar(20 - j - k).addScaledVector(b, j).addScaledVector(c, k).divideScalar(20).project(cam);
          const x = Math.floor((1 + p.x) * width / 2), y = Math.floor((1 + p.y) * height / 2);
          if (x >= 0 && x < width && y >= 0 && y < height && lit(4 * (y * width + x))) windows++;
        }
      }
    }
    return { image, camera, near, far, blend, windows, lodWindows, reflected, pixel };
  } finally {
    b.night.value = darkness;
    b.lit.value.x = light;
    b.updateLod(g.camera.position, 1800, end);
  }
}

async function measure(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(status && m.location().url.endsWith(path) && m.text().includes(String(status)))) errors.push(m.text());
  });
  let requests = 0, worker;
  if (status) await page.route('**' + path, async route => {
    if (++requests > 1) return route.continue();
    if (status === 503) {
      // Zarážka #697 jen v paměti workeru, ať stihneme zkontrolovat náhradu.
      worker = page.workers().find(w => w.url().includes('worldWorker'));
      await worker.evaluate(() => {
        const timer = self.setTimeout.bind(self);
        self.setTimeout = (fn, delay, ...args) => {
          if (delay !== 1500) return timer(fn, delay, ...args);
          self.setTimeout = timer;
          self.releaseRetry = () => timer(fn, delay, ...args);
          return 0;
        };
      });
    }
    await route.fulfill({ status, body: '' });
  });
  const url = gameUrl(), timeout = 60_000 * T;
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { timeout });
  await page.waitForFunction(() => window.game?.started, undefined, { timeout });
  await clearWeather(page);
  const mode = await page.evaluate(([x, z]) => {
    const g = window.game, { active, forced } = g.multiDrawFallback;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    return { active, forced };
  }, site.spawn);
  assert.equal(mode.forced, url.searchParams.get('multidraw') === '0');
  if (mode.forced) assert.ok(mode.active);
  await waitForBudgetTiles(page);
  const inspect = () => page.evaluate(geometry, { key, box: site.box });
  let fallback;
  if (status) {
    fallback = await inspect();
    assert.equal(requests, 1);
    assert.deepEqual([fallback.near, fallback.far], [[], []]);
    assert.ok(fallback.indices > 0);
    if (status === 503) {
      await page.evaluate(key => {
        const b = window.game.buildings;
        window.oldTile = b.tiles.get(key);
        window.oldBatch = b.lod[0];
      }, key);
      await worker.evaluate(() => self.releaseRetry());
      await page.waitForFunction(key => {
        const { buildings: b, world } = window.game;
        return b.tiles.has(key) && b.tiles.get(key) !== window.oldTile && b.lod[0] === window.oldBatch && !world.iprQueue.size;
      }, key, { timeout });
      assert.equal(requests, 2);
    }
  }
  const batch = await inspect();
  console.log(mode, requests, batch.indices, batch.colorBytes, batch.near.length, batch.far.length);
  const frames = {};
  if (status !== 404) {
    assert.equal(batch.components, 4);
    assert.equal(batch.far.length, site.count);
    assert.deepEqual(batch.near.map(t => t.points), batch.far.map(t => t.points));
    assert.ok(batch.near.every(t => t.flags.every(f => f >= 5000 && f <= 5003)));
    assert.ok(batch.far.every(t => t.flags.every(f => f === Number(before))));
    for (const [label, hour] of [['den', 13], ['noc', 22]]) {
      const night = hour === 22;
      await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
      await page.waitForFunction(n => n ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, night);
      for (const view of site.views) for (const level of ['lod0', 'prolnuti', 'lod1']) {
        const id = [view[0], label, level].join('-');
        const { image, ...data } = await page.evaluate(frame, { key, view, level, strips: batch.far });
        writeFileSync(out + '/' + id + '.png', Buffer.from(image, 'base64'));
        frames[id] = data;
        console.log(id, data.windows, data.reflected);
        assert.deepEqual([data.near, data.far], [level !== 'lod1', level !== 'lod0']);
        if (level === 'prolnuti') assert.equal(data.blend, 8);
        if (!night) assert.equal(data.windows, 0);
        else if (view[0] === 'fasada') {
          assert.ok(data.windows > 500, id);
          if (level !== 'lod0') {
            assert.ok(data.reflected > 500 && data.lodWindows > 500, id);
            assert.equal(data.reflected + data.lodWindows, level === 'lod1' ? 42000 : 21000, id);
          }
        } else if (level === 'lod0') assert.equal(data.windows, 0, id);
        else {
          const [off, on] = data.pixel;
          if (before) assert.ok(data.windows > 0 && off[0] < 15 && on[0] > 150, id);
          else {
            assert.equal(data.windows, 0, id);
            assert.deepEqual(off, on);
            assert.ok(off[0] > 30 && off[0] < 100, id);
          }
        }
      }
    }
  }
  assert.deepEqual(errors, []);
  writeFileSync(out + '/sonda.json', JSON.stringify({ mode, requests, fallback, batch, frames }, null, 2));
  if (opt('srovnat')) {
    const a = JSON.parse(readFileSync(opt('srovnat')));
    assert.deepEqual(mode, a.mode);
    assert.deepEqual(batch.near, a.batch.near);
    assert.equal(batch.indices, a.batch.indices);
    if (!status) assert.equal(batch.colorBytes, a.batch.colorBytes);
    for (const [id, data] of Object.entries(frames)) {
      const ref = a.frames[id];
      assert.deepEqual(data.camera, ref.camera);
      if (id.includes('-den-') && data.pixel) {
        assert.ok(data.pixel[0].every((v, i) => Math.abs(v - ref.pixel[0][i]) <= 3), id);
      }
      if (id.startsWith('fasada-')) {
        assert.equal(data.windows, ref.windows);
        assert.equal(data.lodWindows, ref.lodWindows);
        assert.equal(data.reflected, ref.reflected);
      }
    }
  }
}

mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  console.log(describe(browser));
  await measure(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
} finally {
  await browser.close();
}
