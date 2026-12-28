// D6 je v katalogu. Pro srovnání se stavem před vydáním použít --mode=main.
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const opt = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const out = opt('out') ?? 'test-results/ipr-strahov-okna', key = '-5,0';
const before = process.argv.includes('--pred'), forced = process.argv.includes('--no-multidraw');
const mode = opt('mode') ?? 'davka';
mkdirSync(out, { recursive: true });

// Čelní pohled zvenku na hranu od severního k východnímu rohu, 128 pixelů na metr.
// Souřadnice u je stejný světový průmět jako v makeLodMaterial.
function capture({ key, level, night }) {
  const g = window.game, b = g.buildings, r = g.renderer, c = g.camera.clone();
  const tile = b.tiles.get(key);
  const a = [-2174.5, 158.3], dx = 5.7, dz = 7.2, length = Math.hypot(dx, dz);
  const nx = dz / length, nz = -dx / length, x = a[0] + dx / 2, z = a[1] + dz / 2;
  const u = x * nz - z * nx, y = 107.25;
  c.fov = 90; c.near = .1; c.far = 5000; c.updateProjectionMatrix();
  c.position.set(x + 2.8125 * nx, y, z + 2.8125 * nz);
  c.lookAt(x, y, z);
  const auto = r.shadowMap.autoUpdate, end = b.doorEnd, light = b.lit.value.x;
  try {
    r.shadowMap.autoUpdate = false;
    b.updateLod(c.position, 1800, level === 'lod0' ? end : level === 'lod1' ? 0 : b.tileDist(-5, 0, c.position) + 14);
    const gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const column = offset => {
      const col = new Uint8Array(4 * h);
      gl.readPixels(Math.floor(w / 2 + offset * h / 5.625), 0, 1, h, gl.RGBA, gl.UNSIGNED_BYTE, col);
      return Array.from({ length: h }, (_, i) => Array.from(col.subarray(i * 4, i * 4 + 3)));
    };
    const draw = on => {
      b.lit.value.x = on;
      r.render(g.scene, c);
      return [392, 393, 394].map(i => column((i + .5) * 3.1 - u));
    };
    r.render(g.scene, c);
    const off = draw(0), plaster = column(394 * 3.1 - u), on = night ? draw(1) : off;
    const at = v => Math.floor(h / 2 + (v - y) * h / 5.625);
    const samples = off.map((col, i) => {
      const lit = on[i], changed = col.map((rgb, j) => Math.max(...rgb.map((v, k) => Math.abs(v - lit[j][k]))) > 50);
      const count = (lo, hi) => changed.slice(at(lo), at(hi)).filter(Boolean).length;
      return { top: count(109.35, 109.85), full: count(106, 108.2), above: count(109.61, 110),
        dark: col[at(109.56)], bright: lit[at(109.56)], lower: lit[at(107.1)], wall: plaster[at(109.56)] };
    });
    return { samples, w, h, matrix: [...c.matrixWorld.elements, ...c.projectionMatrix.elements],
      near: tile.meshes.some(m => m.visible), far: window.iprLodBlock(key).visible,
      steps: b.activeDoors.find(d => d.key === key)?.steps,
      image: r.domElement.toDataURL('image/jpeg', .94).split(',')[1] };
  } finally {
    r.shadowMap.autoUpdate = auto;
    b.lit.value.x = light;
    b.updateLod(g.camera.position, 1800, end);
  }
}

const diff = (a, b) => Math.max(...a.map((v, k) => Math.abs(v - b[k])));
function checkRows(frames) {
  const prior = opt('ab') && JSON.parse(readFileSync(opt('ab'))).observation;
  for (const [name, frame] of Object.entries(frames)) {
    if (prior) assert.deepEqual(frame.matrix, prior[name].matrix);
    for (const [i, sample] of frame.samples.entries()) {
      if (prior && (name.startsWith('den') || name === 'noc-lod0')) assert.deepEqual(sample, prior[name].samples[i]);
      if (!name.startsWith('noc')) continue;
      assert.equal(sample.above, 0);
      if (name === 'noc-lod0') {
        assert.equal(sample.top, 0);
        continue;
      }
      const blend = name === 'noc-prolnuti';
      assert.ok(Math.abs(sample.full - (blend ? 126.5 : 253)) <= 1, 'Celá řada musí zůstat viditelná.');
      if (prior) assert.deepEqual(sample.lower, prior[name].samples[i].lower);
      if (before) assert.ok(Math.abs(sample.top - (blend ? 5.5 : 11)) <= .5, 'Původní proužek se musí reprodukovat.');
      else assert.equal(sample.top, 0);
      if (!blend) {
        const dark = diff(sample.dark, sample.wall), lit = diff(sample.bright, sample.wall);
        assert.ok(before ? dark > 45 && lit > 90 : dark <= 3 && lit <= 3, 'Tmavé i svítící sklo pod okapem.');
      }
    }
  }
}

