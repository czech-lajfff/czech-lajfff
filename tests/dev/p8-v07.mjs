// A/B V07 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=7,-4 | 6,-2 | 9,-6.
// Režimy: --mode=main|davka|chybi|chybny-hash; --no-multidraw ověří náhradní kreslení.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const TILES = [[7, -4], [6, -2], [9, -6]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '7,-4';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
}
const key = tile.join(',');
const worldTile = decodeTile(readFileSync(new URL(`../../public/data/world/t_${tile[0]}_${tile[1]}.bin`, import.meta.url)));
const batchPath = resolve(`tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
const batch = existsSync(batchPath) ? JSON.parse(readFileSync(batchPath, 'utf8')) : null;
const selectedIds = new Set(batch?.buildings.map(({ id }) => id) ?? []);
const focus = worldTile.buildings.filter(row => selectedIds.has(row.id));
const centers = (focus.length ? focus : worldTile.buildings).map(({ p }) => {
  const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
});
const tx = tile[0] * 500, tz = tile[1] * 500;
const cx = centers.reduce((sum, p) => sum + p[0], 0) / centers.length || tx + 250;
const cz = centers.reduce((sum, p) => sum + p[1], 0) / centers.length || tz + 250;
const views = [
  ['den', [cx - 24, null, cz + 24], [cx, 18, cz]],
  ['strechy', [cx - 24, 85, cz + 24], [cx, 18, cz]],
  ['dalky', [cx - 330, 180, cz + 110], [cx, 18, cz]],
  ['letadlo', [cx, 320, cz + 12], [cx, 0, cz]],
  ['hranice', [tx + 492, null, tz + 250], [tx + 512, 18, tz + 250]],
];

// U Sluncové (OSM 744544347) protíná x = 3 500 m mezi 6/−2 a 7/−2.
// Smrčkova (OSM 545271258) přechází přes x = 3 500 m u 7/−4.
const routes = key === '6,-2' ? [[[3507, -964], [3493, -953]]]
  : key === '7,-4' ? [[[3503, -1939], [3497, -1942]]] : [];
const entrances = key === '7,-4'
  ? worldTile.pois.filter(({ k }) => k === 'restaurant' || k === 'shop')
    .map(({ id, k }) => ({ osm: id, type: k })).slice(0, 8)
  : undefined;
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v07');

await checkIprBuildingBatch({ label: 'p8-v07', tile, previous: [], views, routes, entrances });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = resolve(process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batchResult = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batchResult.counts).map(view => {
    const now = batchResult.counts[view], before = baseline.counts[view];
    const lod0 = now.lod0Tris - before.lod0Tris, lod1 = now.lod1Tris - before.lod1Tris;
    assert.equal(now.tileCalls, before.tileCalls, `${view}: změna draw callů dlaždice.`);
    assert.ok(lod0 <= 2000 && lod1 <= 2000,
      `${view}: ΔLOD0 ${lod0}, ΔLOD1 ${lod1} překračuje 2 000 tris.`);
    return [view, { calls: now.tileCalls - before.tileCalls, lod0, lod1, max: Math.max(lod0, lod1) }];
  }));
  const lod0 = batchResult.geometry.lod0 - baseline.geometry.lod0;
  const lod1 = batchResult.geometry.lod1 - baseline.geometry.lod1;
  assert.ok(lod0 <= 2000 && lod1 <= 2000,
    `Celá geometrie dlaždice: ΔLOD0 ${lod0}, ΔLOD1 ${lod1} > 2 000 tris.`);
  console.log('A/B ΔLOD0 / ΔLOD1 / draw cally po pohledech:', JSON.stringify(delta));
  console.log(`A/B Δ celé geometrie dlaždice: LOD0 ${lod0}, LOD1 ${lod1}, max ${Math.max(lod0, lod1)}.`);
  if (batchResult.crossfade && baseline.crossfade) {
    console.log(`A/B pás prolnutí: ΔLOD0 ${batchResult.crossfade.lod0Tris - baseline.crossfade.lod0Tris}, ` +
      `ΔLOD1 ${batchResult.crossfade.lod1Tris - baseline.crossfade.lod1Tris}.`);
  }
}
