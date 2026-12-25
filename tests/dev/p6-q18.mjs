// A/B Q18 přes sdílenou kontrolu dávek IPR 3D. Jedna dlaždice na běh: --tile=-11,2 | -10,-6 | -11,-4 | -5,-11.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';

const terrain = decodeTerrain(readFileSync(new URL('../../public/data/terrain.bin', import.meta.url)));
function heightAt(x, z) {
  const fx = (x - terrain.x0) / terrain.cell, fz = (z - terrain.z0) / terrain.cell;
  const ix = Math.max(0, Math.min(terrain.nx - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(terrain.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const { heights: h, nx } = terrain;
  const a = h[iz * nx + ix], b = h[iz * nx + ix + 1];
  const c = h[(iz + 1) * nx + ix], d = h[(iz + 1) * nx + ix + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}
const view = (name, eye, eyeOffset, target, targetOffset) => [
  name,
  [eye[0], eyeOffset === null ? null : heightAt(...eye) + eyeOffset, eye[1]],
  [target[0], heightAt(...target) + targetOffset, target[1]],
];

const cases = new Map([
  ['-11,2', {
    tile: [-11, 2],
    route: [[-5001.5, 1004.9], [-5006, 997]],
    center: [-5250, 1250],
  }],
  ['-10,-6', {
    tile: [-10, -6],
    route: [[-4860, -2996], [-4862.7, -3004]],
    center: [-4750, -2750],
  }],
  ['-11,-4', {
    tile: [-11, -4],
    route: [[-5196.1, -1991], [-5178.5, -2001]],
    center: [-5250, -1750],
  }],
  ['-5,-11', {
    tile: [-5, -11],
    route: [[-2277.8, -5006], [-2274.9, -4997]],
    center: [-2250, -5350],
    entrances: [{ osm: 1740300072, type: 'cafe' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-11,2';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const [cx, cz] = test.center, [a, b] = test.route;
const ground = heightAt(cx, cz);
const views = [
  view('den', [cx, cz], null, [cx + 30, cz], 1.8),
  view('strechy', [cx, cz], 85, [cx + 35, cz + 10], 12),
  view('dalky', [cx - 400, cz], 180, [cx, cz], 8),
  view('letadlo', [cx, cz], 320, [cx + 20, cz + 10], 12),
  view('hranice', a, 3, b, 3),
];
assert.ok(Number.isFinite(ground));

await checkIprBuildingBatch({
  label: `p6-q18-${test.tile[0]}_${test.tile[1]}`,
  tile: test.tile,
  previous: [],
  views,
  routes: [test.route],
  entrances: test.entrances,
});

const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ??
    `test-results/p6-q18-${test.tile[0]}_${test.tile[1]}`;
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(name => [name, {
    calls: batch.counts[name].tileCalls - baseline.counts[name].tileCalls,
    lod0: batch.counts[name].lod0Tris - baseline.counts[name].lod0Tris,
    lod1: batch.counts[name].lod1Tris - baseline.counts[name].lod1Tris,
  }]));
  const maximum = Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1)));
  console.log('A/B Δ celé pohledy (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum pohledů:', maximum);
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    const crossfade = {
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      calls: batch.crossfade.tileCalls - baseline.crossfade.tileCalls,
    };
    console.log('Pás prolnutí Δ (informativně, mimo samostatné limity):', JSON.stringify(crossfade));
  }
}
