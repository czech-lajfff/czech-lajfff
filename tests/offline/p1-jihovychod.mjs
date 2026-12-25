// Nezávislá kontrola výstupu z dočasné kopie. Postup a vstupy: docs/IPR-p1-jihovychod.md.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { batch, candidates, excluded, probe } from '../../tools/ipr-3d/candidates/p1-jihovychod.mjs';
import { asPolygon, cross, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw')), out = arg('out'), district = arg('district');
assert.ok(out && district, 'Zadejte --out=… a --district=…');
const target = tileFile(...batch.tile);
const read = file => readFileSync(new URL(`../../public/data/${file}`, import.meta.url));
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const footprint = rec => [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);

assert.equal((await fileDigest(district)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { geometry } = JSON.parse(readFileSync(district)).features.find(f => f.properties.kod_mc === 500054);
const mc = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const bounds = [400, 400, 1100, 1100];
const sheets = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url))).sheets;
const faces = [];
for (const sheet of ['56-1', '56-2', '57-1', '57-2']) {
  const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
  const zip = join(raw, name + '.zip');
  assert.deepEqual(await fileDigest(zip), { bytes, sha256 });
  const stem = name.replace('_shp', '').replace('Prah_', 'Prah').replace('-', '');
  const rows = readShapeArchive(zip, stem, krovakBounds(bounds));
  if (rows.some(row => row.id === probe.iprId)) assert.equal(sheet, batch.sheet);
  faces.push(...rows);
}
const objects = prepareObjects(faces, datum);
const local = [], occurrences = new Map();
for (const file of readdirSync(new URL('../../public/data/world/', import.meta.url)).sort()) {
  if (!/^t_-?\d+_-?\d+\.bin$/.test(file)) continue;
  for (const [index, rec] of decodeTile(read('world/' + file)).buildings.entries()) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const xs = pairs(rec.p).map(p => p[0]), zs = pairs(rec.p).map(p => p[1]);
    const box = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    if (box[2] >= bounds[0] && box[3] >= bounds[1] && box[0] <= bounds[2] && box[1] <= bounds[3]) {
      local.push({ rec, file, index, box });
    }
  }
}
// Pořadí místo ID: ani opakovaný obrys v lemu nesmí zmizet z kontroly dvojího nároku.
const records = local.map(({ rec }, i) => ({ ...rec, id: i + 1 }));
const matches = matchBuildings(records, objects, records);
const accepted = acceptedObjects(matches, objects);
assert.equal(local.length, 465);
assert.equal(objects.length, 450);
const inventory = local.flatMap(({ rec, file, index, box: [x, z, u, v] }, i) => {
  if (file !== target) return [];
  const center = [(x + u) / 2, (z + v) / 2];
  const inside = inRing(center, mc[0]) && !mc.slice(1).some(r => inRing(center, r));
  const shape = footprint(rec);
  const crossing = inside ? polygon.difference(shape, mc) : polygon.intersection(shape, mc);
  const { status, reason, candidates: scores } = matches[i];
  return [{ index, id: rec.id, inside, crossing: multiArea(crossing), hidden: isHiddenBuilding(rec),
    tileOverlap: x < 500 || z < 500 || u > 1000 || v > 1000, status, reason, scores }];
});
const members = inventory.filter(r => r.inside);
assert.equal(inventory.length, 184);
assert.equal(members.length, 156);
assert.equal(members.filter(r => r.status === 'accepted').length, 62);
assert.equal(members.filter(r => r.hidden).length, 20);
assert.ok(inventory.every(r => r.crossing < 0.001));

// Pořadí indexů, nikoli jen deklarovaná normála: líc zvenku, rub zevnitř.
function verticals({ position, index, normal }, eave) {
  let count = 0;
  for (let i = 0; i < index.length; i += 3) {
    const j = 3 * index[i];
    if (Math.abs(normal[j + 1]) > 1e-5) continue;
    const points = Array.from(index.subarray(i, i + 3), k => position.slice(3 * k, 3 * k + 3));
    if (points.every(p => p[1] <= eave + 0.0001)) continue;
    const [x, , z] = cross(points);
    if (Math.hypot(x, z) < 1e-5) continue;
    assert.ok(x * normal[j] + z * normal[j + 2] > 0, 'Obrácený líc štítu nebo stupně');
    count++;
  }
  return count;
}

const { id, iprId } = probe;
assert.deepEqual([...new Set(faces.filter(f => f.id === iprId).map(f => f.sheet))], ['Prah61']);
assert.deepEqual(candidates, [], 'Samotné nároží není vhodné k vydání.');
assert.equal(new Set(excluded.map(row => row.id)).size, 8);
for (const row of excluded) {
  const match = members.find(r => r.id === row.id);
  assert.ok(row.exclude && match && !match.hidden, String(row.id));
  assert.equal(match.scores[0].id, row.iprId);
}
const item = members.find(r => r.id === id);
assert.ok(item && !item.hidden && !item.tileOverlap && item.status === 'accepted');
assert.equal(occurrences.get(id), 1);
assert.equal(item.scores[0].id, iprId);
const object = accepted.find(o => o.id === iprId);
assert.deepEqual(object.invalid, []);

