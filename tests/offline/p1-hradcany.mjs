// Jednorázová kontrola v pracovní kopii, bez zápisu registru. Vstupy viz docs/IPR-p1-hradcany.md.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, excluded } from '../../tools/ipr-3d/candidates/p1-hradcany.mjs';
import { asPolygon, cross, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const option = key => process.argv.find(arg => arg.startsWith(key + '='))?.slice(key.length + 1);
const raw = rawDirectory(option('--raw'));
const boundary = option('--boundary');
assert.equal((await fileDigest(boundary)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { geometry } = JSON.parse(readFileSync(boundary)).features.find(f => f.properties.kod_mc === 500054);
assert.equal(geometry.type, 'Polygon');
const [outer, ...holes] = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));

const data = new URL('../../public/data/', import.meta.url);
const terrain = decodeTerrain(readFileSync(new URL('terrain.bin', data)));
const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const bounds = [-2600, -600, -1900, 100]; // Dlaždice s lemem 100 m po všech stranách.
const faces = [], sheetOf = new Map();
for (const [sheet, stem] of [['57-1', 'BD3_Prah71'], ['58-1', 'BD3_Prah81']]) {
  const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
  const zip = join(raw, name + '.zip');
  assert.deepEqual(await fileDigest(zip), { bytes, sha256 });
  for (const face of readShapeArchive(zip, stem, krovakBounds(bounds))) {
    assert.ok(!sheetOf.has(face.id) || sheetOf.get(face.id) === sheet);
    sheetOf.set(face.id, sheet);
    faces.push(face);
  }
}
const objects = prepareObjects(faces, terrain.waterLevelAsl);
const target = tileFile(...batch.tile);
const world = new URL('world/', data);
const local = [], occurrences = new Map();
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
for (const name of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  for (const rec of decodeTile(readFileSync(new URL(name, world))).buildings) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const ring = points(rec.p);
    const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
    const x = Math.min(...xs), z = Math.min(...zs), u = Math.max(...xs), v = Math.max(...zs);
    if (u < bounds[0] || v < bounds[1] || x > bounds[2] || z > bounds[3]) continue;
    const center = [(x + u) / 2, (z + v) / 2];
    const inside = inRing(center, outer) && !holes.some(h => inRing(center, h));
    local.push({ rec, name, inside });
  }
}

// Indexy jen v paměti: nesloučit části se stejným OSM ID, nevyloučit konkurenci z lemu.
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1, slot: i + 1 }));
const matches = matchBuildings(input, objects, input);
const accepted = new Map(acceptedObjects(matches, objects).map(o => [o.slot, o]));
const inventory = local.flatMap(({ rec, name, inside }, i) => {
  if (name !== target) return [];
  const { slot, status, reason, candidates: scores } = matches[i];
  const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(points(p))[0][0]);
  const area = multiArea([footprint]);
  const inDistrict = multiArea(polygon.intersection(footprint, [outer, ...holes]));
  assert.ok(Math.abs(inDistrict - (inside ? area : 0)) < 0.001, 'Přesah přes hranici MČ: ' + rec.id);
  const tiles = accepted.has(slot) ? encodeTiles([accepted.get(slot)]).map(t => t.file) : [];
  return [{ id: rec.id, inside, hidden: isHiddenBuilding(rec), sheet: sheetOf.get(scores[0]?.id),
    status, reason, scores, area, tiles }];
});
const district = inventory.filter(r => r.inside);
assert.equal(inventory.length, 162);
assert.equal(district.length, 148);
assert.equal(district.filter(r => r.status === 'accepted').length, 83);

// Ověřit pořadí indexů, ne jen normálu určenou pro osvětlení. U štítu končícího
// v okapu může být první trojúhelník čtyřúhelníku degenerovaný.
function gables({ position, normal, index }, eave) {
  let count = 0, reversed = 0, reversedArea = 0;
  const xyz = (array, i) => Array.from(array.subarray(i * 3, i * 3 + 3));
  for (let i = 0; i < index.length; i += 3) {
    const n = xyz(normal, index[i]);
    if (Math.abs(n[1]) > 1e-5) continue;
    const tri = Array.from(index.subarray(i, i + 3), j => xyz(position, j));
    if (Math.max(...tri.map(p => p[1])) <= eave + 0.0001) continue;
    const v = cross(tri);
    if (Math.hypot(...v) <= 1e-6) continue;
    count++;
    if (v.reduce((sum, x, k) => sum + x * n[k], 0) < 0) {
      reversed++;
      reversedArea += Math.hypot(...v) / 2;
    }
  }
  return { count, reversed, reversedArea };
}

