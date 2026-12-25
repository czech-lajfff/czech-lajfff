// A/B V29 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-1,-11 | 2,-9 | -2,-9.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-1,-11', {
    views: [
      ['den', [-250, null, -5250], [-220, 20, -5250]],
      ['strechy', [-250, 85, -5250], [-220, 20, -5250]],
      ['dalky', [-450, 180, -5250], [-250, 20, -5250]],
      ['letadlo', [-250, 320, -5250], [-250, 0, -5250]],
      ['hranice', [-10, null, -5195], [20, 20, -5195]],
    ],
    // Servisní cesta 56080405 přechází hranici x = 0 mezi dlaždicemi −1/−11 a 0/−11.
    routes: [[[-5, -5195], [5, -5195]]],
    entrances: [{ osm: 2199109117, type: 'cafe' }],
  }],
  ['2,-9', {
    views: [
      ['den', [1250, null, -4250], [1280, 20, -4250]],
      ['strechy', [1250, 85, -4250], [1280, 20, -4250]],
      ['dalky', [1050, 180, -4250], [1250, 20, -4250]],
      ['letadlo', [1250, 320, -4250], [1250, 0, -4250]],
      ['hranice', [1490, null, -4228], [1520, 20, -4228]],
    ],
    // Písečná (way 22758836) přechází x = 1 500 m do sousední dlaždice 3/−9.
    routes: [[[1495, -4228], [1505, -4228]]],
  }],
  ['-2,-9', {
    views: [
      ['den', [-750, null, -4250], [-720, 20, -4250]],
      ['strechy', [-750, 85, -4250], [-720, 20, -4250]],
      ['dalky', [-950, 180, -4250], [-750, 20, -4250]],
      ['letadlo', [-750, 320, -4250], [-750, 0, -4250]],
      ['hranice', [-510, null, -4488], [-480, 20, -4488]],
    ],
    // Ratibořská (way 4877366) přechází x = −500 m do sousední dlaždice −1/−9.
    routes: [[[-505, -4488], [-495, -4488]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-1,-11';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v29';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v29-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ celé pohledy (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum pohledu:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod0Body: batch.geometry.lod0Body - baseline.geometry.lod0Body,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / tělo LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
