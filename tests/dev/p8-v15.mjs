// A/B V15 přes sdílenou kontrolu dávek IPR 3D.
// Jediná dlaždice oddílu p8-15: --tile=4,-9.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [2250, null, -4250], [2280, 20, -4250]],
    ['strechy', [2250, 85, -4250], [2280, 18, -4250]],
    ['dalky', [1850, 180, -4250], [2260, 20, -4250]],
    ['letadlo', [2250, 320, -4250], [2250, 0, -4250]],
    ['hranice', [2010, null, -4325], [2040, 18, -4325]],
  ],
  // Pěšina OSM 37579674 překračuje x = 2 000 m mezi 3/−9 a 4/−9.
  routes: [[[2006, -4383], [2000, -4384.8], [1994, -4386.7]]],
  entrances: [
    { osm: 321225832, type: 'shop' },
    { osm: 321225986, type: 'restaurant' },
    { osm: 895799253, type: 'pub' },
    { osm: 1129766950, type: 'pub' },
    { osm: 1278478292, type: 'restaurant' },
    { osm: 1408426694, type: 'theatre' },
    { osm: 2576657621, type: 'pub' },
    { osm: 2959463851, type: 'fast_food' },
    { osm: 4592770995, type: 'cafe' },
    { osm: 5445273488, type: 'fast_food' },
    { osm: 11381096409, type: 'cafe' },
  ],
};

const tile = [4, -9];
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v15-4_-9';
await checkIprBuildingBatch({ label: 'p8-v15-4_-9', tile, previous: [], ...test });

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
