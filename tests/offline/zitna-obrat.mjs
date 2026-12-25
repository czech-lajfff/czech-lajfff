// Část #550. npx vite-node tests/offline/zitna-obrat.mjs --raw=/…
// Datový podklad © IPR Praha, terén © ČÚZK (CC BY 4.0), © přispěvatelé OpenStreetMap (ODbL).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry.ts';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { fitIprRoof } from '../../src/world/iprRoof.ts';
import { isHiddenBuilding } from '../../src/world/landmarkRules.ts';
import { batch, probe } from '../../tools/ipr-3d/candidates/p1-jih-1.mjs';
import { inRing } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { alignNode, center, contacts, coverageChange, measure, otherDiagonal, overlaps, physical, trace } from '../../tools/ipr-3d/zitna-flip.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function read(path, hash) {
  const bytes = readFileSync('public/data/' + path);
  assert.equal(sha(bytes), hash, path);
  return bytes;
}
const terrain = decodeTerrain(read('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const lod = decodeLod(read('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'));
const tile = decodeTile(read('world/t_1_2.bin', 'e5728cb1eb185a92fe035e402a2e2f9ef3baacf54f05066bcb0eb9da093c2770'));
const { tx, tz } = tile;
const rec = tile.buildings.find(o => o.id === probe.id);
const block = lod.tiles.find(t => t.tx === tx && t.tz === tz).buildings.find(o => o.id === probe.id);
assert.ok(rec && block && !isHiddenBuilding(rec) && !isHiddenBuilding(block));
const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2 * i], rec.p[2 * i + 1]]);
const height = (x, z) => sampleHeight(terrain, x, z);
const ys = ring.map(p => height(...p)), base = Math.min(...ys);

const raw = process.argv.find(s => s.startsWith('--raw='))?.slice(6);
const zip = join(rawDirectory(raw), 'BD3_Prah_6-2_shp.zip');
const archive = await fileDigest(zip);
assert.equal(archive.sha256, '39263bb2471c940f33f6d5bab6f710ccf3b7e1fe6af7908bedc029753cc73732');
const shapes = readShapeArchive(zip, batch.stem, krovakBounds(batch.bounds));
const objects = prepareObjects(shapes, terrain.waterLevelAsl);
const matches = matchBuildings(tile.buildings, objects, [{ ...probe, slot: 100 }]);
const selected = acceptedObjects(matches, objects);
assert.deepEqual(selected.map(o => o.id), [99401]);
const source = selected[0].faces;
const files = encodeTiles(selected);
assert.equal(files.length, 1);
const bytes = files[0].bytes, iprHash = sha(bytes);
assert.equal(iprHash, '199790440349744cb76591c5e6eecc71dd6430729af5e2083d4fccf9ec3ebe62');
const ipr = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(100);
assert.deepEqual(ipr[0].points, source[0].points.map(p => p.map(v => Math.round(v * 10) / 10)));
assert.deepEqual(ipr[0].points[1], [592.3, 60, 1121.7]);
assert.deepEqual(ring[3], [Math.fround(592.3), Math.fround(1121.7)]);

function build(faces) {
  const iprRoof = fitIprRoof(rec, faces, base);
  assert.ok(iprRoof);
  const info = { rec, base, top: Math.max(...ys) + rec.h, iprRoof };
  return [
    { g: buildTileGeometry([info], isHiddenBuilding), surface: iprRoof.near },
    { g: buildLodGeometry([{ b: block, base, tx, tz }], height, true, new Map([[rec.id, info]])), surface: iprRoof.far },
  ];
}

const up = [0, 1, 0];
const ids = hits => hits.map(row => row.map(h => h.face));
const single = i => [[i], [], [i], [i]];
const empty = [[], [], [], []];
const numbered = triangles => triangles.map((points, face) => ({ face, points }));
const digest = g => ['position', 'index', 'normal', 'extra', 'color'].map(k => sha(g[k]));

function stations(stages, point) {
  assert.ok(inRing([point[0], point[2]], ring));
  const [[x, z], [u, v]] = ring.slice(2, 4);
  const inside = ((point[2] - z) * (u - x) - (point[0] - x) * (v - z)) / Math.hypot(u - x, v - z);
  assert.ok(inside > 0);
  return { point, inside, ...Object.fromEntries(Object.entries(stages).map(([name, mesh]) => [name, {
    vertical: trace(mesh, point, up, 30),
    north: trace(mesh, point, [0, 1, -1], .1),
    south: trace(mesh, point, [0, 1, 1], .1),
  }])) };
}

