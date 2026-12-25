// Jen čtení. --out je izolovaný převod dvojice probes, nikoli vydaný soubor mostu.
// npx vite-node tests/offline/p1-severovychod.mjs --raw=/…/data-raw --mc=…/praha1.geojson --out=…/out1
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Triangle, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, outsideBlock, probes, rejected, source } from '../../tools/ipr-3d/candidates/p1-severovychod.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(a => a.startsWith('--' + key + '='))?.slice(key.length + 3);
assert.ok(arg('mc') && arg('out'), 'Zadejte hranici --mc a adresář zkušebního převodu --out.');
const archive = join(rawDirectory(arg('raw')), source.file);
assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
assert.equal((await fileDigest(arg('mc'))).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const feature = JSON.parse(readFileSync(arg('mc'))).features.find(f => f.properties.kod_mc === 500054);
const { type, coordinates } = feature.geometry;
const district = (type === 'Polygon' ? [coordinates] : coordinates)
  .map(p => p.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
const data = file => new URL('../../public/data/' + file, import.meta.url);
const world = file => readFileSync(data('world/' + file));
const terrain = decodeTerrain(readFileSync(data('terrain.bin')));
const datum = terrain.waterLevelAsl, target = tileFile(...batch.tile);
const faces = readShapeArchive(archive, source.stem, krovakBounds(batch.bounds));
assert.ok(faces.every(f => f.sheet === 'Prah61'));
const objects = prepareObjects(faces, datum);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const footprint = rec => [[rec.p, ...(rec.holes ?? [])].map(r => asPolygon(pairs(r))[0][0])];
const ground = p => pairs(p).map(([x, z]) => sampleHeight(terrain, x, z));

function coverage(rec, tris) {
  const shapes = tris.map(t => asPolygon(t.map(([x, , z]) => [x, z])));
  const union = polygon.union(...shapes);
  return {
    difference: multiArea(polygon.xor(union, footprint(rec))),
    excess: shapes.reduce((sum, s) => sum + multiArea(s), 0) - multiArea(union),
  };
}

const local = [], occurrences = new Map();
const [west, north, east, south] = batch.bounds;
for (const tile of readdirSync(data('world/')).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  for (const rec of decodeTile(world(tile)).buildings) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    const x = Math.min(...xs), z = Math.min(...zs), u = Math.max(...xs), v = Math.max(...zs);
    if (u < west || x > east || v < north || z > south) continue;
    const center = [(x + u) / 2, (z + v) / 2];
    const inside = district.some(([outer, ...holes]) => inRing(center, outer) && !holes.some(h => inRing(center, h)));
    local.push({ rec, tile, inside });
  }
}

// Samostatná identita pro každý díl obrysu včetně konkurentů ze sousedních dlaždic.
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1, slot: i + 1 }));
const scores = matchBuildings(input, objects, input);
const accepted = new Map(acceptedObjects(scores, objects).map(o => [o.slot, o]));
const inventory = local.flatMap(({ rec, tile, inside }, i) => {
  if (tile !== target) return [];
  const cut = inside ? polygon.difference : polygon.intersection;
  assert.ok(multiArea(cut(footprint(rec), district)) < 0.001, String(rec.id));
  if (!inside) return [];
  assert.ok(!isHiddenBuilding(rec) && !isChurchBuilding(rec));
  const { status, candidates: ranked } = scores[i];
  const row = { id: rec.id, status, ranked, area: multiArea(footprint(rec)) };
  const object = accepted.get(i + 1);
  if (object) {
    const files = encodeTiles([object]), bytes = files.find(f => f.file === target).bytes;
    const group = decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile).get(object.slot);
    const heights = ground(rec.p), base = Math.min(...heights);
    row.ground = [base + datum, Math.max(...heights) + datum];
    row.files = files.map(f => f.file);
    const full = fitIprRoof(rec, object.faces, base);
    row.seams = [full?.seamWidth ?? null, fitIprRoof(rec, group, base)?.seamWidth ?? null];
    if (files.length === 1) {
      assert.ok(full);
      row.original = [full.near, full.far].map(l => coverage(rec, l));
      assert.ok(row.original.every(c => c.difference < 0.01 && Math.abs(c.excess) < 0.01));
    }
  }
  return [row];
});
assert.equal(inventory.length, 18);
assert.deepEqual(candidates, []);
const ids = rows => rows.map(r => r.id).sort((a, b) => a - b);
assert.deepEqual(ids(inventory), ids([...rejected, ...outsideBlock]));
for (const { id, iprId } of [...rejected, ...outsideBlock]) {
  const row = inventory.find(r => r.id === id);
  assert.equal(row?.ranked[0].id, iprId);
  assert.equal(row.status, rejected.some(r => r.id === id) ? 'accepted' : 'rejected');
}
assert.deepEqual(inventory.filter(r => r.files?.length === 1).map(r => r.id), probes.map(r => r.id));
assert.equal(inventory.filter(r => r.files?.length === 2).length, 3);

