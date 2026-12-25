// A/B U06 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=0,-4 | 2,-3 | -2,-3.
// Režimy: --mode=main|davka|chybi|chybny-hash; --no-multidraw ověří náhradní kreslení.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const TILES = [[0, -4], [2, -3], [-2, -3]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '0,-4';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
}
const key = tile.join(',');
const tilePath = new URL(`../../public/data/world/t_${tile[0]}_${tile[1]}.bin`, import.meta.url);
const worldTile = decodeTile(readFileSync(tilePath));
const batchPath = resolve(`tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
const batch = existsSync(batchPath) ? JSON.parse(readFileSync(batchPath, 'utf8')) : null;
const selectedIds = new Set(batch?.buildings.map(({ id }) => id) ?? []);
const selected = worldTile.buildings.filter(row => selectedIds.has(row.id));
const focus = selected.length ? selected : worldTile.buildings;
const centers = focus.map(({ p }) => {
  const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
});
const tx = tile[0] * 500, tz = tile[1] * 500;
const cx = centers.reduce((sum, point) => sum + point[0], 0) / centers.length || tx + 250;
const cz = centers.reduce((sum, point) => sum + point[1], 0) / centers.length || tz + 250;
const views = [
  ['den', [cx - 24, null, cz + 24], [cx, 18, cz]],
  ['strechy', [cx - 24, 85, cz + 24], [cx, 18, cz]],
  ['dalky', [cx - 330, 180, cz + 110], [cx, 18, cz]],
  ['letadlo', [cx, 320, cz + 12], [cx, 0, cz]],
  ['hranice', [tx + 492, null, tz + 250], [tx + 512, 18, tz + 250]],
];

// Way 10653290 Na Zátorce přechází přes z = −1500 m mezi −2/−4 a −2/−3.
const routes = key === '-2,-3' ? [[[-551.2, -1514], [-566.7, -1491.7]]] : [];
const interiorTypes = new Map([
  ['restaurant', 'restaurant'], ['shop', 'shop'], ['cafe', 'cafe'],
  ['bar', 'pub'], ['fast_food', 'fast_food'],
]);
const entrances = key === '0,-4'
  ? worldTile.pois.flatMap(({ id, k }) => interiorTypes.has(k) ? [{ osm: id, type: interiorTypes.get(k) }] : [])
  : undefined;
const inspect = async (page, { active }) => {
  if (!active) return undefined;
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.iprQueue.size === 0 && g.world.pendingApply === 0 && g.world.lodDone && !g.terrain.uploading;
  }, null, { timeout: 60_000 });
  await page.waitForTimeout(750);
  return { iprQueue: await page.evaluate(() => window.game.world.iprQueue.size) };
};
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p7-u06');

await checkIprBuildingBatch({ label: `p7-u06-${tile[0]}_${tile[1]}`, tile, previous: [], views, routes, entrances, inspect });

if (mode === 'davka' && !noMulti && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = resolve(process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batchResult = JSON.parse(readFileSync(`${out}/davka.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batchResult.counts).map(view => {
    const now = batchResult.counts[view], before = baseline.counts[view];
    const lod0 = now.lod0Tris - before.lod0Tris;
    const lod1 = now.lod1Tris - before.lod1Tris;
    const max = Math.max(lod0, lod1);
    assert.equal(now.tileCalls, before.tileCalls, `${view}: změna draw callů dlaždice.`);
    assert.ok(max <= 2_000, `${view}: max(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}) = ${max} > 2 000 tris.`);
    return [view, { calls: now.tileCalls - before.tileCalls, lod0, lod1, max }];
  }));
  console.log('A/B ΔLOD0 / ΔLOD1 / draw cally po pohledech:', JSON.stringify(delta));
  console.log('A/B maximum max(ΔLOD0, ΔLOD1):', Math.max(0, ...Object.values(delta).map(row => row.max)));
  const fullLod0 = batchResult.geometry.lod0 - baseline.geometry.lod0;
  const fullLod1 = batchResult.geometry.lod1 - baseline.geometry.lod1;
  const fullMax = Math.max(fullLod0, fullLod1);
  assert.ok(fullLod0 <= 2_000 && fullLod1 <= 2_000,
    `Celá geometrie dlaždice: ΔLOD0 ${fullLod0}, ΔLOD1 ${fullLod1} > 2 000 tris.`);
  console.log(`Celá geometrie dlaždice A/B: ΔLOD0 ${fullLod0}, ΔLOD1 ${fullLod1}, max ${fullMax}.`);
}