async function observe(page) {
  const result = {};
  for (const night of [false, true]) {
    await page.evaluate(h => { window.game.time.seconds = h * 3600; }, night ? 22 : 13);
    await page.waitForFunction(n => n ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, night);
    for (const level of ['lod0', 'prolnuti', 'lod1']) {
      const name = (night ? 'noc-' : 'den-') + level;
      const frame = await page.evaluate(capture, { key, night, level });
      writeFileSync(out + '/' + name + '.jpg', Buffer.from(frame.image, 'base64'));
      delete frame.image;
      console.log(name, JSON.stringify(frame.samples));
      assert.deepEqual([frame.w, frame.h, frame.near, frame.far], [1280, 720, level !== 'lod1', level !== 'lod0']);
      if (level === 'prolnuti') assert.equal(frame.steps, 8);
      result[name] = frame;
    }
  }
  await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
  await page.waitForFunction(() => window.game.buildings.night.value < .05);
  if (mode === 'davka' || mode === 'obnova') checkRows(result);
  return result;
}

// Podle vzdálenosti od středu zkoumané stěny, ne od středu dlaždice.
// Po přesunu k prahu musí jít skutečně stisknout E a vrátit se ven.
async function nearestEntrance(page) {
  const doors = await page.evaluate(async () => {
    const { hash01 } = await import('/src/core/util.ts');
    const g = window.game, pois = g.world.tiles.get('-5,0').data.pois;
    const distance = d => Math.hypot(d.x + 2171.65, d.z - 161.9);
    const list = g.places.doors.filter(d => distance(d) < 190).sort((a, b) => distance(a) - distance(b));
    return list.map(d => {
      const door = { type: d.type, osm: pois.find(p => 1 + Math.floor(hash01(p.id) * 1e6) === d.seed)?.id,
        x: d.x, z: d.z, distance: distance(d) };
      for (let k = 0; k <= 22; k++) for (let i = 0; i < 128; i++) {
        const r = Math.min(2.19, k / 10);
        const x = d.x + r * Math.cos(i * Math.PI / 64), z = d.z + r * Math.sin(i * Math.PI / 64);
        if (list.some(o => o !== d && Math.hypot(o.x - x, o.z - z) < r)) continue;
        if (g.collision.freeSpot(x, z, .35, 0)) return { ...door, spot: { x, z } };
      }
      return door;
    });
  });
  console.log('Vstupy', JSON.stringify(doors));
  const nearest = doors.find(d => d.spot);
  assert.ok(nearest && nearest.distance > 12);
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.economy.money = 20000; // stejně jako v testu ubytování, jedna noc může převýšit počáteční hotovost
    g.time.seconds = 15 * 3600; // recepce má otevřeno od 14 h
    delete g.rig.update;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, nearest.spot);
  await page.waitForFunction(type => {
    const offer = window.game.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0];
    return type === 'hotel' ? offer?.label === 'Recepce' : offer?.label.startsWith('Vstoupit');
  }, nearest.type);
  await page.keyboard.press('KeyE');
  if (nearest.type === 'hotel') await page.locator('#dialog button').first().click();
  await page.waitForFunction(type => window.game.interiors.current?.type === type && !window.game.fading, nearest.type);
  if (nearest.type === 'hotel') {
    assert.ok(await page.evaluate(() => window.game.economy.money < 20000));
    const stay = await page.evaluate(() => window.game.lodging.serialize());
    assert.ok(stay.paid && stay.inside && stay.id === nearest.osm);
    assert.deepEqual(stay.entrance, { x: nearest.x, z: nearest.z });
  }
  await page.waitForFunction(() => window.game.offers.some(o => o.label === 'Odejít ven'));
  await page.keyboard.press('KeyE');
  await page.waitForFunction(({ x, z }) => {
    const g = window.game;
    return g.outdoors && g.canTravel && Math.hypot(g.player.pos.x - x, g.player.pos.z - z) < 4;
  }, nearest);
  return nearest;
}

