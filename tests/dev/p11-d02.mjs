// A/B D02 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=11,9 | 10,11 | 11,10 | 11,11.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['11,9', {
    views: [
      ['den', [5750, null, 4750], [5780, 20, 4750]],
      ['strechy', [5750, 85, 4750], [5780, 18, 4750]],
      ['dalky', [5350, 180, 4450], [5760, 20, 4750]],
      ['letadlo', [5750, 320, 4750], [5750, 0, 4750]],
      ['hranice', [5750, null, 4992], [5750, 18, 5010]],
    ],
    // Pěšina u Šternovské (way 314768991) překračuje z = 5 000 m do dlaždice 11/10.
    routes: [[[5753.8, 4997], [5759.8, 5003]]],
  }],
  ['10,11', {
    views: [
      ['den', [5250, null, 5750], [5280, 20, 5750]],
      ['strechy', [5250, 85, 5750], [5280, 18, 5750]],
      ['dalky', [4850, 180, 5350], [5260, 20, 5750]],
      ['letadlo', [5250, 320, 5750], [5250, 0, 5750]],
      ['hranice', [5492, null, 5754], [5510, 18, 5754]],
    ],
    // Pěšina way 120824607 překračuje x = 5 500 m do dlaždice 11/11.
    routes: [[[5497, 5754.4], [5503, 5754.4]]],
  }],
  ['11,10', {
    views: [
      ['den', [5750, null, 5250], [5780, 20, 5250]],
      ['strechy', [5750, 85, 5250], [5780, 18, 5250]],
      ['dalky', [5350, 180, 4850], [5760, 20, 5250]],
      ['letadlo', [5750, 320, 5250], [5750, 0, 5250]],
      ['hranice', [5750, null, 5492], [5750, 18, 5510]],
    ],
    // Pěšina way 72899017 překračuje z = 5 500 m do dlaždice 11/11.
    routes: [[[5596.5, 5497], [5602.5, 5503]]],
    entrances: [{ osm: 1610902917, type: 'restaurant' }],
  }],
  ['11,11', {
    views: [
      ['den', [5750, null, 5750], [5780, 20, 5750]],
      ['strechy', [5750, 85, 5750], [5780, 18, 5750]],
      ['dalky', [5350, 180, 5350], [5760, 20, 5750]],
      ['letadlo', [5750, 320, 5750], [5750, 0, 5750]],
      ['hranice', [5492, null, 5754], [5510, 18, 5754]],
    ],
    routes: [[[5497, 5754.4], [5503, 5754.4]], [[5596.5, 5497], [5602.5, 5503]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '11,9';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const outArg = process.argv.find(arg => arg.startsWith('--out='))?.slice(6);
const out = outArg ?? 'test-results/p11-d02';
const tile = tileArg.split(',').map(Number);
const tileOut = outArg ?? `${out}/${tileArg.replace(',', '_')}`;
await checkIprBuildingBatch({ label: `p11-d02-${tileArg.replace(',', '_')}`, tile, previous: [], out: tileOut, ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${tileOut}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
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
