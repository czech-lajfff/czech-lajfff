// V dočasné kopii: npx vite-node tests/offline/p1-jih-zapad.mjs --raw=/…/data-raw --mc=/…/praha1.geojson
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { pointInRing } from '../../src/core/util';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, excluded } from '../../tools/ipr-3d/candidates/p1-jih-zapad.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = rawDirectory(arg('raw'));
const mc = arg('mc');
assert.equal((await fileDigest(mc)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { geometry } = JSON.parse(readFileSync(mc)).features.find(f => f.properties.kod_mc === 500054);
assert.equal(geometry.type, 'Polygon');
assert.equal(geometry.coordinates.length, 1);
const district = geometry.coordinates[0].map(([lon, lat]) => toLocal(lat, lon));
const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const target = tileFile(...batch.tile);
const bounds = [-600, 900, 100, 1600];
const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const faces = [];
let batchObjects;
for (const n of [1, 2]) {
  const { name, bytes, sha256 } = sheets.find(s => s.sheet === '57-' + n);
  const zip = join(dir, name + '.zip');
  assert.deepEqual(await fileDigest(zip), { bytes, sha256 });
  const stem = 'BD3_Prah7' + n;
  faces.push(...readShapeArchive(zip, stem, krovakBounds(bounds)));
  if (n === 1) batchObjects = prepareObjects(readShapeArchive(zip, stem, krovakBounds(batch.bounds)), datum);
}
const objects = prepareObjects(faces, datum);
const sheet = new Map(faces.map(f => [f.id, f.sheet]));
assert.equal(sheet.size, 595);

// V lemu se nesmějí sloučit části stejného OSM ID. Pořadí platí jen v paměti.
const local = [];
for (const tile of readdirSync(new URL('../../public/data/world/', import.meta.url)).filter(s => /^t_.*\.bin$/.test(s)).sort()) {
  for (const rec of decodeTile(read('world/' + tile)).buildings) {
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    const x = Math.min(...xs), z = Math.min(...zs), u = Math.max(...xs), v = Math.max(...zs);
    if (u < bounds[0] || v < bounds[1] || x > bounds[2] || z > bounds[3]) continue;
    local.push({ rec, tile, key: local.length + 1, selected: tile === target && inRing([(x + u) / 2, (z + v) / 2], district) });
  }
}
assert.equal(local.length, 559);
const input = local.map(({ rec, key }) => ({ ...rec, id: key, slot: key }));
const matches = matchBuildings(input, objects, input);
const accepted = new Map(acceptedObjects(matches, objects).map(o => [o.slot, o]));
const fitted = new Map();
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]);
function levels(p) {
  const values = pairs(p).map(([x, z]) => sampleHeight(terrain, x, z));
  return { base: Math.min(...values), max: Math.max(...values) };
}

// Stejná zkouška pro všechny shody, vždy jeden objekt v paměti.
function inspect(rec, object) {
  const files = encodeTiles([object]);
  if (files.length !== 1 || files[0].file !== target) return { outside: files.map(f => f.file) };
  const { base, max } = levels(rec.p);
  if (!fitIprRoof(rec, object.faces, base)) return { failure: 'osazení před kvantováním' };
  const decoded = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
  const roof = fitIprRoof(rec, decoded.get(object.slot), base);
  if (!roof) return { failure: 'osazení po kvantování' };
  const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
  const check = tris => {
    const covered = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
    return {
      triangles: tris.length, peak: Math.max(...tris.flat().map(p => p[1])) + datum,
      missing: multiArea(polygon.difference(footprint, covered)), extra: multiArea(polygon.difference(covered, footprint)),
    };
  };
  let near, far;
  try {
    near = check(roof.near);
    far = check(roof.far);
  } catch (error) {
    // Nezaměnit neúspěšnou kontrolu za nulovou odchylku.
    if (rec.id !== 31926744 || !(error instanceof RangeError)) throw error;
    return { failure: error.message };
  }
  for (const result of [near, far]) assert.ok(result.missing < 0.01 && result.extra < 0.01, String(rec.id));
  assert.ok(Math.abs(near.peak - far.peak) < 0.1);
  fitted.set(rec.id, { roof, files });
  return { min: base + datum, max: max + datum, eave: roof.eave + datum, seam: roof.seamWidth, near, far };
}

const inventory = local.flatMap(({ selected, rec, key }, i) => {
  if (!selected) return [];
  const { status, reason, candidates: scores } = matches[i];
  const trial = accepted.has(key) ? inspect(rec, accepted.get(key)) : undefined;
  return [{ id: rec.id, status, reason, scores, sheet: sheet.get(scores[0]?.id), trial }];
});
assert.equal(inventory.length, 59);
const hits = inventory.filter(r => r.status === 'accepted');
assert.equal(hits.length, 44);
assert.equal(hits.filter(r => r.trial.outside).length, 5);
assert.equal(fitted.size, 34);
assert.equal(hits.filter(r => r.sheet === 'Prah72').length, 21);

