// A/B N09 přes sdílenou kontrolu IPR 3D; jedna dlaždice na běh.
// Příklady: --tile=11,2 --mode=davka --srovnat=…/main.json; --no-multidraw.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const boundaryWalk = [[[5604, 1480], [5606.5, 1502], [5608, 1520]]];
const entrances = [
  { osm: 2462917900, type: 'restaurant' },
  { osm: 5577218971, type: 'shop' },
  { osm: 5641971012, type: 'restaurant' },
  { osm: 5873388686, type: 'cafe' },
  { osm: 5873388687, type: 'restaurant' },
  { osm: 5873388688, type: 'cafe' },
  { osm: 5873388689, type: 'shop' },
  { osm: 5873388690, type: 'shop' },
  { osm: 5966916590, type: 'shop' },
  { osm: 9966789280, type: 'shop' },
  { osm: 10728494505, type: 'shop' },
  { osm: 10731341145, type: 'shop' },
  { osm: 10731378238, type: 'restaurant' },
  { osm: 10731378239, type: 'pub' },
  { osm: 13970692910, type: 'pub' },
];

const cases = new Map([
  ['11,2', {
    views: [
      ['den', [5750, null, 1250], [5780, 20, 1250]],
      ['strechy', [5750, 85, 1250], [5780, 18, 1250]],
      ['dalky', [5300, 180, 1400], [5760, 20, 1400]],
      ['letadlo', [5750, 320, 1250], [5750, 0, 1250]],
      ['hranice', [5760, null, 1490], [5760, 18, 1520]],
    ],
    routes: boundaryWalk,
    entrances,
  }],
  ['10,5', {
    views: [
      ['den', [5250, null, 2750], [5280, 20, 2750]],
      ['strechy', [5250, 85, 2750], [5280, 18, 2750]],
      ['dalky', [4800, 180, 2900], [5260, 20, 2900]],
      ['letadlo', [5250, 320, 2750], [5250, 0, 2750]],
      ['hranice', [5390, null, 2750], [5410, 18, 2750]],
    ],
    routes: [],
  }],
  ['11,3', {
    views: [
      ['den', [5750, null, 1750], [5780, 20, 1750]],
      ['strechy', [5750, 85, 1750], [5780, 18, 1750]],
      ['dalky', [5300, 180, 1900], [5760, 20, 1900]],
      ['letadlo', [5750, 320, 1750], [5750, 0, 1750]],
      ['hranice', [5760, null, 1510], [5760, 18, 1480]],
    ],
    routes: boundaryWalk,
  }],
  ['9,7', {
    views: [
      ['den', [4750, null, 3750], [4780, 20, 3750]],
      ['strechy', [4750, 85, 3750], [4780, 18, 3750]],
      ['dalky', [4300, 180, 3900], [4760, 20, 3900]],
      ['letadlo', [4750, 320, 3750], [4750, 0, 3750]],
      ['hranice', [4490, null, 3750], [4510, 18, 3750]],
    ],
    routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '11,2';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p10-n09';
await checkIprBuildingBatch({ label: `p10-n09-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  if (batch.crossfade && baseline.crossfade) {
    console.log('A/B Δ pás prolnutí (LOD0 / LOD1 / součet):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      total: batch.crossfade.tileTris - baseline.crossfade.tileTris,
    }));
  }
}
