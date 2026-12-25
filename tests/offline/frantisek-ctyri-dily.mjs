// Pouze měření v paměti. Datový podklad © IPR Praha, CC BY 4.0.
// Obrysy © přispěvatelé OpenStreetMap, ODbL 1.0; terén © ČÚZK, CC BY 4.0.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { coverage, digest, joinParts, sideProbe } from '../../tools/ipr-3d/frantisek-coverage.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const raw = process.argv.find(s => s.startsWith('--raw='))?.slice(6);
const { file, sha256: source, bytes } = SOURCES.buildings;
assert.equal(source, '27d3a01358d346523d7884b7d11063a923ab10f6445baf9ce5dae1c27a7c682f');
const archive = join(rawDirectory(raw), file);
assert.deepEqual(await fileDigest(archive), { bytes, sha256: source });
const data = new URL('../../public/data/', import.meta.url);
const read = file => readFileSync(new URL(file, data));
const pipeline = worldPipelineHash().pipelineHash;
assert.equal(pipeline, JSON.parse(read('world/pipeline.json')).pipelineHash);
const terrain = decodeTerrain(read('terrain.bin'));
const bounds = [-600, -1100, 100, -400];
const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah71', krovakBounds(bounds)), terrain.waterLevelAsl);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const shape = rec => [rec.p, ...(rec.holes ?? [])];
const hash = value => digest(JSON.stringify(value));
const id = 6837895, iprId = 71290, slot = 30; // místní klíč jako v #625
const local = [];
let occurrences = 0;
for (const tile of readdirSync(new URL('world/', data)).filter(s => /^t_-?\d+_-?\d+\.bin$/.test(s)).sort()) {
  const { buildings, tx, tz } = decodeTile(read('world/' + tile));
  for (const [index, rec] of buildings.entries()) {
    if (rec.id === id) occurrences++;
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    if (Math.max(...xs) < bounds[0] || Math.min(...xs) > bounds[2] ||
        Math.max(...zs) < bounds[1] || Math.min(...zs) > bounds[3]) continue;
    local.push({ tile, tx, tz, index, rec });
  }
}
assert.equal(occurrences, 2);
// Stejné okno a všichni konkurenti jako v #625; pro skórování vlastní klíč každého obrysu.
const keys = local.map(({ rec }, i) => ({ ...rec, id: i + 1 }));
const matches = matchBuildings(keys, objects, keys);
const evidence = local.flatMap(({ rec, tile, index }, i) => rec.id !== id ? [] :
  [{ tile, index, footprint: hash(shape(rec)), status: matches[i].status, best: matches[i].candidates[0], i }]);
const footprint = 'dd5be743dbb26f95fe2bbc3f53fba2fa6d4238ad2be579a839e2d293b4aaa792';
const south = evidence.find(e => e.footprint === footprint);
const north = evidence.find(e => e.footprint === 'bef1399b7181e070b5a5ab064fce92bee9d67959f1a1bab95834010b8a416cb4');
assert.deepEqual([south.tile, south.status, south.best.id], [tileFile(-1, -2), 'accepted', iprId]);
assert.deepEqual([north.tile, north.status, north.best.id], [tileFile(0, -2), 'rejected', 70545]);
const { rec, tx, tz } = local[south.i];
assert.equal(rec.holes?.length, 1);
assert.deepEqual([objects.length, local.length], [119, 108]);
const rings = shape(rec).map(pairs);
const [object] = acceptedObjects([{ ...matches[south.i], slot }], objects);
assert.equal(object.id, iprId);
const levels = b => {
  const values = pairs(b.p).map(([x, z]) => sampleHeight(terrain, x, z));
  return { base: Math.min(...values), top: Math.max(...values) + b.h };
};
const { base, top } = levels(rec);
const binding = { source, footprint: hash(shape(rec)), id: rec.id, iprId: object.id };
const parts = encodeTiles([object]).map(p => ({ ...p, binding }));
assert.deepEqual(object.dates, ['201007']);
const hashes = {
  't_-1_-1.bin': '016db60c37b8ff55820acd7d043a1d03cd7feb5a68f36adff8f8a08911917177',
  't_-1_-2.bin': 'f34a0cd38b3b0ef66a5ff7111c3114f1a2d989d6acce39698fe7743e06fd9b4e',
  't_0_-1.bin': '344c50ba5b6c4667516ceeb0936f698be60fa0705959a96e295fd01872b225b2',
  't_0_-2.bin': '8c091257d47ea206303d4493bba0839e738ff899cfed86e30b73950528d3a1c9',
};
const expected = { source, footprint, slot, hashes };
const faces = joinParts(parts, expected);
const plates = faces => faces.filter(f => f.kind === 1 && Math.abs(roofNormal(f.points)[1]) >= 0.02).map(f => f.points);
const fragments = parts.map(({ tx, tz, bytes }) => {
  const piece = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(slot);
  assert.equal(fitIprRoof(rec, piece, base), null);
  return piece;
});
assert.deepEqual(fragments.flat(), faces);
for (let mask = 0; mask < 15; mask++) {
  assert.throws(() => joinParts(parts.filter((_, i) => mask & (1 << i)), expected));
}
for (const part of parts) {
  const others = parts.filter(p => p !== part);
  for (const bad of [others[0], { ...part, bytes: part.bytes.subarray(1) },
    { ...part, binding: { ...binding, footprint: north.footprint } },
    { ...part, binding: { ...binding, source: 'jiný' } }]) {
    assert.throws(() => joinParts([...others, bad], expected));
  }
}
const roof = fitIprRoof(rec, faces, base);
assert.ok(roof);
const info = { rec, base, top, iprRoof: roof };
const near = buildTileGeometry([info], isHiddenBuilding);
const farRecords = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz)
  .buildings.filter(b => b.id === id);
