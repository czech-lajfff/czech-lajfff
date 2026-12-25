// A/B V03 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=8,-6 | 6,-7 | 6,-4.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['8,-6', {
    views: [
      ['den', [4250, null, -2750], [4280, 20, -2750]],
      ['strechy', [4250, 85, -2750], [4280, 18, -2750]],
      ['dalky', [3750, 180, -2750], [4260, 20, -2750]],
      ['letadlo', [4250, 320, -2750], [4250, 0, -2750]],
      ['hranice', [4492, null, -2835], [4510, 18, -2836]],
    ],
    // Way 667481410 překračuje x = 4 500 m mezi dlaždicemi 8/−6 a 9/−6.
    routes: [[[4497, -2835], [4503, -2838]]],
    entrances: [{ osm: 3519526233, type: 'restaurant' }],
  }],
  ['6,-7', {
    views: [
      ['den', [3250, null, -3250], [3280, 20, -3250]],
      ['strechy', [3250, 85, -3250], [3280, 18, -3250]],
      ['dalky', [2750, 180, -3250], [3260, 20, -3250]],
      ['letadlo', [3250, 320, -3250], [3250, 0, -3250]],
      ['hranice', [3390, null, -2992], [3392, 18, -3010]],
    ],
    // Footway 511468058 překračuje z = −3 000 m mezi dlaždicemi 6/−7 a 6/−6.
    routes: [[[3393, -2996], [3392, -3004]]],
    entrances: [{ osm: 756793917, type: 'restaurant' }],
  }],
  ['6,-4', {
    views: [
      ['den', [3250, null, -1750], [3280, 20, -1750]],
      ['strechy', [3250, 85, -1750], [3280, 18, -1750]],
      ['dalky', [2750, 180, -1750], [3260, 20, -1750]],
      ['letadlo', [3250, 320, -1750], [3250, 0, -1750]],
      ['hranice', [3490, null, -1934], [3510, 18, -1938]],
    ],
    // Smrčkova (way 545271273) překračuje x = 3 500 m do dlaždice 7/−4.
    routes: [[[3496, -1934], [3504, -1938]]],
    entrances: [{ osm: 7640772270, type: 'restaurant' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '8,-6';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v03';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v03-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
