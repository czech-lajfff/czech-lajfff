// Jen v pracovní kopii, bez zápisu do hry. Vstupy viz docs/IPR-p1-ostrovy-jih.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, probe, rejected, unmatched } from '../../tools/ipr-3d/candidates/p1-ostrovy-jih.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const { IPR_MC, IPR_SHEETS, IPR_SLOT } = process.env;
assert.ok(IPR_MC && IPR_SHEETS && IPR_SLOT, 'Zadejte hranici, adresář s listy a místní slot sondy.');
assert.equal((await fileDigest(IPR_MC)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const mc = JSON.parse(readFileSync(IPR_MC)).features.find(f => f.properties.kod_mc === 500054);
const [outer, ...holes] = mc.geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const [tx, tz] = batch.tile;
const file = tileFile(tx, tz);
const read = f => readFileSync(new URL('../../public/data/' + f, import.meta.url));
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const far = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);

const local = [], occurrences = new Map();
for (const tile of readdirSync(new URL('../../public/data/world/', import.meta.url)).filter(n => n.startsWith('t_')).sort()) {
  for (const rec of decodeTile(read('world/' + tile)).buildings) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    const [x, z, u, v] = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    if (x > -400 || u < -1100 || z > 1600 || v < 900) continue;
    const c = [(x + u) / 2, (z + v) / 2];
    local.push({ rec, tile, target: tile === file && inRing(c, outer) && !holes.some(r => inRing(c, r)) });
  }
}
const targets = local.filter(b => b.target);
assert.equal(local.length, 336);
const decisions = [...rejected, ...unmatched];
assert.deepEqual(targets.map(b => b.rec.id).sort(), decisions.map(b => b.id).sort());
assert.deepEqual(candidates, []);

const catalog = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const source = [];
for (const sheet of ['57-1', '57-2']) {
  const { name, bytes, sha256 } = catalog.sheets.find(s => s.sheet === sheet);
  const zip = join(IPR_SHEETS, name + '.zip');
  assert.deepEqual(await fileDigest(zip), { bytes, sha256 });
  const stem = 'Prah7' + sheet.at(-1);
  const faces = readShapeArchive(zip, 'BD3_' + stem, krovakBounds(batch.bounds));
  assert.ok(faces.length && faces.every(f => f.sheet === stem));
  for (const face of faces) source.push(face);
}
const objects = prepareObjects(source, datum);
assert.equal(objects.length, 828);
// Pořadí namísto ID: ani více částí téhož souseda nesmí při kontrole nároků splynout.
const records = local.map(({ rec }, i) => ({ ...rec, id: i + 1 }));
const rows = matchBuildings(records, objects, records);
const accepted = acceptedObjects(rows, objects);
const levels = b => {
  const y = pairs(b.p).map(([x, z]) => sampleHeight(terrain, x, z));
  return { base: Math.min(...y), top: Math.max(...y) + b.h };
};
const matches = [];
for (const b of targets) {
  const { rec } = b;
  const row = rows[local.indexOf(b)];
  assert.equal(occurrences.get(rec.id), 1);
  assert.equal(row.candidates[0]?.id, decisions.find(r => r.id === rec.id).iprId);
  if (row.status === 'accepted') matches.push(rec.id);
  const { base, top } = levels(rec);
  console.log(rec.id, row.status, row.candidates[0]?.iou ?? 0, row.candidates[0]?.offset,
    multiArea(asPolygon(pairs(rec.p))), datum + base, datum + top - rec.h, datum + top);
}
assert.deepEqual(matches.sort(), [probe.id, 574697893].sort());
assert.deepEqual(targets.filter(b => isHiddenBuilding(b.rec)).map(b => b.rec.id).sort(), [574421394, 574697893]);
const tower = targets.find(b => b.rec.id === 574697893).rec;
assert.equal(fitIprRoof(tower, accepted.find(o => o.id === 97037).faces, levels(tower).base), null);

