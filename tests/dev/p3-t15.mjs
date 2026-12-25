// A/B T15 přes sdílenou kontrolu dávek IPR 3D. Jediná dlaždice: --tile=9,-2.
// A/B lze shrnout proti stavu před přidáním oddílu: --mode=davka --srovnat=…/main.json.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tile = [9, -2];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '9,-2';
if (tileArg !== '9,-2') throw new Error(`T15 smí ověřovat jen dlaždici 9/−2, ne ${tileArg}.`);

const views = [
  ['den', [4750, null, -750], [4780, 20, -750]],
  ['strechy', [4750, 85, -750], [4780, 18, -750]],
  ['dalky', [4350, 180, -700], [4780, 20, -700]],
  ['letadlo', [4750, 320, -700], [4750, 0, -700]],
  ['hranice', [4975, null, -770], [5030, 18, -770]],
];
const routes = [[[4996, -730], [5006, -739]]];
const entrances = [
  { osm: 304323784, type: 'shop' },
  { osm: 304323786, type: 'pub' },
  { osm: 308365518, type: 'pharmacy' },
  { osm: 308365567, type: 'restaurant' },
  { osm: 8590295915, type: 'cafe' },
];
const inspect = async (page, { key }) => page.evaluate(key => {
  const game = window.game;
  const lod0 = game.buildings.tiles.get(key).meshes.reduce((sum, mesh) => sum + mesh.geometry.index.count, 0);
  const lod1 = window.iprLodBlock(key).range.indexCount;
  return { lod0Triangles: lod0 / 3, lod1Triangles: lod1 / 3 };
}, key);

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const out = option('out') ?? 'test-results/p3-t15/browser/9--2';
const baselinePath = option('srovnat');
const mode = option('mode') ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
await checkIprBuildingBatch({ label: 'p3-t15', tile, previous: [], views, routes, entrances, inspect,
  out });

if (mode === 'davka' && baselinePath) {
  const stem = noMulti ? 'davka-fallback' : 'davka';
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const active = JSON.parse(readFileSync(`${out}/${stem}.json`, 'utf8'));
  const deltaLod0 = active.observation.lod0Triangles - baseline.observation.lod0Triangles;
  const deltaLod1 = active.observation.lod1Triangles - baseline.observation.lod1Triangles;
  const maxStateTriangles = Math.max(deltaLod0, deltaLod1);
  assert.ok(Math.max(deltaLod0, deltaLod1) <= 2_000,
    `Mez +2 000 tris překročena: ΔLOD0 ${deltaLod0}, ΔLOD1 ${deltaLod1}.`);
  const viewsDelta = Object.fromEntries(Object.keys(active.counts).map(view => {
    const current = active.counts[view], base = baseline.counts[view];
    const lod0 = current.lod0Tris - base.lod0Tris, lod1 = current.lod1Tris - base.lod1Tris;
    return [view, { calls: current.tileCalls - base.tileCalls, deltaLod0: lod0, deltaLod1: lod1,
      maxStateTriangles: Math.max(lod0, lod1) }];
  }));
  assert.ok(Object.values(viewsDelta).every(row => row.calls === 0), 'Dávka přidala draw call.');
  const maxObserved = Math.max(...Object.values(viewsDelta).map(row => row.maxStateTriangles));
  if (!noMulti) writeFileSync(`${out}/ab-summary.json`, JSON.stringify({ tile: '9/−2', deltaLod0,
    deltaLod1, maxStateTriangles, maxObserved, views: viewsDelta }, null, 2) + '\n');
  console.log(`A/B 9/−2: ΔLOD0 ${deltaLod0}, ΔLOD1 ${deltaLod1}, max ${maxStateTriangles}, ` +
    `nejvyšší pohled ${maxObserved}, draw cally +0.`);
}