// Sloty pocházejí výhradně z dočasné kopie. Porovnat její bajty s nezávislým sestavením.
const read = file => readFileSync(join(arg('out'), file));
const links = JSON.parse(read('osm-links.json')), manifest = JSON.parse(read('manifest.json'));
assert.equal(links.sources['world/' + target], (await fileDigest(data('world/' + target))).sha256);
assert.equal(manifest.terrainSha256, (await fileDigest(data('terrain.bin'))).sha256);
assert.equal(manifest.tiles.find(t => t.file === target)?.sha256, (await fileDigest(join(arg('out'), target))).sha256);
const selection = probes.map(({ id, iprId }) => {
  assert.equal(occurrences.get(id), 1);
  const { slot } = links.buildings.find(b => b.id === id);
  assert.equal(manifest.objects.find(o => o.slot === slot)?.id, iprId);
  return { slot, id, iprId };
});
const records = local.filter(b => b.tile === target).map(b => b.rec);
const encoded = encodeTiles(acceptedObjects(matchBuildings(records, objects, selection), objects));
assert.deepEqual(encoded.map(f => f.file), [target]);
assert.deepEqual(encoded[0].bytes, read(target));
const slots = new Map(selection.map(({ slot, id }) => [slot, id]));
const decoded = decodeIprTile(Uint8Array.from(read(target)).buffer, ...batch.tile);
const bound = bindIprBuildingTile(decoded, slots, links.buildings);
assert.equal(bound?.size, 2);
assert.equal((await fileDigest(join(arg('out'), 'most_' + target))).sha256,
  '9d2b56eacb12814280cecb58de0c97f5c3d209e8a48c8df83046ae493a121f66');
const bridge = decodeIprTile(Uint8Array.from(read('most_' + target)).buffer, ...batch.tile);
assert.deepEqual([...bridge.keys()], [21, 22]);
assert.equal(bindIprBuildingTile(new Map([...bridge, ...decoded]), slots, links.buildings), null);

// Kontrola líce podle indexů na obou stranách každého svislého trojúhelníku nad okapem.
function checkFaces({ index, position, normal }, eave) {
  let count = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (n.y !== 0) continue;
    const [a, b, c] = Array.from(index.subarray(i, i + 3), j => new Vector3().fromArray(position, 3 * j));
    const triangle = new Triangle(a, b, c);
    if (!triangle.getArea() || Math.max(a.y, b.y, c.y) <= Math.fround(eave)) continue;
    for (const sign of [1, -1]) {
      const ray = new Ray(triangle.getMidpoint(new Vector3()).addScaledVector(n, sign * 0.01), n.clone().multiplyScalar(-sign));
      assert.equal(!!ray.intersectTriangle(a, b, c, true, new Vector3()), sign === 1);
    }
    count++;
  }
  assert.ok(count > 0);
  return count;
}

