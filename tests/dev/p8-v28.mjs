// A/B V28 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=2,-11 | 7,-11 | 7,-10.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['2,-11', {
    routes: [],
    views: [
      ['den', [1250, null, -5250], [1280, 20, -5250]],
      ['strechy', [1250, 85, -5250], [1280, 18, -5250]],
      ['dalky', [800, 180, -5100], [1260, 20, -5100]],
      ['letadlo', [1250, 320, -5250], [1250, 0, -5250]],
      ['hranice', [1250, null, -5008], [1250, 18, -4985]],
    ],
  }],
  ['7,-11', {
    views: [
      ['den', [3750, null, -5250], [3780, 20, -5250]],
      ['strechy', [3750, 85, -5250], [3780, 18, -5250]],
      ['dalky', [3300, 180, -5100], [3760, 20, -5100]],
      ['letadlo', [3750, 320, -5250], [3750, 0, -5250]],
      ['hranice', [3750, null, -5008], [3750, 18, -4985]],
    ],
    // OSM way 19615400, Famfulíkova, vede přes z = −5 000 m do dlaždice 7/−10.
    routes: [[[3568.5, -5001], [3569.8, -4998]]],
    entrances: [{ osm: 895763724, type: 'pub' }, { osm: 1812688015, type: 'shop' }],
  }],
  ['7,-10', {
    routes: [],
    views: [
      ['den', [3750, null, -4750], [3780, 20, -4750]],
      ['strechy', [3750, 85, -4750], [3780, 18, -4750]],
      ['dalky', [3300, 180, -4900], [3760, 20, -4900]],
      ['letadlo', [3750, 320, -4750], [3750, 0, -4750]],
      ['hranice', [3750, null, -4992], [3750, 18, -5015]],
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '2,-11';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ??
  `test-results/p8-v28/${tileArg.replace(',', '_')}`;
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v28-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
