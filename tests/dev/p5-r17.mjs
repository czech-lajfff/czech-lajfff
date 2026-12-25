// A/B R17 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-7,9 | -12,2 | -3,11 | -11,5.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-7,9', {
    // OSM 947586655, pěšina přes x = −3 500 m mezi dlaždicemi −7/9 a −8/9.
    routes: [[[-3502.05, 4702.1], [-3500, 4707.7], [-3497.9, 4712.8]]],
    views: [
      ['den', [-3250, null, 4750], [-3220, 20, 4750]],
      ['strechy', [-3250, 85, 4750], [-3220, 18, 4750]],
      ['dalky', [-3750, 180, 4850], [-3240, 20, 4850]],
      ['letadlo', [-3250, 320, 4850], [-3250, 0, 4850]],
      ['hranice', [-3010, null, 4750], [-2990, 18, 4750]],
    ],
  }],
  ['-12,2', {
    routes: [],
    views: [
      ['den', [-5750, null, 1250], [-5720, 20, 1250]],
      ['strechy', [-5750, 85, 1250], [-5720, 18, 1250]],
      ['dalky', [-6250, 180, 1350], [-5740, 20, 1350]],
      ['letadlo', [-5750, 320, 1350], [-5750, 0, 1350]],
      ['hranice', [-5510, null, 1350], [-5490, 18, 1350]],
    ],
  }],
  ['-3,11', {
    // OSM 182014133, Barrandovská, přes x = −1 500 m mezi dlaždicemi −3/11 a −4/11.
    routes: [[[-1497.3, 5834.8], [-1500, 5839.7], [-1502.7, 5844.6]]],
    views: [
      ['den', [-1250, null, 5750], [-1220, 20, 5750]],
      ['strechy', [-1250, 85, 5750], [-1220, 18, 5750]],
      ['dalky', [-1750, 180, 5850], [-1240, 20, 5850]],
      ['letadlo', [-1250, 320, 5850], [-1250, 0, 5850]],
      ['hranice', [-1010, null, 5750], [-990, 18, 5750]],
    ],
  }],
  ['-11,5', {
    views: [
      ['den', [-5250, null, 2750], [-5220, 20, 2750]],
      ['strechy', [-5250, 85, 2750], [-5220, 18, 2750]],
      ['dalky', [-5750, 180, 2850], [-5240, 20, 2850]],
      ['letadlo', [-5250, 320, 2850], [-5250, 0, 2850]],
      ['hranice', [-5010, null, 2750], [-4990, 18, 2750]],
    ],
    // OSM 32845113, Nad Hliníkem, přechází hranici z = 2 500 m mezi dlaždicemi −11/5 a −11/4.
    routes: [[[-5203.6, 2495.5], [-5208.8, 2500], [-5213.6, 2504.5]]],
    entrances: [
      { osm: 1776333105, type: 'pub' },
      { osm: 1153478593, type: 'shop' },
      { osm: 1153478594, type: 'restaurant' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-7,9';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p5-r17';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p5-r17-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
