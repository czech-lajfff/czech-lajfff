// A/B R11 přes sdílenou kontrolu dávek IPR 3D.
// Jedna přidělená dlaždice na běh: --tile=-9,4 | -2,9 | -10,2 | -3,9.
// Režimy: --mode=main|davka|chybi|chybny-hash; --no-multidraw ověří náhradní kreslení.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const TILES = [[-9, 4], [-2, 9], [-10, 2], [-3, 9]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-9,4';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
}
const key = tile.join(',');
const tilePath = new URL(`../../public/data/world/t_${tile[0]}_${tile[1]}.bin`, import.meta.url);
const worldTile = decodeTile(readFileSync(tilePath));
const batchPath = resolve(`tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
if (!existsSync(batchPath)) throw new Error(`Chybí dávka ${batchPath}.`);
const batch = JSON.parse(readFileSync(batchPath, 'utf8'));
const ids = new Set(batch.buildings.map(({ id }) => id));
const focus = worldTile.buildings.filter(row => ids.has(row.id));
assert.equal(focus.length, batch.buildings.length, `Dávka neodpovídá OSM dlaždici ${key}.`);
const centers = focus.map(({ p }) => {
  const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
});
const cx = centers.reduce((sum, p) => sum + p[0], 0) / centers.length;
const cz = centers.reduce((sum, p) => sum + p[1], 0) / centers.length;
const tx = tile[0] * 500, tz = tile[1] * 500;
const views = [
  ['den', [cx - 24, null, cz + 24], [cx, 18, cz]],
  ['strechy', [cx - 24, 85, cz + 24], [cx, 18, cz]],
  ['dalky', [cx - 330, 180, cz + 110], [cx, 18, cz]],
  ['letadlo', [cx, 320, cz + 12], [cx, 0, cz]],
  ['hranice', [tx + 492, null, tz + 250], [tx + 512, 18, tz + 250]],
];

// Pěší stezka OSM 680115801 překračuje x = −1 000 m mezi dlaždicemi −3/9 a −2/9.
const routes = key === '-3,9' ? [[[-995.7, 4647.2], [-1005.8, 4647.2]]] : [];
// Existující restaurace OSM 2862602242 v dlaždici −2/9 slouží ke kontrole vstupu a návratu.
const entrances = key === '-2,9' ? [{ osm: 2862602242, type: 'restaurant' }] : undefined;
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p5-r11');
const inspect = process.argv.includes('--inspect') ? async page => {
  const rows = await page.evaluate(key => window.game.buildings.tiles.get(key).meshes.map(mesh => {
    const s = mesh.geometry.boundingSphere;
    return { name: mesh.name, visible: mesh.visible,
      sphere: [s.center.x, s.center.y, s.center.z, s.radius].map(v => Math.round(v * 100) / 100),
      triangles: mesh.geometry.index.count / 3 };
  }), tile.join(','));
  console.log('Kvadranty LOD0:', JSON.stringify(rows));
  return rows;
} : undefined;

await checkIprBuildingBatch({ label: 'p5-r11', tile, previous: [], views, routes, entrances, inspect });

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
    assert.ok(max <= 2000, `${view}: max(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}) = ${max} > 2 000 tris.`);
    return [view, { calls: now.tileCalls - before.tileCalls, lod0, lod1, max }];
  }));
  console.log('A/B ΔLOD0 / ΔLOD1 / draw cally po pohledech:', JSON.stringify(delta));
  console.log('A/B maximum max(ΔLOD0, ΔLOD1):', Math.max(0, ...Object.values(delta).map(row => row.max)));
  const fullLod0 = batchResult.geometry.lod0 - baseline.geometry.lod0;
  const fullLod1 = batchResult.geometry.lod1 - baseline.geometry.lod1;
  const fullMax = Math.max(fullLod0, fullLod1);
  assert.ok(fullLod0 <= 2000 && fullLod1 <= 2000,
    `Celá geometrie dlaždice: ΔLOD0 ${fullLod0}, ΔLOD1 ${fullLod1} > 2 000 tris.`);
  console.log(`Celá geometrie dlaždice A/B: ΔLOD0 ${fullLod0}, ΔLOD1 ${fullLod1}, max ${fullMax}.`);
}
