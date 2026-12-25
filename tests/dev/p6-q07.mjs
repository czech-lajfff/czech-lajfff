// A/B Q07 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-7,-4 | -8,-1 | -8,0 | -8,-2.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-7,-4', {
    views: [
      ['den', [-3250, null, -1750], [-3220, 20, -1750]],
      ['strechy', [-3250, 85, -1750], [-3220, 18, -1750]],
      ['dalky', [-3800, 180, -1750], [-3260, 20, -1750]],
      ['letadlo', [-3250, 320, -1750], [-3250, 0, -1750]],
      ['hranice', [-3008, null, -1750], [-2988, 18, -1750]],
    ], routes: [],
  }],
  ['-8,-1', {
    views: [
      ['den', [-3750, null, -250], [-3720, 20, -250]],
      ['strechy', [-3750, 85, -250], [-3720, 18, -250]],
      ['dalky', [-4250, 180, -250], [-3760, 20, -250]],
      ['letadlo', [-3750, 320, -250], [-3750, 0, -250]],
      ['hranice', [-3750, null, -8], [-3750, 18, 12]],
    ], routes: [[[-3869, -8], [-3869, 8]]],
  }],
  ['-8,0', {
    views: [
      ['den', [-3750, null, 250], [-3720, 20, 250]],
      ['strechy', [-3750, 85, 250], [-3720, 18, 250]],
      ['dalky', [-4250, 180, 250], [-3760, 20, 250]],
      ['letadlo', [-3750, 320, 250], [-3750, 0, 250]],
      ['hranice', [-3750, null, 8], [-3750, 18, -12]],
    ], routes: [[[-3869, 8], [-3869, -8]]],
    entrances: [
      { osm: 2885521901, type: 'restaurant' }, { osm: 2885521902, type: 'restaurant' },
      { osm: 14175073882, type: 'cafe' }, { osm: 296726794, type: 'pub' },
    ],
  }],
  ['-8,-2', {
    views: [
      ['den', [-3750, null, -750], [-3720, 20, -750]],
      ['strechy', [-3750, 85, -750], [-3720, 18, -750]],
      ['dalky', [-4250, 180, -750], [-3760, 20, -750]],
      ['letadlo', [-3750, 320, -750], [-3750, 0, -750]],
      ['hranice', [-3900, null, -492], [-3900, 18, -512]],
    ], routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-7,-4';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p6-q07';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p6-q07-${tileArg.replace(',', '_')}`, tile, previous: [], ...test, out });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const maximum = Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1)));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', maximum);
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
    ...(batch.crossfade && baseline.crossfade ? {
      crossfadeLod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      crossfadeLod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
    } : {}),
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  assert.ok(Object.values(delta).every(row => row.calls === 0), 'Dávka nesmí přidat draw call.');
  console.log('A/B Δ celé geometrie a pásu prolnutí (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
