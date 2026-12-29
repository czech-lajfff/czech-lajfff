// A/B V22 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=7,-8 | -1,-9 | 9,-11.
import { startGame } from '../lib/start-game.mjs';
import { readFileSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { countTile, crossfadeView, tileGeometry } from './lib/ipr-tile-count.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const cases = new Map([
  ['7,-8', {
    views: [
      ['den', [3750, null, -3750], [3780, 20, -3750]],
      ['strechy', [3750, 85, -3750], [3780, 18, -3750]],
      ['dalky', [3300, 180, -3900], [3760, 20, -3750]],
      ['letadlo', [3750, 320, -3750], [3750, 0, -3750]],
      ['hranice', [3992, null, -3750], [4010, 18, -3750]],
    ],
    // Pěší trasa překročí x = 4 000 m do t_8_-8 a vrátí se.
    routes: [[[3998, -3750], [4002, -3750]]],
    entrances: [{ osm: 1378689945, type: 'shop' }],
  }],
  ['-1,-9', {
    views: [
      ['den', [-250, null, -4250], [-220, 20, -4250]],
      ['strechy', [-250, 85, -4250], [-220, 18, -4250]],
      ['dalky', [-700, 180, -4400], [-240, 20, -4250]],
      ['letadlo', [-250, 320, -4250], [-250, 0, -4250]],
      ['hranice', [-250, null, -4492], [-250, 18, -4510]],
    ],
    // Pěší trasa překročí z = −4 500 m do t_-1_-10 a vrátí se.
    routes: [[[-250, -4498], [-250, -4502]]],
  }],
  ['9,-11', {
    views: [
      ['den', [4750, null, -5250], [4780, 20, -5250]],
      ['strechy', [4750, 85, -5250], [4780, 18, -5250]],
      ['dalky', [4300, 180, -5400], [4760, 20, -5250]],
      ['letadlo', [4750, 320, -5250], [4750, 0, -5250]],
      ['hranice', [4992, null, -5250], [5010, 18, -5250]],
    ],
    // Pěší trasa překročí x = 5 000 m do t_10_-11 a vrátí se.
    routes: [[[4998, -5250], [5002, -5250]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '7,-8';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const tile = tileArg.split(',').map(Number);
const label = `p8-v22-${tileArg.replace(',', '_')}`;
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/${label}`;
const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
const isMeasuredBatch = mode === 'davka' && baselinePath;
const measurementOnly = process.argv.includes('--measure-only');
// Sdílená sonda na Mese může ještě čekat na dokončení pracovního vlákna při svém časném hashi.
// Zachováme ji pro A/B režim, trasu a vstup, ale skutečné porovnání provedeme znovu po iprQueue.
const originalArgv = [...process.argv];
if (!measurementOnly) {
  if (isMeasuredBatch) process.argv.splice(0, process.argv.length, ...process.argv.filter(arg => !arg.startsWith('--srovnat=')));
  try { await checkIprBuildingBatch({ label, tile, previous: [], ...test }); }
  finally { process.argv.splice(0, process.argv.length, ...originalArgv); }
}

if (isMeasuredBatch || measurementOnly) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const measurement = await measureAfterIprQueue({ tile, test, baseline, noMulti, out });
  const delta = Object.fromEntries(Object.keys(measurement.counts).map(view => [view, {
    calls: measurement.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: measurement.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: measurement.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  for (const [view, row] of Object.entries(delta)) {
    if (row.calls !== 0) throw new Error(`${view}: draw cally dlaždice se změnily o ${row.calls}.`);
    if (Math.max(row.lod0, row.lod1) > 2000) throw new Error(`${view}: max(ΔLOD0, ΔLOD1) = ${Math.max(row.lod0, row.lod1)} > 2 000.`);
  }
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: measurement.geometry.lod0 - baseline.geometry.lod0,
    lod1: measurement.geometry.lod1 - baseline.geometry.lod1,
  };
  assertGeometry(geometryDelta);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  console.log('A/B pás prolnutí (LOD0 / LOD1 / součet):', JSON.stringify(measurement.crossfadeDelta));
  writeFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}-measurement.json`, JSON.stringify({
    ...measurement, delta, geometryDelta, maximum: Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))),
  }, null, 2) + '\n');
}

function assertGeometry(delta) {
  if (delta.lod0 > 2000) throw new Error(`Celá geometrie ΔLOD0 = ${delta.lod0} > 2 000`);
  if (delta.lod1 > 2000) throw new Error(`Celá geometrie ΔLOD1 = ${delta.lod1} > 2 000`);
}

