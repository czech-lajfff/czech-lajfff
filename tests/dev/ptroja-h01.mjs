// A/B H01 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-1,-7 | 0,-7 | -2,-7 | -3,-7.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-1,-7', {
    routes: [],
    views: [
      ['den', [-250, null, -3250], [-220, 20, -3250]],
      ['strechy', [-250, 85, -3250], [-220, 18, -3250]],
      ['dalky', [-450, 180, -3020], [-250, 20, -3020]],
      ['letadlo', [-250, 320, -3250], [-250, 0, -3250]],
      ['hranice', [-10, null, -3250], [10, 18, -3250]],
    ],
    entrances: [
      { osm: 4321849718, type: 'cafe' },
      { osm: 13970692761, type: 'restaurant' },
    ],
  }],
  ['0,-7', {
    routes: [],
    views: [
      ['den', [250, null, -3250], [280, 20, -3250]],
      ['strechy', [250, 85, -3250], [280, 18, -3250]],
      ['dalky', [50, 180, -3020], [250, 20, -3020]],
      ['letadlo', [250, 320, -3250], [250, 0, -3250]],
      ['hranice', [-10, null, -3250], [10, 18, -3250]],
    ],
    entrances: [{ osm: 1444242390, type: 'restaurant' }],
  }],
  ['-2,-7', {
    views: [
      ['den', [-750, null, -3250], [-720, 20, -3250]],
      ['strechy', [-750, 85, -3250], [-720, 18, -3250]],
      ['dalky', [-950, 180, -3020], [-750, 20, -3020]],
      ['letadlo', [-750, 320, -3250], [-750, 0, -3250]],
      ['hranice', [-510, null, -3260], [-490, 18, -3260]],
    ],
    // Way 33757185 (Trojská) překračuje x = −500 mezi dlaždicemi −2/−7 a −1/−7.
    routes: [[[-505.7, -3257.9], [-495.7, -3261.2]]],
    entrances: [
      { osm: 3475173907, type: 'restaurant' },
      { osm: 3671789746, type: 'restaurant' },
      { osm: 1813147568, type: 'restaurant' },
      { osm: 3669731316, type: 'fast_food' },
    ],
  }],
  ['-3,-7', {
    routes: [],
    views: [
      ['den', [-1250, null, -3250], [-1220, 20, -3250]],
      ['strechy', [-1250, 85, -3250], [-1220, 18, -3250]],
      ['dalky', [-1450, 180, -3020], [-1250, 20, -3020]],
      ['letadlo', [-1250, 320, -3250], [-1250, 0, -3250]],
      ['hranice', [-1010, null, -3260], [-990, 18, -3260]],
    ],
    entrances: [
      { osm: 1813147552, type: 'restaurant' },
      { osm: 1813147561, type: 'fast_food' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-1,-7';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/ptroja-h01';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `ptroja-h01-${tileArg.replace(',', '_')}`, out, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(delta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${delta.lod0} > 2 000`);
  assert.ok(delta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${delta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, delta.lod0, delta.lod1));
}
