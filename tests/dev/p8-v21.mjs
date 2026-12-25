// A/B V21 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=3,-8 | 1,-11 | 10,-11 | 5,-11.
// Režimy: --mode=main|davka|chybi|chybny-hash; --no-multidraw ověří náhradní kreslení.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const TILES = [[3, -8], [1, -11], [10, -11], [5, -11]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '3,-8';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
}
const key = tile.join(',');
const worldTile = decodeTile(readFileSync(new URL(`../../public/data/world/t_${tile[0]}_${tile[1]}.bin`, import.meta.url)));
const batchPath = resolve(`tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
const batch = existsSync(batchPath) ? JSON.parse(readFileSync(batchPath, 'utf8')) : null;
const selectedIds = new Set(batch?.buildings.map(({ id }) => id) ?? []);
const focusRows = worldTile.buildings.filter(row => selectedIds.has(row.id));
const focus = focusRows.length ? focusRows : worldTile.buildings;
const centers = focus.map(({ p }) => {
  const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
});
const cx = centers.reduce((sum, p) => sum + p[0], 0) / centers.length || tile[0] * 500 + 250;
const cz = centers.reduce((sum, p) => sum + p[1], 0) / centers.length || tile[1] * 500 + 250;
const tx = tile[0] * 500, tz = tile[1] * 500;
const views = [
  ['den', [cx - 24, null, cz + 24], [cx, 18, cz]],
  ['strechy', [cx - 24, 85, cz + 24], [cx, 18, cz]],
  ['dalky', [cx - 330, 180, cz + 110], [cx, 18, cz]],
  ['letadlo', [cx, 320, cz + 12], [cx, 0, cz]],
  ['hranice', [tx + 492, null, tz + 250], [tx + 512, 18, tz + 250]],
];

// Footway way 1123652203 přechází přes z = −5 000 m na severním okraji 1/−11.
const routes = key === '1,-11' ? [[[602.8, -5002], [602.8, -4998]]] : [];
const entrances = key === '1,-11'
  ? [{ osm: 5993333023, type: 'shop' }, { osm: 6147114009, type: 'shop' }]
  : key === '3,-8' ? [{ osm: 1174536750, type: 'restaurant' }] : undefined;
const inspect = async (page, { key }) => page.evaluate(key => {
  const game = window.game, world = game.world, tile = world.tiles?.get(key);
  return { worldStats: world.stats, iprUpgrades: world.stats.iprUpgrades,
    iprQueue: world.iprQueue?.size, pendingApply: world.pendingApply,
    tileObjects: tile?.buildings?.length ?? null,
    iprLoaded: world.nearIpr?.get(key) ?? null };
}, key);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p8-v21-${tileArg.replace(',', '_')}`);

if (!batch && mode !== 'main') {
  throw new Error(`Dlaždice ${key} nemá vydávanou dávku; režim ${mode} se na ni nevztahuje.`);
}
console.log(`V21 ${key}: ${selectedIds.size} střech v dávce; ${mode}${noMulti ? ' bez WEBGL_multi_draw' : ''}.`);
await checkIprBuildingBatch({ label: `p8-v21-${tileArg.replace(',', '_')}`, tile, previous: [], views, routes, entrances, out, inspect });

if (mode === 'davka' && !noMulti && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = resolve(process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const current = JSON.parse(readFileSync(`${out}/davka.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(current.counts).map(view => {
    const now = current.counts[view], before = baseline.counts[view];
    const lod0 = now.lod0Tris - before.lod0Tris;
    const lod1 = now.lod1Tris - before.lod1Tris;
    const max = Math.max(lod0, lod1);
    assert.equal(now.tileCalls, before.tileCalls, `${view}: změna draw callů dlaždice.`);
    assert.ok(max <= 2000, `${view}: max(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}) = ${max} > 2 000 tris.`);
    return [view, { calls: now.tileCalls - before.tileCalls, lod0, lod1, max }];
  }));
  console.log('A/B ΔLOD0 / ΔLOD1 / draw cally po pohledech:', JSON.stringify(delta));
  console.log('A/B maximum max(ΔLOD0, ΔLOD1):', Math.max(0, ...Object.values(delta).map(row => row.max)));
  const lod0 = current.geometry.lod0 - baseline.geometry.lod0;
  const lod1 = current.geometry.lod1 - baseline.geometry.lod1;
  assert.ok(lod0 <= 2000 && lod1 <= 2000,
    `Celá geometrie dlaždice: ΔLOD0 ${lod0}, ΔLOD1 ${lod1} > 2 000 tris.`);
  console.log(`A/B Δ celé geometrie dlaždice: LOD0 ${lod0}, LOD1 ${lod1}, max ${Math.max(lod0, lod1)}.`);
}
