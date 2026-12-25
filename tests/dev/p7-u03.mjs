// A/B U03 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=4,-6 | 2,-5 | 2,-6 | 1,-6.
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['4,-6', {
    views: [
      ['den', [2250, null, -2750], [2280, 20, -2750]],
      ['strechy', [2250, 85, -2750], [2280, 18, -2750]],
      ['dalky', [1900, 180, -2600], [2260, 20, -2600]],
      ['letadlo', [2250, 320, -2750], [2250, 0, -2750]],
      ['hranice', [2490, null, -2700], [2510, 18, -2700]],
    ],
    routes: [],
    entrances: [{ osm: 14280160444, type: 'fast_food' }],
  }],
  ['2,-5', {
    views: [
      ['den', [1250, null, -2250], [1280, 20, -2250]],
      ['strechy', [1250, 85, -2250], [1280, 18, -2250]],
      ['dalky', [900, 180, -2100], [1260, 20, -2100]],
      ['letadlo', [1250, 320, -2250], [1250, 0, -2250]],
      ['hranice', [1250, null, -2490], [1250, 18, -2510]],
    ],
    routes: [],
  }],
  ['2,-6', {
    views: [
      ['den', [1250, null, -2750], [1280, 20, -2750]],
      ['strechy', [1250, 85, -2750], [1280, 18, -2750]],
      ['dalky', [900, 180, -2600], [1260, 20, -2600]],
      ['letadlo', [1250, 320, -2750], [1250, 0, -2750]],
      ['hranice', [990, null, -2840], [1010, 18, -2840]],
    ],
    // Pěší stezka přechází x = 1 000 m mezi 1/−6 a 2/−6.
    routes: [[[998, -2839], [1002, -2840]]],
  }],
  ['1,-6', {
    views: [
      ['den', [750, null, -2750], [780, 20, -2750]],
      ['strechy', [750, 85, -2750], [780, 18, -2750]],
      ['dalky', [400, 180, -2600], [760, 20, -2600]],
      ['letadlo', [750, 320, -2750], [750, 0, -2750]],
      ['hranice', [990, null, -2840], [1010, 18, -2840]],
    ],
    routes: [[[998, -2839], [1002, -2840]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,-6';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u03';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p7-u03-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  if (geometryDelta.lod0 > 2_000 || geometryDelta.lod1 > 2_000) {
    throw new Error(`Měření celé dlaždice překročilo mez: ΔLOD0 ${geometryDelta.lod0}, ΔLOD1 ${geometryDelta.lod1}.`);
  }
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
}
