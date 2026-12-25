// A/B V23 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=6,-8 | 2,-7 | 3,-11 | -4,-11.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['6,-8', {
    views: [
      ['den', [3250, null, -3750], [3280, 20, -3750]],
      ['strechy', [3250, 85, -3750], [3280, 18, -3750]],
      ['dalky', [2800, 180, -3750], [3260, 20, -3750]],
      ['letadlo', [3250, 320, -3750], [3250, 0, -3750]],
      ['hranice', [3492, null, -3793], [3510, 18, -3793]],
    ],
    // OSM living_street way 889162055 překračuje x = 3 500 m do 7/−8.
    routes: [[[3490, -3791], [3510, -3807]]],
    entrances: [{ osm: 9018622549, type: 'shop' }],
  }],
  ['2,-7', {
    views: [
      ['den', [1250, null, -3250], [1280, 20, -3250]],
      ['strechy', [1250, 85, -3250], [1280, 18, -3250]],
      ['dalky', [800, 180, -3250], [1260, 20, -3250]],
      ['letadlo', [1250, 320, -3250], [1250, 0, -3250]],
      ['hranice', [1492, null, -3250], [1510, 18, -3250]],
    ],
    routes: [],
  }],
  ['3,-11', {
    views: [
      ['den', [1750, null, -5250], [1780, 20, -5250]],
      ['strechy', [1750, 85, -5250], [1780, 18, -5250]],
      ['dalky', [1300, 180, -5250], [1760, 20, -5250]],
      ['letadlo', [1750, 320, -5250], [1750, 0, -5250]],
      ['hranice', [1750, null, -5008], [1750, 18, -4990]],
    ],
    routes: [],
  }],
  ['-4,-11', {
    views: [
      ['den', [-1750, null, -5250], [-1720, 20, -5250]],
      ['strechy', [-1750, 85, -5250], [-1720, 18, -5250]],
      ['dalky', [-2200, 180, -5250], [-1740, 20, -5250]],
      ['letadlo', [-1750, 320, -5250], [-1750, 0, -5250]],
      ['hranice', [-1508, null, -5250], [-1490, 18, -5250]],
    ],
    routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '6,-8';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v23';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v23-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
