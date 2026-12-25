// A/B M13 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=3,11 | 8,8 | 7,9 | 4,11.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['3,11', {
    boundary: ['x', 2000, 5750],
    // Cyklochodník „Před nádražím“ překračuje x = 2 000 m mezi 3/11 a 4/11.
    routes: [[[1990, 5797], [2010, 5787]]],
    entrances: [{ osm: 2169459545, type: 'restaurant' }],
  }],
  ['8,8', { boundary: ['z', 4500, 4250], routes: [] }],
  ['7,9', { boundary: ['x', 4000, 4750], routes: [] }],
  ['4,11', { boundary: ['x', 2000, 5750], routes: [] }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '3,11';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const [tx, tz] = tileArg.split(',').map(Number);
const x = tx * 500 + 250, z = tz * 500 + 250;
const [axis, edge, cross] = test.boundary;
const inside = axis === 'x'
  ? [edge + (edge > x ? -14 : 14), null, cross]
  : [cross, null, edge + (edge > z ? -14 : 14)];
const outside = axis === 'x' ? [edge + (inside[0] < edge ? 15 : -15), 18, cross]
  : [cross, 18, edge + (inside[2] < edge ? 15 : -15)];
const views = [
  ['den', [x, null, z], [x + 30, 20, z]],
  ['strechy', [x, 85, z], [x + 30, 18, z]],
  ['dalky', [x - 500, 180, z + 100], [x, 20, z]],
  ['letadlo', [x, 320, z], [x, 0, z]],
  ['hranice', inside, outside],
];

await checkIprBuildingBatch({
  label: `p4-m13-${tx}_${tz}`, tile: [tx, tz], previous: [], views,
  routes: test.routes, ...(test.entrances && { entrances: test.entrances }),
});

if (process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const noMulti = process.argv.includes('--no-multidraw');
  const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
  const active = mode === 'davka';
  const result = JSON.parse(readFileSync(`${process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p4-m13-${tx}_${tz}`}/${noMulti ? `${mode}-fallback` : mode}.json`, 'utf8'));
  if (active) {
    const delta = {
      lod0: result.geometry.lod0 - baseline.geometry.lod0,
      lod1: result.geometry.lod1 - baseline.geometry.lod1,
      ...(result.crossfade && baseline.crossfade && {
        crossfadeLod0: result.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
        crossfadeLod1: result.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      }),
    };
    assert.ok(delta.lod0 <= 2_000, `Celá dlaždice ΔLOD0 = ${delta.lod0} > 2 000`);
    assert.ok(delta.lod1 <= 2_000, `Celá dlaždice ΔLOD1 = ${delta.lod1} > 2 000`);
    console.log(`A/B Δ celé geometrie a pásu prolnutí (LOD0 / LOD1): ${JSON.stringify(delta)}`);
  }
}
