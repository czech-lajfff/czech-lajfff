// P2-02: A/B geometrie, rozpočet, oba LOD, hranice dlaždice, dveře a návrat.
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/p2-n02.mjs --mode=davka
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

await checkIprBuildingBatch({
  label: 'p2-n02',
  tile: [2, 3],
  previous: [],
  views: [
    ['den', [1250, null, 1750], [1280, 20, 1740]],
    ['strechy', [1250, 80, 1750], [1250, 20, 1750]],
    ['hranice', [1030, 55, 1750], [1090, 20, 1740]],
    ['dalky', [1450, 220, 1650], [1200, 20, 1800]],
    // Kamera letadla ve 320 m nad středem dlaždice.
    ['letadlo', [1250, 320, 1750], [1250, 0, 1750]],
  ],
  route: [[1484, 1490], [1484, 1510]],
  entrances: [
    { osm: 5264323984, type: 'cafe' },
    { osm: 4707822010, type: 'cafe' },
    { osm: 6812551228, type: 'cafe' },
  ],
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
