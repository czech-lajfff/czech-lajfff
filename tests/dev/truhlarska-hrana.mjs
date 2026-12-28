// Pouze proti izolovanému Vite v kopii z git archive. Postup a vstup C:
// docs/IPR-TRUHLARSKA-HRANA.md. Žádné zápisy do registru, dat či workeru.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, describe, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';

const opt = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const read = path => JSON.parse(readFileSync(path));
const variant = opt('variant'),
  fault = opt('fault'),
  out = opt('out');
const { variants, plan } = read(opt('report'));
const key = '1,-1',
  file = '/ipr-3d/t_1_-1.bin';
assert.ok(['A', 'C', 'B'].includes(variant));
if (fault) assert.ok(variant === 'B' && ['404', 'hash', '503'].includes(fault));
if (opt('serve')) await serve();
else {
  mkdirSync(out, { recursive: true });
  const browser = await launchBrowser();
  try {
    await measure(browser);
  } finally {
    await browser.close();
  }
}

async function serve() {
  assert.ok(!existsSync('.git') && existsSync('src/world/worldWorker.ts'), 'Nutná dočasná kopie.');
  const { createServer } = await import('vite');
  const overlay = name => readFileSync(join(opt('trial'), name));
  const plugin = {
    name: 'pokus-hrana',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = ['manifest.json', 'osm-links.json', 't_1_-1.bin'].find(n => req.url === '/data/ipr-3d/' + n);
        if (!name) return next();
        res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
        res.end(overlay(name));
      });
    },
    load(id) {
      if (id.endsWith('/src/data/iprBuildingTiles.json')) return overlay('iprBuildingTiles.json').toString();
    },
    transform(code, id) {
      if (variant !== 'B' || !id.split('?')[0].endsWith('/src/world/worldWorker.ts')) return;
      const call = 'return buildLodGeometry(list, height, true, roofs,';
      assert.equal(code.split(call).length, 2);
      const replace = 'return buildLodGeometry(applyPlan(list, roofs, ' + JSON.stringify(plan) + '), height, true, roofs,';
      return (
        "import { applyPlan } from '/tools/ipr-3d/truhlarska-hrana.mjs';\n" +
        code.replace(call, replace) +
        '\n' +
        readFileSync(opt('probe'), 'utf8')
      );
    },
  };
  const server = await createServer({
    plugins: variant === 'A' ? [] : [plugin],
    optimizeDeps: { include: ['three/src/extras/Earcut.js'] },
    cacheDir: '.vite-' + variant,
    server: { host: '127.0.0.1', port: Number(opt('serve')), strictPort: true },
  });
  await server.listen();
  server.printUrls();
}

// Odečet před odjezdem i po návratu. Lokální indexy BatchedMesh bez
// posunu ostatními dlaždicemi. U LOD0 zpět zdroj dynamické přípony.
async function geometry(key) {
  const b = window.game.buildings,
    tile = b.tiles.get(key),
    lod = b.lod[0];
  const hash = async data => {
    const bytes = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('');
  };
  const near = [];
  for (const { geometry: g } of tile.meshes) {
    const detail = tile.details.find(d => d.geo === g)?.near;
    const idx = g.index.array.slice();
    if (detail) idx.set(detail.source, detail.start);
    near.push([await hash(g.getAttribute('position').array), await hash(idx)]);
  }
  const id = b.lodTiles.find(t => t.key === key).ids[0];
  const range = lod.getGeometryRangeAt(lod.getGeometryIdAt(id));
  const { vertexStart: v, vertexCount: vertices, indexStart: i, indexCount: indices } = range;
  const pos = window.iprLodSlice(lod.geometry.getAttribute('position'), v, vertices);
  const local = Uint32Array.from(lod.geometry.index.array.subarray(i, i + indices), j => j - v);
  return { near, far: [await hash(pos), await hash(local)], vertices, indices };
}

function frame({ key, camera, steps }) {
  const { renderer: r, buildings: b, camera: c, scene } = window.game;
  const { meshes } = b.tiles.get(key),
    far = b.lod[0],
    id = b.lodTiles.find(t => t.key === key).ids[0];
  const eye = c.position.clone(),
    rotation = c.quaternion.clone();
  try {
    c.position.fromArray(camera[0]);
    c.lookAt(...camera[1]);
    // Liší se pouze bod pro výběr LOD, ne renderovací kamera.
    const selector = c.position.clone();
    if (steps === 16) selector.y = b.doorEnd + 100;
    if (steps === 8) selector.set(500 - b.doorEnd + 14, 32, -250);
    b.updateLod(selector, 1800, b.doorEnd);
    const visibility = [meshes.some(m => m.visible), far.getVisibleAt(id)];
    const blend = b.activeDoors.find(d => d.key === key)?.steps;
    r.render(scene, c);
    const { calls, triangles } = r.info.render;
    const png = r.domElement.toDataURL().split(',')[1];
    for (const m of meshes) m.visible = false;
    far.setVisibleAt(id, false);
    r.render(scene, c);
    return { visibility, blend, png, calls: calls - r.info.render.calls, triangles: triangles - r.info.render.triangles };
  } finally {
    c.position.copy(eye);
    c.quaternion.copy(rotation);
    b.updateLod(eye, 1800, b.doorEnd);
  }
}

