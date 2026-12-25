// A/B F01 přes sdílenou kontrolu dávek IPR 3D; `--tile=X,Z` vybírá jednu dlaždici.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-10,-7', { boundary: [-4500, -3250], routes: [] }],
  ['-11,-6', { boundary: [-5000, -2500], routes: [[[-5502.4, -2577.1], [-5498, -2577.8]]],
    entrances: [8811002917, 8811002918, 13970697409].map(osm => ({ osm, type: 'restaurant' })) }],
  ['-11,-7', { boundary: [-5250, -3000], routes: [] }],
  ['-12,-6', { boundary: [-5500, -2750], routes: [] }],
]);
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-10,-7';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/pneb-f01';
const tile = tileArg.split(',').map(Number);
const [cx, cz] = [tile[0] * 500 + 250, tile[1] * 500 + 250];
const [bx, bz] = test.boundary;
const views = [
  ['den', [cx, null, cz], [cx + 25, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 25, 18, cz]],
  ['dalky', [cx - 400, 180, cz + 120], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', [bx, null, bz], [bx + 12, 18, bz + 12]],
];
await checkIprBuildingBatch({
  label: `pneb-f01-${tileArg.replace(',', '_')}`, tile, previous: [], views,
  routes: test.routes, entrances: test.entrances,
});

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
