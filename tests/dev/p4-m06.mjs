// A/B M06 přes sdílenou kontrolu dávek IPR 3D; jedna dlaždice na běh.
// --tile=-1,9 | 0,9 | 1,9 | 4,8; --mode= bez | main | davka | chybi | chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-1,9', {
    views: [
      ['den', [-250, null, 4750], [-220, 20, 4750]],
      ['strechy', [-250, 85, 4750], [-220, 18, 4750]],
      ['dalky', [-750, 180, 4750], [-260, 20, 4750]],
      ['letadlo', [-250, 320, 4750], [-250, 0, 4750]],
      ['hranice', [-15, null, 4722], [15, 18, 4722]],
    ],
    routes: [[[-8, 4722], [8, 4729]]],
    entrances: [{ osm: 3623134029, type: 'restaurant' }],
  }],
  ['0,9', {
    views: [
      ['den', [250, null, 4750], [280, 20, 4750]],
      ['strechy', [250, 85, 4750], [280, 18, 4750]],
      ['dalky', [-250, 180, 4750], [240, 20, 4750]],
      ['letadlo', [250, 320, 4750], [250, 0, 4750]],
      ['hranice', [490, null, 4772], [510, 18, 4772]],
    ],
    routes: [[[490, 4776], [510, 4768]]],
    entrances: [{ osm: 6291971143, type: 'cafe' }],
  }],
  ['1,9', {
    views: [
      ['den', [750, null, 4750], [780, 20, 4750]],
      ['strechy', [750, 85, 4750], [780, 18, 4750]],
      ['dalky', [250, 180, 4750], [740, 20, 4750]],
      ['letadlo', [750, 320, 4750], [750, 0, 4750]],
      ['hranice', [510, null, 4887], [490, 18, 4887]],
    ],
    routes: [[[510, 4887], [490, 4887]]],
    entrances: [{ osm: 776060366, type: 'cafe' }],
  }],
  ['4,8', {
    views: [
      ['den', [2250, null, 4250], [2280, 20, 4250]],
      ['strechy', [2250, 85, 4250], [2280, 18, 4250]],
      ['dalky', [1750, 180, 4250], [2240, 20, 4250]],
      ['letadlo', [2250, 320, 4250], [2250, 0, 4250]],
      ['hranice', [2010, null, 4329], [1990, 18, 4329]],
    ],
    routes: [[[1992, 4328], [2008, 4329]]],
    entrances: [{ osm: 483628414, type: 'restaurant' }, { osm: 1129280680, type: 'restaurant' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-1,9';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p4-m06';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p4-m06-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
