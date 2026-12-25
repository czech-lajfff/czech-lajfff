// A/B Q02 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-5,-3', {
    routes: [],
    views: [
      ['den', [-2250, null, -1250], [-2220, 20, -1250]],
      ['strechy', [-2250, 85, -1250], [-2220, 18, -1250]],
      ['dalky', [-2700, 180, -1250], [-2260, 20, -1250]],
      ['letadlo', [-2250, 320, -1250], [-2250, 0, -1250]],
      ['hranice', [-2010, null, -1250], [-1990, 18, -1250]],
    ],
    entrances: [
      { osm: 308377158, type: 'restaurant' }, { osm: 12012632897, type: 'restaurant' },
      { osm: 3393539682, type: 'restaurant' }, { osm: 3393539686, type: 'restaurant' },
    ],
  }],
  ['-6,-1', {
    views: [
      ['den', [-2750, null, -250], [-2720, 20, -250]],
      ['strechy', [-2750, 85, -250], [-2720, 18, -250]],
      ['dalky', [-3200, 180, -250], [-2760, 20, -250]],
      ['letadlo', [-2750, 320, -250], [-2750, 0, -250]],
      ['hranice', [-2510, null, -250], [-2490, 18, -250]],
    ],
    // Patočkova/Panenská: pěší přechod přes z = 0 do sousední dlaždice -6/0.
    routes: [[[-2750, -10], [-2751, 10]]],
  }],
  ['-6,0', {
    routes: [],
    views: [
      ['den', [-2750, null, 250], [-2720, 20, 250]],
      ['strechy', [-2750, 85, 250], [-2720, 18, 250]],
      ['dalky', [-3200, 180, 250], [-2760, 20, 250]],
      ['letadlo', [-2750, 320, 250], [-2750, 0, 250]],
      ['hranice', [-2510, null, 250], [-2490, 18, 250]],
    ],
  }],
  ['-4,-5', {
    routes: [],
    views: [
      ['den', [-1750, null, -2250], [-1720, 20, -2250]],
      ['strechy', [-1750, 85, -2250], [-1720, 18, -2250]],
      ['dalky', [-2200, 180, -2250], [-1760, 20, -2250]],
      ['letadlo', [-1750, 320, -2250], [-1750, 0, -2250]],
      ['hranice', [-1510, null, -2250], [-1490, 18, -2250]],
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-5,-3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p6-q02';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p6-q02-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (process.argv.some(arg => arg === '--mode=davka') && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const fallback = process.argv.includes('--no-multidraw') ? 'davka-fallback' : 'davka';
  const batch = JSON.parse(readFileSync(`${out}/${fallback}.json`, 'utf8'));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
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
  if (batch.crossfade && baseline.crossfade) {
    console.log('A/B Δ pásu prolnutí (LOD0 / LOD1 / součet):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      sum: batch.crossfade.tileTris - baseline.crossfade.tileTris,
    }));
  }
}
