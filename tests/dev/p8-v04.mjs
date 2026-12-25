// A/B V04 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=4,-7 | 8,-5 | 5,-6.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['4,-7', {
    views: [
      ['den', [2250, null, -3250], [2280, 20, -3250]],
      ['strechy', [2250, 85, -3250], [2280, 18, -3250]],
      ['dalky', [1800, 180, -3000], [2260, 20, -3000]],
      ['letadlo', [2250, 320, -3250], [2250, 0, -3250]],
      ['hranice', [2492, null, -3336.5], [2510, 18, -3336.5]],
    ],
    // Footway way 127731906 překračuje x = 2 500 m mezi 4/−7 a 5/−7.
    routes: [[[2498.5, -3336.5], [2503.2, -3336.5]]],
    entrances: [{ osm: 9514363871, type: 'restaurant' }],
  }],
  ['8,-5', {
    views: [
      ['den', [4250, null, -2250], [4280, 20, -2250]],
      ['strechy', [4250, 85, -2250], [4280, 18, -2250]],
      ['dalky', [3800, 180, -2050], [4260, 20, -2050]],
      ['letadlo', [4250, 320, -2250], [4250, 0, -2250]],
      ['hranice', [4492, null, -2254.3], [4510, 18, -2254.3]],
    ],
    // Kovanecká way 488415132 překračuje x = 4 500 m mezi 8/−5 a 9/−5.
    routes: [[[4498.5, -2254.3], [4503.2, -2254.3]]],
    entrances: [
      { osm: 2047259012, type: 'restaurant' },
      { osm: 3754353934, type: 'shop' },
    ],
  }],
  ['5,-6', {
    views: [
      ['den', [2750, null, -2750], [2780, 20, -2750]],
      ['strechy', [2750, 85, -2750], [2780, 18, -2750]],
      ['dalky', [2300, 180, -2550], [2760, 20, -2550]],
      ['letadlo', [2750, 320, -2750], [2750, 0, -2750]],
      ['hranice', [2992, null, -2681], [3010, 18, -2681]],
    ],
    // Footway way 142834669 překračuje x = 3 000 m mezi 5/−6 a 6/−6.
    routes: [[[2998.5, -2681], [3003.2, -2681]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,-7';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v04';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v04-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
