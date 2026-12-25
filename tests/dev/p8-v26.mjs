// A/B V26 přes sdílenou kontrolu dávek IPR 3D. Jedna dlaždice na běh:
// --tile=6,-9 | -3,-10 | 8,-11 | 2,-10.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['6,-9', {
    views: [
      ['den', [3250, null, -4250], [3280, 20, -4250]],
      ['strechy', [3250, 85, -4250], [3280, 18, -4250]],
      ['dalky', [2800, 180, -3900], [3260, 20, -4000]],
      ['letadlo', [3250, 320, -4250], [3250, 0, -4250]],
      ['hranice', [3492, null, -4075], [3510, 18, -4075]],
    ],
    // Way 20796769 Na Slovance přechází x = 3 500 m.
    routes: [[[3495, -4079], [3505, -4073]]],
  }],
  ['-3,-10', {
    views: [
      ['den', [-1250, null, -4750], [-1220, 20, -4750]],
      ['strechy', [-1250, 85, -4750], [-1220, 18, -4750]],
      ['dalky', [-1750, 180, -4400], [-1240, 20, -4600]],
      ['letadlo', [-1250, 320, -4750], [-1250, 0, -4750]],
      ['hranice', [-1008, null, -4965], [-990, 18, -4955]],
    ],
    // Way 47454136 Feřtekova přechází x = −1 000 m.
    routes: [[[-1005, -4964], [-995, -4957]]],
  }],
  ['8,-11', {
    views: [
      ['den', [4250, null, -5250], [4280, 20, -5250]],
      ['strechy', [4250, 85, -5250], [4280, 18, -5250]],
      ['dalky', [3750, 180, -4900], [4260, 20, -5000]],
      ['letadlo', [4250, 320, -5250], [4250, 0, -5250]],
      ['hranice', [4010, null, -5020], [3990, 18, -5010]],
    ],
    // Way 39700400 Frýdlantská přechází x = 4 000 m.
    routes: [[[4005, -5017], [3995, -5010]]],
    entrances: [
      { osm: 762780109, type: 'restaurant' },
      { osm: 895758489, type: 'cafe' },
      { osm: 895762285, type: 'bar' },
    ],
  }],
  ['2,-10', {
    views: [
      ['den', [1250, null, -4750], [1280, 20, -4750]],
      ['strechy', [1250, 85, -4750], [1280, 18, -4750]],
      ['dalky', [750, 180, -4400], [1260, 20, -4600]],
      ['letadlo', [1250, 320, -4750], [1250, 0, -4750]],
      ['hranice', [1490, null, -4718], [1510, 18, -4712]],
    ],
    // Way 186953513 (pěšina) přechází x = 1 500 m.
    routes: [[[1495, -4717], [1505, -4714]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '6,-9';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p8-v26-${tileArg.replace(',', '_')}`;
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v26-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
