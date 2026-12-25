// A/B V08 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=4,-2 | 3,-7.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['4,-2', {
    views: [
      ['den', [2250, null, -750], [2280, 20, -750]],
      ['strechy', [2250, 85, -750], [2280, 18, -750]],
      ['dalky', [1850, 180, -1050], [2260, 20, -750]],
      ['letadlo', [2250, 320, -750], [2250, 0, -750]],
      ['hranice', [2492, null, -895], [2510, 18, -895]],
    ],
    // OSM service road 1215031015 vede přes x = 2 500 m mezi dlaždicemi 4/−2 a 5/−2.
    routes: [[[2498.7, -892.6], [2503, -888.3]]],
    entrances: [
      { osm: 296623598, type: 'shop' },
      { osm: 296725781, type: 'restaurant' },
      { osm: 296741163, type: 'restaurant' },
      { osm: 296795968, type: 'restaurant' },
      { osm: 1317088234, type: 'cafe' },
    ],
  }],
  ['3,-7', {
    views: [
      ['den', [1750, null, -3250], [1780, 20, -3250]],
      ['strechy', [1750, 85, -3250], [1780, 18, -3250]],
      ['dalky', [1450, 180, -3450], [1740, 20, -3250]],
      ['letadlo', [1750, 320, -3250], [1750, 0, -3250]],
      ['hranice', [1992, null, -3250], [2010, 18, -3250]],
    ],
    routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,-2';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v08';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v08-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod0Body: batch.geometry.lod0Body - baseline.geometry.lod0Body,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / tělo pásu / LOD1):', JSON.stringify(geometryDelta));
}
