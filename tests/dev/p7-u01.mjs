// A/B U01 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=1,-3 | -2,-6 | -1,-6.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['1,-3', {
    views: [
      ['den', [750, null, -1250], [780, 20, -1250]],
      ['strechy', [750, 85, -1250], [780, 18, -1250]],
      ['dalky', [450, 180, -1050], [760, 20, -1240]],
      ['letadlo', [750, 320, -1000], [750, 0, -1000]],
      ['hranice', [992, null, -1227], [1010, 18, -1227]],
    ],
    // Footway 482520318 překračuje x = 1 000 m mezi 1/−3 a 2/−3.
    routes: [[[998.8, -1227.4], [1003, -1227.5]]],
    entrances: [{ osm: 296752712, type: 'cafe' }],
  }],
  ['-2,-6', {
    views: [
      ['den', [-800, null, -2550], [-770, 20, -2550]],
      ['strechy', [-800, 85, -2550], [-770, 18, -2550]],
      ['dalky', [-1050, 180, -2450], [-790, 20, -2550]],
      ['letadlo', [-800, 320, -2500], [-800, 0, -2500]],
      ['hranice', [-510, null, -2580], [-650, 18, -2550]],
    ],
    // Za Elektrárnou (way 25400092) přechází do −1/−6 a zpět.
    routes: [[[-502, -2580.5], [-498, -2580.5]]],
  }],
  ['-1,-6', {
    views: [
      ['den', [-250, null, -2750], [-220, 20, -2750]],
      ['strechy', [-250, 85, -2750], [-220, 18, -2750]],
      ['dalky', [-550, 180, -2450], [-240, 20, -2740]],
      ['letadlo', [-250, 320, -2500], [-250, 0, -2500]],
      ['hranice', [-490, null, -2580], [-350, 18, -2750]],
    ],
    routes: [[[-498, -2580.5], [-502, -2580.5]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '1,-3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice: ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u01';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p7-u01-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