const lod = decodeLod(world('lod.bin')).tiles;
const checks = [];
function placed({ rec, tile }, trial) {
  const far = lod.find(t => tileFile(t.tx, t.tz) === tile);
  const b = far.buildings.find(b => b.id === rec.id);
  const heights = ground(rec.p), base = Math.min(...heights);
  const iprRoof = trial && bound.has(rec.id) ? fitIprRoof(rec, bound.get(rec.id), base) : undefined;
  const info = { rec, base, top: Math.max(...heights) + rec.h, iprRoof };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const farGround = ground(b.p), low = Math.min(...farGround);
  const block = { b: { ...b, h: b.h + (Math.max(...farGround) - low) }, base: low, tx: far.tx, tz: far.tz };
  const lod1 = buildLodGeometry([block], undefined, true, iprRoof ? new Map([[rec.id, info]]) : undefined);
  if (trial && bound.has(rec.id)) {
    assert.ok(iprRoof && iprRoof.seamWidth < 1);
    const levels = [iprRoof.near, iprRoof.far].map((tris, i) => {
      const { difference, excess } = coverage(rec, tris);
      assert.ok(difference < 0.01);
      // Záporná zkouška: čp. 1745 neprojde mezí 0,01 m² ani v jednom LOD.
      if (rec.id === 520045816) assert.ok(Math.abs(excess - 0.322018) < 0.00001);
      else assert.ok(Math.abs(excess) < 0.01);
      const peak = Math.max(...tris.flat().map(p => p[1])) + datum;
      return { peak, difference, excess, triangles: tris.length, front: checkFaces(i ? lod1 : lod0, iprRoof.eave) };
    });
    assert.ok(Math.abs(levels[0].peak - levels[1].peak) < 0.1);
    checks.push({ id: rec.id, eave: iprRoof.eave + datum, levels });
  }
  return { rec, tile, lod0, lod1 };
}

// Včetně zástavby za x = 1000 a z = −500. Blízké hrany nejsou přesný styk.
const block = local.filter(({ rec }) => pairs(rec.p).some(([x, z]) => x >= 975 && x < 1120 && z >= -559 && z < -478));
const audit = trial => partyWalls(block.map(b => placed(b, trial)), datum)
  .filter(w => w.pair.some(p => rejected.some(r => r.id === p.id)));
const before = audit(false), after = audit(true);
assert.equal(checks.length, 2);
assert.equal(after.length, 5);
const shared = after.find(w => w.pair.every(p => bound.has(p.id)));
assert.ok(!shared.exact && shared.length > 10);
for (const level of [shared.lod0, shared.lod1]) {
  assert.ok(level.every(s => s.state === 'neznámý'));
  assert.ok(level.some(s => s.from.y[0] > s.from.y[1]) && level.some(s => s.from.y[1] > s.from.y[0]));
}
const across = rows => rows.filter(w => w.pair[0].tile !== w.pair[1].tile);
assert.equal(across(after).length, 2);
assert.deepEqual(across(after), across(before));
for (const { id } of probes) {
  const neighbor = rows => rows.find(w => [id, 520045812].every(n => w.pair.some(p => p.id === n)));
  for (const key of ['lod0', 'lod1']) {
    const maxStep = wall => Math.max(...wall[key].flatMap(s => [s.from, s.to]).map(({ y }) => {
      assert.ok(y.every(Number.isFinite));
      return Math.abs(y[0] - y[1]);
    }));
    const contact = neighbor(after);
    assert.ok(!contact.exact && contact[key].every(s => s.state === 'neznámý'));
    assert.ok(maxStep(contact) > maxStep(neighbor(before)) + 2);
  }
}
console.log(JSON.stringify({ records: local.length, faces: faces.length, objects: objects.length, inventory, checks, before, after }, null, 2));
