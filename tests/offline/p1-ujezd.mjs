// npx vite-node tests/offline/p1-ujezd.mjs --raw=/…/data-raw --district=/…/praha1.geojson
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, probes } from '../../tools/ipr-3d/candidates/p1-ujezd.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith(key))?.slice(key.length);
const districtFile = arg('--district=');
assert.ok(districtFile, 'Zadejte --district=…/praha1.geojson');
assert.equal((await fileDigest(districtFile)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { features } = JSON.parse(readFileSync(districtFile, 'utf8'));
const { geometry } = features.find(f => f.properties.kod_mc === 500054);
assert.equal(geometry.type, 'Polygon');
const district = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const contains = p => inRing(p, district[0]) && !district.slice(1).some(r => inRing(p, r));
const { file, bytes, sha256 } = SOURCES.buildings;
const archive = join(rawDirectory(arg('--raw=')), file);
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
const data = new URL('../../public/data/', import.meta.url);
const world = new URL('world/', data);
const terrain = decodeTerrain(readFileSync(new URL('terrain.bin', data)));
const target = tileFile(...batch.tile);
const bounds = [-1600, 400, -900, 1100];
const readObjects = box => prepareObjects(readShapeArchive(archive, 'BD3_Prah71', krovakBounds(box)), terrain.waterLevelAsl);
const objects = readObjects(bounds);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const height = (x, z) => sampleHeight(terrain, x, z);
const local = [], occurrences = new Map();
for (const name of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  const tile = decodeTile(readFileSync(new URL(name, world)));
  for (const [index, rec] of tile.buildings.entries()) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    const left = Math.min(...xs), right = Math.max(...xs), north = Math.min(...zs), south = Math.max(...zs);
    if (right < bounds[0] || south < bounds[1] || left > bounds[2] || north > bounds[3]) continue;
    local.push({ name, index, rec, center: [(left + right) / 2, (north + south) / 2] });
  }
}

// Klíč záznamu, nikoli OSM ID: části 30475389 musí soutěžit samostatně.
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1, slot: i + 1 }));
const matches = matchBuildings(input, objects, input);
const accepted = new Map(acceptedObjects(matches, objects).map(o => [o.slot, o]));
const fitted = new Map();
const inventory = local.flatMap(({ name, index, rec, center }, i) => {
  if (name !== target) return [];
  const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
  const area = multiArea([footprint]), inside = multiArea(polygon.intersection(footprint, district));
  const member = contains(center);
  const { status, reason, candidates: scores } = matches[i];
  const row = { index, id: rec.id, member, area, inside, hidden: isHiddenBuilding(rec),
    church: isChurchBuilding(rec), status, reason, scores };
  const object = accepted.get(i + 1);
  if (member && object) {
    const files = encodeTiles([object]);
    row.fragments = files.map(f => f.file);
    if (files.length === 1 && files[0].file === target) {
      const ground = pairs(rec.p).map(([x, z]) => height(x, z));
      const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
      const faces = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile).get(object.slot);
      const roof = fitIprRoof(rec, faces, base);
      row.originalFit = !!fitIprRoof(rec, object.faces, base);
      row.decodedFit = !!roof;
      if (roof && row.originalFit) fitted.set(index, { rec, base, top, roof, object, files });
    }
  }
  return [row];
});
const members = inventory.filter(r => r.member);
const matched = members.filter(r => r.fragments);
assert.deepEqual([inventory.length, members.length, matched.length], [214, 108, 40]);
assert.deepEqual(inventory.filter(r => r.inside > 0.01 && r.area - r.inside > 0.01).map(r => r.id),
  [27581531, 1132256468, 1132256469]);
assert.equal(matched.filter(r => r.fragments.length > 1).length, 7);
assert.equal(fitted.size, 30);
assert.equal(inventory.filter(r => r.hidden).length, 0);
assert.deepEqual(members.filter(r => r.church).map(r => r.id), [30531663]);
assert.equal(new Set(matched.map(r => r.scores[0].id)).size, matched.length);

const [tx, tz] = batch.tile;
const lod = decodeLod(readFileSync(new URL('lod.bin', world))).tiles.find(t => t.tx === tx && t.tz === tz);
const records = local.filter(r => r.name === target).map(r => r.rec);
const narrow = readObjects(batch.bounds);

