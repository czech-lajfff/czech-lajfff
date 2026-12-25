// A/B U10: Praha 7/8, dlaždice −1/−4, −1/−3 a 5/−5.
// --tile=-1,-4|--tile=-1,-3|--tile=5,-5; --mode=main|davka|chybi|chybny-hash.
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-1,-4', {
    views: [
      ['den', [-250, null, -1750], [-220, 20, -1750]],
      ['strechy', [-250, 85, -1750], [-220, 18, -1750]],
      ['dalky', [-700, 180, -1600], [-260, 20, -1750]],
      ['letadlo', [-250, 320, -1750], [-250, 0, -1750]],
      ['hranice', [-184, null, -1492], [-210, 18, -1510]],
    ],
    // Korunovační kříží hranici z/−1500 m (dlaždice −1/−4 ↔ −1/−3).
    routes: [[[-191, -1504], [-178, -1496]]],
    entrances: [{ osm: 11872406581, type: 'cafe' }],
  }],
  ['-1,-3', {
    views: [
      ['den', [-250, null, -1250], [-220, 20, -1250]],
      ['strechy', [-250, 85, -1250], [-220, 18, -1250]],
      ['dalky', [-700, 180, -1100], [-260, 20, -1250]],
      ['letadlo', [-250, 320, -1250], [-250, 0, -1250]],
      ['hranice', [-184, null, -1492], [-210, 18, -1510]],
    ],
    routes: [[[-191, -1504], [-178, -1496]]],
  }],
  ['5,-5', {
    views: [
      ['den', [2750, null, -2250], [2780, 20, -2250]],
      ['strechy', [2750, 85, -2250], [2780, 18, -2250]],
      ['dalky', [2300, 180, -2100], [2760, 20, -2250]],
      ['letadlo', [2750, 320, -2250], [2750, 0, -2250]],
      ['hranice', [2990, null, -2250], [2970, 18, -2250]],
    ],
    routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-1,-4';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u10';
const tile = tileArg.split(',').map(Number);
const previous = [];
await checkIprBuildingBatch({ label: `p7-u10-${tileArg.replaceAll(',', '_')}`, tile,
  previous, ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ dlaždice (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  if (geometryDelta.lod0 > 2_000 || geometryDelta.lod1 > 2_000) {
    throw new Error(`Celá geometrie překročila mez: ΔLOD0 ${geometryDelta.lod0}, ΔLOD1 ${geometryDelta.lod1}.`);
  }
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
