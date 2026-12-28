// Dvě dočasné sestavy se stejnou pokusnou střechou, viz docs/IPR-SVETLIK.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { batch } from '../../tools/ipr-3d/candidates/p1-narodni.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';

const arg = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const { before, trial } = JSON.parse(readFileSync(arg('geometry')));
const out = arg('out'), url = gameUrl(), key = batch.tile.join(',');
const label = before ? 'A' : 'B';
const views = [
  ['zapad', [-453.58, 28.75, 832.406], [-454, 28.75, 830.45]],
  ['vychod', [-443.48, 28.75, 830.206], [-443.9, 28.75, 828.25]],
];
mkdirSync(out, { recursive: true });
url.searchParams.set('quality', 'medium');

// Porovnání s offline řezy nad okapem včetně skutečného pořadí indexů.
// Prostorový výběr podle čtyřúhelníku domu (včetně hran), nikoli podle čísel vrcholů.
function inspect({ key, id }) {
  const g = window.game, b = g.buildings, tile = b.tiles.get(key);
  const rec = tile.infos.find(info => info.rec.id === id).rec;
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[i*2], rec.p[i*2+1]]);
  function inside([x, y, z]) {
    return y >= 24.179 && ring.every(([u, v], i) => {
      const [s, t] = ring[(i+1) % ring.length];
      return (s-u)*(z-v) - (t-v)*(x-u) >= -.0005 * Math.hypot(s-u, t-v);
    });
  }
  function select(mesh, start = 0, count = mesh.geometry.index.count) {
    const { index } = mesh.geometry, p = window.iprLodView(mesh.geometry.attributes.position);
    const result = [];
    for (let i = start; i < start + count; i += 3) {
      const points = [0, 1, 2].map(j => index.getX(i+j)).map(k => [p.getX(k), p.getY(k), p.getZ(k)]);
      if (points.every(inside)) result.push(points);
    }
    return result;
  }
  const far = b.lod[0], entry = b.lodTiles.find(t => t.key === key);
  const range = far.getGeometryRangeAt(far.getGeometryIdAt(entry.ids[0]));
  const collision = [[-429, 832], [-433.55, 831.85], [-448, 834], [-471, 837]].map(([x, z]) =>
    [g.collision.groundAt(x, z).y, !!g.collision.freeSpot(x, z, .35, 0)]);
  const { active, forced } = g.multiDrawFallback;
  return { active, forced, collision, lods: [tile.meshes.flatMap(m => select(m)), select(far, range.indexStart, range.indexCount)] };
}

