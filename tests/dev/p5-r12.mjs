// A/B R12 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-8,6 | -7,7 | -10,3 | -9,5.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-8,6', {
    views: [
      ['den', [-3750, null, 3250], [-3720, 20, 3250]],
      ['strechy', [-3750, 85, 3250], [-3720, 18, 3250]],
      ['dalky', [-4050, 180, 3050], [-3740, 20, 3250]],
      ['letadlo', [-3750, 320, 3250], [-3750, 0, 3250]],
      ['hranice', [-3503, null, 3191.5], [-3470, 18, 3191.5]],
    ],
    // Jinonická (way 32941991) překračuje x = −3 500 mezi −8/6 a −7/6.
    routes: [[[-3503, 3191.5], [-3497, 3191.5]]],
    entrances: [{ osm: 5244052651, type: 'shop' }],
  }],
  ['-7,7', {
    views: [
      ['den', [-3250, null, 3750], [-3220, 20, 3750]],
      ['strechy', [-3250, 85, 3750], [-3220, 18, 3750]],
      ['dalky', [-3550, 180, 3550], [-3240, 20, 3750]],
      ['letadlo', [-3250, 320, 3750], [-3250, 0, 3750]],
      ['hranice', [-3503, null, 3582.5], [-3470, 18, 3582.5]],
    ],
    // Hranice se pěšky ověřuje v −8/6, −10/3 a −9/5; zde zůstává jen kamerový pohled.
    routes: [],
  }],
  ['-10,3', {
    views: [
      ['den', [-4750, null, 1750], [-4720, 20, 1750]],
      ['strechy', [-4750, 85, 1750], [-4720, 18, 1750]],
      ['dalky', [-5050, 180, 1550], [-4740, 20, 1750]],
      ['letadlo', [-4750, 320, 1750], [-4750, 0, 1750]],
      ['hranice', [-4503, null, 1565.4], [-4470, 18, 1565.4]],
    ],
    // Pod Kotlářkou (way 93571910) překračuje x = −4 500 do dlaždice −9/3.
    routes: [[[-4503, 1565.4], [-4497, 1565.4]]],
  }],
  ['-9,5', {
    views: [
      ['den', [-4250, null, 2750], [-4220, 20, 2750]],
      ['strechy', [-4250, 85, 2750], [-4220, 18, 2750]],
      ['dalky', [-4550, 180, 2550], [-4240, 20, 2750]],
      ['letadlo', [-4250, 320, 2750], [-4250, 0, 2750]],
      ['hranice', [-4003, null, 2805.3], [-3970, 18, 2805.3]],
    ],
    // Štěpánkova (way 4672515) přechází přes x = −4 000 do dlaždice −8/5.
    routes: [[[-4003, 2805.3], [-3997, 2805.3]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-8,6';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p5-r12';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p5-r12-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