// Slot se čte jen z dočasného výstupu, ve vstupních datech není přidělen.
const links = JSON.parse(readFileSync(join(out, 'osm-links.json'))).buildings;
const { slot } = links.find(l => l.id === id);
const bytes = readFileSync(join(out, target));
const files = encodeTiles([{ ...object, slot }]);
assert.deepEqual(files.map(f => f.file), [target]);
assert.deepEqual(Buffer.from(files[0].bytes), bytes, 'Výřez převodníku změnil výsledek proti čtyřem listům.');
const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile);
const lod = decodeLod(read('world/lod.bin')).tiles.find(t => tileFile(t.tx, t.tz) === target);
function place(rec) {
  const ground = pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  return { rec, base: Math.min(...ground), top: Math.max(...ground) + rec.h };
}
function distant(osmId, replacement) {
  const b = lod.buildings.find(b => b.id === osmId);
  const { base, top } = place(b);
  return buildLodGeometry([{ b: { ...b, h: top - base }, base, tx: lod.tx, tz: lod.tz }],
    undefined, true, replacement && new Map([[osmId, replacement]]));
}
const record = osmId => local.find(r => r.rec.id === osmId && r.file === target).rec;
const rec = record(id), { base, top } = place(rec);
assert.ok(fitIprRoof(rec, object.faces, base));
const roof = fitIprRoof(rec, decoded.get(slot), base);
assert.ok(roof && roof.seamWidth < 1);
const info = { rec, base, top, iprRoof: roof };
const near = buildTileGeometry([info], isHiddenBuilding);
const far = distant(id, info), original = distant(id);
const vertices = (far.position.length - original.position.length) / 3;
const indices = far.index.length - original.index.length;
assert.ok(vertices <= IPR_LOD_RESERVE.vertices && indices <= IPR_LOD_RESERVE.indices);
const walls = [near, far].map(geo => verticals(geo, roof.eave));
assert.deepEqual(walls, [127, 117]);
const peaks = [roof.near, roof.far].map(tris => {
  const covered = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))[0]));
  assert.ok(multiArea(polygon.xor(footprint(rec), covered)) < 0.01);
  return Math.max(...tris.flat().map(p => p[1])) + datum;
});
assert.ok(Math.abs(peaks[0] - peaks[1]) < 0.1);

// První zásah líce v produkčních trojúhelnících. Paprsek do rubu nesmí trefit tentýž štít.
function distance({ index, position }, origin, direction, cull = true) {
  const ray = new Ray(origin, direction), hit = new Vector3();
  const point = i => new Vector3().fromArray(position, 3 * index[i]);
  let best = Infinity;
  for (let i = 0; i < index.length; i += 3) {
    if (ray.intersectTriangle(point(i), point(i + 1), point(i + 2), cull, hit)) {
      best = Math.min(best, origin.distanceTo(hit));
    }
  }
  return best;
}

// Číslo hrany od nuly, poloha na hraně a soused podle OSM. Sousedé zůstávají bez IPR.
const sections = [[1, 0.5, 31777120], [11, 0.5, 31777120], [12, 0.55, 31777122], [12, 0.8, 31777122]];
const profile = sections.map(([edge, t, other]) => {
  const [[ax, az], [bx, bz]] = pairs(rec.p).slice(edge, edge + 2);
  const x = ax + t * (bx - ax), z = az + t * (bz - az);
  const n = new Vector3(az - bz, 0, bx - ax).normalize();
  const at = (offset, y) => new Vector3(x, y, z).addScaledVector(n, offset);
  const height = (mesh, offset) => 100 - distance(mesh, at(offset, 100), new Vector3(0, -1, 0));
  const neighbors = [buildTileGeometry([place(record(other))], isHiddenBuilding), distant(other)];
  const levels = [near, far].map((mesh, i) => {
    const own = height(mesh, -0.05), adjacent = height(neighbors[i], 0.05);
    const y = (own + adjacent) / 2;
    assert.ok(Number.isFinite(y) && own > adjacent);
    assert.ok(Math.abs(distance(mesh, at(1, y), n.clone().negate()) - 1) < 0.001);
    assert.ok(distance(mesh, at(-1, y), n) > 1.001);
    // Druhá rozteč odpovídá kontrolním odečtům DMP mimo vlastní hranu.
    const deltaDmpPoints = height(mesh, -1.5) - height(neighbors[i], 1.5);
    assert.ok(Number.isFinite(deltaDmpPoints));
    return { own: own + datum, adjacent: adjacent + datum, delta: own - adjacent, deltaDmpPoints };
  });
  return { x, z, other, levels };
});
// Průhled na severním snímku. Uvnitř půdorysu se potkává deska s doplněným pásem.
// Testujeme i rub, aby bylo možné rozlišit chybějící výplň od obrácené.
const seam = [near, far].map(mesh => {
  const n = new Vector3(1.8, 0, -3.5).normalize();
  const at = (offset, y) => new Vector3(771.05, y, 584.60).addScaledVector(n, offset);
  const levels = [-0.001, 0.001].map(d => 100 + datum - distance(mesh, at(d, 100), new Vector3(0, -1, 0)));
  assert.ok(levels.every(Number.isFinite));
  const hits = [-1, 1].map(s => distance(mesh, at(s * 0.1, 43), n.clone().multiplyScalar(-s), false));
  const open = levels[0] > 43 + datum && levels[1] < 43 + datum && hits.every(d => d > 0.2);
  return { levels, hits, open };
});
const checked = { id, iprId, dates: object.dates, ground: [base + datum, top - rec.h + datum],
  top: top + datum, eave: roof.eave + datum, peaks, seamWidth: roof.seamWidth, walls, vertices, indices, profile, seam };
console.log(JSON.stringify({ checked, inventory }, null, 2));
