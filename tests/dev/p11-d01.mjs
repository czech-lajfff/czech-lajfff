// A/B D01 přes sdílenou kontrolu dávek IPR 3D; jedna dlaždice na běh.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['6,11', { center: [3250, 5750], boundary: [[3490, null, 5750], [3510, 18, 5750]] }],
  ['8,11', {
    center: [4250, 5750], boundary: [[4490, null, 5750], [4510, 18, 5750]],
    // Pěšina OSM 734873233 překračuje x = 4 500 m mezi dlaždicemi 8/11 a 9/11.
    routes: [[[4494, 5754], [4506, 5735]]],
    entrances: [{ osm: 13970697242, type: 'restaurant' }],
  }],
  ['10,10', { center: [5250, 5250], boundary: [[5490, null, 5250], [5510, 18, 5250]] }],
  ['9,11', { center: [4750, 5750], boundary: [[4490, null, 5750], [4510, 18, 5750]] }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '8,11';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const [tx, tz] = tileArg.split(',').map(Number);
const [x, z] = test.center;
const [edgeEye, edgeLook] = test.boundary;
const views = [
  ['den', [x, null, z], [x + 30, 20, z]],
  ['strechy', [x, 85, z], [x + 30, 18, z]],
  ['dalky', [x - 450, 180, z - 100], [x + 10, 20, z]],
  ['letadlo', [x, 320, z], [x, 0, z]],
  ['hranice', edgeEye, edgeLook],
];
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p11-d01';
await checkIprBuildingBatch({
  label: `p11-d01-${tx}_${tz}`, tile: [tx, tz], previous: [], views,
  routes: test.routes ?? [], entrances: test.entrances,
  walkViewport: { width: 1280, height: 720 }, out,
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
