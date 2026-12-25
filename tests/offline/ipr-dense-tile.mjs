// Historický kontrolní vzorek 56-1, dlaždice 3/0. Zdroj a otisk jsou v IPR-3D-EXPANSION.md.
// Použití: node tests/offline/ipr-dense-tile.mjs archiv.zip [historické public/data]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeIprTile, IPR3_MAX_OBJECTS } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { encodeBuildingTiles } from '../../tools/ipr-3d/tiles.mjs';
import { packIprFile } from '../../tools/ipr-3d/file-pack.mjs';
import { publishedIpr } from '../lib/ipr-published.mjs';

const [archive, data = fileURLToPath(new URL('../../public/data/', import.meta.url))] = process.argv.slice(2);
assert.ok(archive, 'Zadej archiv BD3_Prah_6-1_shp.zip.');
const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
assert.equal(digest, '7686a1be632e55b5da12366d3edbb12021483ce2e0ec761222edf2867d0df106');
const tx = 3, tz = 0, tile = tileFile(tx, tz);
const x0 = tx * TILE_SIZE, z0 = tz * TILE_SIZE;
const bounds = [x0 - 100, z0 - 100, x0 + TILE_SIZE + 100, z0 + TILE_SIZE + 100];
const { waterLevelAsl } = decodeTerrain(readFileSync(join(data, 'terrain.bin')));
const world = join(data, 'world');
const records = new Map();
for (const name of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f))) {
  const { buildings } = decodeTile(readFileSync(join(world, name)));
  for (const b of buildings) records.set(b.id, b);
}
const local = [], selected = new Set();
for (const b of records.values()) {
  const xs = b.p.filter((_, i) => i % 2 === 0), zs = b.p.filter((_, i) => i % 2 === 1);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minZ = Math.min(...zs), maxZ = Math.max(...zs);
  if (minX > bounds[2] || maxX < bounds[0] || minZ > bounds[3] || maxZ < bounds[1]) continue;
  local.push(b);
  const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
  if (x >= x0 && x < x0 + TILE_SIZE && z >= z0 && z < z0 + TILE_SIZE) selected.add(b.id);
}
const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah61', krovakBounds(bounds)), waterLevelAsl);
// Sonda používá vlastní sloty oddělené od ručně vydaných výjimek.
const picks = local.map(({ id }, index) => ({ id, slot: 60_000 + index }));
const bySlot = new Map(picks.map(row => [row.slot, row.id]));
const matches = matchBuildings(local, objects, picks).filter(row => selected.has(row.osmIds[0]));
const dense = acceptedObjects(matches, objects);
assert.equal(dense.length, 259, 'Hustý historický vzorek musí mít 259 přijatých shod.');
const encode = objects => encodeBuildingTiles(objects, { borders: new Map() });
const inCentralAfterClip = dense.filter(object => encode([object]).some(file => file.file === tile)).length;
assert.equal(inCentralAfterClip, 259, 'Po ořezu musí všech 259 objektů zůstat v t_3_0.');
assert.throws(() => encode(dense.slice(0, IPR3_MAX_OBJECTS + 1)), /t_3_0\.bin má 129 objektů/);
assert.throws(() => encode(dense), /t_3_0\.bin má 259 objektů/);

let filesChecked = 0;
for (let offset = 0; offset < dense.length; offset += IPR3_MAX_OBJECTS) {
  // Každý průchod je samostatný návrh výběru. Ve hře se nevydává více dílů téhož klíče.
  const part = dense.slice(offset, offset + IPR3_MAX_OBJECTS);
  const files = encode(part);
  const expected = new Set(part.map(o => o.slot));
  if (offset === 0) assert.equal(files.find(f => f.file === tile)?.slots.length, 128);
  const seen = new Set();
  for (const { tx, tz, bytes, slots, file } of files) {
    const unpacked = publishedIpr(packIprFile(bytes));
    const decoded = decodeIprTile(Uint8Array.from(unpacked).buffer, tx, tz);
    assert.deepEqual([...decoded.keys()].sort((a, b) => a - b), [...slots].sort((a, b) => a - b), file);
    for (const [slot, faces] of decoded) {
      assert.ok(expected.has(slot) && selected.has(bySlot.get(slot)) && faces.length > 0, file);
      seen.add(slot);
    }
    filesChecked++;
  }
  assert.deepEqual(seen, expected);
}
console.log(JSON.stringify({ tile, candidates: dense.length, inCentralAfterClip, filesChecked }));
