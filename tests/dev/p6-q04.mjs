// A/B Q04 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-6,-3 | -5,-5 | -4,-6 | -6,-4.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-6,-3', {
    routes: [[[-2732, -1502], [-2738, -1498]]],
  }],
  ['-5,-5', {
    routes: [[[-2504, -2239], [-2496, -2238]]],
    entrances: [
      { osm: 311105338, type: 'restaurant' }, { osm: 331441572, type: 'restaurant' },
      { osm: 332029613, type: 'shop' }, { osm: 4413947090, type: 'cafe' },
      { osm: 11039802884, type: 'cafe' }, { osm: 5244515894, type: 'pub' },
    ],
  }],
  ['-4,-6', {
    routes: [[[-1955, -2497], [-1948, -2503]]],
  }],
  ['-6,-4', {
    routes: [[[-2738, -1498], [-2732, -1502]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-6,-3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const [tx, tz] = tile, cx = tx * 500 + 250, cz = tz * 500 + 250;
const east = (tx + 1) * 500 - 12;
const views = [
  ['den', [cx, null, cz], [cx + 25, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 20, 18, cz]],
  ['dalky', [cx - 550, 180, cz + 100], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', [east, null, cz], [east + 20, 18, cz]],
];
const viewArg = process.argv.find(arg => arg.startsWith('--view='))?.slice(7);
const selectedViews = viewArg ? views.filter(([name]) => name === viewArg) : views;
if (!selectedViews.length) throw new Error(`Neznámý pohled: ${viewArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p6-q04/${tileArg.replace(',', '_')}`;

await checkIprBuildingBatch({ label: `p6-q04-${tileArg.replace(',', '_')}`, tile, previous: [],
  views: selectedViews, ...test, out });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const deltas = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    drawCalls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const maxView = Math.max(0, ...Object.values(deltas).map(row => Math.max(row.lod0, row.lod1)));
  const geometryDelta = { lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1 };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  const fadeDelta = batch.crossfade && baseline.crossfade ? {
    lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
    lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
    both: batch.crossfade.tileTris - baseline.crossfade.tileTris,
  } : null;
  console.log('Pohledy Δ (draw cally / LOD0 / LOD1):', JSON.stringify(deltas));
  console.log('Maximum A/B v pohledu:', maxView);
  console.log('Celá geometrie dlaždice ΔLOD0 / ΔLOD1:', JSON.stringify(geometryDelta));
  console.log('Pás prolnutí A/B ΔLOD0 / ΔLOD1 / obě úrovně:', JSON.stringify(fadeDelta));
}
