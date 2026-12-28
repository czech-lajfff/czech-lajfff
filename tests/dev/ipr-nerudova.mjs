// Pevné snímky, průchod a načtení bez doplňku. Srovnávací běhy sdílejí kamery a červnové poledne.
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const mode = process.argv.find(a => a.startsWith('--mode='))?.slice(7) ?? 'pilot';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/ipr-nerudova';
const prefix = mode + (noMulti ? '-bez-multidraw' : '');
const walk = mode === 'pilot' && !noMulti && !process.argv.includes('--jen-snimky');
const shots = mode !== 'chybi' && !noMulti;
assert.ok(['main', 'pilot', 'chybi'].includes(mode));
mkdirSync(out, { recursive: true });

const tileKey = '-4,-1';
const date = [2026, 6, 15];
const url = gameUrl();
url.searchParams.set('quality', 'medium');
if (noMulti) url.searchParams.set('multidraw', '0');
const views = [
  ['naproti-34', -1643.15, -103.85, [-1646.2, 50.1, -119.6]],
  ['jansky-vrsek', -1636.8, -93, [-1644, 48, -129]],
  // Vyhlídka 405: geometrie IPR v EPSG:5514, E −745015,0459 / N −1042780,8217.
  ['vyhlidka-405', -2219.885, 75.102, [-1635, 54, -129], 102.85],
  ['strechy-shora', -1624, -93, [-1636, 48, -132], 79],
];

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [];
  let missing = false, downloaded = false;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(mode === 'chybi' && /404/.test(m.text()))) errors.push(m.text());
  });
  page.on('response', r => { if (r.url().endsWith('/ipr-3d/t_-4_-1.bin') && r.ok()) downloaded = true; });
  if (mode === 'chybi') await page.route('**/ipr-3d/t_-4_-1.bin', route => {
    missing = true;
    return route.fulfill({ status: 404 });
  });
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 35_000 * T });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await until(() => window.game?.started);
  if (noMulti) assert.ok(await ev(() => window.game.multiDrawFallback.active && window.game.multiDrawFallback.forced));
  await clearWeather(page);
  await ev(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
  }, date);

  const place = async ([, x, z, look, eyeY]) => {
    await ev(({ x, z, look, eyeY }) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      const y = eyeY ?? g.terrain.heightAt(x, z) + 1.65;
      g.rig.update = () => { g.camera.position.set(x, y, z); g.camera.lookAt(...look); };
      g.player.avatar.root.visible = false;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    }, { x, z, look, eyeY });
    await until(([x, z, key]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key) && !g.terrain.uploading;
    }, [x, z, tileKey]);
    await ev(() => window.game.waitSim(.35));
  };

  const cameraStats = () => ev(key => {
    const g = window.game, r = g.renderer, b = g.buildings;
    const auto = r.shadowMap.autoUpdate;
    const counts = () => ({ calls: r.info.render.calls, tris: r.info.render.triangles });
    const main = () => { r.render(g.scene, g.camera); return counts(); };
    r.shadowMap.autoUpdate = false;
    const meshes = b.tiles.get(key).meshes;
    const lod = window.iprLodBlock(key);
    const visible = meshes.map(m => m.visible), far = lod.visible;
    try {
      const all = main();
      for (const m of meshes) m.visible = false;
      lod.visible = false;
      const rest = main();
      return { ...all, tileCalls: all.calls - rest.calls, tileTris: all.tris - rest.tris,
        lod: far ? (visible.some(Boolean) ? 'prolnutí' : 'LOD1') : 'LOD0' };
    } finally {
      meshes.forEach((m, i) => { m.visible = visible[i]; });
      lod.visible = far;
      r.shadowMap.autoUpdate = auto;
    }
  }, tileKey);

  const measureShape = () => ev(key => {
    const b = window.game.buildings;
    const near = b.tiles.get(key).meshes;
    const { mesh: lod, range } = window.iprLodBlock(key);
    const hits = (raw, start, count) => {
      const p = window.iprLodView(raw);
      let n = 0;
      for (let i = start; i < start + count; i++) {
        if (Math.hypot(p.getX(i) + 1646.2, p.getZ(i) + 117.3) < 0.18 && Math.abs(p.getY(i) - 57.6) < 0.08) n++;
      }
      return n;
    };
    return {
      near: near.map(m => m.geometry.index.count),
      lod: range.indexCount,
      nearRidge: near.reduce((n, m) => n + hits(m.geometry.attributes.position, 0, m.geometry.attributes.position.count), 0),
      farRidge: hits(lod.geometry.attributes.position, range.vertexStart, range.vertexCount),
    };
  }, tileKey);

  await place(views[0]);
  const shape = await measureShape();
  if (mode === 'pilot') {
    assert.ok(downloaded && shape.nearRidge > 0 && shape.farRidge > 0, JSON.stringify({ downloaded, shape }));
    const lod = await ev(key => {
      const g = window.game, b = g.buildings, t = g.world.tiles.get(key);
      const c = g.camera.position.clone(), maxDist = b.doorEnd;
      b.updateLod(c.set(t.rect.minX - maxDist + 14, 28, -250), 1800, maxDist);
      const a = b.activeDoors.find(d => d.key === key);
      const far = window.iprLodBlock(key).visible;
      return a && { steps: a.steps, far, near: b.tiles.get(key).meshes.some(m => m.visible) };
    }, tileKey);
    assert.ok(lod && lod.steps > 0 && lod.steps < 16 && lod.far && lod.near, JSON.stringify(lod));
  } else {
    assert.equal(shape.nearRidge + shape.farRidge, 0, 'Bez doplňku se kreslí běžná střecha.');
    if (mode === 'chybi') assert.ok(missing, 'Záměrně chybějící soubor musí síťový test skutečně zasáhnout.');
  }

  const counts = {};
  if (mode !== 'chybi') for (const view of views) {
    await place(view);
    if (shots) await page.screenshot({ path: `${out}/${prefix}-${view[0]}.jpg`, type: 'jpeg', quality: 87 });
    counts[view[0]] = await cameraStats();
  }
  writeFileSync(`${out}/${prefix}.json`, JSON.stringify({ shape, counts }, null, 2));
  console.log(prefix, JSON.stringify({ shape, counts }));

  if (walk) {
    const route = [[-1693, -114.8], [-1653.5, -108.3], [-1636.7, -108], [-1601, -111.5], [-1579, -112]];
    await ev(([x, z]) => {
      const g = window.game;
      delete g.rig.update;
      g.player.avatar.root.visible = true;
      g.player.spawn(x, z, Math.PI / 2);
      g.rig.target.copy(g.player.pos); g.rig.snap();
    }, route[0]);
    for (const [x, z] of route.slice(1)) {
      await page.keyboard.down('ShiftLeft');
      await page.keyboard.down('KeyW');
      try {
        await until(([x, z]) => {
          const g = window.game, p = g.player.pos;
          g.rig.yaw = Math.atan2(x - p.x, z - p.z);
          return Math.hypot(p.x - x, p.z - z) < 1;
        }, [x, z]);
      } finally { await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); }
    }

    const door = await ev(async () => {
      const { hash01 } = await import('/src/core/util.ts');
      const g = window.game;
      const d = g.places.doors.find(d => d.type === 'shop' && d.seed === 1 + Math.floor(hash01(296598407) * 1e6));
      if (!d) throw new Error('Dveře obchodu v domě U Zlatého orla chybí.');
      let spot = g.collision.freeSpot(d.x, d.z, .35, 0);
      // POI může být uvnitř obrysu. Hledáme volný bod na ulici stále v dosahu dveří (2,2 m).
      for (const radius of [.5, 1, 1.5, 2]) {
        if (spot) break;
        for (let i = 0; i < 16; i++) {
          const angle = i * Math.PI / 8;
          const x = d.x + radius * Math.cos(angle), z = d.z + radius * Math.sin(angle);
          if (g.places.doors.some(o => o !== d && Math.hypot(o.x - x, o.z - z) < radius)) continue;
          spot = g.collision.freeSpot(x, z, .35, 0);
          if (spot) break;
        }
      }
      if (!spot) throw new Error(`Před dveřmi (${d.x}, ${d.z}) není volné místo v dosahu.`);
      g.player.spawn(spot.x, spot.z, 0);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      return { x: d.x, z: d.z };
    });
    await until(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'));
    await page.keyboard.press('KeyE');
    await until(() => window.game.interiors.current?.type === 'shop' && !window.game.fading);
    await ev(() => window.game.interiors.exit());
    await until(({ x, z }) => {
      const g = window.game, p = g.player.pos;
      return g.outdoors && g.canTravel && Math.hypot(p.x - x, p.z - z) < 4;
    }, door);
    console.log('✓ Nerudova průchozí za obě hranice, vstup do obchodu a návrat.');
  }
  assert.deepEqual(errors, [], 'Chyby prohlížeče');
} finally {
  await browser.close();
}
