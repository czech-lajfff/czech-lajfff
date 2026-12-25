// A/B U05 přes sdílenou kontrolu dávek IPR 3D; jedna dlaždice na běh: --tile=4,-4 | 4,-3.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['4,-4', {
    views: [
      ['den', [2250, null, -1750], [2280, 20, -1750]],
      ['strechy', [2250, 90, -1750], [2280, 20, -1750]],
      ['dalky', [1800, 180, -1800], [2260, 20, -1700]],
      ['letadlo', [2250, 320, -1750], [2250, 0, -1750]],
      ['hranice', [2050, null, -1510], [2050, 18, -1490]],
    ],
    // Komunardů pokračuje přes z = −1 500 m mezi dlaždicemi 4/−4 a 4/−3.
    routes: [[[2048.8, -1503], [2049.2, -1493.6]]],
    entrances: [
      { osm: 3642976742, type: 'cafe' },
      { osm: 387766576, type: 'restaurant' },
      { osm: 4232050719, type: 'restaurant' },
      { osm: 296640120, type: 'restaurant' },
      { osm: 4777337421, type: 'cafe' },
    ],
  }],
  ['4,-3', {
    views: [
      ['den', [2250, null, -1250], [2280, 20, -1250]],
      ['strechy', [2250, 90, -1250], [2280, 20, -1250]],
      ['dalky', [1800, 180, -1300], [2260, 20, -1200]],
      ['letadlo', [2250, 320, -1250], [2250, 0, -1250]],
      ['hranice', [2050, null, -1510], [2050, 18, -1490]],
    ],
    routes: [[[2048.8, -1503], [2049.2, -1493.6]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,-4';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u05';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p7-u05-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    console.log('Pás prolnutí Δ (LOD0 / LOD1):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
    }));
  }
}
