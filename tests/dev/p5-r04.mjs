// A/B ověření R04 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-6,3 | -4,5 | -2,6 | -7,2.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-6,3', {
    views: [
      ['den', [-2750, null, 1750], [-2720, 20, 1750]],
      ['strechy', [-2750, 85, 1750], [-2720, 18, 1750]],
      ['dalky', [-3150, 180, 1950], [-2740, 20, 1950]],
      ['letadlo', [-2750, 320, 1750], [-2750, 0, 1750]],
      ['hranice', [-2510, null, 1750], [-2485, 18, 1750]],
    ],
    routes: [[[-2595, 1995], [-2595, 2005]]],
    entrances: [{ osm: 5863731385, type: 'restaurant' }],
  }],
  ['-4,5', {
    views: [
      ['den', [-1750, null, 2750], [-1720, 20, 2750]],
      ['strechy', [-1750, 85, 2750], [-1720, 18, 2750]],
      ['dalky', [-2150, 180, 2950], [-1740, 20, 2950]],
      ['letadlo', [-1750, 320, 2750], [-1750, 0, 2750]],
      ['hranice', [-1510, null, 2899], [-1485, 18, 2899]],
    ],
    routes: [[[-1510, 2904], [-1490, 2897]]],
    entrances: [{ osm: 1119424559, type: 'restaurant' }],
  }],
  ['-2,6', {
    views: [
      ['den', [-750, null, 3250], [-720, 20, 3250]],
      ['strechy', [-750, 85, 3250], [-720, 18, 3250]],
      ['dalky', [-1150, 180, 3450], [-740, 20, 3450]],
      ['letadlo', [-750, 320, 3250], [-750, 0, 3250]],
      ['hranice', [-510, null, 3325], [-485, 18, 3325]],
    ],
    routes: [[[-501.5, 3328], [-498.5, 3317]]],
    entrances: [{ osm: 1209100090, type: 'pub' }],
  }],
  ['-7,2', {
    views: [
      ['den', [-3250, null, 1250], [-3220, 20, 1250]],
      ['strechy', [-3250, 85, 1250], [-3220, 18, 1250]],
      ['dalky', [-3650, 180, 1450], [-3240, 20, 1450]],
      ['letadlo', [-3250, 320, 1250], [-3250, 0, 1250]],
      ['hranice', [-3010, null, 1165], [-2985, 18, 1165]],
    ],
    routes: [[[-3010, 1165], [-2990, 1165]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-6,3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p5-r04';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p5-r04-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
