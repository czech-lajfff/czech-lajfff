// A/B C02 přes sdílenou kontrolu dávek IPR 3D; režimy a --no-multidraw předává knihovně.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const views = (cx, cz, edge) => [
  ['den', [cx, null, cz], [cx + 30, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
  ['dalky', [cx - 400, 180, cz - 350], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', edge.eye, edge.look],
];
const cases = new Map([
  ['-12,8', {
    views: views(-5750, 4250, { eye: [-5775, null, 4510], look: [-5775, 18, 4490] }),
    // Cesta 591061532 Pod Hranicí přechází z = 4 500 m do dlaždice −12/9.
    routes: [[[-5775.1, 4495], [-5775.1, 4505]]],
    entrances: [
      { osm: 3901835534, type: 'restaurant' },
      { osm: 12729237178, type: 'cafe' },
      { osm: 10965139598, type: 'fast_food' },
    ],
  }],
  ['-11,10', {
    views: views(-5300, 5250, { eye: [-5505, null, 5279], look: [-5495, 18, 5279] }),
    // Cesta 389422142 protíná západní hranu dlaždice u x = −5 500 m.
    routes: [[[-5494, 5279], [-5506, 5279]]],
  }],
  ['-12,9', {
    views: views(-5780, 4900, { eye: [-5780, null, 4995], look: [-5780, 18, 4955] }),
    // Pěšina 323276508 protíná severní hranu dlaždice u z = 5 000 m.
    routes: [[[-5555, 4990], [-5558, 5010]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-12,8';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const safeTile = tileArg.replace(',', '_');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p13-c02/${safeTile}`;
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p13-c02-${safeTile}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ cílové dlaždice (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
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
