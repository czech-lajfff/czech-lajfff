// A/B T06 přes sdílenou kontrolu dávek IPR 3D; tile 5/2 (oddíl p3-06).
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);

await checkIprBuildingBatch({
  label: 'p3-t06', tile: [5, 2], previous: [],
  views: [
    ['den', [2860, null, 1180], [2890, 20, 1180]],
    ['strechy', [2860, 85, 1180], [2890, 18, 1180]],
    ['dalky', [2670, 180, 1180], [2860, 20, 1180]],
    ['letadlo', [2860, 320, 1180], [2860, 0, 1180]],
    ['hranice', [2980, null, 1176], [3010, 18, 1176]],
  ],
  // Slezská (way 27922193) přechází do sousední dlaždice 6/2 přes x = 3 000 m.
  routes: [[[2993, 1178], [3007, 1174]]],
  entrances: [
    { osm: 323129394, type: 'restaurant' },
    { osm: 308835874, type: 'restaurant' },
    { osm: 308835895, type: 'shop' },
    { osm: 304868341, type: 'shop' },
    { osm: 319862017, type: 'restaurant' },
    { osm: 319864033, type: 'restaurant' },
    { osm: 296532374, type: 'shop' },
    { osm: 306044562, type: 'shop' },
  ],
  inspect: async (page, { key, active }) => {
    const state = await page.evaluate(key => {
      const b = window.game.buildings, near = b.tiles.get(key).meshes;
      const far = window.iprLodBlock(key);
      return {
        lod0Triangles: near.reduce((sum, mesh) => sum + mesh.geometry.index.count, 0) / 3,
        lod1Triangles: far.range.indexCount / 3,
      };
    }, key);
    if (active && baselinePath) {
      const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')).observation;
      state.deltaLod0 = state.lod0Triangles - baseline.lod0Triangles;
      state.deltaLod1 = state.lod1Triangles - baseline.lod1Triangles;
      state.maxDelta = Math.max(state.deltaLod0, state.deltaLod1);
      assert.ok(state.deltaLod0 <= 2000, `ΔLOD0 ${state.deltaLod0} překročilo +2 000 tris.`);
      assert.ok(state.deltaLod1 <= 2000, `ΔLOD1 ${state.deltaLod1} překročilo +2 000 tris.`);
      console.log(`ΔLOD0 ${state.deltaLod0}, ΔLOD1 ${state.deltaLod1}, maximum A/B ${state.maxDelta} tris.`);
    }
    return state;
  },
});
