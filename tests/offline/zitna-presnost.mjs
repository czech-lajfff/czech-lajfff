// Část #550. npx vite-node tests/offline/zitna-presnost.mjs --raw=/… [--s-659]
// Datový podklad © IPR Praha, terén © ČÚZK (CC BY 4.0), © přispěvatelé OpenStreetMap (ODbL).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry.ts';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { fitIprRoof } from '../../src/world/iprRoof.ts';
import { isHiddenBuilding } from '../../src/world/landmarkRules.ts';
import { batch, probe } from '../../tools/ipr-3d/candidates/p1-jih-1.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { correctCollapsedNormals, indexedFaces, measure } from '../../tools/ipr-3d/zitna-precision.mjs';

const raw = process.argv.find(s => s.startsWith('--raw='))?.slice(6);
const fixed = process.argv.includes('--s-659');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = (file, hash) => {
  const bytes = readFileSync('public/data/' + file);
  assert.equal(sha(bytes), hash, file);
  return bytes;
};
const terrain = decodeTerrain(read('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const height = (x, z) => sampleHeight(terrain, x, z);
const lod = decodeLod(read('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'));
const digest = g => ['position', 'index', 'normal', 'extra', 'color'].map(k => sha(g[k]));

function meshes({ tx, tz, buildings }, id, faces) {
  const rec = buildings.find(b => b.id === id);
  const b = lod.tiles.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === id);
  assert.ok(rec && b && !isHiddenBuilding(rec) && !isHiddenBuilding(b));
  const ys = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...ys), iprRoof = fitIprRoof(rec, faces, base);
  assert.ok(iprRoof);
  const info = { rec, base, top: Math.max(...ys) + rec.h, iprRoof };
  // Větev replacement v LOD1 používá plný obrys a patu z info.
  const near = buildTileGeometry([info], isHiddenBuilding);
  const far = buildLodGeometry([{ b, base, tx, tz }], height, true, new Map([[id, info]]));
  return [[near, iprRoof.near], [far, iprRoof.far]];
}

// Paprsek z každé strany jen po protější bod úsečky. Nikdy nezapočítat
// např. protější zeď za otvorem. Pořadí: líc, rub, totéž bez ořezu.
function rays(faces, center, direction, radius) {
  return [true, false].flatMap(cull => [1, -1].map(sign => {
    const ray = new Ray(center.clone().addScaledVector(direction, sign * radius),
      direction.clone().multiplyScalar(-sign));
    return faces.flatMap(({ face, points }) => {
      const hit = ray.intersectTriangle(...points.map(p => new Vector3(...p)), cull, new Vector3());
      return hit && hit.distanceTo(center) < radius ? [{ face, point: hit.toArray() }] : [];
    });
  }));
}
const ids = hits => hits.map(row => row.map(h => h.face));
const closed = face => [[face], [], [face], [face]];
const open = [[], [], [], []];
const up = new Vector3(0, 1, 0);
const centerOf = points => points.reduce((v, p) => v.add(new Vector3(...p)), new Vector3()).divideScalar(points.length);

function checkSide(faces, face, radius) {
  const { points, indices } = faces[face];
  const { area, normal, projected } = measure(points);
  assert.equal(Math.abs(projected), 0);
  const center = centerOf(points), axis = new Vector3(...normal);
  const without = faces.filter(t => t.face !== face);
  const probes = [center, ...points.map(p => center.clone().lerp(new Vector3(...p), .5))].map(p => {
    const full = rays(faces, p, axis, radius), removed = rays(without, p, axis, radius);
    assert.deepEqual(ids(full), closed(face));
    assert.deepEqual(ids(removed), open);
    return { point: p.toArray(), full, removed };
  });
  return { face, indices, points, area, normal, radius, probes };
}

function checkCorner(g, item, connected) {
  const faces = indexedFaces(g), { face, before, after } = item;
  const center = centerOf(after.points), axis = new Vector3(...after.normal);
  const side = checkSide(faces, face, 1e-6);
  // Původní těžiště a dvě stanice 1 µm na každou stranu od nové hrany.
  const vertical = [centerOf(before.points), ...[-1, 1].map(s => center.clone().addScaledVector(axis, s * 1e-6))]
    .map(p => rays(faces, p, up, .1));
  const [left, right] = connected ? [74, 91] : [72, 88];
  assert.deepEqual(vertical.map(ids), [closed(right), closed(left), closed(right)]);
  // Přímo na hraně: protilehlá deska má tytéž x/z, v main LOD1 nikoli y.
  const [a, b, c] = after.points;
  const opposite = [c, b].map(([x, , z]) => faces[right].points.find(p => p[0] === x && p[2] === z));
  const delta = opposite.map((p, i) => p[1] - [c, b][i][1]);
  // V půli délky a v půli výšky mezi AB a protější deskou.
  const gap = centerOf([a, b, ...opposite]);
  const across = rays(faces, gap, axis, connected ? 1e-6 : .001);
  if (connected) {
    assert.deepEqual(delta, [0, 0]);
    assert.deepEqual(ids(across), closed(face));
    assert.ok(a[1] > c[1] && vertical[1][0][0].point[1] > center.y && vertical[2][0][0].point[1] < center.y);
  } else {
    assert.ok(delta[0] > .055 && delta[1] < -.044);
    assert.deepEqual(ids(across), open);
  }
  return { side, vertical, opposite: faces[right], delta, gap: gap.toArray(), across };
}

