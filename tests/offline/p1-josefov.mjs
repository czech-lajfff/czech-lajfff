// Offline: npx vite-node tests/offline/p1-josefov.mjs --raw=/…/data-raw > /tmp/prehled.json
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-josefov.mjs';
import { asPolygon, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const raw = rawDirectory(process.argv.find(arg => arg.startsWith('--raw='))?.slice(6));
const { file, bytes, sha256 } = SOURCES.buildings;
const archive = join(raw, file);
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
const data = new URL('../../public/data/', import.meta.url);
const world = new URL('world/', data);
const terrain = decodeTerrain(readFileSync(new URL('terrain.bin', data)));
const target = tileFile(...batch.tile);
const bounds = [-600, -600, 100, 100]; // Dlaždice s lemem 100 m.
const readObjects = box => prepareObjects(readShapeArchive(archive, 'BD3_Prah71', krovakBounds(box)), terrain.waterLevelAsl);
const objects = readObjects(bounds);

// matchBuildings používá Map podle ID. Části se stejným ID nesmějí splynout.
const local = [], occurrences = new Map();
for (const name of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  for (const [index, rec] of decodeTile(readFileSync(new URL(name, world))).buildings.entries()) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    if (Math.max(...xs) >= bounds[0] && Math.max(...zs) >= bounds[1] &&
        Math.min(...xs) <= bounds[2] && Math.min(...zs) <= bounds[3]) local.push({ name, index, rec });
  }
}
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1, slot: i + 1 }));
const matches = matchBuildings(input, objects, input);
const accepted = acceptedObjects(matches, objects);
const inventory = local.flatMap(({ name, index, rec }, i) => {
  if (name !== target) return [];
  const { status, reason, candidates: scores } = matches[i];
  return [{ index, id: rec.id, hidden: isHiddenBuilding(rec), status, reason, scores }];
});
assert.equal(inventory.length, 309);
assert.equal(inventory.filter(r => r.status === 'accepted').length, 152);
// Původních 17 výjimek a od #535 také obrys a šest částí staroměstského sv. Mikuláše.
const mikulas = new Set([27859115, 462411202, 462411203, 462411204, 462411205, 462411206, 462411207]);
const hidden = inventory.filter(r => r.hidden);
assert.equal(hidden.filter(r => !mikulas.has(r.id)).length, 17);
assert.deepEqual(new Set(hidden.filter(r => mikulas.has(r.id)).map(r => r.id)), mikulas);
assert.ok(candidates.every(c => !hidden.some(r => r.id === c.id)));

assert.equal(candidates.length, 3);
const selected = candidates.map(({ id, iprId }) => {
  assert.equal(occurrences.get(id), 1, String(id));
  const i = local.findIndex(row => row.name === target && row.rec.id === id);
  const object = accepted.find(o => o.slot === i + 1);
  assert.equal(object?.id, iprId, String(id));
  assert.equal(object.invalid.length, 0);
  return object;
});
assert.equal(new Set(selected.map(o => o.id)).size, candidates.length);
const files = encodeTiles(selected);
assert.deepEqual(files.map(f => f.file), [target]);
// Užší okno pro převodník nesmí oříznout ani detail vybrané střechy.
const batchObjects = readObjects(batch.bounds);
const links = candidates.map((row, i) => ({ ...row, slot: selected[i].slot }));
const records = local.filter(r => r.name === target).map(r => r.rec);
const narrow = matchBuildings(records, batchObjects, links);
const converted = encodeTiles(acceptedObjects(narrow, batchObjects));
assert.deepEqual(converted, files);

const roofs = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const checked = selected.map(({ slot, id: iprId, faces }) => {
  const { rec } = local[slot - 1];
  const ground = pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  const base = Math.min(...ground);
  assert.ok(fitIprRoof(rec, faces, base), String(rec.id));
  const roof = fitIprRoof(rec, roofs.get(slot), base);
  assert.ok(roof && roof.seamWidth < 1, String(rec.id));
  const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
  const peaks = [roof.near, roof.far].map(tris => {
    const patches = tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))[0]);
    const covered = polygon.union(...patches);
    assert.ok(multiArea(polygon.difference(footprint, covered)) < 0.01);
    assert.ok(multiArea(polygon.difference(covered, footprint)) < 0.01);
    return Math.max(...tris.flat().map(p => p[1])) + terrain.waterLevelAsl;
  });
  assert.ok(Math.abs(peaks[0] - peaks[1]) < 0.1);
  return { id: rec.id, iprId, peaks, area: multiArea([footprint]), base: base + terrain.waterLevelAsl,
    eave: roof.eave + terrain.waterLevelAsl, seam: roof.seamWidth };
});
console.log(JSON.stringify({ checked, inventory }, null, 2));
