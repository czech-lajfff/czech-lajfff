// A/B V01 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=7,-5 | 6,-5; režimy main/davka/chybi/chybny-hash.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const TILES = [[7, -5], [6, -5]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '7,-5';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
}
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
const views = [
  ['den', [cx - 24, null, cz + 24], [cx, 18, cz]],
  ['strechy', [cx - 24, 85, cz + 24], [cx, 18, cz]],
  ['dalky', [cx - 330, 180, cz + 110], [cx, 18, cz]],
  ['letadlo', [cx, 320, cz + 12], [cx, 0, cz]],
  ['hranice', [3492, null, -2_402], [3_508, 18, -2_402]],
];

// OSM way 34881915 (U Meteoru) přechází přes x = 3 500 m mezi 6/−5 a 7/−5.
const routes = [[[3_494, -2_402], [3_510, -2_402]]];
const interiorTypes = new Map([
  ['shop', 'shop'], ['restaurant', 'restaurant'], ['cafe', 'cafe'], ['pub', 'pub'], ['bar', 'pub'],
  ['fast_food', 'fast_food'], ['museum', 'museum'], ['hostel', 'hotel'],
]);
const entrances = worldTile.pois.flatMap(({ id, k }) => interiorTypes.has(k)
  ? [{ osm: id, type: interiorTypes.get(k) }] : []);

const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v01');
const baselinePath = process.argv.find(arg => arg.startsWith('--baseline='))?.slice(11);

await checkIprBuildingBatch({
  label: `p8-v01-${tile[0]}_${tile[1]}`, tile, previous: [], views, routes,
  entrances: tile[0] === 7 ? entrances : undefined,
});

if (baselinePath && mode !== 'main') {
  const baseline = JSON.parse(readFileSync(resolve(baselinePath), 'utf8'));
  const resultName = noMulti ? `${mode}-fallback` : mode;
  const batchResult = JSON.parse(readFileSync(`${out}/${resultName}.json`, 'utf8'));
  assert.deepEqual(batchResult.previous, baseline.previous, 'Geometrie starších dávek zůstala stejná.');
  if (mode === 'chybi' || mode === 'chybny-hash') {
    assert.deepEqual(batchResult.shape, baseline.shape, 'Výpadek nebo chybný hash vrací původní geometrii.');
  }
  if (mode === 'davka') {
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
    assert.ok(fullLod0 <= 2_000 && fullLod1 <= 2_000,
      `Celá geometrie dlaždice: ΔLOD0 ${fullLod0}, ΔLOD1 ${fullLod1} > 2 000 tris.`);
    console.log(`Celá geometrie dlaždice A/B: ΔLOD0 ${fullLod0}, ΔLOD1 ${fullLod1}, max ${Math.max(fullLod0, fullLod1)}.`);
    if (batchResult.crossfade && baseline.crossfade) {
      const lod0 = batchResult.crossfade.lod0Tris - baseline.crossfade.lod0Tris;
      const lod1 = batchResult.crossfade.lod1Tris - baseline.crossfade.lod1Tris;
      console.log(`Pás prolnutí (informativně): ΔLOD0 ${lod0}, ΔLOD1 ${lod1}, součet ${lod0 + lod1}.`);
    }
  }
  if (noMulti && mode === 'davka') {
    for (const [view, now] of Object.entries(batchResult.counts)) {
      const before = baseline.counts[view];
      assert.equal(now.tileCalls, before.tileCalls, `${view}: náhradní vykreslení přidalo draw call.`);
      assert.ok(Math.max(now.lod0Tris - before.lod0Tris, now.lod1Tris - before.lod1Tris) <= 2_000,
        `${view}: náhradní vykreslení překročilo limit trojúhelníků.`);
    }
  }
  console.log(`Ověření geometrie: ${resultName} proti main ${baselinePath}.`);
}
