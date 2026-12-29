// A/B Q10 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
// Jedna dlaždice: node tests/dev/p6-q10.mjs --tile=-7,-6 --mode=davka --bez-prolnuti
// Pás prolnutí se na vysočině měří samostatně nižší kamerou: --crossfade-only --mode=bez|davka.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const tiles = [
  { tile: [-7, -6], route: [[-3010.1, -2899.5], [-3000, -2900.4], [-2989.9, -2901.2]],
    entrances: [{ osm: 8810959216, type: 'cafe' }] },
  { tile: [-9, -1], route: [[-4007.6, -47.8], [-4000, -53.6], [-3992.4, -59.4]],
    entrances: [{ osm: 2575867597, type: 'pharmacy' }, { osm: 4201850293, type: 'shop' }] },
  { tile: [-9, 0], route: [[-4006.9, 229.7], [-4000, 227.2], [-3993.1, 224.6]],
    entrances: [
      { osm: 360639119, type: 'restaurant' }, { osm: 360643824, type: 'restaurant' },
      { osm: 1482300879, type: 'restaurant' }, { osm: 3649181148, type: 'fast_food' },
      { osm: 360639058, type: 'shop' },
    ] },
  { tile: [-9, -2], route: [[-4102.8, -997.3], [-4095.6, -1000], [-4088.3, -1002.7]],
    entrances: [
      { osm: 2578876053, type: 'restaurant' }, { osm: 3393525976, type: 'restaurant' },
      { osm: 3472684540, type: 'restaurant' }, { osm: 4200152889, type: 'cafe' },
    ] },
];

function views([tx, tz]) {
  const x = tx * 500 + 250, z = tz * 500 + 250;
  return [
    ['den', [x, null, z], [x + 30, 18, z]],
    ['strechy', [x, 85, z], [x + 30, 18, z]],
    ['dalky', [x - 450, 180, z + 300], [x, 20, z]],
    ['letadlo', [x, 320, z], [x, 0, z]],
    ['hranice', [x + 240, null, z], [x + 265, 18, z]],
  ];
}

const option = process.argv.find(value => value.startsWith('--tile='))?.slice(7);
const selected = option
  ? tiles.filter(({ tile }) => tile.join(',') === option)
  : tiles;
if (!selected.length) throw new Error(`Neznámá dlaždice Q10: ${option}.`);

