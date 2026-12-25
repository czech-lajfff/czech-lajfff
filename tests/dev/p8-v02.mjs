// A/B V02 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=7,-7 | 8,-7; --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['7,-7', {
    views: [
      ['den', [3750, null, -3250], [3780, 20, -3250]],
      ['strechy', [3750, 85, -3250], [3780, 18, -3250]],
      ['dalky', [3300, 180, -3200], [3760, 20, -3200]],
      ['letadlo', [3750, 320, -3250], [3750, 0, -3250]],
      ['hranice', [3950, null, -3315], [4020, 18, -3316]],
    ],
    // OSM way 34398218, Na Stráži, pokračuje přes x = 4 000 m do dlaždice 8/−7.
    routes: [[[3993, -3315.9], [4015, -3316.9]]],
    entrances: [
      { osm: 1122568660, type: 'restaurant' },
      { osm: 3247827928, type: 'shop' },
      { osm: 3655520685, type: 'shop' },
      { osm: 4364322062, type: 'shop' },
      { osm: 4976821423, type: 'shop' },
      { osm: 6863936875, type: 'shop' },
      { osm: 7017141537, type: 'shop' },
      { osm: 10920945960, type: 'shop' },
      { osm: 10921030362, type: 'shop' },
      { osm: 3655520686, type: 'fast_food' },
      { osm: 11038060122, type: 'pub' },
    ],
    inspect: async (page, { key, active }) => {
      const state = await page.evaluate(key => {
        const g = window.game, t = g.buildings.tiles.get(key), lod = window.iprLodBlock(key);
        return { iprQueue: [...g.world.iprQueue.keys()], meshes: t?.meshes.map(m => m.geometry.index.count / 3),
          lodTris: lod?.range.indexCount / 3, lodVisible: lod?.visible, loaded: g.world.tiles.has(key) };
      }, key);
      console.log('Diagnostika IPR:', JSON.stringify({ active, ...state }));
      return state;
    },
  }],
  ['8,-7', {
    views: [
      ['den', [4250, null, -3250], [4280, 20, -3250]],
      ['strechy', [4250, 85, -3250], [4280, 18, -3250]],
      ['dalky', [3800, 180, -3200], [4260, 20, -3200]],
      ['letadlo', [4250, 320, -3250], [4250, 0, -3250]],
      ['hranice', [4020, null, -3316], [3980, 18, -3316]],
    ],
    routes: [[[3993, -3315.9], [4015, -3316.9]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '7,-7';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v02';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v02-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  console.log('A/B maximum pohledů:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod0Body: batch.geometry.lod0Body - baseline.geometry.lod0Body,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / tělo LOD0 / LOD1):', JSON.stringify(geometryDelta));
  const fade = batch.crossfade, fadeBase = baseline.crossfade;
  if (fade && fadeBase) {
    console.log('A/B pás prolnutí (informativně):', JSON.stringify({
      lod0: fade.lod0Tris - fadeBase.lod0Tris,
      lod1: fade.lod1Tris - fadeBase.lod1Tris,
      sum: fade.tileTris - fadeBase.tileTris,
    }));
  }
}
