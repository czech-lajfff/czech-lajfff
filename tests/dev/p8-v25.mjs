// A/B V25 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-2,-10 | 6,-10 | 8,-9.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-2,-10', {
    routes: [],
    views: [
      ['den', [-750, null, -4750], [-720, 20, -4750]],
      ['strechy', [-750, 85, -4750], [-720, 18, -4750]],
      ['dalky', [-1200, 180, -4750], [-740, 20, -4750]],
      ['letadlo', [-750, 320, -4750], [-750, 0, -4750]],
      ['hranice', [-510, null, -4885], [-480, 18, -4885]],
    ],
  }],
  ['6,-10', {
    views: [
      ['den', [3250, null, -4750], [3280, 20, -4750]],
      ['strechy', [3250, 85, -4750], [3280, 18, -4750]],
      ['dalky', [2800, 180, -4750], [3260, 20, -4750]],
      ['letadlo', [3250, 320, -4750], [3250, 0, -4750]],
      ['hranice', [3490, null, -4630], [3520, 18, -4630]],
    ],
    // Way 723503323 (footway) prochází přes x = 3 500 m mezi 6/−10 a 7/−10.
    routes: [[[3506.3, -4616.8], [3499.5, -4635.4]]],
    entrances: [{ osm: 1506273220, type: 'cafe' }],
  }],
  ['8,-9', {
    routes: [],
    views: [
      ['den', [4250, null, -4250], [4280, 20, -4250]],
      ['strechy', [4250, 85, -4250], [4280, 18, -4250]],
      ['dalky', [3800, 180, -4250], [4260, 20, -4250]],
      ['letadlo', [4250, 320, -4250], [4250, 0, -4250]],
      ['hranice', [4490, null, -4080], [4520, 18, -4080]],
    ],
    // Way 704910062 (footway) ověřují režimy hranice v pohledu; cesta vede do 9/−9.
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-2,-10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v25';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v25-${tileArg.replace(',', '_').replace(',', '_')}`, tile,
  previous: [], ...test });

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
  console.log('A/B maximum pohledů:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  assert.ok(Object.values(delta).every(row => row.calls === 0), 'Dávka nesmí přidat draw cally.');
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    console.log('A/B Δ pásu prolnutí (LOD0 / LOD1 / součet):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      sum: batch.crossfade.tileTris - baseline.crossfade.tileTris,
    }));
  }
}
