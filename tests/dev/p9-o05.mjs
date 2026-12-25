// A/B O05 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=10,-9 | 11,-8 | 11,-9.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['10,-9', {
    views: [
      ['den', [5250, null, -4250], [5280, 20, -4250]],
      ['strechy', [5250, 85, -4250], [5280, 18, -4250]],
      ['dalky', [4800, 180, -4100], [5260, 20, -4100]],
      ['letadlo', [5250, 320, -4100], [5250, 0, -4100]],
      ['hranice', [5490, null, -4250], [5510, 18, -4250]],
    ],
    // Cesta 113757565 (Verneřická) překračuje x = 5 500 m mezi dlaždicemi 10/−9 a 11/−9.
    routes: [[[5497.1, -4263.3], [5502.9, -4257.3]]],
    entrances: [
      { osm: 296808917, type: 'restaurant' },
      { osm: 6790605659, type: 'fast_food' },
      { osm: 6800672198, type: 'cafe' },
    ],
  }],
  ['11,-8', {
    views: [
      ['den', [5750, null, -3750], [5780, 20, -3750]],
      ['strechy', [5750, 85, -3750], [5780, 18, -3750]],
      ['dalky', [5300, 180, -3600], [5760, 20, -3600]],
      ['letadlo', [5750, 320, -3600], [5750, 0, -3600]],
      ['hranice', [5750, null, -4010], [5750, 18, -3990]],
    ],
    routes: [],
    entrances: [
      { osm: 4530727224, type: 'restaurant' },
      { osm: 280948613, type: 'fast_food' },
      { osm: 5015370550, type: 'restaurant' },
    ],
  }],
  ['11,-9', {
    views: [
      ['den', [5750, null, -4250], [5780, 20, -4250]],
      ['strechy', [5750, 85, -4250], [5780, 18, -4250]],
      ['dalky', [5300, 180, -4100], [5760, 20, -4100]],
      ['letadlo', [5750, 320, -4100], [5750, 0, -4100]],
      ['hranice', [5750, null, -4010], [5750, 18, -3990]],
    ],
    routes: [],
    entrances: [
      { osm: 8378994902, type: 'fast_food' },
      { osm: 6790605654, type: 'shop' },
      { osm: 4515614292, type: 'shop' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '10,-9';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p9-o05';
await checkIprBuildingBatch({ label: `p9-o05-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  assert.ok(Object.values(delta).every(row => row.calls === 0), 'Počet draw callů dlaždice se nesmí změnit.');
  assert.ok(maximum <= 2_000, `A/B maximum = ${maximum} > 2 000.`);
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', maximum);
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000.`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000.`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  console.log('A/B maximum celé dlaždice:', Math.max(0, geometryDelta.lod0, geometryDelta.lod1));
  if (batch.crossfade && baseline.crossfade) {
    const crossfadeDelta = {
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
    };
    console.log('A/B Δ pásu prolnutí (LOD0 / LOD1):', JSON.stringify(crossfadeDelta));
    console.log('A/B maximum včetně pásu prolnutí:',
      Math.max(0, geometryDelta.lod0, geometryDelta.lod1, crossfadeDelta.lod0, crossfadeDelta.lod1));
  }
}