function inspect({ g, surface }, aligned, level) {
  const before = digest(g), mesh = physical(g), snap = physical(aligned.g);
  assert.equal(mesh.length, 96);
  assert.equal(snap.length, 90);
  const clipped = numbered(surface), patch = measure(surface[1]), target = mesh[70];
  const rounded = measure(target.points);
  assert.deepEqual(target.indices, [143, 144, 145]);
  assert.deepEqual(mesh[71].indices, [146, 147, 148]);
  // Ověřit původ všech tří částí desky ve stejné rovině IPR3, ne jen pořadí.
  const plate = [{ face: 0, points: ipr[0].points }];
  const { normal } = measure(ipr[0].points);
  const distance = p => normal.reduce((sum, n, k) => sum + n * (p[k] - ipr[0].points[0][k]), 0);
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(mesh[69 + i].points, surface[i].map(p => p.map(Math.fround)));
    for (const p of surface[i]) assert.ok(Math.abs(distance(p)) < 1e-10);
    const hits = trace(plate, center(surface[i]), up, 1e-8);
    assert.deepEqual(ids(hits), [[], [0], [0], [0]]);
    assert.ok(Math.abs(hits[2][0].offset) < 1e-10);
  }
  assert.ok(patch.projected > .000161 && patch.projected < .000162);
  assert.ok(rounded.projected < 0 && rounded.area > 0);
  const stored = target.indices.map(i => Array.from(g.normal.subarray(3 * i, 3 * i + 3)));
  for (const n of stored) assert.deepEqual(n, patch.normal.map(Math.fround));
  const angle = Math.acos(rounded.normal.reduce((s, v, i) => s + v * patch.normal[i], 0)) * 180 / Math.PI;

  const diagonal = otherDiagonal(g, 70);
  const [a, b, c] = target.points, d = mesh[71].points[2];
  const edges = {};
  for (const [name, p, q, neighbour] of [
    ['AB', a, b, 71], ['BC', b, c, 33], ['CA', c, a, 31], ['AD', a, d, 69], ['DB', d, b, 35],
  ]) {
    const original = contacts(mesh, p, q), changed = contacts(diagonal, p, q);
    assert.equal(original.length, 2);
    assert.equal(original.filter(e => e.forward).length, 1);
    const opposite = original.find(e => !e.forward);
    assert.equal(opposite.face, neighbour);
    if (name === 'AB') assert.deepEqual(changed, []);
    else {
      assert.equal(changed.length, 2);
      assert.deepEqual(changed.filter(e => !e.forward), [opposite]);
    }
    assert.deepEqual(contacts(snap, p, q), []);
    edges[name] = { original, changed };
  }
  edges.CD = contacts(diagonal, c, d);
  assert.deepEqual(edges.CD.map(e => [e.face, e.forward]), [[70, true], [71, false]]);
  assert.deepEqual(snap[65].points[0], [b[0], 60, b[2]]);
  edges.aligned = contacts(snap, snap[65].points[0], a);
  assert.deepEqual(edges.aligned.map(e => [e.face, e.forward]), [[31, false], [65, true]]);
  const eaves = [mesh, snap].map(m => m[5].points[2][1]);
  assert.deepEqual(eaves, [59.96589660644531, 59.96590042114258]);
  const coverage = { snap: coverageChange(mesh, snap, ring), diagonal: coverageChange(mesh, diagonal, ring) };
  assert.equal(coverage.snap.lostInside, 0);
  assert.equal(coverage.snap.added, 0);
  assert.deepEqual(coverage.diagonal, { lost: -rounded.projected, lostInside: -rounded.projected, added: 0 });
  const intersections = [mesh, snap, diagonal].map(overlaps);
  assert.deepEqual(intersections, [[{ faces: [70, 71], area: -rounded.projected }], [], []]);

  const stages = {
    source: numbered(source.map(f => f.points)), ipr: numbered(ipr.map(f => f.points)), clipped, mesh, snap, diagonal,
  };
  const old = stations(stages, center(patch.points));
  assert.deepEqual(ids(old.clipped.vertical), single(1));
  assert.deepEqual(ids(old.mesh.vertical), single(71));
  assert.deepEqual(ids(old.diagonal.vertical), single(71));
  const p = center(target.points);
  const tests = [p, ...target.points.map(q => center([p, q]))].map(point => {
    const rays = stations(stages, point);
    assert.deepEqual(ids(rays.mesh.vertical), [[71], [70], [71, 70], [70, 71]]);
    assert.deepEqual(ids(rays.mesh.north), single(70));
    assert.deepEqual(ids(rays.mesh.south), [[71], [70], [71, 70], [70, 71]]);
    assert.deepEqual(ids(rays.snap.vertical), single(65));
    assert.deepEqual(ids(rays.diagonal.vertical), empty);
    assert.deepEqual(ids(rays.diagonal.north), single(71));
    assert.deepEqual(ids(rays.diagonal.south), empty);
    const alongNormal = faces => trace(faces, point, rounded.normal, 1e-6);
    const perpendicular = { mesh: alongNormal(mesh), removed: alongNormal(mesh.filter(t => t.face !== 70)),
      snap: alongNormal(snap), diagonal: alongNormal(diagonal) };
    assert.deepEqual(ids(perpendicular.mesh), single(70));
    assert.deepEqual(ids(perpendicular.removed), empty);
    assert.deepEqual(ids(perpendicular.diagonal), empty);
    return { ...rays, perpendicular };
  });
  for (const axis of ['vertical', 'north', 'south']) {
    for (const name of ['source', 'ipr']) assert.deepEqual(ids(tests[0][name][axis]), [[], [0], [0], [0]]);
    assert.deepEqual(ids(tests[0].clipped[axis]), single(1));
  }
  assert.deepEqual(tests.map(t => ids(t.perpendicular.snap)), [empty, empty, empty, single(31)]);
  assert.deepEqual(ids(tests[0].snap.north), single(65));
  assert.deepEqual(ids(tests[0].snap.south), empty);
  assert.deepEqual(digest(g), before);
  return { level, before, patch, rounded, stored, angle, edges, eaves, coverage, intersections, old, tests,
    original: mesh.slice(69, 72), snap: snap[65], diagonal: diagonal.slice(70, 72) };
}

const original = build(ipr), aligned = build(alignNode(ipr, ...ring[3]));
const levels = original.map((item, i) => inspect(item, aligned[i], i));
console.log(JSON.stringify({ archive, iprHash, probe, dates: selected[0].dates, datum: terrain.waterLevelAsl,
  source: measure(source[0].points), ipr: measure(ipr[0].points), levels }, null, 2));
