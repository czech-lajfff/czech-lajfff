// Pouze v dočasné kopii, viz docs/IPR-p1-josefov-sever.md. Žádné zápisy do registru.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { batch, candidates, excludedChapel, pending, rejected } from '../../tools/ipr-3d/candidates/p1-josefov-sever.mjs';
import { asPolygon, inRing, multiArea, projectedFootprint } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const boundary = arg('boundary');
const slot = Number(arg('slot')); // oba nezávislé pokusy používají tentýž dočasný klíč
assert.ok(boundary && arg('raw') && Number.isInteger(slot), 'Zadejte --boundary=… --raw=… --slot=…');
assert.equal((await fileDigest(boundary)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { type, coordinates } = JSON.parse(readFileSync(boundary)).features.find(f => f.properties.kod_mc === 500054).geometry;
const district = (type === 'Polygon' ? [coordinates] : coordinates)
  .map(p => p.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
const inside = p => district.some(([outer, ...holes]) => inRing(p, outer) && !holes.some(r => inRing(p, r)));
const { file, sha256, bytes } = SOURCES.buildings;
const archive = join(rawDirectory(arg('raw')), file);
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
const data = new URL('../../public/data/', import.meta.url);
const read = file => readFileSync(new URL(file, data));
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const target = tileFile(...batch.tile);
const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah71', krovakBounds(batch.bounds)), datum);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);

// Konkurenty hledáme i přes hranice. Klíčem pro skórování je pořadí, nikoli opakované OSM ID.
const local = [], occurrences = new Map();
const [x0, z0, x1, z1] = batch.bounds;
for (const tile of readdirSync(new URL('world/', data)).filter(s => /^t_-?\d+_-?\d+\.bin$/.test(s)).sort()) {
  const { buildings, tx, tz } = decodeTile(read('world/' + tile));
  for (const [index, rec] of buildings.entries()) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...zs), b = Math.max(...zs);
    if (r < x0 || l > x1 || b < z0 || t > z1) continue;
    local.push({ tile, tx, tz, index, rec, center: [(l + r) / 2, (t + b) / 2] });
  }
}
const keys = local.map(({ rec }, i) => ({ ...rec, id: i + 1 }));
const matches = matchBuildings(keys, objects, keys);
const footprint = rec => [[rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0])];
function evidence(rec) {
  const { base, top } = levels(rec);
  const nearest = TOWERS.map(({ key, c }) => ({
    key, distance: Math.min(...pairs(rec.p).map(([x, z]) => Math.hypot(x - c[0], z - c[1]))),
  })).sort((a, b) => a.distance - b.distance)[0];
  return { area: multiArea(footprint(rec)), ground: [base + datum, top - rec.h + datum], top: top + datum, nearest };
}
const inventory = local.flatMap(({ tile, index, rec, center }, i) => tile === target && inside(center)
  ? [{ index, id: rec.id, hidden: isHiddenBuilding(rec), ...evidence(rec),
    status: matches[i].status, scores: matches[i].candidates }] : []);
assert.equal(inventory.length, 15);
assert.ok(!inventory.some(r => r.hidden));
assert.equal(inventory.filter(r => !r.scores.length).length, 2);
assert.ok(!inventory.some(r => r.status === 'ambiguous'));
assert.deepEqual(inventory.filter(r => r.status === 'accepted').map(r => r.id), [6837895, excludedChapel.id]);
const exclusions = [...rejected, excludedChapel];
for (const { id, iprId } of exclusions) assert.equal(inventory.find(r => r.id === id).scores[0].id, iprId);
assert.deepEqual(inventory.filter(r => !exclusions.some(e => e.id === r.id)).map(r => r.id), pending);
assert.deepEqual(candidates, []);

function levels(rec) {
  const h = pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  return { base: Math.min(...h), top: Math.max(...h) + rec.h };
}
const records = local.filter(r => r.tile === target).map(r => r.rec);
assert.equal(records.length, 22);
function probe({ id, iprId }) {
  const rows = matchBuildings(records, objects, [{ id, iprId, slot }]);
  const selected = acceptedObjects(rows, objects);
  assert.equal(selected[0]?.id, iprId);
  const rec = records.find(b => b.id === id);
  const shape = footprint(rec);
  const { base } = levels(rec);
  const decoded = [];
  const parts = encodeTiles(selected).map(({ file, bytes, tx, tz, vertices, triangles }) => {
    const faces = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(slot);
    assert.equal(faces.length, triangles);
    assert.equal(fitIprRoof(rec, faces, base), null, file);
    decoded.push(...faces);
    const cover = projectedFootprint(faces.filter(f => f.kind === 1).map(f => f.points));
    return { file, vertices, triangles, bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length,
      coverage: multiArea(polygon.intersection(shape, cover)) / multiArea(shape) };
  });
  return { rec, parts, decoded, original: fitIprRoof(rec, selected[0].faces, base) };
}
const chapel = probe(excludedChapel);
assert.ok(isChurchBuilding(chapel.rec));
assert.equal(chapel.original, null);
assert.equal(occurrences.get(chapel.rec.id), 1);
assert.deepEqual(chapel.parts.map(p => p.file), [target]);
assert.ok(chapel.parts[0].coverage >= 0.75);
const hospital = probe(rejected.find(r => r.id === 6837895));
assert.equal(occurrences.get(hospital.rec.id), 2);
const other = local.findIndex(r => r.tile === tileFile(0, -2) && r.rec.id === hospital.rec.id);
assert.equal(matches[other].candidates[0].id, 70545);
assert.equal(matches[other].status, 'rejected');
assert.deepEqual(hospital.parts.map(p => p.file), ['t_-1_-1.bin', target, 't_0_-1.bin', 't_0_-2.bin']);
assert.ok(hospital.parts.every(p => p.coverage < 0.75));
assert.ok(hospital.original);

