// A/B U04 přes sdílenou kontrolu dávek IPR 3D. Jedna dlaždice na běh:
// --tile=1,-4 | 3,-6 | 0,-6.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['1,-4', {
    views: [
      ['den', [750, null, -1750], [780, 20, -1750]],
      ['strechy', [750, 85, -1750], [780, 18, -1750]],
      ['dalky', [300, 180, -1750], [760, 20, -1750]],
      ['letadlo', [750, 320, -1750], [750, 0, -1750]],
      ['hranice', [992, null, -1653], [1010, 18, -1653]],
    ],
    // Footway 560457977 překračuje x = 1 000 m mezi 1/−4 a 2/−4.
    routes: [[[997.5, -1651.8], [1004.5, -1655.3]]],
    entrances: [{ osm: 296811574, type: 'restaurant' }],
  }],
  ['3,-6', {
    views: [
      ['den', [1750, null, -2750], [1780, 20, -2750]],
      ['strechy', [1750, 85, -2750], [1780, 18, -2750]],
      ['dalky', [1450, 180, -2750], [1760, 20, -2750]],
      ['letadlo', [1750, 320, -2750], [1750, 0, -2750]],
      ['hranice', [1758, null, -2994], [1758, 18, -3010]],
    ],
    // Cycleway 131653860 překračuje z = −3 000 m mezi 3/−6 a 3/−7.
    routes: [[[1758.4, -2997], [1758.6, -3006]]],
    entrances: [{ osm: 11383557105, type: 'cafe' }],
  }],
  ['0,-6', {
    views: [
      ['den', [250, null, -2750], [280, 20, -2750]],
      ['strechy', [250, 85, -2750], [280, 18, -2750]],
      ['dalky', [-50, 180, -2750], [260, 20, -2750]],
      ['letadlo', [250, 320, -2750], [250, 0, -2750]],
      ['hranice', [492, null, -2809], [510, 18, -2809]],
    ],
    // Footway 1003094126 překračuje x = 500 m mezi 0/−6 a 1/−6.
    routes: [[[496, -2810], [505, -2808]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '1,-4';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u04';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p7-u04-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
