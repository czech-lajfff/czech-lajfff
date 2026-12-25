// A/B Q19 přes sdílenou kontrolu dávek IPR 3D. Jedna dlaždice na běh: --tile=-11,-5 | -12,-1 | -12,0 | -12,-2.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { countTile, crossfadeView } from './lib/ipr-tile-count.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const cases = new Map([
  ['-11,-5', {
    views: [
      ['den', [-5250, null, -2250], [-5220, 20, -2250]],
      ['strechy', [-5250, 85, -2250], [-5220, 18, -2250]],
      ['dalky', [-5700, 180, -2250], [-5260, 20, -2250]],
      ['letadlo', [-5250, 320, -2250], [-5250, 0, -2250]],
      ['hranice', [-5498, null, -2490], [-5520, 18, -2492]],
    ],
    // Na Habrovce přechází z dlaždice −11/−5 do −12/−5.
    routes: [[[-5497, -2490], [-5507, -2496]]],
  }],
  ['-12,-1', {
    views: [
      ['den', [-5750, null, -250], [-5720, 20, -250]],
      ['strechy', [-5750, 85, -250], [-5720, 18, -250]],
      ['dalky', [-6200, 180, -250], [-5760, 20, -250]],
      ['letadlo', [-5750, 320, -250], [-5750, 0, -250]],
      ['hranice', [-5755, null, -10], [-5755, 18, 12]],
    ],
    // Pěšina 33333779 překračuje z = 0 mezi dlaždicemi −12/−1 a −12/0.
    routes: [[[-5755, -5], [-5755, 8]]],
    entrances: [{ osm: 13617868461, type: 'restaurant' }],
  }],
  ['-12,0', {
    views: [
      ['den', [-5750, null, 250], [-5720, 20, 250]],
      ['strechy', [-5750, 85, 250], [-5720, 18, 250]],
      ['dalky', [-6200, 180, 250], [-5760, 20, 250]],
      ['letadlo', [-5750, 320, 250], [-5750, 0, 250]],
      ['hranice', [-5755, null, 10], [-5755, 18, -12]],
    ],
    routes: [[[-5755, 8], [-5755, -5]]],
  }],
  ['-12,-2', {
    views: [
      ['den', [-5750, null, -750], [-5720, 20, -750]],
      ['strechy', [-5750, 85, -750], [-5720, 18, -750]],
      ['dalky', [-6200, 180, -750], [-5760, 20, -750]],
      ['letadlo', [-5750, 320, -750], [-5750, 0, -750]],
      ['hranice', [-5626, null, -504], [-5630, 18, -495]],
    ],
    // Pěšina 33335087 překračuje z = −500 mezi dlaždicemi −12/−2 a −12/−1.
    routes: [[[-5626, -504], [-5630, -495]]],
  }],
]);

const arg = (key, fallback) => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;
const tileArg = arg('tile', '-11,-5');
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = arg('mode', 'davka');
const noMulti = process.argv.includes('--no-multidraw');
const out = arg('out', `test-results/p6-q19/${tileArg.replace(',', '_')}`);
const baselinePath = arg('srovnat');
// Rozpočet se řídí rozdílem celé dlaždice; pohled je výřez viditelné geometrie a
// nesmí nahrazovat autoritativní měření z `tileGeometry`. Porovnáme jej zvlášť.
if (baselinePath) {
  const index = process.argv.findIndex(value => value.startsWith('--srovnat='));
  if (index >= 0) process.argv.splice(index, 1);
}
// Použijeme společný A/B běh pro pět pohledů; pás prolnutí měříme níže při 200 m,
// aby jej bylo možné změřit i na výše položených dlaždicích Prahy 6.
if (!process.argv.includes('--bez-prolnuti')) process.argv.push('--bez-prolnuti');
await checkIprBuildingBatch({
  label: `p6-q19-${tileArg.replace(',', '_')}`,
  tile,
  previous: [],
  ...test,
  entrances: test.entrances,
});

