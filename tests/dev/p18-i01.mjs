// A/B I01 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=11,-10 | 11,-11.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const terrain = decodeTerrain(readFileSync(new URL('../../public/data/terrain.bin', import.meta.url)));
function groundAt(x, z) {
  const fx = (x - terrain.x0) / terrain.cell, fz = (z - terrain.z0) / terrain.cell;
  const ix = Math.max(0, Math.min(terrain.nx - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(terrain.nz - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const h = terrain.heights, n = terrain.nx;
  return (h[iz * n + ix] * (1 - tx) + h[iz * n + ix + 1] * tx) * (1 - tz) +
    (h[(iz + 1) * n + ix] * (1 - tx) + h[(iz + 1) * n + ix + 1] * tx) * tz;
}
const eyeAboveGround = (x, z, height) => [x, groundAt(x, z) + height, z];
const lookAboveGround = (x, z, height) => [x, groundAt(x, z) + height, z];

const cases = new Map([
  ['11,-10', {
    views: [
      ['den', [5680, null, -4580], lookAboveGround(5710, -4580, 1.65)],
      ['strechy', eyeAboveGround(5680, -4580, 85), lookAboveGround(5710, -4580, 18)],
      ['dalky', eyeAboveGround(5300, -4650, 180), lookAboveGround(5710, -4580, 20)],
      ['letadlo', eyeAboveGround(5680, -4580, 320), lookAboveGround(5680, -4580, 1)],
      ['hranice', [5505, null, -4995], lookAboveGround(5515, -5005, 1.65)],
    ],
    // Kbelská protíná z = −5 000 m mezi dlaždicemi 11/−10 a 11/−11.
    routes: [[[5501, -4995], [5507, -5005]]],
    entrances: [{ osm: 4602937360, type: 'restaurant' }],
  }],
  ['11,-11', {
    views: [
      ['den', [5850, null, -5200], lookAboveGround(5880, -5200, 1.65)],
      ['strechy', eyeAboveGround(5850, -5200, 85), lookAboveGround(5880, -5200, 18)],
      ['dalky', eyeAboveGround(5350, -5150, 180), lookAboveGround(5850, -5200, 20)],
      ['letadlo', eyeAboveGround(5850, -5150, 320), lookAboveGround(5850, -5150, 1)],
      ['hranice', [5505, null, -4995], lookAboveGround(5515, -5005, 1.65)],
    ],
    routes: [[[5501, -4995], [5507, -5005]]],
    entrances: [{ osm: 4602937360, type: 'restaurant' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '11,-10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p18-i01';
await checkIprBuildingBatch({ label: `p18-i01-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  console.log('Maximum A/B:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
