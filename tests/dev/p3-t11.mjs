// A/B T11 přes sdílenou kontrolu dávek IPR 3D. Jediná dlaždice: --tile=7,2.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tile = [7, 2];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '7,2';
if (tileArg !== '7,2') throw new Error(`T11 smí ověřovat jen dlaždici 7/2, ne ${tileArg}.`);

const cases = {
  views: [
    ['den', [3830, null, 1110], [3850, 20, 1110]],
    ['strechy', [3830, 85, 1110], [3860, 18, 1110]],
    ['dalky', [3350, 180, 1180], [3850, 18, 1180]],
    ['letadlo', [3800, 320, 1250], [3800, 0, 1250]],
    ['hranice', [3975, null, 1060], [4010, 18, 1060]],
  ],
  // Pěší cesta přes hranici x = 4 000 m na Vinohradské, v obou směrech.
  routes: [[[3996, 1065], [4005, 1067]]],
  entrances: [
    { osm: 457720012, type: 'pharmacy' },
    { osm: 457720011, type: 'pub' },
    { osm: 1327593182, type: 'shop' },
    { osm: 1481233911, type: 'restaurant' },
    { osm: 13970697144, type: 'fast_food' },
  ],
};

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const out = option('out') ?? 'test-results/p3-t11';
const baselinePath = option('srovnat');
const inspect = async (page, { key }) => page.evaluate(key => {
  const game = window.game;
  const near = game.buildings.tiles.get(key).meshes.reduce((sum, mesh) => sum + mesh.geometry.index.count, 0);
  const far = window.iprLodBlock(key).range.indexCount;
  return { lod0Triangles: near / 3, lod1Triangles: far / 3 };
}, key);

await checkIprBuildingBatch({ label: 'p3-t11', tile, previous: [], ...cases, inspect });

const mode = option('mode') ?? 'davka';
if (mode === 'davka' && baselinePath) {
  const stem = process.argv.includes('--no-multidraw') ? 'davka-fallback' : 'davka';
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const active = JSON.parse(readFileSync(`${out}/${stem}.json`, 'utf8'));
  const deltaLod0 = active.observation.lod0Triangles - baseline.observation.lod0Triangles;
  const deltaLod1 = active.observation.lod1Triangles - baseline.observation.lod1Triangles;
  const maxStateTriangles = Math.max(deltaLod0, deltaLod1);
  assert.ok(maxStateTriangles <= 2_000,
    `Mez +2 000 tris překročena: ΔLOD0 ${deltaLod0}, ΔLOD1 ${deltaLod1}.`);
  const views = Object.fromEntries(Object.keys(active.counts).map(view => [view, {
    calls: active.counts[view].tileCalls - baseline.counts[view].tileCalls,
    triangles: active.counts[view].tileTris - baseline.counts[view].tileTris,
  }]));
  assert.ok(Object.values(views).every(row => row.calls === 0), 'Dávka přidala draw call.');
  writeFileSync(`${out}/ab-summary.json`, JSON.stringify({
    tile: '7/2', deltaLod0, deltaLod1, maxStateTriangles, maxObservedView: Math.max(...Object.values(views).map(row => row.triangles)),
    views,
  }, null, 2) + '\n');
  console.log(`A/B 7/2: ΔLOD0 ${deltaLod0}, ΔLOD1 ${deltaLod1}, max ${maxStateTriangles}, draw cally +0.`);
}