// Jen diagnostika: všechny čtyři dekódované kusy najednou. Worker je takto nedostane.
const roof = fitIprRoof(hospital.rec, hospital.decoded, levels(hospital.rec).base);
assert.ok(roof);
const lodTiles = decodeLod(read('world/lod.bin')).tiles;
function mesh({ rec, tile, tx, tz }, iprRoof) {
  const info = { rec, ...levels(rec), iprRoof };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const far = lodTiles.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => b.id === rec.id);
  assert.ok(far.length <= 1);
  if (!far.length) return { rec, tile, lod0 };
  const { base, top } = levels(far[0]);
  const b = { ...far[0], h: top - base };
  const lod1 = buildLodGeometry([{ b, base, tx, tz }], undefined, true, iprRoof && new Map([[rec.id, info]]));
  return { rec, tile, lod0, lod1 };
}

// Paprsek proti líci a z rubu, s vyřazováním zadních stran. Za svislou
// výplní má být krytina výš než těžiště, před ní níž nebo volno.
function sides(g, surface, details) {
  const planes = surface.map(t => t.map(p => new Vector3(...p)));
  const result = {
    triangles: surface.length, peak: Math.max(...surface.flat().map(p => p[1])) + datum,
    projectedSum: surface.reduce((sum, t) => sum + roofNormal(t)[1] / 2, 0),
    count: 0, reversed: 0, uncertain: [],
  };
  // Za stěnami a štíty následují desky a detaily. Kontrola hranice v hotovém indexu.
  const end = g.index.length - 3 * (surface.length + details.length);
  assert.ok(g.normal[g.index[end] * 3 + 1] > 0);
  for (let i = 0; i < end; i += 3) {
    const tri = Array.from(g.index.subarray(i, i + 3), k => new Vector3().fromArray(g.position, k * 3));
    if (tri.some(v => v.y < roof.eave - 1e-4)) continue;
    const n = new Vector3().fromArray(g.normal, 3 * g.index[i]);
    assert.equal(n.y, 0);
    const mid = tri.reduce((p, v) => p.add(v), new Vector3()).divideScalar(3);
    result.count++;
    for (const sign of [1, -1]) {
      const probe = mid.clone().addScaledVector(n, sign * 0.002);
      const ray = new Ray(probe, n.clone().multiplyScalar(-sign));
      if (!!ray.intersectTriangle(...tri, true, new Vector3()) !== (sign === 1)) result.reversed++;
      const down = new Ray(probe.clone().setY(100), new Vector3(0, -1, 0));
      const high = planes.some(t => down.intersectTriangle(...t, true, new Vector3())?.y > mid.y);
      if (high !== (sign < 0)) result.uncertain.push({ point: mid.toArray(), sign });
    }
  }
  assert.ok(result.count > 0);
  assert.equal(result.reversed, 0);
  return result;
}

const block = local.filter(r => r.tile === target && rejected.some(b => b.id === r.rec.id));
const around = local.filter(r => !block.includes(r) && block.some(b => partyWalls([b, r]).length));
const fallback = [...block, ...around].map(r => mesh(r));
const measured = mesh(block.find(r => r.rec === hospital.rec), roof);
const trial = fallback.map(r => r.rec === hospital.rec ? measured : r);
const walls = group => partyWalls(group, datum).filter(w => w.pair.some(p => p.tile === target));
const baseline = walls(fallback), diagnostic = walls(trial);
for (const rows of [baseline, diagnostic]) {
  const edge = rows.find(w => w.pair.some(p => p.id === 498020003 && p.tile === tileFile(-1, -1)));
  assert.ok(edge?.exact && Math.abs(edge.length - 8.13019) < 0.001);
  assert.equal(rows.length, 6);
  assert.equal(rows.filter(w => !w.exact).length, 4);
  const wall = rows.find(w => w.pair.some(p => p.id === 498020001));
  assert.ok(wall?.exact && wall.lod0.some(s => s.state === 'krytý'));
  assert.ok(wall.lod1.length && wall.lod1.every(s => s.state === 'neznámý'));
  for (const lod of ['lod0', 'lod1']) {
    assert.ok(edge[lod].length && edge[lod].every(s => s.state === 'krytý'));
    assert.ok(rows.filter(w => !w.exact).every(w => w[lod].length && w[lod].every(s => s.state === 'neznámý')));
  }
}
const lod0 = sides(measured.lod0, roof.near, roof.details);
const lod1 = sides(measured.lod1, roof.far, []);
console.log(JSON.stringify({ records: local.length, objects: objects.length, inventory, chapel: chapel.parts,
  hospital: hospital.parts, otherPart: matches[other].candidates, eave: roof.eave + datum, seam: roof.seamWidth,
  lod0, lod1, fallback: baseline, diagnostic }, null, 2));
