// A/B V17 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-1,-10 | 9,-10; režimy main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const TILES = [[-1, -10], [9, -10]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-1,-10';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
}
const tileKey = tile.join(',');
const tileName = `t_${tile[0]}_${tile[1]}`;
const worldTile = decodeTile(readFileSync(new URL(`../../public/data/world/${tileName}.bin`, import.meta.url)));
const batchPath = resolve(`tools/ipr-3d/batches/${tileName}.json`);
const batch = existsSync(batchPath) ? JSON.parse(readFileSync(batchPath, 'utf8')) : null;
const chosenIds = new Set(batch?.buildings.map(({ id }) => id) ?? []);
const focusRows = worldTile.buildings.filter(row => chosenIds.has(row.id));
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

// Obě trasy vedou po průjezdné komunikaci a překračují svislou hranu herní dlaždice.
const routes = tileKey === '-1,-10'
  ? [[[-7, -4738.3], [7, -4737.7]]]
  : [[[4994, -4550.1], [5007, -4536.3]]];
const entrances = worldTile.pois.filter(({ k }) => k === 'restaurant' || k === 'shop')
  .map(({ id, k: type }) => ({ osm: id, type }));
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? `test-results/p8-v17/${tileKey.replace(',', '_')}`);

await checkIprBuildingBatch({ label: `p8-v17/${tileKey.replace(',', '_')}`, tile, previous: [], views, routes, entrances });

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
  const lod0 = batchResult.geometry.lod0 - baseline.geometry.lod0;
  const lod1 = batchResult.geometry.lod1 - baseline.geometry.lod1;
  const crossfadeLod0 = batchResult.geometry.lod0Body - baseline.geometry.lod0Body;
  const crossfadeLod1 = lod1;
  assert.ok(lod0 <= 2_000 && lod1 <= 2_000,
    `Celá geometrie dlaždice: ΔLOD0 ${lod0}, ΔLOD1 ${lod1} > 2 000 tris.`);
  console.log('A/B ΔLOD0 / ΔLOD1 / draw cally po pohledech:', JSON.stringify(delta));
  console.log(`A/B celá geometrie: ΔLOD0 ${lod0}, ΔLOD1 ${lod1}, max ${Math.max(lod0, lod1)}.`);
  console.log(`Pás prolnutí (bez mezisoučtu): ΔLOD0 ${crossfadeLod0}, ΔLOD1 ${crossfadeLod1}; ` +
    `naměřená souběžná změna ${batchResult.crossfade.tileTris - baseline.crossfade.tileTris}.`);
}
