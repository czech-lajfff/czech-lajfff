// A/B R08 přes sdílenou kontrolu dávek IPR 3D; --tile=tx,tz volí jednu dlaždici.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-4,7', {
    routes: [],
    views: [
      ['den', [-1750, null, 3750], [-1720, 20, 3750]],
      ['strechy', [-1750, 85, 3750], [-1720, 18, 3750]],
      ['dalky', [-2250, 180, 3750], [-1760, 20, 3750]],
      ['letadlo', [-1750, 320, 3750], [-1750, 0, 3750]],
      ['hranice', [-1508, null, 3802], [-1490, 18, 3810]],
    ],
  }],
  ['-7,5', {
    routes: [],
    views: [
      ['den', [-3250, null, 2750], [-3220, 20, 2750]],
      ['strechy', [-3250, 85, 2750], [-3220, 18, 2750]],
      ['dalky', [-3750, 180, 2750], [-3260, 20, 2750]],
      ['letadlo', [-3250, 320, 2750], [-3250, 0, 2750]],
      ['hranice', [-3250, null, 2990], [-3250, 18, 3015]],
    ],
  }],
  ['-6,6', {
    routes: [],
    views: [
      ['den', [-2750, null, 3250], [-2720, 20, 3250]],
      ['strechy', [-2750, 85, 3250], [-2720, 18, 3250]],
      ['dalky', [-3250, 180, 3250], [-2760, 20, 3250]],
      ['letadlo', [-2750, 320, 3250], [-2750, 0, 3250]],
      ['hranice', [-2685, null, 3010], [-2680, 18, 2990]],
    ],
  }],
  ['-2,8', {
    views: [
      ['den', [-750, null, 4250], [-720, 20, 4250]],
      ['strechy', [-750, 85, 4250], [-720, 18, 4250]],
      ['dalky', [-1250, 180, 4250], [-760, 20, 4250]],
      ['letadlo', [-750, 320, 4250], [-750, 0, 4250]],
      ['hranice', [-510, null, 4420], [-490, 18, 4423]],
    ],
    // Pěšina OSM 1451808938 vede přes x = −500 m mezi dlaždicemi −2/8 a −1/8.
    routes: [[[-490, 4423.5], [-510, 4416.5]]],
    entrances: [
      { osm: 3164226654, type: 'restaurant' },
      { osm: 13970693448, type: 'restaurant' },
      { osm: 13970682287, type: 'fast_food' },
    ],
  }],
]);

const option = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const tileArg = option('tile') ?? '-4,7';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = option('mode') ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = option('out') ?? 'test-results/p5-r08';
const resultFile = join(out, `${noMulti ? `${mode}-fallback` : mode}.json`);

await checkIprBuildingBatch({
  label: `p5-r08-${tileArg.replaceAll(',', '_').replaceAll('-', 'm')}`,
  tile, previous: [], ...test,
});

if (mode === 'davka' && option('srovnat')) {
  const baseline = JSON.parse(readFileSync(option('srovnat'), 'utf8'));
  const batch = JSON.parse(readFileSync(resultFile, 'utf8'));
  const deltas = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  const maximum = Math.max(0, geometryDelta.lod0, geometryDelta.lod1,
    ...Object.values(deltas).flatMap(row => [row.lod0, row.lod1]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(deltas));
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  console.log('Maximum A/B:', maximum);
}
