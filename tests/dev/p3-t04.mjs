// A/B T04 přes sdílenou kontrolu dávek IPR 3D. Dlaždice 4/2, oddíl p3-04.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [2225, null, 1275], [2250, 20, 1275]],
    ['strechy', [2225, 90, 1275], [2250, 18, 1275]],
    ['dalky', [1700, 180, 1180], [2250, 20, 1220]],
    ['letadlo', [2250, 320, 1250], [2250, 0, 1250]],
    ['hranice', [2490, null, 1215], [2510, 18, 1216]],
  ],
  // Pěší cesta OSM 1037843348 přechází přes hranici 4/2–5/2 u x = 2 500 m.
  routes: [[[2493, 1216.3], [2507, 1216.4]]],
  entrances: [
    { osm: 316983624, type: 'shop' }, { osm: 296673021, type: 'restaurant' },
    { osm: 4112347192, type: 'cafe' }, { osm: 961288202, type: 'hotel' },
    { osm: 6044661453, type: 'church' }, { osm: 11350459462, type: 'theatre' },
    { osm: 320054832, type: 'bank' }, { osm: 3457333999, type: 'pharmacy' },
    { osm: 3278080262, type: 'pub' }, { osm: 320045442, type: 'fast_food' },
    { osm: 353734446, type: 'restaurant' }, { osm: 5320279124, type: 'cafe' },
  ],
  inspect: async (page, { key }) => page.evaluate(key => {
    const b = window.game.buildings, near = b.tiles.get(key);
    const far = window.iprLodBlock(key);
    return {
      lod0Triangles: near.meshes.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0),
      lod1Triangles: far.range.indexCount / 3,
    };
  }, key),
};

await checkIprBuildingBatch({ label: 'p3-t04', tile: [4, 2], previous: [], ...test });