function inspect([g, surface], level) {
  const connected = !level || fixed;
  const { geometry, cases } = correctCollapsedNormals(g, surface);
  assert.deepEqual(cases.map(t => t.result), connected ? ['obrat', 'oprava normály'] : ['nedoložený styk', 'obrat', 'obrat']);
  const item = cases.find(t => t.after.projected === 0);
  assert.equal(item.face, connected ? 72 : 67);
  assert.ok(item.before.projected > 0 && item.after.projected === 0 && item.after.area > 0);
  assert.deepEqual(item.indices, connected ? [149, 150, 151] : [136, 137, 138]);
  if (connected) assert.deepEqual(item.edges.map(e => e[0].face), [74, 91, 42]);
  const changed = Array.from(g.normal.keys()).filter(i => g.normal[i] !== geometry.normal[i]);
  assert.deepEqual(changed, connected ? item.indices.flatMap(i => [3 * i, 3 * i + 1, 3 * i + 2]) : []);
  assert.deepEqual(geometry, { ...g, normal: geometry.normal });
  const corrected = item.indices.map(i => Array.from(geometry.normal.slice(3 * i, 3 * i + 3)));
  if (connected) for (const n of corrected) assert.deepEqual(n, item.after.normal.map(Math.fround));
  const original = rays(surface.map((points, face) => ({ face, points })), centerOf(item.before.points), up, .1);
  assert.deepEqual(ids(original), closed(item.source));
  const corner = checkCorner(g, item, connected);
  assert.deepEqual(checkCorner(geometry, item, connected), corner);
  const wall = connected ? 68 : 66;
  const side637 = checkSide(indexedFaces(g), wall, .001);
  assert.ok(Math.abs(side637.area - 1.206) < .001 && side637.normal[0] < -.99);
  assert.deepEqual(checkSide(indexedFaces(geometry), wall, .001), side637);
  return { level, triangles: g.index.length / 3, cases, corrected, original, corner, side637, before: digest(g), after: digest(geometry) };
}

async function zitna() {
  const archive = join(rawDirectory(raw), 'BD3_Prah_6-2_shp.zip');
  assert.equal((await fileDigest(archive)).sha256, '39263bb2471c940f33f6d5bab6f710ccf3b7e1fe6af7908bedc029753cc73732');
  const tile = decodeTile(read('world/t_1_2.bin', 'e5728cb1eb185a92fe035e402a2e2f9ef3baacf54f05066bcb0eb9da093c2770'));
  const shapes = readShapeArchive(archive, batch.stem, krovakBounds(batch.bounds));
  const objects = prepareObjects(shapes, terrain.waterLevelAsl);
  const selected = [{ ...probe, slot: 100 }];
  const accepted = acceptedObjects(matchBuildings(tile.buildings, objects, selected), objects);
  assert.deepEqual(accepted.map(o => o.id), [probe.iprId]);
  const files = encodeTiles(accepted);
  assert.equal(files.length, 1);
  const [file] = files;
  assert.equal(sha(file.bytes), '199790440349744cb76591c5e6eecc71dd6430729af5e2083d4fccf9ec3ebe62');
  const faces = decodeIprTile(Uint8Array.from(file.bytes).buffer, ...batch.tile);
  return meshes(tile, probe.id, faces.get(100)).map(inspect);
}

function published() {
  const catalog = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
  const manifest = JSON.parse(readFileSync('public/data/ipr-3d/manifest.json'));
  const links = JSON.parse(readFileSync('public/data/ipr-3d/osm-links.json'));
  // Pilot a D1–D4 musí zůstat zastoupené i po vydání dalších dávek.
  const baseline = {
    't_-4_-1.bin': [6336726, 182671154, 182671142, 182671150, 182671133, 2432482],
    't_-3_-1.bin': [6370818, 142216551, 142216544],
    't_-3_0.bin': [30325718, 5651355, 30325726],
    't_-2_0.bin': [30787754, 30787752, 30787756],
    't_-1_0.bin': [30279218, 30279217],
  };
  const reports = [];
  for (const [file, entries] of Object.entries(catalog)) {
    const tile = decodeTile(read('world/' + file, links.sources['world/' + file]));
    assert.equal(tileFile(tile.tx, tile.tz), file);
    const bytes = read('ipr-3d/' + file, manifest.tiles.find(t => t.file === file).sha256);
    const faces = decodeIprTile(Uint8Array.from(bytes).buffer, tile.tx, tile.tz);
    const roofs = bindIprBuildingTile(faces, new Map(entries.map(e => [e.slot, e.id])), links.buildings);
    assert.ok(roofs, file);
    assert.deepEqual([...roofs.keys()].sort((a, b) => a - b),
      entries.map(e => e.id).sort((a, b) => a - b), file);
    for (const [id, triangles] of roofs) {
      const levels = meshes(tile, id, triangles).map(([g, surface]) => {
        const before = digest(g);
        const { geometry, cases } = correctCollapsedNormals(g, surface);
        assert.deepEqual(geometry, g);
        assert.deepEqual(digest(geometry), before);
        return { triangles: g.index.length / 3, before, findings: cases.map(t => t.result) };
      });
      reports.push({ file, id, levels });
    }
  }
  assert.equal(new Set(reports.map(t => t.id)).size, reports.length);
  for (const [file, ids] of Object.entries(baseline)) {
    const original = reports.filter(t => t.file === file && ids.includes(t.id));
    assert.deepEqual(original.map(t => t.id), ids, file);
  }
  return reports;
}

console.log(JSON.stringify({ fixed, zitna: await zitna(), published: published() }, null, 2));
