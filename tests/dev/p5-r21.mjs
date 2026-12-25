// A/B R21 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-9,9 | -6,11 | -11,7 | -12,6.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-9,9', {
    views: [
      ['den', [-4185, null, 4875], [-4155, 20, 4875]],
      ['strechy', [-4185, 85, 4875], [-4155, 18, 4875]],
      ['dalky', [-4685, 180, 4675], [-4185, 20, 4875]],
      ['letadlo', [-4185, 320, 4875], [-4185, 0, 4875]],
      ['hranice', [-4010, null, 4532], [-3980, 18, 4532]],
    ],
    routes: [[[-4008, 4528], [-3999, 4533], [-3992, 4537]]],
  }],
  ['-6,11', {
    views: [
      ['den', [-2750, null, 5750], [-2720, 20, 5750]],
      ['strechy', [-2750, 85, 5750], [-2720, 18, 5750]],
      ['dalky', [-3250, 180, 5550], [-2750, 20, 5750]],
      ['letadlo', [-2750, 320, 5750], [-2750, 0, 5750]],
      ['hranice', [-2510, null, 5734], [-2480, 18, 5734]],
    ],
    routes: [[[-2508, 5729], [-2500, 5734], [-2492, 5738]]],
  }],
  ['-11,7', {
    views: [
      ['den', [-5150, null, 3600], [-5120, 20, 3600]],
      ['strechy', [-5150, 85, 3600], [-5120, 18, 3600]],
      ['dalky', [-5650, 180, 3400], [-5150, 20, 3600]],
      ['letadlo', [-5150, 320, 3600], [-5150, 0, 3600]],
      ['hranice', [-5510, null, 3895], [-5480, 18, 3895]],
    ],
    routes: [[[-5507, 3897], [-5500, 3895], [-5492, 3893]]],
    entrances: [
      { osm: 4342249671, type: 'restaurant' },
      { osm: 4342249672, type: 'shop' },
      { osm: 4342249673, type: 'shop' },
    ],
  }],
  ['-12,6', {
    views: [
      ['den', [-5700, null, 3310], [-5670, 20, 3310]],
      ['strechy', [-5700, 85, 3310], [-5670, 18, 3310]],
      ['dalky', [-6200, 180, 3110], [-5700, 20, 3310]],
      ['letadlo', [-5700, 320, 3310], [-5700, 0, 3310]],
      ['hranice', [-5654, null, 3490], [-5654, 18, 3520]],
    ],
    routes: [[[-5657, 3492], [-5654, 3501], [-5652, 3509]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-6,11';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const label = `p5-r21-${tileArg.replace(',', '_')}`;
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/${label}`;
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ celé dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
