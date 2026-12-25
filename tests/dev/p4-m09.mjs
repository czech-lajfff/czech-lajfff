// A/B M09 přes sdílenou kontrolu dávek IPR 3D; --tile=x,z a --mode=… přebírá knihovna.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['1,10', {
    routes: [],
    views: [
      ['den', [750, null, 5250], [780, 20, 5250]],
      ['strechy', [750, 85, 5250], [780, 18, 5250]],
      ['dalky', [300, 180, 5400], [760, 20, 5400]],
      ['letadlo', [750, 320, 5250], [750, 0, 5250]],
      ['hranice', [980, null, 5250], [1010, 18, 5250]],
    ],
  }],
  ['7,7', {
    routes: [],
    views: [
      ['den', [3750, null, 3750], [3780, 20, 3750]],
      ['strechy', [3750, 85, 3750], [3780, 18, 3750]],
      ['dalky', [3300, 180, 3900], [3760, 20, 3900]],
      ['letadlo', [3750, 320, 3750], [3750, 0, 3750]],
      ['hranice', [3990, null, 3750], [4010, 18, 3750]],
    ],
  }],
  ['6,8', {
    views: [
      ['den', [3250, null, 4250], [3280, 20, 4250]],
      ['strechy', [3250, 85, 4250], [3280, 18, 4250]],
      ['dalky', [2800, 180, 4400], [3260, 20, 4400]],
      ['letadlo', [3250, 320, 4250], [3250, 0, 4250]],
      ['hranice', [3280, null, 4485], [3280, 18, 4515]],
    ],
    // Ulice Na novině překračuje z = 4 500 mezi dlaždicemi 6/8 a 6/9.
    routes: [[[3280.3, 4490], [3280.3, 4510]]],
  }],
  ['2,10', {
    routes: [],
    views: [
      ['den', [1250, null, 5250], [1280, 20, 5250]],
      ['strechy', [1250, 85, 5250], [1280, 18, 5250]],
      ['dalky', [800, 180, 5400], [1260, 20, 5400]],
      ['letadlo', [1250, 320, 5250], [1250, 0, 5250]],
      ['hranice', [1490, null, 5250], [1510, 18, 5250]],
    ],
    entrances: [
      { osm: 3665732839, type: 'restaurant' },
      { osm: 296500992, type: 'shop' },
      { osm: 4945956128, type: 'pub' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '1,10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p4-m09';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p4-m09-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ celé dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