// Kontrola obou úlomků v paměti. Produkční registr jeden objekt ve dvou souborech nepovoluje.
const gazebo = targets.find(b => b.rec.id === probe.id).rec;
const object = accepted.find(o => o.id === probe.iprId);
assert.ok(fitIprRoof(gazebo, object.faces, levels(gazebo).base));
const slot = Number(IPR_SLOT);
const tiles = encodeTiles([{ ...object, slot }]);
assert.deepEqual(tiles.map(t => t.file), [tileFile(tx, tz - 1), file]);
const fragments = tiles.map(t => {
  console.log(t.file, t.vertices, t.triangles, t.bytes.length, gzipSync(t.bytes, { level: 9 }).length,
    createHash('sha256').update(t.bytes).digest('hex'));
  const faces = decodeIprTile(Uint8Array.from(t.bytes).buffer, t.tx, t.tz).get(slot);
  assert.equal(faces.length, t.triangles);
  return faces;
});
const cut = faces => new Set(faces.flatMap(f => f.points).filter(p => p[2] === 1000).map(p => p.join()));
assert.equal(cut(fragments[0]).size, 4);
assert.deepEqual(cut(fragments[0]), cut(fragments[1]));
assert.equal(fitIprRoof(gazebo, fragments[0], levels(gazebo).base), null);
const south = fitIprRoof(gazebo, fragments[1], levels(gazebo).base);
assert.ok(south && Math.abs(south.seamWidth - 1.8) < 0.001);
const roof = fitIprRoof(gazebo, fragments.flat(), levels(gazebo).base);
assert.ok(roof && roof.seamWidth < 1.68);

for (const b of targets.filter(b => !isHiddenBuilding(b.rec))) {
  const { rec } = b;
  const info = { rec, ...levels(rec), iprRoof: rec === gazebo ? roof : undefined };
  b.lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod = far.buildings.find(r => r.id === rec.id);
  assert.ok(lod && !isHiddenBuilding(lod));
  const { base, top } = levels(lod);
  b.lod1 = buildLodGeometry([{ b: { ...lod, h: top - base }, base, tx, tz }], undefined, true,
    info.iprRoof && new Map([[rec.id, info]]));
  assert.ok(b.lod0 && b.lod1);
}

// Na původních hranách OSM, i přes hranici dlaždice. Chybějící profil není shoda.
const walls = partyWalls(local, datum).filter(w => w.pair.some(p => decisions.some(d => p.id === d.id)));
assert.equal(walls.length, 6);
assert.ok(walls.every(w => w.pair.every(p => p.tile === file && p.id !== probe.id)));
const exact = walls.filter(w => w.exact);
assert.equal(exact.length, 3);
for (const w of exact) {
  assert.ok(w.lod0.length && w.lod0.every(s => s.state === 'krytý'));
  assert.ok(w.lod1.length && w.lod1.every(s => s.state === 'neznámý'));
  console.log(w.pair.map(p => p.id), w.length, Math.max(...w.lod0.flatMap(s => [s.from.step, s.to.step])));
}

// Osmiboký altán nemá dvůr ani vnitřní stupeň. Líc musí mířit ven z půdorysu.
const footprint = asPolygon(pairs(gazebo.p));
const placed = targets.find(b => b.rec === gazebo);
for (const [lod, surface] of [['lod0', roof.near], ['lod1', roof.far]]) {
  const mesh = placed[lod];
  assert.equal(surface.length, 29);
  const union = polygon.union(...surface.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
  assert.ok(multiArea(polygon.xor(footprint, union)) < 0.01);
  assert.ok(Math.abs(surface.reduce((n, t) => n + roofNormal(t)[1] / 2, 0) - multiArea(footprint)) < 0.01);
  let sides = 0;
  for (let i = 0; i < mesh.index.length; i += 3) {
    const tri = Array.from(mesh.index.subarray(i, i + 3), v => new Vector3().fromArray(mesh.position, 3 * v));
    const n = new Vector3().fromArray(mesh.normal, 3 * mesh.index[i]);
    if (Math.abs(n.y) > 0.001 || tri.some(p => p.y < roof.eave - 1e-4)) continue;
    const mid = tri[0].clone().add(tri[1]).add(tri[2]).divideScalar(3);
    for (const sign of [-1, 1]) {
      const start = mid.clone().addScaledVector(n, sign * 0.002);
      assert.equal(inRing([start.x, start.z], footprint[0][0]), sign === -1);
      const ray = new Ray(start, n.clone().multiplyScalar(-sign));
      assert.equal(!!ray.intersectTriangle(...tri, true, new Vector3()), sign === 1);
    }
    sides++;
  }
  assert.equal(sides, 16);

  // Stejný řez i uvnitř jedné střechy. Hranami jsou zde průměty desek
  // ve Float32 jako v indexované síti, nikoli hranice dalších budov.
  const plates = surface.map((tri, id) => ({
    rec: { id, p: Float32Array.from(tri.flatMap(([x, , z]) => [x, z])) }, tile: file, [lod]: mesh,
  }));
  const edges = partyWalls(plates, datum).filter(w => w.exact);
  assert.equal(edges.length, 36);
  assert.ok(edges.every(w => w[lod].length && w[lod].every(s => s.state === 'shoda')));
  console.log(lod, surface.length, sides, roof.eave + datum, Math.max(...surface.flat().map(p => p[1])) + datum);
}