// U svislé výplně nestačí atribut normály: o viditelné straně rozhoduje pořadí indexů.
// Pro každý nenulový trojúhelník nad okapem kontrolujeme líc i rub vůči půdorysu.
function gables({ position, index }, ring, eave) {
  let count = 0, reversed = 0;
  for (let i = 0; i < index.length; i += 3) {
    const tri = Array.from(index.subarray(i, i + 3), k => position.slice(k * 3, k * 3 + 3));
    if (tri.some(p => p[1] < eave - 1e-5)) continue;
    const [nx, ny, nz] = roofNormal(tri), length = Math.hypot(nx, nz);
    if (!length || ny !== 0) continue;
    count++;
    const [x, , z] = [0, 1, 2].map(j => tri.reduce((s, p) => s + p[j], 0) / 3);
    const side = d => inRing([x + nx * d / length, z + nz * d / length], ring);
    if (side(0.001) || !side(-0.001)) reversed++;
  }
  assert.ok(count > 0);
  return { count, reversed };
}

const roofs = new Map();
const checked = probes.map(({ id, iprId }) => {
  assert.equal(occurrences.get(id), 1);
  const row = matched.find(r => r.id === id);
  assert.ok(row && row.originalFit && row.decodedFit && !row.hidden && !row.church && row.area - row.inside < 0.01, String(id));
  assert.deepEqual(row.fragments, [target]);
  const { rec, base, top, roof, object, files } = fitted.get(row.index);
  assert.equal(object.id, iprId);
  assert.deepEqual(object.invalid, []);
  const selection = matchBuildings(records, narrow, [{ slot: object.slot, id, iprId }]);
  assert.deepEqual(encodeTiles(acceptedObjects(selection, narrow)), files);
  const ring = pairs(rec.p);
  assert.ok(!rec.holes?.length && roof.seamWidth < 1);
  roofs.set(id, roof);
  const info = { rec, base, top, iprRoof: roof };
  const b = lod.buildings.find(b => b.id === id);
  assert.ok(b);
  const meshes = [buildTileGeometry([info], isHiddenBuilding),
    buildLodGeometry([{ b, base, tx, tz }], height, true, new Map([[id, info]]))];
  const footprint = asPolygon(ring);
  const levels = [roof.near, roof.far].map((tris, i) => {
    const covered = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
    assert.ok(multiArea(polygon.difference(footprint, covered)) < 0.01);
    assert.ok(multiArea(polygon.difference(covered, footprint)) < 0.01);
    return { triangles: tris.length, peak: Math.max(...tris.flat().map(p => p[1])) + terrain.waterLevelAsl,
      ...gables(meshes[i], ring, roof.eave) };
  });
  assert.ok(Math.abs(levels[0].peak - levels[1].peak) < 0.1);
  // Vadný líc není přijatelný ani u malého trojúhelníku. Sonda 534 zůstává mimo výběr.
  if (levels.some(l => l.reversed)) {
    assert.equal(id, 30092459, 'Další obrácený štít.');
    assert.ok(!candidates.some(c => c.id === id));
  }
  return { id, iprId, levels, seam: roof.seamWidth, eave: roof.eave + terrain.waterLevelAsl, delta: roof.eave - top };
});

// Výšky proti sobě na společném štítu v místě hřebene čp. 534.
// Lom na hraně musíme vyhodnotit i tehdy, když jej soused nemá mezi vrcholy.
function at(joins, x, z) {
  for (const { a, b } of joins) {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const t = ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz);
    if (t >= 0 && t <= 1 && Math.hypot(a[0] + t * dx - x, a[2] + t * dz - z) < 0.001) {
      return terrain.waterLevelAsl + a[1] + t * (b[1] - a[1]);
    }
  }
  assert.fail('Kontrolní bod neleží na hraně štítu.');
}
const joint = ['joins', 'farJoins'].map(key => {
  const x = -1161.39482, z = 686.86669;
  const west = at(roofs.get(30092460)[key], x, z), east = at(roofs.get(30092459)[key], x, z);
  return { x, z, west, east, difference: east - west };
});
assert.ok(probes.every(p => !candidates.some(c => c.id === p.id || c.iprId === p.iprId)),
  'Kontrolní dvojice nejsou schválené pro registr.');
console.log(JSON.stringify({ checked, joint, inventory }, null, 2));
