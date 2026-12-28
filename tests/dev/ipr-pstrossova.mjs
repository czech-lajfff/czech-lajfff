// Kamery a postup: docs/IPR-REVIZE-PSTROSSOVA.md. Žádné sloty v testu ani v main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { gaps } from '../../tools/ipr-3d/check-pstrossova.mjs';

const opt = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const out = opt('out') ?? 'test-results/ipr-pstrossova';
const mode = opt('mode') ?? 'davka';
const forced = process.argv.includes('--no-multidraw');
const name = mode + (forced ? '-fallback' : '');
const reference = process.argv.includes('--reference');
const active = mode === 'davka' || mode === 'obnova';
if (active) assert.ok(opt('geometry'), 'Chybí --geometry s JSON offline měření podle docs/IPR-REVIZE-PSTROSSOVA.md.');
const offline = active && JSON.parse(readFileSync(opt('geometry')));
const shots = active || (mode === 'main' && !reference);
if (reference) assert.equal(mode, 'main');
if (mode !== 'main' && mode !== 'obnova') assert.ok(opt('srovnat'), 'Chybí --srovnat s výsledkem A.');
const views = [
  ['ulice', [-418, null, 843], [-434, 21, 832]],
  ['dvur', [-471, 11, 837], [-462, 20, 838]],
  ['sever', [-451, 29, 817], [-448, 26, 829]],
  ['jih', [-445, 29, 852], [-448, 26, 841]],
  ['zapadni-klin', [-453.58, 28.75, 832.406], [-454, 28.75, 830.45]],
  ['vychodni-klin', [-443.48, 28.75, 830.206], [-443.9, 28.75, 828.25]],
];

// Výběr pro konkrétní čtyřúhelník čp. 1507, od okapu včetně. Nečíst jen pozice:
// vrchol může v bufferu zůstat i po ztrátě odkazu z indexu.
function indexed(key) {
  const b = window.game.buildings;
  const rec = b.tiles.get(key).infos.find(i => i.rec.id === 28785327).rec;
  const inside = (x, y, z) => {
    if (y < 24.179) return false;
    const p = rec.p;
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, dx = p[j] - p[i], dz = p[j+1] - p[i+1];
      if ((z - p[i+1]) * dx - (x - p[i]) * dz < -.0005 * Math.hypot(dx, dz)) return false;
    }
    return true;
  };
  const read = (g, start = 0, count = g.index.count) => {
    const pos = window.iprLodView(g.attributes.position), rows = [];
    for (let i = start; i < start + count; i += 3) {
      const ids = g.index.array.subarray(i, i + 3);
      if (!ids.every(k => inside(pos.getX(k), pos.getY(k), pos.getZ(k)))) continue;
      rows.push(Array.from(ids, k => [pos.getX(k), pos.getY(k), pos.getZ(k)]));
    }
    return rows;
  };
  const m = b.lod[0], entry = b.lodTiles.find(l => l.key === key);
  const range = m.getGeometryRangeAt(m.getGeometryIdAt(entry.ids[0]));
  return { lod0: b.tiles.get(key).meshes.flatMap(m => read(m.geometry)),
    lod1: read(m.geometry, range.indexStart, range.indexCount) };
}

async function probe(page, key, expected = active) {
  const result = {};
  for (const [level, triangles] of Object.entries(await page.evaluate(indexed, key))) {
    const sha256 = createHash('sha256').update(JSON.stringify(triangles)).digest('hex');
    if (expected) assert.equal(sha256, offline[level].sha256, 'Jiná indexovaná síť ' + level);
    else assert.equal(triangles.length, 0);
    result[level] = { sha256, count: triangles.length, cuts: gaps(triangles).filter(c => !c.front) };
  }
  return result;
}

