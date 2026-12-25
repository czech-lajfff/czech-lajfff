// A/B Q17 přes sdílenou kontrolu dávek IPR 3D.
// --tile=-11,-2 | -11,1 | -9,-7 | -11,-3; --mode=main|davka|chybi|chybny-hash; --no-multidraw.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const terrain = decodeTerrain(readFileSync(new URL('../../public/data/terrain.bin', import.meta.url)));
const { createServer } = await import('vite');
const vite = await createServer({ root: resolve('.'), configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const { sampleHeight } = await vite.ssrLoadModule('/src/world/heightfield.ts');
const groundAt = (x, z) => sampleHeight(terrain, x, z);
await vite.close();

const TILES = [[-11, -2], [-11, 1], [-9, -7], [-11, -3]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-11,-2';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
}
const key = tile.join('/');
const worldTile = decodeTile(readFileSync(new URL(`../../public/data/world/t_${tile[0]}_${tile[1]}.bin`, import.meta.url)));
const batchPath = resolve(`tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
const batch = existsSync(batchPath) ? JSON.parse(readFileSync(batchPath, 'utf8')) : null;
const selectedIds = new Set(batch?.buildings.map(({ id }) => id) ?? []);
const focus = worldTile.buildings.filter(row => selectedIds.has(row.id));
const centers = (focus.length ? focus : worldTile.buildings).map(({ p }) => {
  const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
});
const cx = centers.reduce((sum, p) => sum + p[0], 0) / centers.length || tile[0] * 500 + 250;
const cz = centers.reduce((sum, p) => sum + p[1], 0) / centers.length || tile[1] * 500 + 250;
const tx = tile[0] * 500, tz = tile[1] * 500;
const border = tile[0] === -11 && tile[1] === -2 ? [tx + 250, tz + 492, tx + 250, tz + 512]
  : tile[0] === -11 && tile[1] === -3 ? [tx + 250, tz + 8, tx + 250, tz - 12]
    : [tx + 492, tz + 250, tx + 512, tz + 250];
const views = [
  ['den', [cx - 24, null, cz + 24], [cx, groundAt(cx, cz) + 18, cz]],
  ['strechy', [cx - 24, groundAt(cx - 24, cz + 24) + 85, cz + 24], [cx, groundAt(cx, cz) + 18, cz]],
  ['dalky', [cx - 330, groundAt(cx - 330, cz + 110) + 180, cz + 110], [cx, groundAt(cx, cz) + 18, cz]],
  ['letadlo', [cx, groundAt(cx, cz + 12) + 320, cz + 12], [cx, groundAt(cx, cz), cz]],
  ['hranice', [border[0], null, border[1]], [border[2], groundAt(border[2], border[3]) + 18, border[3]]],
];
const routes = key === '-11/-2' ? [[[-5332, -993], [-5327, -1008]]] : [];
const inspect = page => page.evaluate(([tx, tz]) => {
  const g = window.game, b = g.buildings;
  const ground = g.terrain.heightAt(tx * 500 + 250, tz * 500 + 250);
  const original = b.updateLod.bind(b);
  const before = b.doorEnd;
  const minimum = ground + 300;
  b.updateLod = (camera, farDistance, maxDistance, ...rest) =>
    original(camera, farDistance, Math.max(Number.isFinite(maxDistance) ? maxDistance : 0, minimum), ...rest);
  return { crossfadeGroundM: ground, originalDoorEndM: before, minimumDoorEndM: minimum };
}, tile);
const entrances = key === '-11/-2' ? [
  { osm: 7319099560, type: 'restaurant' }, { osm: 14061055901, type: 'restaurant' },
  { osm: 7319099558, type: 'cafe' }, { osm: 3393514475, type: 'shop' },
] : undefined;
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p6-q17/${tile[0]}_${tile[1]}`);

await checkIprBuildingBatch({ label: `p6-q17-${tile[0]}_${tile[1]}`, tile, previous: [], views, routes, entrances, inspect, out });

if (mode === 'davka' && !noMulti && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = resolve(process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batchResult = JSON.parse(readFileSync(`${out}/davka.json`, 'utf8'));
  const deltas = Object.fromEntries(Object.keys(batchResult.counts).map(view => {
    const now = batchResult.counts[view], before = baseline.counts[view];
    const lod0 = now.lod0Tris - before.lod0Tris, lod1 = now.lod1Tris - before.lod1Tris;
    const max = Math.max(lod0, lod1);
    assert.equal(now.tileCalls, before.tileCalls, `${view}: změna draw callů dlaždice.`);
    assert.ok(lod0 <= 2000 && lod1 <= 2000, `${view}: ΔLOD0 ${lod0}, ΔLOD1 ${lod1} > 2 000 tris.`);
    return [view, { calls: now.tileCalls - before.tileCalls, lod0, lod1, max }];
  }));
  const lod0 = batchResult.geometry.lod0 - baseline.geometry.lod0;
  const lod1 = batchResult.geometry.lod1 - baseline.geometry.lod1;
  assert.ok(lod0 <= 2000 && lod1 <= 2000,
    `Celá geometrie dlaždice: ΔLOD0 ${lod0}, ΔLOD1 ${lod1} > 2 000 tris.`);
  console.log('A/B ΔLOD0 / ΔLOD1 / draw cally po pohledech:', JSON.stringify(deltas));
  console.log(`Celá geometrie dlaždice A/B: ΔLOD0 ${lod0}, ΔLOD1 ${lod1}, max ${Math.max(lod0, lod1)}.`);
}