// Tři průchody v jednom snímku, stejná kamera i osvětlení.
function render({ key, view: [, eye, target] }) {
  const g = window.game, b = g.buildings, r = g.renderer, cam = g.camera.clone();
  cam.position.set(...eye);
  cam.lookAt(...target);
  cam.near = .3;
  cam.far = 5000;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  const id = b.lodTiles.find(l => l.key === key).ids[0];
  const end = b.doorEnd, dist = b.tileDist(...key.split(',').map(Number), cam.position);
  try {
    const frames = [end, 0, dist + 14].map(limit => {
      b.updateLod(cam.position, 1800, limit);
      r.render(g.scene, cam);
      const image = r.domElement.toDataURL('image/png').split(',')[1];
      // Pohled skrz díru může mít stejnou barvu jako omítka. Pro důkaz krytí
      // vyřízni jen 2 cm kolem řezu a rozliš oba LOD emisí, ne barvou pozadí.
      const probe = cam.clone();
      probe.near = 1.99;
      probe.far = 2.01;
      probe.updateProjectionMatrix();
      const near = b.tiles.get(key).meshes, far = b.lod[0];
      const pixels = new Int16Array(16*16);
      const mats = [near[0].material, far.material];
      const saved = mats.map(m => ({ emission: m.emissive.clone(), color: m.color.clone() }));
      try {
        mats.forEach(m => m.color.setRGB(0, 0, 0));
        // Rozdíl dvou průchodů odečte i oblohu v pozadí otvoru v A.
        const gl = r.getContext(), rgba = new Uint8Array(16*16*4);
        for (const flip of [0, 1]) {
          mats[flip].emissive.setRGB(1, 0, 0);
          mats[1 - flip].emissive.setRGB(0, 1, 0);
          r.render(g.scene, probe);
          gl.readPixels(632, 352, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
          for (let i = 0; i < pixels.length; i++) pixels[i] += flip ? -rgba[4*i] : rgba[4*i];
        }
      } finally {
        mats.forEach((m, j) => {
          m.emissive.copy(saved[j].emission);
          m.color.copy(saved[j].color);
        });
      }
      return {
        near: near.some(m => m.visible), far: far.getVisibleAt(id),
        blend: b.activeDoors.find(d => d.key === key)?.steps,
        pixels: Array.from(pixels), image,
      };
    });
    return { frames, camera: [...cam.matrixWorld.elements, ...cam.projectionMatrix.elements] };
  } finally {
    b.updateLod(g.camera.position, 1800, end);
  }
}

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await installIprLodProbe(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  const renderer = await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.player.spawn(-429, 832, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.player.avatar.root.visible = false;
  });
  await waitForBudgetTiles(page);
  const { lods, ...state } = await page.evaluate(inspect, { key, id: trial.id });
  assert.equal(state.forced, url.searchParams.get('multidraw') === '0');
  if (state.forced) assert.ok(state.active);
  assert.deepEqual(state.collision.map(p => p[1]), [true, false, false, true]);
  const hashes = lods.map(t => createHash('sha256').update(JSON.stringify(t)).digest('hex'));
  assert.deepEqual(hashes, trial.lods.map(l => l.sha256));
  const result = { browser: describe(browser), renderer, hashes, state, shots: {} };
  const a = !before && JSON.parse(readFileSync(join(out, 'A.json')));
  if (a) assert.deepEqual(state, a.state);
  for (const [time, hour] of [['den', 13], ['noc', 22]]) {
    await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
    await page.waitForFunction(h => h === 13 ? window.game.buildings.night.value < .05 : window.game.buildings.night.value > .7, hour);
    for (const view of views) {
      const name = view[0] + '-' + time;
      const shot = await page.evaluate(render, { key, view });
      if (a) assert.deepEqual(shot.camera, a.shots[name].camera);
      const { frames } = shot;
      assert.deepEqual(frames.map(f => [f.near, f.far]), [[true, false], [false, true], [true, true]]);
      assert.equal(frames[2].blend, 8);
      for (const [i, f] of frames.entries()) {
        const path = [label, name, ['lod0', 'lod1', 'prolnuti'][i]].join('-') + '.png';
        writeFileSync(join(out, path), Buffer.from(f.image, 'base64'));
        delete f.image;
      }
      result.shots[name] = shot;
    }
  }
  writeFileSync(join(out, label + '.json'), JSON.stringify(result));
  assert.deepEqual(errors, []);
  // Při 8/16 připadnou sudé součty souřadnic v masce LOD1, liché LOD0.
  for (const [name, { frames }] of Object.entries(result.shots)) {
    const counts = frames.map(({ pixels }, j) => {
      const byLevel = [0, 0];
      for (let i = 0; i < 256; i++) {
        const delta = pixels[i];
        const actual = delta > 100 ? 0 : delta < -100 ? 1 : -1;
        if (before) assert.equal(delta, 0);
        const parity = (i + (i >> 4)) & 1;
        const expected = before ? -1 : j < 2 ? j : 1 - parity;
        assert.equal(actual, expected, JSON.stringify({ name, j, i, delta }));
        if (actual !== -1) byLevel[actual]++;
      }
      return byLevel;
    });
    console.log(name, counts);
  }
  console.log(result.browser, state, hashes);
} finally {
  await browser.close();
}