async function measure(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await installIprLodProbe(page);
  const name = [variant, fault].filter(Boolean).join('-');
  const result = { browser: describe(browser), statuses: [], geometry: [], frames: {} };
  const baseline = variant !== 'A' && read(join(out, 'A.json'));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    if (['404', '503'].includes(fault) && m.location().url.endsWith(file) && m.text().includes(fault)) return;
    errors.push(m.text());
  });
  page.on('response', r => {
    if (r.url().endsWith(file)) result.statuses.push(r.status());
  });
  if (fault === '503')
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (msg, ...args) {
        if (msg.t === 'init') send.call(this, { t: 'iprProbe', action: 'hold' });
        return send.call(this, msg, ...args);
      };
    });
  if (fault)
    await page.route(
      '**' + file,
      async route => {
        if (fault !== 'hash') return route.fulfill({ status: Number(fault), body: '' });
        const response = await route.fetch(),
          body = await response.body();
        body[body.length - 1] ^= 1;
        await route.fulfill({ response, body });
      },
      { times: 1 }
    );
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 * T });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  result.renderer = await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60000 * T });
  await until(() => window.game?.started);
  await clearWeather(page);
  result.fallback = await page.evaluate(() => {
    const g = window.game;
    window.firstWorker = g.world.worker;
    g.time.setDate(2026, 6, 15);
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    return g.multiDrawFallback.active;
  });
  const jump = (x, z) =>
    page.evaluate(
      ([x, z]) => {
        const g = window.game;
        g.player.spawn(x, z, 0);
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
      },
      [x, z]
    );
  async function check(v) {
    await waitForBudgetTiles(page);
    await until(
      ([key, n]) => {
        const { world, buildings: b } = window.game;
        if (!world.lodDone || world.iprQueue.size || !b.tiles.has(key)) return false;
        const m = b.lod[0],
          id = b.lodTiles.find(t => t.key === key).ids[0];
        return m.getGeometryRangeAt(m.getGeometryIdAt(id)).indexCount === n;
      },
      [key, variants[v].shape.indices]
    );
    const actual = await page.evaluate(geometry, key);
    const expected = structuredClone(variants[v].shape);
    // Odlišné poslední bity pozic mimo řadu už v A (#706, Firefox 142).
    if (engine === 'firefox') {
      assert.equal(expected.near[2][0], 'f0fa9ca65c8a8e41cb17b1838989ab5afb76a91abeae94395dfb7d3ebc7eacf7');
      expected.near[2][0] = '1ebb1a25c9c351258b1847edada3097d02dc282283e13f02bd445488842c0089';
    }
    assert.deepEqual(actual, expected);
    assert.ok(await page.evaluate(() => window.game.world.worker === window.firstWorker));
    result.geometry.push({ v, actual });
    console.log(name, v, actual.vertices, actual.indices);
  }
  await jump(561, -279.9);
  await check(fault ? 'A' : variant);
  if (fault === '503') {
    assert.deepEqual(result.statuses, [503]);
    await page.evaluate(() => window.firstWorker.postMessage({ t: 'iprProbe', action: 'release' }));
    await check('B');
  }
  const cameras = {
    lom: [
      [574, 28, -274],
      [568.05, 16, -267.2],
    ],
    okraj: [
      [578, 22, -267],
      [573.1, 14, -260.2],
    ],
    rada: [
      [568, 49, -307],
      [577, 15, -275],
    ],
  };
  if (!fault)
    for (const [light, h] of [
      ['den', 13],
      ['noc', 22],
    ]) {
      await page.evaluate(h => {
        window.game.time.seconds = h * 3600;
      }, h);
      await until(h => {
        const n = window.game.buildings.night.value;
        return h === 22 ? n > 0.7 : n < 0.05;
      }, h);
      for (const [view, camera] of Object.entries(cameras))
        for (const steps of [0, 8, 16]) {
          const tag = [light, view, steps].join('-');
          const { png, ...counts } = await page.evaluate(frame, { key, camera, steps });
          assert.deepEqual(counts.visibility, [steps !== 16, steps !== 0]);
          if (steps === 8) assert.equal(counts.blend, 8);
          if (baseline) {
            const prev = baseline.frames[tag];
            assert.equal(counts.calls, prev.calls);
            assert.ok(counts.triangles - prev.triangles <= 2000);
          }
          result.frames[tag] = counts;
          writeFileSync(join(out, name + '-' + tag + '.png'), Buffer.from(png, 'base64'));
        }
    }
  await jump(-1650, -117);
  await until(k => !window.game.world.tiles.has(k) && !window.game.buildings.tiles.has(k), key);
  await jump(561, -279.9);
  await check(['404', 'hash'].includes(fault) ? 'A' : variant);
  const statuses = { 404: [404], 503: [503, 200], hash: [200] };
  assert.deepEqual(result.statuses, statuses[fault] ?? (variant === 'A' ? [] : [200]));
  assert.deepEqual(errors, []);
  writeFileSync(join(out, name + '.json'), JSON.stringify(result, null, 2));
  console.log('Ověřeno', result.browser, name, result.statuses);
}
