// A/B R09 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-8,4 | -5,7 | -9,2 | -3,8.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-8,4', {
    views: [
      ['den', [-3750, null, 2250], [-3720, 20, 2250]],
      ['strechy', [-3750, 85, 2250], [-3720, 18, 2250]],
      ['dalky', [-4200, 180, 2400], [-3740, 20, 2250]],
      ['letadlo', [-3750, 320, 2250], [-3750, 0, 2250]],
      ['hranice', [-3505, null, 2454], [-3490, 18, 2456]],
    ],
    // Kvapilova překračuje x = −3 500 mezi dlaždicemi −8/4 a −7/4.
    routes: [[[-3510, 2454], [-3490, 2456]]],
    entrances: [
      { osm: 6971685585, type: 'shop' },
      { osm: 10139532938, type: 'shop' },
      { osm: 10819338141, type: 'cafe' },
      { osm: 11691025356, type: 'restaurant' },
      { osm: 13970696814, type: 'pub' },
    ],
  }],
  ['-5,7', {
    views: [
      ['den', [-2250, null, 3750], [-2220, 20, 3750]],
      ['strechy', [-2250, 85, 3750], [-2220, 18, 3750]],
      ['dalky', [-2700, 180, 3850], [-2240, 20, 3750]],
      ['letadlo', [-2250, 320, 3750], [-2250, 0, 3750]],
      ['hranice', [-2450, null, 3505], [-2453, 18, 3498]],
    ],
    // Pěšina OSM 1392158690 překračuje z = 3 500 mezi dlaždicemi −5/7 a −5/6.
    routes: [[[-2448.6, 3506.9], [-2452.6, 3498]]],
  }],
  ['-9,2', {
    views: [
      ['den', [-4250, null, 1250], [-4220, 20, 1250]],
      ['strechy', [-4250, 85, 1250], [-4220, 18, 1250]],
      ['dalky', [-4700, 180, 1400], [-4240, 20, 1250]],
      ['letadlo', [-4250, 320, 1250], [-4250, 0, 1250]],
      ['hranice', [-4005, null, 1090], [-3990, 18, 1150]],
    ],
    // Pěšina OSM 124712822 překračuje x = −4 000 mezi dlaždicemi −9/2 a −8/2.
    routes: [[[-4004, 1095], [-3998, 1135]]],
  }],
  ['-3,8', {
    views: [
      ['den', [-1250, null, 4250], [-1220, 20, 4250]],
      ['strechy', [-1250, 85, 4250], [-1220, 18, 4250]],
      ['dalky', [-1700, 180, 4400], [-1240, 20, 4250]],
      ['letadlo', [-1250, 320, 4250], [-1250, 0, 4250]],
      ['hranice', [-1097, null, 4505], [-1092, 18, 4485]],
    ],
    // Prosluněná (OSM 4648415) překračuje z = 4 500 mezi dlaždicemi −3/8 a −3/9.
    routes: [[[-1095, 4510], [-1092, 4485]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-8,4';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p5-r09';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p5-r09-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
