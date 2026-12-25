// A/B O03 přes sdílenou kontrolu IPR 3D; `--tile=11,-4 | 9,-8 | 10,-7 | 11,-5`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['11,-4', {
    views: [
      ['den', [5750, null, -1750], [5780, 20, -1750]],
      ['strechy', [5750, 85, -1750], [5780, 18, -1750]],
      ['dalky', [5550, 180, -1850], [5760, 20, -1750]],
      ['letadlo', [5750, 320, -1750], [5750, 0, -1750]],
      ['hranice', [5812, null, -1977], [5811, 18, -2016]],
    ],
    // Pěšina OSM 124328136 přechází přes z = −2 000 mezi 11/−4 a 11/−5.
    routes: [[[5814.1, -1976.9], [5811.4, -2008.2], [5808.4, -2016.7]]],
  }],
  ['9,-8', {
    views: [
      ['den', [4750, null, -3750], [4780, 20, -3750]],
      ['strechy', [4750, 85, -3750], [4780, 18, -3750]],
      ['dalky', [4550, 180, -3850], [4760, 20, -3750]],
      ['letadlo', [4750, 320, -3750], [4750, 0, -3750]],
      ['hranice', [4990, null, -3750], [5020, 18, -3750]],
    ],
    // Bohušovická, OSM 50110079, překračuje x = 5 000 do sousední dlaždice 10/−8.
    routes: [[[4973.4, -3941.1], [5000, -3910.5], [5007.6, -3901.7]]],
  }],
  ['10,-7', {
    views: [
      ['den', [5250, null, -3250], [5280, 20, -3250]],
      ['strechy', [5250, 85, -3250], [5280, 18, -3250]],
      ['dalky', [5050, 180, -3350], [5260, 20, -3250]],
      ['letadlo', [5250, 320, -3250], [5250, 0, -3250]],
      ['hranice', [5008, null, -3490], [4980, 18, -3490]],
    ],
    // U Prosecké školy, OSM 26500771, překračuje x = 5 000 do sousední dlaždice 9/−7.
    routes: [[[5059.4, -3235.6], [5000, -3245.2], [4993.6, -3246.2]]],
    entrances: [
      { osm: 4340459030, type: 'restaurant' },
      { osm: 5969424087, type: 'fast_food' },
      { osm: 5056631271, type: 'shop' },
    ],
  }],
  ['11,-5', {
    views: [
      ['den', [5750, null, -2250], [5780, 20, -2250]],
      ['strechy', [5750, 85, -2250], [5780, 18, -2250]],
      ['dalky', [5550, 180, -2350], [5760, 20, -2250]],
      ['letadlo', [5750, 320, -2250], [5750, 0, -2250]],
      ['hranice', [5810, null, -2025], [5815, 18, -1975]],
    ],
    routes: [[[5814.1, -1976.9], [5811.4, -2008.2], [5808.4, -2016.7]]],
    entrances: [
      { osm: 449728970, type: 'restaurant' },
      { osm: 6853228601, type: 'shop' },
      { osm: 12117230950, type: 'fast_food' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '11,-4';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ??
  `test-results/p9-o03/${tileArg.replace(',', '_')}`;
await checkIprBuildingBatch({ label: `p9-o03-${tileArg.replace(',', '_')}`, tile,
  previous: [], ...test, out });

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
