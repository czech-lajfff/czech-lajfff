// A/B U07 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=0,-3 | -2,-4; --mode=main|davka|chybi|chybny-hash|bez.
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['0,-3', {
    views: [
      ['den', [250, null, -1300], [280, 20, -1310]],
      ['strechy', [250, 85, -1300], [280, 18, -1310]],
      ['dalky', [-40, 180, -1120], [250, 20, -1300]],
      ['letadlo', [250, 320, -1250], [250, 0, -1250]],
      ['hranice', [492, null, -1436], [520, 18, -1437]],
    ],
    // Way 4630056 (Heřmanova) pokračuje přes x = 500 m do sousední dlaždice 1/−3.
    routes: [[[493, -1436.6], [510, -1437]]],
    entrances: [
      { osm: 296697792, type: 'restaurant' },
      { osm: 296716622, type: 'restaurant' },
      { osm: 296733604, type: 'cafe' },
      { osm: 296750191, type: 'shop' },
      { osm: 296768321, type: 'restaurant' },
      { osm: 331950472, type: 'restaurant' },
    ],
  }],
  ['-2,-4', {
    views: [
      ['den', [-750, null, -1750], [-725, 18, -1740]],
      ['strechy', [-750, 85, -1750], [-725, 18, -1740]],
      ['dalky', [-1050, 180, -1600], [-750, 20, -1750]],
      ['letadlo', [-750, 320, -1750], [-750, 0, -1750]],
      ['hranice', [-552, null, -1502], [-566, 18, -1488]],
    ],
    // Ulice Na Zátorce (way 10653290) protíná z = −1 500 m do dlaždice −2/−3.
    routes: [[[-552.3, -1509.4], [-568.7, -1488.8]]],
    entrances: [
      { osm: 13841808228, type: 'restaurant' },
      { osm: 13970697354, type: 'pub' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '0,-3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u07';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p7-u07-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  if (batch.geometry.lod0Body !== undefined && baseline.geometry.lod0Body !== undefined) {
    geometryDelta.lod0Body = batch.geometry.lod0Body - baseline.geometry.lod0Body;
  }
  if (batch.crossfade && baseline.crossfade) {
    geometryDelta.crossfadeLod0 = batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris;
    geometryDelta.crossfadeLod1 = batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris;
    geometryDelta.crossfadeSum = batch.crossfade.tileTris - baseline.crossfade.tileTris;
  }
  if (geometryDelta.lod0 > 2000 || geometryDelta.lod1 > 2000) {
    throw new Error(`Celá geometrie překročila mez: ${JSON.stringify(geometryDelta)}.`);
  }
  console.log('A/B Δ celé geometrie (LOD0 / LOD1; pás prolnutí informativně):', JSON.stringify(geometryDelta));
}
