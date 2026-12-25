// A/B V27 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=3,-10 | 8,-8 | 0,-11 | 1,-8.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['3,-10', {
    views: [
      ['den', [1750, null, -4750], [1780, 20, -4750]],
      ['strechy', [1750, 90, -4750], [1780, 18, -4750]],
      ['dalky', [1350, 180, -4750], [1800, 20, -4750]],
      ['letadlo', [1750, 320, -4750], [1750, 0, -4750]],
      ['hranice', [1993, null, -4680], [2010, 18, -4670]],
    ],
    // Balabánova (way 37689518) přes x = 2 000 m.
    routes: [[[1996.8, -4682.4], [2004.1, -4675.8]]],
    entrances: [{ osm: 1590856140, type: 'pub' }],
  }],
  ['8,-8', {
    views: [
      ['den', [4250, null, -3750], [4280, 20, -3750]],
      ['strechy', [4250, 90, -3750], [4280, 18, -3750]],
      ['dalky', [3850, 180, -3750], [4300, 20, -3750]],
      ['letadlo', [4250, 320, -3750], [4250, 0, -3750]],
      ['hranice', [4504, null, -3900], [4488, 18, -3910]],
    ],
    // Habartická (way 4648151) přes x = 4 500 m.
    routes: [[[4504.1, -3899.7], [4495.8, -3905.2]]],
  }],
  ['0,-11', {
    views: [
      ['den', [250, null, -5250], [280, 20, -5250]],
      ['strechy', [250, 90, -5250], [280, 18, -5250]],
      ['dalky', [-150, 180, -5250], [300, 20, -5250]],
      ['letadlo', [250, 320, -5250], [250, 0, -5250]],
      ['hranice', [496, null, -5019], [510, 18, -5025]],
    ],
    // Pěší cesta u Ústavní přes x = 500 m mezi 0/−11 a 1/−11.
    routes: [[[496.4, -5019.8], [505.8, -5024.2]]],
  }],
  ['1,-8', {
    views: [
      ['den', [750, null, -3750], [780, 20, -3750]],
      ['strechy', [750, 90, -3750], [780, 18, -3750]],
      ['dalky', [350, 180, -3750], [800, 20, -3750]],
      ['letadlo', [750, 320, -3750], [750, 0, -3750]],
      ['hranice', [1002, null, -3945], [988, 18, -3965]],
    ],
    // Nad Trojou (way 4704629) přes x = 1 000 m.
    routes: [[[1002.5, -3944.7], [996.1, -3962.3]]],
  }],
]);

const waitForAppliedIpr = async (page, { key, active }) => {
  if (!active) return undefined;
  await page.waitForFunction(key => {
    const world = window.game?.world;
    return world?.stats.iprUpgrades > 0 && !world.iprQueue.has(key);
  }, key, { timeout: 60_000 });
  return page.evaluate(key => ({ upgrades: window.game.world.stats.iprUpgrades,
    pending: window.game.world.iprQueue.has(key) }), key);
};

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '3,-10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v27';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v27-${tileArg.replace(',', '_')}`, tile, previous: [], ...test,
  inspect: waitForAppliedIpr });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ pohledu (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum pohledu:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    const fade = { lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris };
    console.log('A/B pás prolnutí (informativně):', JSON.stringify(fade), 'součet', fade.lod0 + fade.lod1);
  }
}
