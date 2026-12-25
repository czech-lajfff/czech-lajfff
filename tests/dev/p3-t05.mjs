// A/B T05 přes sdílenou kontrolu dávek IPR 3D.
// Dlaždice 5/1: den, střechy, dálka, letadlo ve 320 m a hranice s 6/1.
// Přírůstky LOD0 a LOD1 se měří zvlášť; limit varianty B je jejich maximum.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tile = [5, 1];
const views = [
  ['den', [2750, null, 750], [2780, 20, 750]],
  ['strechy', [2750, 85, 750], [2780, 18, 750]],
  ['dalky', [2400, 180, 750], [2780, 20, 750]],
  ['letadlo', [2750, 320, 750], [2750, 0, 750]],
  ['hranice', [2970, null, 788], [3000, 20, 786]],
];
const entrances = [
  { osm: 5168017345, type: 'cafe' },
  { osm: 317680390, type: 'restaurant' },
  { osm: 342314300, type: 'shop' },
  { osm: 10207247528, type: 'cafe' },
  { osm: 344791291, type: 'restaurant' },
];
const route = [[2996, 788.5], [3011, 786.5]];
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p3-t05';
const name = noMulti ? mode + '-fallback' : mode;

await checkIprBuildingBatch({
  label: 'p3-t05', tile, previous: [], views, routes: [route], entrances, out,
  inspect: async (page, { key }) => page.evaluate(key => {
    const g = window.game, b = g.buildings;
    const near = b.tiles.get(key).meshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? 0) / 3, 0);
    const entry = b.lodTiles.find(tile => tile.key === key);
    const batch = b.lod[0];
    const far = entry.ids.reduce((sum, instance) => {
      const geometry = batch.getGeometryIdAt(instance);
      return sum + batch.getGeometryRangeAt(geometry).indexCount / 3;
    }, 0);
    return { lod0Triangles: near, lod1Triangles: far };
  }, key),
});

if (mode === 'davka' && !noMulti) {
  const baseline = JSON.parse(readFileSync(join(out, 'main.json'), 'utf8'));
  const batch = JSON.parse(readFileSync(join(out, name + '.json'), 'utf8'));
  const deltaLod0 = batch.observation.lod0Triangles - baseline.observation.lod0Triangles;
  const deltaLod1 = batch.observation.lod1Triangles - baseline.observation.lod1Triangles;
  const maximum = Math.max(deltaLod0, deltaLod1);
  assert.ok(maximum <= 2000, 'max(ΔLOD0, ΔLOD1) musí být nejvýše +2 000 tris.');
  console.log('ΔLOD0=' + deltaLod0 + ', ΔLOD1=' + deltaLod1 + ', max A/B=' + maximum + ' tris.');
}
