// A/B C03 přes sdílenou kontrolu dávek IPR 3D.
// --tile=-12,10 | -11,11 | -12,11; režimy --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-12,10', {
    views: [
      ['den', [-5750, null, 5250], [-5720, 20, 5250]],
      ['strechy', [-5750, 85, 5250], [-5720, 18, 5250]],
      ['dalky', [-5800, 180, 5300], [-5740, 20, 5300]],
      ['letadlo', [-5750, 320, 5250], [-5750, 0, 5250]],
      ['hranice', [-5750, null, 5490], [-5750, 18, 5520]],
    ],
    routes: [],
    inspect: async (page, { key }) => {
      const state = await page.evaluate(key => {
        const g = window.game, tile = g.buildings.tiles.get(key);
        return { stats: g.world.stats, iprQueue: [...g.world.iprQueue.keys()],
          tileMeshes: tile?.meshes.map(m => ({ vertices: m.geometry.attributes.position.count, indices: m.geometry.index.count })) };
      }, key);
      console.log('Stav IPR:', JSON.stringify(state));
      return state;
    },
    entrances: [
      { osm: 847714637, type: 'restaurant' },
      { osm: 13108596082, type: 'shop' },
    ],
  }],
  ['-11,11', {
    views: [
      ['den', [-5250, null, 5750], [-5220, 20, 5750]],
      ['strechy', [-5250, 85, 5750], [-5220, 18, 5750]],
      ['dalky', [-5500, 180, 5800], [-5240, 20, 5800]],
      ['letadlo', [-5250, 320, 5750], [-5250, 0, 5750]],
      ['hranice', [-5510, null, 5590], [-5480, 18, 5590]],
    ],
    // Klausova (way 22698760) překračuje x = −5 500 m mezi dlaždicemi −12/11 a −11/11.
    routes: [[[-5527.3, 5595.5], [-5499.2, 5590.7], [-5486.7, 5587.5]]],
  }],
  ['-12,11', {
    routes: [],
    views: [
      ['den', [-5750, null, 5750], [-5720, 20, 5750]],
      ['strechy', [-5750, 85, 5750], [-5720, 18, 5750]],
      ['dalky', [-5800, 180, 5800], [-5740, 20, 5800]],
      ['letadlo', [-5750, 320, 5750], [-5750, 0, 5750]],
      ['hranice', [-5510, null, 5590], [-5480, 18, 5590]],
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-12,10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p13-c03';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p13-c03-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
  if (batch.crossfade && baseline.crossfade) {
    console.log('A/B pás prolnutí (informativně):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      calls: batch.crossfade.tileCalls - baseline.crossfade.tileCalls,
    }));
  }
}