const [tx, tz] = batch.tile;
const lodTile = decodeLod(readFileSync(new URL('lod.bin', world))).tiles.find(t => t.tx === tx && t.tz === tz);
function placement(rec) {
  const heights = points(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  return { rec, base: Math.min(...heights), top: Math.max(...heights) + rec.h };
}

// Po ořezu porovnat skutečné desky a oba líce štítů. U souseda bez IPR
// má LOD1 vlastní obrys a terén; nelze mu podstrčit půdorys LOD0.
const blocks = [];
const reviewed = [...candidates, ...excluded];
assert.deepEqual(candidates.map(c => c.id), [42743899, 42743900]);
assert.equal(new Set(reviewed.map(c => c.id)).size, 5);
assert.ok(excluded.every(c => c.exclude));
for (const { id, iprId, exclude } of reviewed) {
  const row = district.find(r => r.id === id);
  assert.ok(row, 'Dům mimo MČ: ' + id);
  assert.equal(occurrences.get(id), 1);
  const index = local.findIndex(r => r.rec.id === id);
  const { rec } = local[index], { slot } = matches[index];
  const object = accepted.get(slot);
  assert.ok(object && !row.hidden && !object.invalid.length);
  assert.equal(object.id, iprId);
  const files = encodeTiles([object]);
  assert.deepEqual(files.map(f => f.file), [target]);
  const decoded = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
  const ring = points(rec.p);
  const { base, top } = placement(rec);
  assert.ok(fitIprRoof(rec, object.faces, base));
  const roof = fitIprRoof(rec, decoded.get(slot), base);
  assert.ok(roof && roof.seamWidth < 1);
  const info = { rec, base, top, iprRoof: roof };
  const far = placement(lodTile.buildings.find(b => b.id === id));
  const b = { ...far.rec, h: far.top - far.base };
  const list = [{ b, base: far.base, tx, tz }];
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = buildLodGeometry(list, undefined, true, new Map([[id, info]]));
  if (exclude) {
    blocks.push({ rec, tile: target, lod0: buildTileGeometry([{ rec, base, top }], isHiddenBuilding),
      lod1: buildLodGeometry(list, undefined, true) });
  } else {
    blocks.push({ rec, tile: target, iprId, lod0, lod1 });
  }
  const lod = [roof.near, roof.far].map((tris, i) => {
    const patches = tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))[0]);
    const union = polygon.union(...patches);
    assert.ok(multiArea(polygon.xor(asPolygon(ring), union)) < 0.01);
    assert.ok(Math.abs(multiArea(patches) - row.area) < 0.01);
    return { triangles: tris.length, peak: Math.max(...tris.flat().map(p => p[1])), ...gables(i ? lod1 : lod0, roof.eave) };
  });
  assert.equal(row.sheet, '57-1');
  assert.ok(lod.every(l => l.count && !l.reversed), 'Obrácený líc: ' + id);
  assert.ok(Math.abs(lod[0].peak - lod[1].peak) < 0.1);
  row.check = { exclude, base, top, eave: roof.eave, seam: roof.seamWidth, lod };
}

const walls = partyWalls(blocks.sort((a, b) => a.rec.id - b.rec.id), terrain.waterLevelAsl);
const touched = walls.filter(w => w.pair.some(p => p.iprId));
assert.equal(touched.length, 3);
for (const wall of touched) {
  assert.ok(wall.exact);
  for (const spans of [wall.lod0, wall.lod1]) {
    assert.ok(spans.length && spans.every(s => s.state === 'shoda' || s.state === 'krytý'));
  }
}
console.log(JSON.stringify({ records: local.length, groups: objects.length, inventory, walls }, null, 2));