async function measureCrossfadeBand() {
  const key = tile.join(',');
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    await installIprLodProbe(page);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && !/404/.test(message.text())) errors.push(message.text()); });
    await fixClock(page, [2026, 6, 15]);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60_000 * T });
    await page.waitForFunction(() => window.game?.started, null, { timeout: 60_000 * T });
    await clearWeather(page);
    await page.evaluate(date => {
      const g = window.game;
      g.time.setDate(...date); g.time.seconds = 13 * 3600; g.time.paused = true;
      g.city.weather.snowCover = g.city.weather.wet = 0;
    }, [2026, 6, 15]);
    const settle = (x, z) => page.waitForFunction(([x, z, key]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key) && !g.world.iprQueue.size && !g.terrain.uploading;
    }, [x, z, key], { timeout: 90_000 * T });
    const eye = await crossfadeView(page, tile, { altitude: 200, settle });
    const fade = await countTile(page, key);
    assert.ok(fade.state.fading && fade.state.lod1, 'V pásu prolnutí musí být vidět LOD0 i LOD1.');
    assert.deepEqual(errors, [], 'Chyby prohlížeče při měření pásu prolnutí.');
    const name = noMulti ? `${mode}-fallback` : mode;
    const resultPath = join(out, `${name}.json`);
    const result = JSON.parse(readFileSync(resultPath, 'utf8'));
    result.crossfade = { eye, altitude: 200, ...fade };
    writeFileSync(resultPath, JSON.stringify(result, null, 2));
    console.log(`Pás prolnutí z ${eye.join('/')}: LOD0 ${fade.lod0Tris}, LOD1 ${fade.lod1Tris}, obě úrovně ${fade.state.fading && fade.state.lod1}.`);
  } finally {
    await browser.close();
  }
}

if (!noMulti && ['main', 'davka'].includes(mode)) await measureCrossfadeBand();

// Rozhoduje rozdíl celé geometrie po převodu, nikoli samotný součet střech z odhadu.
if (baselinePath) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const name = noMulti ? `${mode}-fallback` : mode;
  const measured = JSON.parse(readFileSync(join(out, `${name}.json`), 'utf8'));
  assert.deepEqual(measured.previous, baseline.previous, 'Geometrie starších dávek je stejná.');
  assert.deepEqual(measured.door, baseline.door, 'Dveře i jejich kóta zůstaly stejné.');
  const viewDelta = Object.fromEntries(Object.entries(measured.counts).map(([view, row]) => {
    const base = baseline.counts[view];
    const delta = { calls: row.tileCalls - base.tileCalls, lod0: row.lod0Tris - base.lod0Tris,
      lod1: row.lod1Tris - base.lod1Tris };
    assert.equal(delta.calls, 0, `${view}: draw cally dlaždice se změnily.`);
    return [view, delta];
  }));
  if (['chybi', 'chybny-hash'].includes(mode)) {
    assert.deepEqual(measured.shape, baseline.shape, 'Výpadek IPR musí zachovat náhradní geometrii.');
  }
  if (mode === 'davka') {
    const delta = {
      lod0: measured.geometry.lod0 - baseline.geometry.lod0,
      lod1: measured.geometry.lod1 - baseline.geometry.lod1,
    };
    assert.ok(delta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${delta.lod0} > 2 000`);
    assert.ok(delta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${delta.lod1} > 2 000`);
    assert.notDeepEqual(measured.shape.near, baseline.shape.near, 'Dávka musí změnit LOD0.');
    assert.notEqual(measured.shape.far, baseline.shape.far, 'Dávka musí změnit LOD1.');
    if (measured.crossfade) assert.equal(measured.crossfade.tileCalls, baseline.crossfade.tileCalls, 'Pás prolnutí mění draw cally.');
    console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(delta));
    console.log('A/B Δ pohledy (draw cally / LOD0 / LOD1):', JSON.stringify(viewDelta));
    console.log('Maximum viditelné A/B (informativní, výřez kamery):', Math.max(0,
      ...Object.values(viewDelta).map(row => Math.max(row.lod0, row.lod1))));
    if (measured.crossfade) console.log('A/B Δ pás prolnutí (LOD0 / LOD1 / součet):', JSON.stringify({
      lod0: measured.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: measured.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      sum: measured.crossfade.tileTris - baseline.crossfade.tileTris,
    }));
  }
}