assert.equal(farRecords.length, 1);
const level = levels(farRecords[0]);
const b = { ...farRecords[0], h: level.top - level.base };
const far = buildLodGeometry([{ b, base: level.base, tx, tz }], undefined, true, new Map([[id, info]]));

function measure(g, surface, details = []) {
  const end = g.index.length - 3 * (surface.length + details.length);
  const triangle = i => Array.from(g.index.subarray(i, i + 3), k => new Vector3().fromArray(g.position, k * 3));
  const planes = surface.map(t => t.map(p => new Vector3(...p)));
  const mesh = surface.map((t, i) => {
    const tri = triangle(end + 3 * i);
    assert.deepEqual(tri.map(p => p.toArray()), t.map(p => p.map(Math.fround)));
    return tri;
  });
  const uncertain = [], additional = [];
  let vertical = 0;
  for (let i = 0; i < end; i += 3) {
    const tri = triangle(i);
    if (tri.some(v => v.y < roof.eave - 1e-4)) continue;
    const normal = new Vector3().fromArray(g.normal, 3 * g.index[i]);
    assert.equal(normal.y, 0);
    const mid = tri.reduce((p, v) => p.add(v), new Vector3()).divideScalar(3);
    const index = vertical++;
    for (const sign of [1, -1]) {
      const ray = new Ray(mid.clone().addScaledVector(normal, sign * 0.002), normal.clone().multiplyScalar(-sign));
      assert.equal(!!ray.intersectTriangle(...tri, true, new Vector3()), sign === 1);
      const original = sideProbe(mid, normal, planes, sign);
      const indexed = sideProbe(mid, normal, mesh, sign);
      const row = { index, point: mid.toArray(), original, indexed };
      if (original.fixed.high !== (sign < 0)) uncertain.push(row);
      else if (!indexed.consistent) additional.push({ index, point: row.point, indexed });
    }
  }
  const indexed = mesh.map(t => t.map(p => p.toArray()));
  assert.ok(indexed.every(t => roofNormal(t)[1] > 0), 'Obrácená deska v indexované síti.');
  assert.ok(vertical > 0);
  return { triangles: surface.length, vertical, uncertain, additional,
    surface: coverage(rings, surface), indexed: coverage(rings, indexed) };
}

// Rozlišit pořadí příchodu (kanonická sada) a skutečnou citlivost
// osazení, kdyby se místo toho jen spojila pole tak, jak přišla.
function permutations(list) {
  if (!list.length) return [[]];
  return list.flatMap(i => permutations(list.filter(j => j !== i)).map(rest => [i, ...rest]));
}
function maxDelta(cut) {
  const values = cut.intervals.flatMap(s => s.delta ?? []).map(Math.abs);
  return values.length ? Math.max(...values) : null;
}
function summary(surface) {
  const c = coverage(rings, surface);
  return { triangles: surface.length, missing: c.missing, multiple: c.multiple, excess: c.excess,
    inHoles: c.inHoles, beyond: c.beyond, x: maxDelta(c.x), z: maxDelta(c.z) };
}
const orders = permutations([0, 1, 2, 3]).map(order => {
  assert.deepEqual(joinParts(order.map(i => parts[i]), expected), faces);
  const trial = fitIprRoof(rec, order.flatMap(i => fragments[i]), base);
  return trial ? { order, eave: trial.eave, lod0: summary(trial.near), lod1: summary(trial.far) }
    : { order, rejected: true };
});
assert.equal(orders.length, 24);

const lod0 = measure(near, roof.near, roof.details), lod1 = measure(far, roof.far);
const implementation = digest(readFileSync(new URL('../../src/world/iprRoof.ts', import.meta.url)));
const inputs = Object.fromEntries(['terrain.bin', 'world/lod.bin', 'world/' + south.tile, 'world/' + north.tile]
  .map(file => [file, digest(read(file))]));
console.log(JSON.stringify({ inputs, pipeline, implementation, binding, evidence, eave: roof.eave, seam: roof.seamWidth,
  hashes, orders, raw: coverage(rings, plates(faces)), lod0, lod1 }, null, 2));
