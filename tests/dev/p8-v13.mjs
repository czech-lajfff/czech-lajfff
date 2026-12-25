// A/B V13 přes sdílenou kontrolu dávek IPR 3D.
// --mode=main | davka | chybi | chybny-hash; --no-multidraw ověří náhradní kreslení.
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,-8';
if (tileArg !== '4,-8') throw new Error(`V13 má přidělenu jen dlaždici 4/−8, ne ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v13';
const baseline = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
const entrances = [
  { osm: 1278473420, type: 'shop' },
  { osm: 1408727053, type: 'restaurant' },
  { osm: 1408745454, type: 'bank' },
  { osm: 1408745456, type: 'shop' },
  { osm: 3164221210, type: 'restaurant' },
  { osm: 3215377349, type: 'shop' },
  { osm: 3219897043, type: 'shop' },
  { osm: 3219897044, type: 'shop' },
  { osm: 3541979809, type: 'restaurant' },
];

const views = [
  ['den', [2250, null, -3750], [2290, 20, -3750]],
  ['strechy', [2250, 85, -3750], [2290, 18, -3750]],
  ['dalky', [2000, 180, -3750], [2260, 20, -3750]],
  ['letadlo', [2250, 320, -3750], [2250, 0, -3750]],
  ['hranice', [2492, null, -3564], [2510, 18, -3564]],
];

await checkIprBuildingBatch({
  label: 'p8-v13-4_-8',
  tile: [4, -8],
  previous: [],
  views,
  routes: [[[2497, -3564.3], [2503, -3563.8]]],
  entrances,
  walkViewport: { width: 1280, height: 720 },
});

if (mode === 'davka' && baseline) {
  const base = JSON.parse(readFileSync(baseline, 'utf8'));
  const active = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const geometry = {
    lod0: active.geometry.lod0 - base.geometry.lod0,
    lod1: active.geometry.lod1 - base.geometry.lod1,
    lod0Body: active.geometry.lod0Body - base.geometry.lod0Body,
  };
  console.log('A/B Δ celé geometrie (LOD0 / LOD1; tělo LOD0):', JSON.stringify(geometry));
  if (active.crossfade && base.crossfade) {
    console.log('A/B pás prolnutí ΔLOD0 / ΔLOD1 / součet:', JSON.stringify({
      lod0: active.crossfade.lod0Tris - base.crossfade.lod0Tris,
      lod1: active.crossfade.lod1Tris - base.crossfade.lod1Tris,
      total: active.crossfade.tileTris - base.crossfade.tileTris,
    }));
  }
  console.log('Maximum A/B celé dlaždice:', Math.max(geometry.lod0, geometry.lod1));
}
