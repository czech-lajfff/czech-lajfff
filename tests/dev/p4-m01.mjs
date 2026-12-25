// A/B M01 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=2,5 | -1,6 | 0,6 | 3,5.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const routeEast = [[1496, 2836], [1504, 2835]]; // Svatoslavova, hranice 2/5–3/5.
const routeWest = [[-4, 3158], [4, 3157]]; // Podolská, hranice −1/6–0/6.
const cases = new Map([
  ['2,5', {
    views: [
      ['den', [1250, null, 2750], [1280, 20, 2750]],
      ['strechy', [1250, 85, 2750], [1280, 18, 2750]],
      ['dalky', [800, 180, 2900], [1260, 20, 2900]],
      ['letadlo', [1250, 320, 2750], [1250, 0, 2750]],
      ['hranice', [1490, null, 2835], [1510, 18, 2835]],
    ],
    routes: [routeEast],
  }],
  ['-1,6', {
    views: [
      ['den', [-250, null, 3250], [-220, 20, 3250]],
      ['strechy', [-250, 85, 3250], [-220, 18, 3250]],
      ['dalky', [-700, 180, 3400], [-240, 20, 3400]],
      ['letadlo', [-250, 320, 3250], [-250, 0, 3250]],
      ['hranice', [-10, null, 3158], [10, 18, 3158]],
    ],
    routes: [routeWest],
    entrances: [
      { osm: 316774872, type: 'shop' },
      { osm: 316774873, type: 'fast_food' },
      { osm: 316778801, type: 'pub' },
      { osm: 334342242, type: 'restaurant' },
      { osm: 1165918447, type: 'restaurant' },
      { osm: 1165918447, type: 'cafe' },
    ],
  }],
  ['0,6', {
    views: [
      ['den', [250, null, 3250], [280, 20, 3250]],
      ['strechy', [250, 85, 3250], [280, 18, 3250]],
      ['dalky', [-200, 180, 3400], [260, 20, 3400]],
      ['letadlo', [250, 320, 3250], [250, 0, 3250]],
      ['hranice', [-10, null, 3158], [10, 18, 3158]],
    ],
    routes: [routeWest],
  }],
  ['3,5', {
    views: [
      ['den', [1750, null, 2750], [1780, 20, 2750]],
      ['strechy', [1750, 85, 2750], [1780, 18, 2750]],
      ['dalky', [1300, 180, 2900], [1760, 20, 2900]],
      ['letadlo', [1750, 320, 2750], [1750, 0, 2750]],
      ['hranice', [1510, null, 2835], [1490, 18, 2835]],
    ],
    routes: [routeEast],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '2,5';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p4-m01';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p4-m01-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const deltas = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('M01 A/B Δ celé dlaždice v pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(deltas));
  console.log('M01 maximum pohledů:', Math.max(0, ...Object.values(deltas).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('M01 A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    console.log('M01 A/B Δ pás prolnutí (LOD0 / LOD1):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
    }));
  }
}