// Přepínáme jen vzdálenost pro výběr LOD, ne projekci. Původní jas pro snímek;
// navíc dvě vykreslení v témže snímku s krajními podíly rozsvícených oken.
function frame({ key, view: [, [x, y, z], target], level, strips }) {
  const g = window.game, b = g.buildings, r = g.renderer, cam = g.camera.clone();
  cam.position.set(x, y ?? g.terrain.heightAt(x, z) + 1.65, z);
  cam.lookAt(...target);
  cam.near = .3;
  cam.far = 5000;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  const end = b.doorEnd, light = b.lit.value.x;
  const dist = b.tileDist(-1, 1, cam.position);
  try {
    b.updateLod(cam.position, 1800, level === 'lod0' ? end : level === 'lod1' ? 0 : dist + 14);
    const near = b.tiles.get(key).meshes.some(m => m.visible);
    const far = b.lod[0].getVisibleAt(b.lodTiles.find(t => t.key === key).ids[0]);
    const blend = b.activeDoors.find(d => d.key === key)?.steps;
    r.render(g.scene, cam);
    const canvas = r.domElement, { width, height } = canvas;
    const image = canvas.toDataURL('image/png').split(',')[1];
    const camera = [...cam.matrixWorld.elements, ...cam.projectionMatrix.elements];
    const samples = [];
    if (strips.length) {
      const rgb = value => {
        b.lit.value.x = value;
        r.render(g.scene, cam);
        const gl = r.getContext(), pixels = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return (u, v) => Array.from(pixels.subarray(4 * (v * width + u), 4 * (v * width + u) + 3));
      };
      const dark = rgb(0), lit = rgb(1);
      for (const { i, points } of strips) {
        const [a, b, c] = points.map(p => cam.position.clone().set(...p));
        const normal = b.clone().sub(a).cross(c.clone().sub(a));
        if (normal.dot(cam.position.clone().sub(a)) <= 0) continue;
        let changed = 0, example;
        for (let j = 1; j < 20; j++) for (let k = 1; j + k < 20; k++) {
          const p = a.clone().multiplyScalar(20-j-k).addScaledVector(b, j).addScaledVector(c, k).divideScalar(20).project(cam);
          const u = Math.floor((1+p.x)*width/2), v = Math.floor((1+p.y)*height/2);
          if (u < 0 || u >= width || v < 0 || v >= height) continue;
          const off = dark(u, v), on = lit(u, v);
          if (on[0] - off[0] > 45 && on[1] - off[1] > 35) {
            changed++;
            example ??= { pixel: [u, height-1-v], off, on };
          }
        }
        samples.push({ i, changed, example });
      }
    }
    return { camera, image, near, far, blend, samples };
  } finally {
    b.lit.value.x = light;
    b.updateLod(g.camera.position, 1800, end);
  }
}

async function inspect(page, { key }) {
  await waitForBudgetTiles(page);
  const before = await probe(page, key);
  const state = await page.evaluate(() => {
    const g = window.game, { active, forced } = g.multiDrawFallback;
    const doors = g.places.doors.filter(d => Math.hypot(d.x + 433.55, d.z - 831.85) < 6.5);
    return { active, forced, doors: doors.map(({ x, z, type }) => [x, z, type]) };
  });
  const frames = {};
  if (shots) for (const [label, hour] of [['den', 13], ['noc', 22]]) {
    await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
    await page.waitForFunction(h => h === 13 ? window.game.buildings.night.value < .05 : window.game.buildings.night.value > .7, hour);
    for (const view of views) for (const level of ['lod0', 'lod1', 'prolnuti']) {
      const id = [view[0], label, level].join('-');
      const strips = active && hour === 22 && ['sever', 'jih'].includes(view[0]) ? offline.lod1.steep : [];
      const { image, ...data } = await page.evaluate(frame, { key, view, level, strips });
      assert.deepEqual([data.near, data.far], [level !== 'lod1', level !== 'lod0']);
      if (level === 'prolnuti') assert.equal(data.blend, 8);
      writeFileSync(out + '/' + name + '-' + id + '.png', Buffer.from(image, 'base64'));
      frames[id] = data;
    }
  }
  const visit = async (x, z) => {
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.time.seconds = 13 * 3600;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      g.rig.update = () => { g.camera.position.set(x, g.terrain.heightAt(x, z) + 1.65, z); g.camera.lookAt(x, 15, z-10); };
    }, [x, z]);
    await waitForBudgetTiles(page);
  };
  await visit(3000, -1800);
  await page.waitForFunction(k => !window.game.buildings.tiles.has(k) && !window.game.world.tiles.has(k), key, { timeout: 60000 * T });
  await visit(-418, 843);
  await page.waitForFunction(k => window.game.buildings.tiles.has(k), key);
  const after = await probe(page, key);
  assert.deepEqual(after, before);
  const collision = await page.evaluate(() => {
    const g = window.game;
    return [[-429, 832], [-433.55, 831.85], [-448, 834], [-471, 837]].map(([x, z]) =>
      [x, z, g.collision.groundAt(x, z).y, !!g.collision.freeSpot(x, z, .35, 0)]);
  });
  if (opt('srovnat')) {
    const a = JSON.parse(readFileSync(opt('srovnat'))).observation;
    assert.deepEqual(state, a.state);
    for (const [id, data] of Object.entries(frames)) assert.deepEqual(data.camera, a.frames[id].camera);
  }
  console.log('Po návratu', state, before.lod0.count, before.lod1.count);
  return { state, before, after, collision, frames };
}

