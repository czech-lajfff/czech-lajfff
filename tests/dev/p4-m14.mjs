// A/B M14 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=6,10 | 5,11 | 8,9.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['6,10', {
    views: [
      ['den', [3250, null, 5250], [3280, 20, 5250]],
      ['strechy', [3250, 85, 5250], [3280, 18, 5250]],
      ['dalky', [2800, 180, 5300], [3260, 20, 5300]],
      ['letadlo', [3250, 320, 5250], [3250, 0, 5250]],
      ['hranice', [3492, null, 5468], [3510, 18, 5468]],
    ],
    // Kolejový koridor překračuje x = 3 500 m do sousední dlaždice 7/10.
    routes: [[[3498, 5467.7], [3502, 5467.7]]],
  }],
  ['5,11', {
    views: [
      ['den', [2750, null, 5750], [2780, 20, 5750]],
      ['strechy', [2750, 85, 5750], [2780, 18, 5750]],
      ['dalky', [2300, 180, 5700], [2760, 20, 5700]],
      ['letadlo', [2750, 320, 5750], [2750, 0, 5750]],
      ['hranice', [2992, null, 5773], [3010, 18, 5773]],
    ],
    // Pěšina překračuje x = 3 000 m na hranici dlaždice 5/11.
    routes: [[[2998, 5772.9], [3002, 5772.9]]],
  }],
  ['8,9', {
    views: [
      ['den', [4250, null, 4750], [4280, 20, 4750]],
      ['strechy', [4250, 85, 4750], [4280, 18, 4750]],
      ['dalky', [3800, 180, 4700], [4260, 20, 4700]],
      ['letadlo', [4250, 320, 4750], [4250, 0, 4750]],
      ['hranice', [4492, null, 4656], [4510, 18, 4656]],
    ],
    // Pěšina protíná x = 4 500 m mezi dlaždicemi 8/9 a 9/9.
    routes: [[[4498, 4656], [4502, 4656]]],
    entrances: [
      { osm: 3612980145, type: 'restaurant' },
      { osm: 3669672230, type: 'restaurant' },
      { osm: 3687045337, type: 'restaurant' },
      { osm: 7234103028, type: 'cafe' },
      { osm: 14010838912, type: 'restaurant' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '6,10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p4-m14';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p4-m14-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  assert.ok(Object.values(delta).every(row => row.calls === 0), 'Dávka nesmí zvýšit počet draw callů.');
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