if (mode === 'obnova') await recovery();
else await checkIprBuildingBatch({
  label: 'ipr-strahov-okna', tile: [-5, 0], previous: [],
  views: [['vychod', [-2170.6, 107.25, 160.7], [-2171.65, 107.25, 161.9]]],
  ridges: [[-2172.7, 112.3, 165.4]],
  route: [[-2193, 139.2], [-2177.9, 159.2], [-2174, 156], [-2170.6, 160.7]],
  walkViewport: { width: 480, height: 270 },
  entrances: [{ osm: 3393811969, type: 'cafe' }],
  inspect: process.argv.includes('--vstup') ? nearestEntrance : observe,
});

// Se zarážkou časovačů z ipr-cache.mjs v dočasné kopii. Druhý pokus vrací skutečný soubor.
async function recovery() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await installIprLodProbe(page);
    const file = 't_-5_0.bin', errors = [];
    let requests = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !(m.location().url.endsWith(file) && m.text().includes('503'))) errors.push(m.text());
    });
    await page.addInitScript(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.t === 'init') post.call(this, { t: 'iprProbe', action: 'hold' });
        return post.call(this, message, ...args);
      };
    });
    await page.route('**/ipr-3d/' + file, route => ++requests === 1 ? route.fulfill({ status: 503 }) : route.continue());
    const url = gameUrl();
    url.searchParams.set('quality', 'medium');
    if (forced) url.searchParams.set('multidraw', '0');
    await fixClock(page, [2026, 6, 15]);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60000 * T });
    await clearWeather(page);
    await page.evaluate(key => {
      const g = window.game;
      g.player.spawn(-2170.6, 160.7, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      g.player.avatar.root.visible = false;
      g.time.paused = true;
      const worker = g.world.worker;
      window.state = () => {
        const b = g.buildings, t = b.lodTiles.find(t => t.key === key), m = b.lod?.[0], near = b.tiles.get(key);
        if (!m || !near || !t || !g.world.isAreaLoaded(-2170.6, 160.7, 600) || !g.world.lodDone || g.world.pendingApply || g.world.iprQueue.size || g.terrain.uploading) return;
        const { id, range, mesh } = window.iprLodBlock(key);
        const ridge = (raw, start, n) => {
          const p = window.iprLodView(raw);
          for (let i = start; i < start + n; i++) {
            if (Math.hypot(p.getX(i) + 2172.7, p.getZ(i) - 165.4, p.getY(i) - 112.3) < .16) return true;
          }
          return false;
        };
        const position = window.iprLodView(mesh.geometry.attributes.position), { color } = mesh.geometry.attributes;
        const { vertexStart: s, vertexCount: n } = range;
        // Rozšířená dlaždice má i další fasády. Čtyři původní rohy obrysu D6
        // musí po obnově dál nést právě 16 příznaků stejné řady.
        const corners = [[-2174.5, 158.3], [-2168.8, 165.5], [-2174, 169.5], [-2179.5, 162.5]];
        const alpha = color.array.subarray(s * 4, (s + n) * 4).filter((_, i) => i % 4 === 3);
        const marked = alpha.filter((a, i) => a === 160 && corners.some(([x, z]) =>
          Math.hypot(position.getX(s + i) - x, position.getZ(s + i) - z) < .025)).length;
        return { id, worker: g.world.worker === worker, bytes: m.geometry.attributes.color.array.byteLength,
          near: near.meshes.some(m => ridge(m.geometry.attributes.position, 0, m.geometry.attributes.position.count)),
          far: ridge(mesh.geometry.attributes.position, s, n), blind: alpha.filter(a => a === 0).length,
          marked };
      };
    }, key);
    const read = async ready => (await page.waitForFunction(active => {
      const s = window.state();
      return s && s.near === active && s.far === active && s;
    }, ready, { timeout: 60000 * T })).jsonValue();
    const fallback = await read(false);
    assert.deepEqual([requests, fallback.blind, fallback.marked], [1, 0, 0]);
    await page.evaluate(() => window.game.world.worker.postMessage({ t: 'iprProbe', action: 'release' }));
    const restored = await read(true);
    assert.deepEqual([requests, restored.worker, restored.id, restored.bytes, restored.marked], [2, true, fallback.id, fallback.bytes, 16]);
    assert.ok(restored.blind > 0);
    const observation = await observe(page);
    assert.equal(requests, 2);
    console.log({ requests, fallback, restored });
    writeFileSync(out + '/obnova.json', JSON.stringify({ requests, fallback, restored, observation }, null, 2));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
