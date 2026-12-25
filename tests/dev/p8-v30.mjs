// A/B V30 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-2,-11 | 2,-8 | 0,-9.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const viewsFor = (cx, cz, edge) => [
  ['den', [cx, null, cz], [cx + 30, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
  ['dalky', [cx - 400, 180, cz - 350], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', edge.eye, edge.look],
];
const cases = new Map([
  ['-2,-11', {
    views: viewsFor(-750, -5250, { eye: [-665.7, null, -5005], look: [-665.7, 18, -4985] }),
    // Way 1032988170 crosses z = −5 000 m at the southern edge of the tile.
    routes: [[[-665.6, -5003.3], [-665.8, -4999.1]]],
  }],
  ['2,-8', {
    views: viewsFor(1250, -3750, { eye: [1495, null, -3725], look: [1515, 18, -3732] }),
    // Way 31433629 crosses x = 1 500 m at the eastern edge of the tile.
    routes: [[[1495, -3724.4], [1505, -3727.8]]],
  }],
  ['0,-9', {
    views: viewsFor(250, -4250, { eye: [8, null, -4230], look: [-12, 18, -4230] }),
    // Way 58325711 crosses x = 0 m at the western edge; shop POI 895860292 is enterable.
    routes: [[[3.5, -4229.6], [-3.4, -4228.7]]],
    entrances: [{ osm: 895860292, type: 'shop' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-2,-11';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p8-v30/${tileArg.replace(',', '_')}`;
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v30-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  console.log('A/B maximum pohledu:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    console.log('A/B Δ v pásu prolnutí (informativně):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      sum: batch.crossfade.tileTris - baseline.crossfade.tileTris,
    }));
  }
}
