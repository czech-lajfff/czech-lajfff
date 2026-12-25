// A/B T19 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=8,0 | 9,0 | 10,-1 | 11,-1.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['8,0', {
    views: [
      ['den', [4250, null, 250], [4280, 20, 250]],
      ['strechy', [4250, 85, 250], [4280, 18, 250]],
      ['dalky', [3800, 180, 400], [4260, 20, 400]],
      ['letadlo', [4250, 320, 400], [4250, 0, 400]],
      ['hranice', [4492, null, 64], [4510, 18, 64]],
    ],
    // Way 398335101 překračuje x = 4 500 m mezi dlaždicemi 8/0 a 9/0.
    routes: [[[4498.5, 64], [4503.2, 64.7]]],
  }],
  ['9,0', {
    views: [
      ['den', [4750, null, 250], [4780, 20, 250]],
      ['strechy', [4750, 85, 250], [4780, 18, 250]],
      ['dalky', [4300, 180, 400], [4760, 20, 400]],
      ['letadlo', [4750, 320, 400], [4750, 0, 400]],
      ['hranice', [4492, null, 64], [4510, 18, 64]],
    ],
    routes: [[[4498.5, 64], [4503.2, 64.7]]],
  }],
  ['10,-1', {
    views: [
      ['den', [5250, null, -250], [5280, 20, -250]],
      ['strechy', [5250, 85, -250], [5280, 18, -250]],
      ['dalky', [4800, 180, -100], [5260, 20, -100]],
      ['letadlo', [5250, 320, -100], [5250, 0, -100]],
      ['hranice', [5490, null, -382], [5510, 18, -382]],
    ],
    // Footway 893295685 překračuje x = 5 500 m mezi dlaždicemi 10/−1 a 11/−1.
    routes: [[[5498.8, -388.2], [5502.9, -369.6]]],
    entrances: [
      { osm: 308582119, type: 'restaurant' },
      { osm: 308582253, type: 'shop' },
    ],
  }],
  ['11,-1', {
    views: [
      ['den', [5750, null, -250], [5780, 20, -250]],
      ['strechy', [5750, 85, -250], [5780, 18, -250]],
      ['dalky', [5300, 180, -100], [5760, 20, -100]],
      ['letadlo', [5750, 320, -100], [5750, 0, -100]],
      ['hranice', [5490, null, -382], [5510, 18, -382]],
    ],
    routes: [[[5498.8, -388.2], [5502.9, -369.6]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '8,0';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p3-t19';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p3-t19-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
