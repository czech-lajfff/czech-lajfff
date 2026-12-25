// A/B V06 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=5,-2 | 6,-3 | 5,-3.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['5,-2', {
    views: [
      ['den', [2750, null, -750], [2780, 20, -750]],
      ['strechy', [2750, 85, -750], [2780, 18, -750]],
      ['dalky', [2300, 180, -600], [2760, 20, -600]],
      ['letadlo', [2750, 320, -750], [2750, 0, -750]],
      ['hranice', [2750, null, -992], [2750, 18, -1010]],
    ],
    routes: [[[2846, -981], [2918, -1020]]],
    entrances: [
      { osm: 296728279, type: 'restaurant' }, { osm: 7151700900, type: 'pub' },
      { osm: 5882508786, type: 'shop' },
    ],
  }],
  ['6,-3', {
    views: [
      ['den', [3250, null, -1250], [3280, 20, -1250]],
      ['strechy', [3250, 85, -1250], [3280, 18, -1250]],
      ['dalky', [2800, 180, -1150], [3260, 20, -1150]],
      ['letadlo', [3250, 320, -1250], [3250, 0, -1250]],
      ['hranice', [2992, null, -1283], [3010, 18, -1283]],
    ],
    routes: [[[2990, -1283], [3025, -1280]]],
    entrances: [
      { osm: 6207323375, type: 'restaurant' }, { osm: 6207323376, type: 'cafe' },
      { osm: 373388369, type: 'shop' },
    ],
  }],
  ['5,-3', {
    views: [
      ['den', [2750, null, -1250], [2780, 20, -1250]],
      ['strechy', [2750, 85, -1250], [2780, 18, -1250]],
      ['dalky', [2300, 180, -1150], [2760, 20, -1150]],
      ['letadlo', [2750, 320, -1250], [2750, 0, -1250]],
      ['hranice', [2992, null, -1283], [3010, 18, -1283]],
    ],
    routes: [[[2990, -1283], [3025, -1280]]],
    entrances: [
      { osm: 6207303239, type: 'restaurant' }, { osm: 6207303238, type: 'shop' },
      { osm: 11755704679, type: 'shop' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '5,-2';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v06';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v06-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
