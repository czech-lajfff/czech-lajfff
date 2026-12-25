// A/B M15 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=9,8 | 7,10 | 9,9; --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['9,8', {
    views: [
      ['den', [4750, null, 4250], [4780, 20, 4250]],
      ['strechy', [4750, 85, 4250], [4780, 18, 4250]],
      ['dalky', [4300, 180, 4300], [4760, 20, 4300]],
      ['letadlo', [4750, 320, 4300], [4750, 0, 4300]],
      ['hranice', [4990, null, 4393], [5020, 18, 4393]],
    ],
    // Hlavní (OSM 135036031) překračuje x = 5 000 m na východní hraně.
    routes: [[[4997, 4394.3], [5003, 4392.8]]],
    entrances: [
      { osm: 847537435, type: 'restaurant' }, { osm: 11038771610, type: 'restaurant' },
      { osm: 11941547196, type: 'restaurant' }, { osm: 13994684252, type: 'shop' },
    ],
  }],
  ['7,10', {
    views: [
      ['den', [3750, null, 5250], [3780, 20, 5250]],
      ['strechy', [3750, 85, 5250], [3780, 18, 5250]],
      ['dalky', [3300, 180, 5300], [3760, 20, 5300]],
      ['letadlo', [3750, 320, 5300], [3750, 0, 5300]],
      ['hranice', [3490, null, 5166], [3520, 18, 5166]],
    ],
    // OSM 120673696 překračuje x = 3 500 m na západní hraně.
    routes: [[[3503, 5165.2], [3497, 5166.4]]],
  }],
  ['9,9', {
    views: [
      ['den', [4750, null, 4750], [4780, 20, 4750]],
      ['strechy', [4750, 85, 4750], [4780, 18, 4750]],
      ['dalky', [4300, 180, 4800], [4760, 20, 4800]],
      ['letadlo', [4750, 320, 4800], [4750, 0, 4800]],
      ['hranice', [4490, null, 4574], [4520, 18, 4574]],
    ],
    // Hlavní (OSM 22754035) překračuje x = 4 500 m na západní hraně.
    routes: [[[4503, 4572.1], [4497, 4575]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '9,8';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p4-m15';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p4-m15-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