// Stejná zarážka jako v ipr-cache, jen v paměti workeru při první 503.
// Nechat náhradní geometrii skutečně dojít do obou dávek před opakováním.
async function recover(page) {
  const key = '-1,1', path = '/ipr-3d/t_-1_1.bin', errors = [];
  let worker, requests = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(m.location().url.endsWith(path) && m.text().includes('503'))) errors.push(m.text());
  });
  await page.route('**' + path, async route => {
    if (++requests > 1) return route.continue();
    worker = page.workers().find(w => w.url().includes('worldWorker'));
    assert.ok(worker, 'Chybí worker světa pro dočasnou zarážku.');
    await worker.evaluate(() => {
      const timer = self.setTimeout.bind(self);
      self.setTimeout = (fn, delay, ...args) => {
        if (delay !== 1500) return timer(fn, delay, ...args);
        self.setTimeout = timer;
        self.releaseRetry = () => timer(fn, delay, ...args);
        return 0;
      };
    });
    await route.fulfill({ status: 503, body: '' });
  });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  if (forced) url.searchParams.set('multidraw', '0');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60000 * T });
  await page.waitForFunction(() => window.game?.started, undefined, { timeout: 60000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(-418, 843, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await waitForBudgetTiles(page);
  assert.equal(requests, 1);
  const initial = await probe(page, key, false);
  await page.evaluate(k => {
    const b = window.game.buildings;
    window.oldTile = b.tiles.get(k);
    window.oldBatch = b.lod[0];
  }, key);
  await worker.evaluate(() => self.releaseRetry());
  await page.waitForFunction(k => {
    const { buildings: b, world } = window.game;
    return b.tiles.has(k) && b.tiles.get(k) !== window.oldTile && b.lod[0] === window.oldBatch && !world.iprQueue.size;
  }, key, { timeout: 60000 * T });
  const upgraded = await probe(page, key);
  assert.equal(requests, 2);
  assert.deepEqual(errors, []);
  writeFileSync(out + '/' + name + '.json', JSON.stringify({ requests, initial, upgraded }, null, 2));
  console.log('Po 503 obnoveny obě úrovně. Řezy bez líce:', upgraded.lod0.cuts.length, upgraded.lod1.cuts.length);
}

if (mode === 'obnova') {
  mkdirSync(out, { recursive: true });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await installIprLodProbe(page);
    await recover(page);
  } finally {
    await browser.close();
  }
} else await checkIprBuildingBatch({
  label: 'ipr-pstrossova', tile: [-1, 1], previous: [{ tile: [-1, 0], ridge: [-41.1, 29.5, 376] }],
  views: reference ? views.slice(0, 1) : views, ridges: [[-452.2, 29.5, 833.4]],
  routes: [[[-429.2, 815.7], [-428.3, 822.2], [-423.3, 847.1]]],
  entrances: [{ osm: 3530690945, type: 'restaurant' }], inspect,
});
if (mode === 'davka' && process.argv.includes('--strict')) {
  const { before, frames } = JSON.parse(readFileSync(out + '/' + name + '.json')).observation;
  const cuts = before.lod0.cuts.length + before.lod1.cuts.length;
  const windows = Object.values(frames).flatMap(f => f.samples).filter(s => s.changed);
  assert.ok(!cuts && !windows.length, 'Řezy bez líce: ' + cuts + ', odečty s okny: ' + windows.length);
}
