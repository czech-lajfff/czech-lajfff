// A/B V12 přes sdílenou kontrolu dávek IPR 3D; dlaždice 5/−8.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [2750, null, -3750], [2780, 20, -3750]],
    ['strechy', [2750, 85, -3750], [2780, 18, -3750]],
    ['dalky', [2300, 180, -3700], [2760, 20, -3700]],
    ['letadlo', [2750, 320, -3700], [2750, 0, -3700]],
    ['hranice', [2990, null, -3917], [3010, 18, -3912]],
  ],
  // Footway OSM way 86645408 přechází z 5/−8 do 6/−8 přes x = 3 000 m.
  routes: [[[2997, -3915], [3005, -3910]]],
  entrances: [
    { osm: 5480359081, type: 'cafe' },
    { osm: 1557970956, type: 'bar' },
    { osm: 2898955510, type: 'restaurant' },
    { osm: 7576723569, type: 'restaurant' },
    { osm: 5439348631, type: 'restaurant' },
    { osm: 2605824558, type: 'pub' },
    { osm: 4666185410, type: 'fast_food' },
  ],
};

const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v12';
await checkIprBuildingBatch({ label: 'p8-v12', tile: [5, -8], previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const name = noMulti ? 'davka-fallback' : 'davka';
  const batch = JSON.parse(readFileSync(`${out}/${name}.json`, 'utf8'));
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
