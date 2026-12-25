// A/B V10 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=7,-6 | 7,-3. Režimy: main|davka|chybi|chybny-hash.
// `main` spustit proti serveru čistého mainu; `davka` proti ověřovacímu sestavení větve.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const TILES = [[7, -6], [7, -3]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '7,-6';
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
// OSM pěšiny přes východní hranici dlaždic 7/−6 → 8/−6 a 7/−3 → 8/−3.
const routes = key === '7,-6' ? [[[3994.3, -2679.2], [4004.7, -2675.1]]]
  : [[[3991.2, -1033.1], [4003.4, -1044.9]]];
const entrances = worldTile.pois.filter(({ k }) => k === 'shop').map(({ id }) => ({ osm: id, type: 'shop' }));
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v10');

await checkIprBuildingBatch({ label: 'p8-v10', tile, previous: [], views, routes, entrances });

if (mode === 'davka' && !noMulti && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = resolve(process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const result = JSON.parse(readFileSync(`${out}/davka.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(result.counts).map(view => {
    const now = result.counts[view], before = baseline.counts[view];
    const lod0 = now.lod0Tris - before.lod0Tris;
    const lod1 = now.lod1Tris - before.lod1Tris;
    assert.equal(now.tileCalls, before.tileCalls, `${view}: změna draw callů.`);
    assert.ok(lod0 <= 2_000 && lod1 <= 2_000,
      `${view}: ΔLOD0 ${lod0}, ΔLOD1 ${lod1} překračují +2 000 tris.`);
    return [view, { calls: now.tileCalls - before.tileCalls, lod0, lod1, max: Math.max(lod0, lod1) }];
  }));
  const full = {
    lod0: result.geometry.lod0 - baseline.geometry.lod0,
    lod1: result.geometry.lod1 - baseline.geometry.lod1,
    lod0BlendBody: result.geometry.lod0Body - baseline.geometry.lod0Body,
  };
  assert.ok(full.lod0 <= 2_000 && full.lod1 <= 2_000,
    `Celá geometrie dlaždice: ΔLOD0 ${full.lod0}, ΔLOD1 ${full.lod1} > 2 000 tris.`);
  console.log('A/B ΔLOD0 / ΔLOD1 / draw cally po pohledech:', JSON.stringify(delta));
  console.log('A/B maximum max(ΔLOD0, ΔLOD1):', Math.max(0, ...Object.values(delta).map(row => row.max)));
  console.log('A/B celé geometrie: ΔLOD0 %d, ΔLOD1 %d, pás prolnutí LOD0 (tělo) %d tris.',
    full.lod0, full.lod1, full.lod0BlendBody);
  if (result.crossfade && baseline.crossfade) {
    console.log('A/B pás prolnutí obou LOD (informativně): ΔLOD0 %d, ΔLOD1 %d, součet %d.',
      result.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      result.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      result.crossfade.tileTris - baseline.crossfade.tileTris);
  }
}
