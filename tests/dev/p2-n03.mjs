// P2-03: A/B geometrie, rozpočet, oba LOD, hranice dlaždice, dveře a návrat.
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/p2-n03.mjs --mode=davka
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const entrance = process.env.N03_ENTRANCE_OSM
  ? [{ osm: Number(process.env.N03_ENTRANCE_OSM), type: process.env.N03_ENTRANCE_TYPE ?? 'shop' }]
  : undefined;

await checkIprBuildingBatch({
  label: 'p2-n03',
  tile: [2, 2],
  previous: [],
  views: [
    ['den', [1210, null, 1280], [1245, 24, 1250]],
    ['strechy', [1210, 75, 1280], [1245, 20, 1250]],
    ['hranice', [1220, 55, 1483], [1214, 20, 1510]],
    ['dalky', [1360, 220, 1320], [1200, 20, 1300]],
  ],
  route: [[1235, 1483], [1224.6, 1500], [1215, 1514]],
  // Obchodní POI (OSM 2 494 868 535) je v budově 29251394 s vydanou střechou.
  entrances: entrance ?? [{ osm: 2494868535, type: 'shop' }],
  inspect: async (page, { key }) => page.evaluate(key => {
    const b = window.game.buildings, near = b.tiles.get(key).meshes;
    const far = window.iprLodBlock(key), range = far.range;
    return {
      nearTriangles: near.reduce((n, m) => n + m.geometry.index.count / 3, 0),
      nearVertices: near.reduce((n, m) => n + m.geometry.attributes.position.count, 0),
      lodTriangles: range.indexCount / 3,
      lodVertices: range.vertexCount,
    };
  }, key),
});
