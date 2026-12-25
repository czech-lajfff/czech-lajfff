// A/B V20 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=0,-10 | 8,-10.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['0,-10', {
    views: [
      ['den', [250, null, -4750], [280, 20, -4750]],
      ['strechy', [250, 85, -4750], [280, 18, -4750]],
      ['dalky', [-200, 180, -4350], [260, 20, -4750]],
      ['letadlo', [250, 320, -4750], [250, 0, -4750]],
      ['hranice', [492, null, -4790], [510, 18, -4790]],
    ],
    // Cesta 113505449 prochází přes x = 500 m mezi dlaždicemi 0/−10 a 1/−10.
    routes: [[[498.5, -4790], [503.5, -4790]]],
  }],
  ['8,-10', {
    views: [
      ['den', [4250, null, -4750], [4280, 20, -4750]],
      ['strechy', [4250, 85, -4750], [4280, 18, -4750]],
      ['dalky', [3800, 180, -4350], [4260, 20, -4750]],
      ['letadlo', [4250, 320, -4750], [4250, 0, -4750]],
      ['hranice', [4492, null, -4805], [4510, 18, -4805]],
    ],
    // Cesta 24594412 přechází přes x = 4 500 m mezi dlaždicemi 8/−10 a 9/−10.
    routes: [[[4498.5, -4804.7], [4503.5, -4804.7]]],
    entrances: [{ osm: 895348241, type: 'restaurant' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '0,-10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v20';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v20-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const basename = noMulti ? 'davka-fallback' : 'davka';
  const batch = JSON.parse(readFileSync(`${out}/${basename}.json`, 'utf8'));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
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
