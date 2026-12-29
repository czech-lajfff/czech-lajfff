// A/B dávky R14 přes sdílenou kontrolu; `--tile=x/z`, `--mode=` a `--no-multidraw` přebírá knihovna.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { countTile, crossfadeView } from './lib/ipr-tile-count.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const configs = new Map([
  ['-9/6', {
    tile: [-9, 6], route: [[-4492.3849, 3329.4815], [-4507.6151, 3334.3844]],
  }],
  ['-7/8', {
    tile: [-7, 8], route: [[-3307.7871, 4502.1041], [-3323.2237, 4497.8959]],
  }],
  ['-3/10', {
    tile: [-3, 10], route: [[-1155.5917, 5006.4344], [-1146.0842, 4993.5656]],
    entrances: [{ osm: 6421055187, type: 'restaurant' }],
  }],
  ['-10/5', {
    tile: [-10, 5], route: [[-4495.6061, 2624.2395], [-4504.3939, 2610.8689]],
  }],
]);

const selected = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const entries = selected ? [[selected, configs.get(selected)]] : [...configs];
if (entries.some(([, config]) => !config)) throw new Error(`Neznámá dlaždice R14: ${selected}.`);

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
async function checkFade(label, tile) {
  const mode = option('mode') ?? 'davka', noMulti = process.argv.includes('--no-multidraw');
  if (!['bez', 'davka'].includes(mode)) throw new Error('--fade používá --mode=bez nebo --mode=davka.');
  const name = noMulti ? `${mode}-fade-fallback` : `${mode}-fade`;
  const output = option('out') ?? `test-results/p5-r14/${label.replace('/', '_')}`;
  mkdirSync(output, { recursive: true });
  const url = gameUrl(); url.searchParams.set('quality', 'medium');
  if (noMulti) url.searchParams.set('multidraw', '0');
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const file = tileFile(...tile), key = tile.join(','), blocked = { value: false }, errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !(mode === 'bez' && /404/.test(message.text()))) errors.push(message.text()); });
  if (mode === 'bez') await page.route(`**/ipr-3d/${file}`, route => {
    blocked.value = true; return route.fulfill({ status: 404 });
  });
  try {
    await fixClock(page, [2026, 6, 15]);
    await page.goto(url.href); await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60_000 * T });
    const until = (fn, arg, seconds = 55) => page.waitForFunction(fn, arg, { timeout: seconds * 1000 * T });
    await until(() => window.game?.started);
    if (noMulti) assert.equal(await page.evaluate(() => window.game.multiDrawFallback.active && window.game.multiDrawFallback.forced), true);
    await clearWeather(page);
    await page.evaluate(() => {
      const g = window.game; g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
      g.city.weather.snowCover = g.city.weather.wet = 0;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    });
    const settle = (x, z) => until(([x, z, key]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
    }, [x, z, key], 90);
    const [tx, tz] = tile, cx = tx * 500 + 250, cz = tz * 500 + 250;
    await page.evaluate(([x, z]) => {
      const g = window.game; g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    }, [cx, cz]);
    await settle(cx, cz); await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
    await crossfadeView(page, tile, { altitude: 50, settle });
    const probe = await page.evaluate(([key, [tx, tz]]) => {
      const g = window.game, b = g.buildings, t = b.tiles.get(key), cx = tx * 500 + 250, cz = tz * 500 + 250;
      const end = b.doorEnd, y = g.camera.position.y, dy = Math.max(0, y - 30), target = end - 14;
      if (target <= dy) throw new Error(`Výška kamery ${y} m přesahuje pás prolnutí ${end} m.`);
      const z = tz * 500 + 500 + Math.sqrt(target ** 2 - dy ** 2), ground = g.terrain.heightAt(cx, cz);
      // Detailní dosah se po změně kamery aktualizuje v 0,2s krocích. Znovu usaď kameru
      // podle právě platného konce LOD0, aby měření skutečně leželo uprostřed pásma.
      g.rig.update = () => { g.camera.position.set(cx, y, z); g.camera.lookAt(cx, ground, cz); };
      g.rig.update(); b.updateLod(g.camera.position, 1800, end);
      const cam = g.camera.position, a = b.activeDoors.find(row => row.key === key), lod = window.iprLodBlock(key);
      return { end, camera: { x: cam.x, y: cam.y, z: cam.z }, dist: b.tileDist(t.tx, t.tz, cam),
        coarse: b.coarseReady.has(key), steps: a?.steps ?? null, nearVisible: t.meshes.some(m => m.visible), farVisible: lod.visible };
    }, [key, tile]);
    const counts = await countTile(page, key);
    console.log('crossfade probe', JSON.stringify(probe));
    assert.ok(counts.state.fading && counts.state.lod1,
      `Pás prolnutí není aktivní: ${JSON.stringify({ camera: probe.camera, counts: counts.state })}`);
    if (mode === 'bez') assert.ok(blocked.value, 'Baseline bez dávky musí skutečně zasáhnout požadavek BIN.');
    const result = { tile, mode, camera: probe.camera, counts, geometry: await page.evaluate(key => {
      const t = window.game.buildings.tiles.get(key), lod = window.iprLodBlock(key);
      const starts = new Map(t.details.map(d => [d.geo, d.start]));
      return { lod0: t.meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0),
        lod0Body: t.meshes.reduce((n, m) => n + (starts.get(m.geometry) ?? m.geometry.index.count) / 3, 0),
        lod1: lod.range.indexCount / 3 };
    }, key) };
    assert.deepEqual(errors, [], 'Chyby prohlížeče');
    writeFileSync(`${output}/${name}.json`, JSON.stringify(result, null, 2));
    console.log(name, JSON.stringify(result));
  } finally { await browser.close(); }
}

if (process.argv.includes('--fade')) {
  if (!selected) throw new Error('--fade vyžaduje právě jednu volbu --tile=x/z.');
  await checkFade(selected, configs.get(selected).tile);
} else for (const [label, { tile, route, entrances }] of entries) {
  const [tx, tz] = tile, cx = tx * 500 + 250, cz = tz * 500 + 250;
  const views = [
    ['den', [cx, null, cz], [cx + 30, 20, cz]],
    ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
    ['dalky', [cx - 250, 180, cz], [cx, 20, cz]],
    ['letadlo', [cx, 320, cz], [cx, 0, cz]],
    ['hranice', [route[0][0], 80, route[0][1]], [route[1][0], 12, route[1][1]]],
  ];
  await checkIprBuildingBatch({
    label: `p5-r14-${label.replace('/', '_')}`, tile, previous: [], views,
    routes: [route], entrances,
  });
}
