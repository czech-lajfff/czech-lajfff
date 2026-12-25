// A/B V19 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=5,-9 | 4,-11 | 1,-7.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['5,-9', {
    views: [
      ['den', [2750, null, -4250], [2780, 20, -4250]],
      ['strechy', [2750, 85, -4250], [2780, 18, -4250]],
      ['dalky', [2300, 180, -3900], [2760, 20, -4250]],
      ['letadlo', [2750, 320, -4250], [2750, 0, -4250]],
      ['hranice', [2720, null, -4030], [2708, 20, -3996]],
    ],
    // OSM cesta 101160042 přechází z 5/−9 do 5/−8 přes z = −4 000 m.
    routes: [[[2704, -4005], [2710, -3995]]],
    entrances: [
      { osm: 895798430, type: 'restaurant' },
      { osm: 1123909061, type: 'restaurant' },
      { osm: 1129766951, type: 'restaurant' },
      { osm: 5171100409, type: 'restaurant' },
      { osm: 6031471055, type: 'restaurant' },
      { osm: 1278474786, type: 'cafe' },
    ],
  }],
  ['4,-11', {
    views: [
      ['den', [2250, null, -5250], [2280, 20, -5250]],
      ['strechy', [2250, 85, -5250], [2280, 18, -5250]],
      ['dalky', [1800, 180, -4900], [2260, 20, -5250]],
      ['letadlo', [2250, 320, -5250], [2250, 0, -5250]],
      ['hranice', [2280, null, -5020], [2259, 20, -4998]],
    ],
    // OSM cesta 29204828 (Horňátecká) přechází do 4/−10 přes z = −5 000 m.
    routes: [[[2261, -5007], [2257, -4995]]],
  }],
  ['1,-7', {
    views: [
      ['den', [750, null, -3250], [780, 20, -3250]],
      ['strechy', [750, 85, -3250], [780, 18, -3250]],
      ['dalky', [300, 180, -2900], [760, 20, -3250]],
      ['letadlo', [750, 320, -3250], [750, 0, -3250]],
      ['hranice', [980, null, -3140], [1005, 20, -3150]],
    ],
    // OSM cesta 305873176 (Povltavská) pokračuje přes x = 1 000 m do 2/−7.
    routes: [[[996, -3148], [1007, -3152]]],
  }],
]);

const arg = key => process.argv.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const tileArg = arg('tile') ?? '5,-9';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = arg('mode') ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const outBase = arg('out') ?? 'test-results/p8-v19';
const out = join(outBase, tileArg.replace(',', '_'));
const outIndex = process.argv.findIndex(a => a.startsWith('--out='));
if (outIndex < 0) process.argv.push(`--out=${out}`);
else process.argv[outIndex] = `--out=${out}`;
if ((mode === 'davka' || mode === 'chybi' || mode === 'chybny-hash') &&
    !process.argv.some(a => a.startsWith('--srovnat='))) {
  process.argv.push(`--srovnat=${join(out, 'main.json')}`);
}
await checkIprBuildingBatch({ label: `p8-v19-${tileArg.replace(',', '_')}`, tile,
  previous: [], out, ...test });

if (mode === 'davka' && !noMulti) {
  const baseline = JSON.parse(readFileSync(join(out, 'main.json'), 'utf8'));
  const batch = JSON.parse(readFileSync(join(out, 'davka.json'), 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  const maximum = Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1)));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum pohledu:', maximum);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