assert.equal(new Set(hits.map(r => r.scores[0].id)).size, hits.length);
const reviewed = [...candidates, ...excluded];
assert.equal(new Set(reviewed.map(r => r.id)).size, 7);
for (const { id, iprId } of reviewed) {
  assert.equal(inventory.find(r => r.id === id)?.scores[0]?.id, iprId);
}

const lod = decodeLod(read('world/lod.bin')).tiles;
function place(id, iprId) {
  const rows = local.filter(b => b.rec.id === id);
  assert.equal(rows.length, 1, String(id));
  const [{ rec, tile, key, selected }] = rows;
  assert.ok(!isHiddenBuilding(rec) && !isChurchBuilding(rec));
  const { base, max } = levels(rec.p);
  const info = { rec, base, top: max + rec.h };
  if (iprId) {
    const row = hits.find(r => r.id === id);
    assert.ok(selected && row?.sheet === 'Prah71');
    const object = accepted.get(key);
    assert.equal(object.id, iprId);
    assert.equal(object.invalid.length, 0);
    const { roof, files } = fitted.get(id);
    assert.ok(roof.seamWidth < 0.17 && !rec.holes?.length);
    for (const level of [row.trial.near, row.trial.far]) assert.ok(Math.abs(level.peak - 218.8) < 0.01);
    // Užší výřez z jediného listu pro převodník nesmí změnit ani jediný bajt.
    const records = local.filter(b => b.tile === target).map(b => b.rec);
    const narrow = matchBuildings(records, batchObjects, [{ id, iprId, slot: key }]);
    assert.deepEqual(encodeTiles(acceptedObjects(narrow, batchObjects)), files);
    info.iprRoof = roof;
  }
  const { tx, tz, buildings } = lod.find(t => tileFile(t.tx, t.tz) === tile);
  const far = buildings.find(b => b.id === id);
  const ground = levels(far.p);
  const b = { ...far, h: far.h + (ground.max - ground.base) };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = buildLodGeometry([{ b, base: ground.base, tx, tz }], undefined, true,
    iprId ? new Map([[id, info]]) : undefined);
  assert.ok(lod0 && lod1);
  if (iprId) {
    assert.equal(checkGables(lod0, rec, info.iprRoof.eave), 24);
    assert.equal(checkGables(lod1, rec, info.iprRoof.eave), 25);
  }
  return { rec, tile, iprId, lod0, lod1 };
}

// Čp. 241 nemá dvůr ani vnitřní stupeň. U každé svislé výplně nad okapem
// ověříme skutečný líc paprsky proti sobě, nikoli jen deklarovanou normálu.
function checkGables({ position, index, normal }, rec, eave) {
  let count = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (n.y !== 0) continue;
    const [a, b, c] = Array.from(index.subarray(i, i + 3), k => new Vector3().fromArray(position, 3 * k));
    if (Math.min(a.y, b.y, c.y) < Math.fround(eave)) continue;
    const mid = a.clone().add(b).add(c).divideScalar(3);
    for (const sign of [1, -1]) {
      const start = mid.clone().addScaledVector(n, sign * 0.001);
      assert.equal(pointInRing(start.x, start.z, rec.p), sign < 0);
      const ray = new Ray(start, n.clone().multiplyScalar(-sign));
      assert.equal(!!ray.intersectTriangle(a, b, c, true, new Vector3()), sign > 0);
    }
    count++;
  }
  return count;
}

assert.deepEqual(candidates, [{ id: 28787688, iprId: 95100 }]);
const [{ id, iprId }] = candidates;
const block = partyWalls([place(28787686), place(id, iprId), place(28787690)], datum);
const border = partyWalls([place(31927551), place(31927550)], datum);
console.log(JSON.stringify({ inventory, block, border }, null, 2));
assert.equal(block.length, 2);
assert.ok(block[0].exact && !block[1].exact);
for (const key of ['lod0', 'lod1']) {
  assert.ok(block[0][key].length && block[0][key].every(s => s.state === 'krytý'));
  assert.ok(block[1][key].length && block[1][key].every(s => s.state === 'neznámý'));
}
assert.equal(border.length, 1);
const [edge] = border;
assert.ok(edge.exact && edge.pair[0].tile !== edge.pair[1].tile);
assert.ok(edge.lod0.length && edge.lod0.every(s => s.state === 'krytý'));
// Zjednodušený obrys 31927551 v lod.bin nemá společnou hranu. Nehlásit těsnost.
assert.ok(edge.lod1.length && edge.lod1.every(s => s.state === 'neznámý' && s.from.y[0] === null));
