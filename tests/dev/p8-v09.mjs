// A/B V09 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=5,-7 | 6,-6; režimy main, davka, chybi, chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['5,-7', {
    views: [
      ['den', [2750, null, -3250], [2780, 20, -3250]],
      ['strechy', [2750, 85, -3250], [2780, 18, -3250]],
      ['dalky', [2300, 180, -3070], [2760, 20, -3070]],
      ['letadlo', [2750, 320, -3250], [2750, 0, -3250]],
      ['hranice', [2990, null, -3183], [3010, 18, -3183]],
    ],
    // Pěší cesta OSM 51238457 přechází x = 3 000 m mezi 5/−7 a 6/−7.
    routes: [[[2997, -3185], [3003, -3187]]],
    entrances: [{ osm: 658940538, type: 'restaurant' }],
  }],
  ['6,-6', {
    views: [
      ['den', [3250, null, -2850], [3280, 20, -2850]],
      ['strechy', [3250, 85, -2850], [3280, 18, -2850]],
      ['dalky', [2800, 180, -2670], [3260, 20, -2670]],
      ['letadlo', [3250, 320, -2850], [3250, 0, -2850]],
      ['hranice', [2990, null, -2687], [3010, 18, -2687]],
    ],
    // Povltavská OSM 4212122 přechází x = 3 000 m mezi 5/−6 a 6/−6.
    routes: [[[3003, -2686], [2997, -2688]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '5,-7';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p8-v09-${tileArg.replace(',', '_')}`;
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v09-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ celé dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
