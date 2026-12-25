// A/B U09 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=4,-5 | 1,-5 | 5,-4; režim --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['4,-5', {
    views: [
      ['den', [2250, null, -2250], [2280, 20, -2250]],
      ['strechy', [2250, 85, -2250], [2280, 18, -2250]],
      ['dalky', [1850, 180, -2200], [2260, 20, -2200]],
      ['letadlo', [2250, 320, -2250], [2250, 0, -2250]],
      ['hranice', [2490, null, -2110], [2510, 18, -2110]],
    ],
    // Pěšina 182992739 prochází přes x = 2 500 m do sousední dlaždice 5/−5.
    routes: [[[2501, -2104.5], [2498.5, -2109.5]]],
  }],
  ['1,-5', {
    views: [
      ['den', [750, null, -2250], [780, 20, -2250]],
      ['strechy', [750, 85, -2250], [780, 18, -2250]],
      ['dalky', [300, 180, -2200], [760, 20, -2200]],
      ['letadlo', [750, 320, -2250], [750, 0, -2250]],
      ['hranice', [990, null, -2113], [1010, 18, -2113]],
    ],
    // U Výstaviště (way 85249759) přechází přes x = 1 000 m do dlaždice 2/−5.
    routes: [[[997, -2112], [1002, -2117]]],
  }],
  ['5,-4', {
    views: [
      ['den', [2750, null, -1750], [2780, 20, -1750]],
      ['strechy', [2750, 85, -1750], [2780, 18, -1750]],
      ['dalky', [2300, 180, -1700], [2760, 20, -1700]],
      ['letadlo', [2750, 320, -1750], [2750, 0, -1750]],
      ['hranice', [2510, null, -1560], [2490, 18, -1560]],
    ],
    // Bubenské nábřeží (way 4709062) překračuje x = 2 500 m do dlaždice 4/−4.
    routes: [[[2502, -1562], [2498, -1557]]],
  }],
]);

const supportedPoiTypes = new Set([
  'fitness_centre', 'boxing', 'shop', 'mall', 'pub', 'bar', 'restaurant', 'cafe',
  'fast_food', 'theatre', 'bank', 'pharmacy',
]);
const entrancesFor = tile => decodeTile(readFileSync(`public/data/world/t_${tile[0]}_${tile[1]}.bin`))
  .pois.filter(poi => supportedPoiTypes.has(poi.k)).map(poi => ({ osm: poi.id, type: poi.k }));

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,-5';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u09';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p7-u09-${tileArg.replace(',', '_')}`, tile, previous: [], ...test,
  entrances: entrancesFor(tile) });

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
