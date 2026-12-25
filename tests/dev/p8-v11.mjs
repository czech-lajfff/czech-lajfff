// A/B V11 přes sdílenou kontrolu dávek IPR 3D.
// Režimy: main, davka, chybi, chybny-hash; --no-multidraw ověří i náhradní vykreslování.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [3750, null, -4250], [3780, 20, -4250]],
    ['strechy', [3750, 85, -4250], [3780, 18, -4250]],
    ['dalky', [3300, 180, -4250], [3760, 20, -4250]],
    ['letadlo', [3750, 320, -4250], [3750, 0, -4250]],
    ['hranice', [3992, null, -4250], [4012, 18, -4250]],
  ],
  // Cesta Pod Vodárenskou věží (OSM 194011509) překračuje z = −4 000 m do 7/−8.
  routes: [[[3758, -4006], [3714, -3986]]],
  entrances: [
    { osm: 3902931163, type: 'shop' },
    { osm: 1633669170, type: 'shop' },
    { osm: 150746535, type: 'restaurant' },
  ],
};

const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v11';
if (!['main', 'davka', 'chybi', 'chybny-hash'].includes(mode)) throw new Error(`Neznámý režim ${mode}.`);

await checkIprBuildingBatch({ label: `p8-v11-7_-9`, tile: [7, -9], previous: [], ...test });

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
    lod0Body: batch.geometry.lod0Body - baseline.geometry.lod0Body,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  console.log('ΔLOD0 v pásu prolnutí (tělo bez říms):', geometryDelta.lod0Body);
}
