// A/B R22 přes sdílenou kontrolu dávek IPR 3D. Jedna dlaždice na běh: --tile=-7,11 | -10,9 | -9,10 | -8,11.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-7,11', { entrance: [{ osm: 1457814382, type: 'shop' }, { osm: 9218260600, type: 'cafe' },
    { osm: 13295338112, type: 'cafe' }] }],
  ['-10,9', {}],
  ['-9,10', {}],
  ['-8,11', {}],
]);
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-7,11';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const [tx, tz] = tile, cx = tx * 500 + 250, cz = tz * 500 + 250;
const views = [
  ['den', [cx, null, cz], [cx + 30, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
  ['dalky', [cx - 500, 180, cz - 350], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', [cx + 230, null, cz], [cx + 270, 18, cz]],
];
// Pěší cesta/silnice OSM přes hranici dané dlaždice; každý úsek je dlouhý 4 m.
const routes = {
  '-7,11': [[[-3002, 5798.0647], [-2998, 5798.0647]]], // Renoirova, východní hrana
  '-10,9': [[[-4502, 4725.7920], [-4498, 4725.7920]]], // pěší cesta, východní hrana
  '-9,10': [[[-4249.0484, 5498], [-4249.0484, 5502]]], // pěší cesta, jižní hrana
  '-8,11': [[[-3502, 5750.5439], [-3498, 5750.5439]]], // pěší cesta, východní hrana
};
const route = routes[tileArg];
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p5-r22';
await checkIprBuildingBatch({ label: `p5-r22-${tileArg.replace(',', '_')}`, tile, previous: [], views, out,
  routes: route, entrances: test.entrance,
  inspect: async (page, { key }) => page.evaluate(key => {
    const g = window.game, record = g.world.tiles.get(key);
    return { iprUpgrades: g.world.stats.iprUpgrades, queue: [...g.world.iprQueue.keys()],
      requested: g.world.requested.has(key), nearTriangles: g.buildings.tiles.get(key)?.meshes.map(m => m.geometry.index.count / 3),
      lodTriangles: window.iprLodBlock(key).range.indexCount / 3, buildingCount: record?.data?.buildings?.length };
  }, key),
});

const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const maximum = Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1)));
  console.log('A/B Δ celé dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum celé dlaždice:', maximum);
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  assert.ok(maximum <= 2_000, `Maximální ΔLOD0/ΔLOD1 celého pohledu = ${maximum} > 2 000`);
  assert.ok(Object.values(delta).every(row => row.calls === 0), 'Dávka nesmí přidat draw call.');
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    const fade = { lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      sum: batch.crossfade.tileTris - baseline.crossfade.tileTris };
    console.log('Pás prolnutí (informativně, mimo mez):', JSON.stringify(fade));
  }
}