async function measureAfterIprQueue({ tile, test, baseline, noMulti, out }) {
  const tileKey = tile.join(','), tileFile = `t_${tile[0]}_${tile[1]}`;
  const modeName = noMulti ? 'davka-fallback' : 'davka';
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  if (noMulti) url.searchParams.set('multidraw', '0');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    await installIprLodProbe(page);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await fixClock(page, [2026, 6, 15]);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60_000 * T });
    await page.waitForFunction(() => window.game?.started, { timeout: 60_000 * T });
    await clearWeather(page);
    await page.evaluate(() => {
      const g = window.game;
      g.time.setDate(2026, 6, 15);
      g.time.seconds = 13 * 3600;
      g.time.paused = true;
      g.city.weather.snowCover = g.city.weather.wet = 0;
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    });

    const first = test.views[0];
    const [x0, , z0] = first[1];
    const expected = baseline.geometry;
    const setCamera = async ([, eye, look]) => page.evaluate(([eye, look]) => {
      const g = window.game, [x, y, z] = eye;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      const eyeY = y ?? g.terrain.heightAt(x, z) + 1.65;
      g.rig.update = () => { g.camera.position.set(x, eyeY, z); g.camera.lookAt(...look); };
      g.player.avatar.root.visible = false;
    }, [eye, look]);
    const until = (fn, arg, seconds = 90) => page.waitForFunction(fn, arg, { timeout: seconds * 1000 * T });
    await setCamera(first);
    await until(([x, z, key]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key) && !g.terrain.uploading;
    }, [x0, z0, tileKey]);
    try { await until(([key, expected]) => {
      const g = window.game, t = g.buildings.tiles.get(key);
      if (!t || !g.buildings.lodTiles.some(row => row.key === key) || g.world.pendingApply || g.world.iprQueue.size) return false;
      const lod = window.iprLodBlock(key);
      const near = t.meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0);
      const far = lod.range.indexCount / 3;
      return near !== expected.lod0 || far !== expected.lod1;
    }, [tileKey, expected], 30); }
    catch (error) {
      console.error('Stav čekání na geometrii V22:', JSON.stringify(await page.evaluate(key => {
        const g = window.game, t = g.buildings.tiles.get(key), row = g.buildings.lodTiles.find(item => item.key === key);
        let far = null;
        try { far = window.iprLodBlock(key).range.indexCount / 3; } catch {}
        return { area: g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600), pending: g.world.pendingApply,
          lodDone: g.world.lodDone, iprQueue: g.world.iprQueue.size, uploads: g.terrain.uploading,
          upgrades: g.world.stats.iprUpgrades, tile: !!t, lodTile: !!row,
          near: t?.meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0), far };
      }, tileKey)));
      throw error;
    }
    const counts = {};
    for (const row of test.views) {
      await setCamera(row);
      const [, eye] = row;
      await until(([x, z, key]) => {
        const g = window.game;
        return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
          !g.world.iprQueue.size && g.buildings.tiles.has(key) && !g.terrain.uploading;
      }, [eye[0], eye[2], tileKey]);
      await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
      counts[row[0]] = await countTile(page, tileKey);
      await page.screenshot({ path: `${out}/${modeName}-${row[0]}-measured.jpg`, type: 'jpeg', quality: 87 });
    }
    const geometry = await tileGeometry(page, tileKey);
    const eye = await crossfadeView(page, tile, {
      settle: (x, z) => until(([x, z, key]) => {
        const g = window.game;
        return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
          g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
      }, [x, z, tileKey], 90),
    });
    const crossfade = await countTile(page, tileKey);
    const crossfadeDelta = {
      lod0: crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      sum: crossfade.tileTris - baseline.crossfade.tileTris,
      eye,
      active: crossfade.state.fading && crossfade.state.lod1,
    };
    if (!crossfadeDelta.active) throw new Error('V pásu prolnutí nejsou současně vidět LOD0 a LOD1.');
    if (geometry.lod0 === baseline.geometry.lod0 && geometry.lod1 === baseline.geometry.lod1) {
      throw new Error(`${tileFile}: dávka po čekání na iprQueue nezměnila geometrii.`);
    }
    if (errors.length) throw new Error(`Chyby prohlížeče: ${errors.join('; ')}`);
    return { tile, counts, geometry, crossfade, crossfadeDelta };
  } finally {
    await browser.close();
  }
}
