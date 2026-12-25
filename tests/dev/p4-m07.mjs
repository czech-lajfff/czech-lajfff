// A/B M07 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=2,9 | 6,7 | 3,9 | 5,8.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['2,9', {
    views: [
      ['den', [1250, null, 4750], [1280, 20, 4750]],
      ['strechy', [1250, 85, 4750], [1280, 18, 4750]],
      ['dalky', [800, 180, 4800], [1260, 20, 4800]],
      ['letadlo', [1250, 320, 4750], [1250, 0, 4750]],
      ['hranice', [1490, null, 4670], [1510, 18, 4670]],
    ],
    // Pacovská překračuje x = 1 500 m mezi dlaždicemi 2/9 a 3/9.
    routes: [[[1490, 4663], [1510.6, 4682.6]]],
    entrances: [{ osm: 483092322, type: 'restaurant' }],
  }],
  ['6,7', {
    views: [
      ['den', [3250, null, 3750], [3280, 20, 3750]],
      ['strechy', [3250, 85, 3750], [3280, 18, 3750]],
      ['dalky', [2800, 180, 3800], [3260, 20, 3800]],
      ['letadlo', [3250, 320, 3750], [3250, 0, 3750]],
      ['hranice', [3490, null, 3750], [3510, 18, 3750]],
    ],
    routes: [],
  }],
  ['3,9', {
    views: [
      ['den', [1750, null, 4750], [1780, 20, 4750]],
      ['strechy', [1750, 85, 4750], [1780, 18, 4750]],
      ['dalky', [1300, 180, 4800], [1760, 20, 4800]],
      ['letadlo', [1750, 320, 4750], [1750, 0, 4750]],
      ['hranice', [1510, null, 4670], [1490, 18, 4670]],
    ],
    routes: [],
  }],
  ['5,8', {
    views: [
      ['den', [2750, null, 4250], [2780, 20, 4250]],
      ['strechy', [2750, 85, 4250], [2780, 18, 4250]],
      ['dalky', [2300, 180, 4300], [2760, 20, 4300]],
      ['letadlo', [2750, 320, 4250], [2750, 0, 4250]],
      ['hranice', [2990, null, 4250], [3010, 18, 4250]],
    ],
    routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '2,9';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p4-m07';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p4-m07-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  console.log('Maximum A/B:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    console.log('A/B Δ pásu prolnutí (LOD0 / LOD1):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
    }));
  }
}
