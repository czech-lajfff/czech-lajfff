// npx vite-node tests/offline/p1-ostrovy.mjs --raw=/…/data-raw --mc=…/praha1.geojson --out=…/out1
// Zkouška zamítnutých vazeb nad výstupem převodníku z dočasné kopie. Nic nezapisuje.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Triangle, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, rejected } from '../../tools/ipr-3d/candidates/p1-ostrovy.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
assert.ok(arg('mc') && arg('out'), 'Zadejte --mc=…/praha1.geojson a --out=…/out1 z dočasné kopie.');
const archive = join(rawDirectory(arg('raw')), SOURCES.buildings.file);
const { bytes, sha256 } = SOURCES.buildings;
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
assert.equal((await fileDigest(arg('mc'))).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const feature = JSON.parse(readFileSync(arg('mc'))).features.find(f => f.properties.kod_mc === 500054);
const { type, coordinates } = feature.geometry;
const district = (type === 'Polygon' ? [coordinates] : coordinates)
  .map(p => p.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
const data = new URL('../../public/data/', import.meta.url);
const world = new URL('world/', data);
const terrain = decodeTerrain(readFileSync(new URL('terrain.bin', data)));
const file = tileFile(...batch.tile);
const bounds = [-1100, 400, -400, 1100];
const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah71', krovakBounds(bounds)), terrain.waterLevelAsl);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const footprint = rec => [[rec.p, ...(rec.holes ?? [])].map(r => asPolygon(pairs(r))[0][0])];
const local = [];
for (const name of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  for (const rec of decodeTile(readFileSync(new URL(name, world))).buildings) {
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    const x = Math.min(...xs), z = Math.min(...zs), u = Math.max(...xs), v = Math.max(...zs);
    if (u < bounds[0] || v < bounds[1] || x > bounds[2] || z > bounds[3]) continue;
    const center = [(x + u) / 2, (z + v) / 2];
    const inside = district.some(([outer, ...holes]) => inRing(center, outer) && !holes.some(h => inRing(center, h)));
    local.push({ name, rec, inside });
  }
}
// Klíč řádku, ne OSM ID: do kontroly nároků musí vstoupit i všechny části sousedů.
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1 }));
const matches = matchBuildings(input, objects, input);
const inventory = local.flatMap(({ name, rec, inside }, i) => {
  if (name !== file) return [];
  const { status, reason, candidates: scores } = matches[i];
  const cut = inside ? polygon.difference : polygon.intersection;
  assert.ok(multiArea(cut(footprint(rec), district)) < 0.001, String(rec.id));
  return [{ id: rec.id, inside, hidden: isHiddenBuilding(rec), status, reason, scores }];
});
assert.equal(inventory.length, 90);
const inDistrict = inventory.filter(r => r.inside);
assert.equal(inDistrict.length, 63);
assert.equal(inDistrict.filter(r => r.status === 'accepted').length, 15);
assert.deepEqual(candidates, [], 'Sporné vazby nesmějí do registru.');

// Pro každý nenulový svislý trojúhelník nad okapem vyzkoušej oba směry
// vůči deklarované normále. Rozhoduje skutečné pořadí indexů, ne normála sama.
function checkFaces({ index, position, normal }, eave) {
  let front = 0;
  const reversed = [];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = Array.from(index.slice(i, i + 3), j => new Vector3().fromArray(position, 3 * j));
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (n.y !== 0 || Math.max(a.y, b.y, c.y) <= Math.fround(eave)) continue;
    const triangle = new Triangle(a, b, c);
    if (triangle.getArea() === 0) continue;
    const hit = sign => new Ray(triangle.getMidpoint(new Vector3()).addScaledVector(n, sign),
      n.clone().multiplyScalar(-sign)).intersectTriangle(a, b, c, true, new Vector3()) !== null;
    const face = hit(1);
    assert.notEqual(face, hit(-1));
    if (face) front++;
    else reversed.push({ area: triangle.getArea(), center: triangle.getMidpoint(new Vector3()).toArray() });
  }
  assert.ok(front > 0);
  return { front, reversed };
}

const read = f => readFileSync(join(arg('out'), f));
const { buildings: links, sources } = JSON.parse(read('osm-links.json'));
const manifest = JSON.parse(read('manifest.json'));
assert.equal(sources['world/' + file], (await fileDigest(new URL(file, world))).sha256);
assert.equal(manifest.terrainSha256, (await fileDigest(new URL('terrain.bin', data))).sha256);
assert.equal(manifest.tiles.find(t => t.file === file)?.sha256, (await fileDigest(join(arg('out'), file))).sha256);
const buffer = read(file);
const selected = rejected.map(({ id, iprId }) => {
  const match = inDistrict.find(r => r.id === id);
  assert.ok(match && !match.hidden && match.status === 'accepted' && match.scores[0].id === iprId, String(id));
  const link = links.filter(l => l.id === id);
  assert.equal(link.length, 1);
  assert.equal(manifest.objects.find(o => o.slot === link[0].slot)?.id, iprId);
  return { ...link[0], iprId };
});
const slots = new Map(selected.map(({ slot, id }) => [slot, id]));
assert.equal(slots.size, 2);
const decoded = bindIprBuildingTile(decodeIprTile(Uint8Array.from(buffer).buffer, ...batch.tile), slots, links);
assert.ok(decoded);
const records = local.filter(r => r.name === file).map(r => r.rec);
const full = acceptedObjects(matchBuildings(records, objects, selected), objects);
const encoded = encodeTiles(full);
assert.deepEqual(encoded.map(f => f.file), [file]);
assert.deepEqual(encoded[0].bytes, buffer);

// Svislý řez pod společným hřebenem na hraně čp. 563/558 (poloha v místních metrech).
function sharedHeight(joins) {
  const x = -971.50026, z = 640.79441;
  const heights = [];
  for (const { a, b } of joins) {
    if (a[0] === b[0]) continue;
    const t = (x - a[0]) / (b[0] - a[0]);
    if (t >= 0 && t <= 1 && Math.abs(a[2] + t * (b[2] - a[2]) - z) < 0.001) {
      heights.push(a[1] + t * (b[1] - a[1]) + terrain.waterLevelAsl);
    }
  }
  assert.ok(heights.length);
  return Math.max(...heights);
}

const checked = rejected.map(({ id, iprId }) => {
  const rec = records.find(b => b.id === id);
  const ground = pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
  assert.ok(fitIprRoof(rec, full.find(o => o.id === iprId).faces, base));
  const roof = fitIprRoof(rec, decoded.get(id), base);
  assert.ok(roof && roof.seamWidth < 1);
  const info = { rec, base, top, iprRoof: roof };
  const [tx, tz] = batch.tile;
  const meshes = [
    buildTileGeometry([info], isHiddenBuilding),
    buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[id, info]])),
  ];
  const levels = [roof.near, roof.far].map((tris, i) => {
    const covered = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
    assert.ok(multiArea(polygon.difference(footprint(rec), covered)) < 0.01);
    assert.ok(multiArea(polygon.difference(covered, footprint(rec))) < 0.01);
    const peak = Math.max(...tris.flat().map(p => p[1])) + terrain.waterLevelAsl;
    const shared = sharedHeight(i ? roof.farJoins : roof.joins);
    return { peak, shared, triangles: tris.length, ...checkFaces(meshes[i], roof.eave) };
  });
  assert.ok(Math.abs(levels[0].peak - levels[1].peak) < 0.1);
  return { id, iprId, seam: roof.seamWidth, eave: roof.eave + terrain.waterLevelAsl, levels };
});
console.log(JSON.stringify({ checked, inventory }, null, 2));