async function checkCrossfade({ tile }) {
  const [tx, tz] = tile, mode = process.argv.find(value => value.startsWith('--mode='))?.split('=')[1] ?? 'davka';
  if (!['bez', 'davka'].includes(mode)) throw new Error('--crossfade-only podporuje jen --mode=bez|davka.');
  const noMulti = process.argv.includes('--no-multidraw');
  const out = process.argv.find(value => value.startsWith('--out='))?.slice(6) ?? `test-results/p6-q10-${tx}_${tz}`;
  const key = tile.join(','), batchFile = tileFile(...tile), url = gameUrl(), date = [2026, 6, 15];
  mkdirSync(out, { recursive: true });
  url.searchParams.set('quality', 'medium');
  if (noMulti) url.searchParams.set('multidraw', '0');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    await installIprLodProbe(page);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !(mode === 'bez' && /404/.test(message.text()))) errors.push(message.text());
    });
    if (mode === 'bez') await page.route(`**/ipr-3d/${batchFile}`, route => route.fulfill({ status: 404 }));
    await fixClock(page, date);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60_000 * T });
    const until = (fn, arg, seconds = 55) => page.waitForFunction(fn, arg, { timeout: seconds * 1000 * T });
    await until(() => window.game?.started);
    if (noMulti) assert.equal(await page.evaluate(() => window.game.multiDrawFallback.active &&
      window.game.multiDrawFallback.forced), true);
    await clearWeather(page);
    await page.evaluate(date => {
      const g = window.game;
      g.time.setDate(...date);
      g.time.seconds = 13 * 3600;
      g.time.paused = true;
      g.city.weather.snowCover = g.city.weather.wet = 0;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(element => { element.style.visibility = 'hidden'; });
    }, date);
    const [tx, tz] = tile, cx = tx * 500 + 250, spawnZ = tz * 500 + 650;
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      g.player.avatar.root.visible = false;
    }, [cx, spawnZ]);
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    await until(([x, z, key]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
    }, [cx, spawnZ, key], 90);
    // At high terrain the stock 250m camera lies above LOD0's end. Force the same
    // buildings LOD band as the shared probe, analytically using tileDist().
    const crossfade = await page.evaluate(([tile, key]) => {
      const g = window.game, r = g.renderer, b = g.buildings, t = g.world.tiles.get(key);
      const cx = tile[0] * 500 + 250, cz = tile[1] * 500 + 250;
      const ground = g.terrain.heightAt(cx, cz), y = ground + 10, end = b.doorEnd, target = end - 14;
      const vertical = Math.max(0, y - 30);
      if (target <= vertical) throw new Error(`Pás prolnutí mimo dosah při y=${y}, doorEnd=${end}.`);
      const horizontal = Math.sqrt(target ** 2 - vertical ** 2), cam = g.camera.position.clone();
      cam.set(t.rect.minX - horizontal, y, (t.rect.minZ + t.rect.maxZ) / 2);
      b.updateLod(cam, 1800, end);
      g.camera.position.copy(cam);
      g.camera.lookAt(cx, ground, cz);
      g.rig.update = () => { g.camera.position.copy(cam); g.camera.lookAt(cx, ground, cz); };
      const lod = window.iprLodBlock(key), meshes = b.tiles.get(key).meshes;
      const visible = meshes.map(mesh => mesh.visible), far = lod.visible;
      const state = { lod0: meshes.some(mesh => mesh.visible),
        fading: meshes.some(mesh => mesh.visible && mesh.material === b.fadingMaterial), lod1: lod.visible };
      const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
        g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
      const animationVisibility = animated.map(object => object.visible), auto = r.shadowMap.autoUpdate;
      const render = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
      r.shadowMap.autoUpdate = false;
      try {
        animated.forEach(object => { object.visible = false; });
        const [calls, tris] = render();
        meshes.forEach(mesh => { mesh.visible = false; });
        const [, farTris] = render();
        lod.visible = false;
        const [restCalls, restTris] = render();
        return { eye: [cam.x, cam.y, cam.z].map(Math.round), doorEnd: end, targetDistance: target,
          calls, tris, tileCalls: calls - restCalls, tileTris: tris - restTris,
          lod0Tris: tris - farTris, lod1Tris: farTris - restTris, state };
      } finally {
        meshes.forEach((mesh, i) => { mesh.visible = visible[i]; });
        animated.forEach((object, i) => { object.visible = animationVisibility[i]; });
        lod.visible = far;
        r.shadowMap.autoUpdate = auto;
      }
    }, [tile, key]);
    if (!crossfade.state.fading || !crossfade.state.lod1) {
      const state = await page.evaluate(key => {
        const g = window.game, tile = g.world.tiles.get(key), block = window.iprLodBlock(key);
        return { camera: g.camera.position.toArray(), doorEnd: g.buildings.doorEnd, tile: tile?.rect,
          activeDoors: g.buildings.activeDoors.filter(door => door.key === key).map(({ id, steps }) => ({ id, steps })),
          lod1Visible: block.visible, lod0Visible: g.buildings.tiles.get(key).meshes.some(mesh => mesh.visible),
          viewLodScale: g.viewLodScale };
      }, key);
      console.log('Pás prolnutí – diagnostika:', JSON.stringify(state));
    }
    assert.equal(crossfade.state.fading, true, 'Pás prolnutí musí kreslit obě LOD.');
    assert.equal(crossfade.state.lod1, true, 'V pásu prolnutí musí být viditelná LOD1.');
    const baseline = process.argv.find(value => value.startsWith('--srovnat='))?.slice(10);
    if (baseline) {
      const old = JSON.parse(readFileSync(baseline, 'utf8')).crossfade;
      if (!old) throw new Error(`Srovnávací soubor ${baseline} neobsahuje pás prolnutí.`);
      assert.equal(crossfade.tileCalls, old.tileCalls, 'Pás prolnutí nesmí přidat draw call.');
      console.log(`Pás prolnutí: ΔLOD0 ${crossfade.lod0Tris - old.lod0Tris}, ` +
        `ΔLOD1 ${crossfade.lod1Tris - old.lod1Tris}, součet ${crossfade.tileTris - old.tileTris} (mimo mez).`);
    }
    if (mode === 'davka') await page.screenshot({ path: `${out}/crossfade-davka.jpg`, type: 'jpeg', quality: 87 });
    const result = { mode, tile, crossfade };
    writeFileSync(`${out}/crossfade-${mode}.json`, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    assert.deepEqual(errors, [], 'Chyby prohlížeče');
  } finally {
    await browser.close();
  }
}

if (process.argv.includes('--crossfade-only')) {
  for (const tile of selected) await checkCrossfade(tile);
} else {
  for (const { tile, route, entrances } of selected) {
    const [tx, tz] = tile;
    await checkIprBuildingBatch({
      label: `p6-q10-${tx}_${tz}`, tile, previous: [], views: views(tile), routes: [route], entrances,
    });
  }
}
