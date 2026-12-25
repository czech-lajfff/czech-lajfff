// npx vite-node tests/offline/bolzanova-konec.mjs --raw=/…/data-raw
// Datový podklad © IPR Praha, CC BY 4.0; obrysy © přispěvatelé OpenStreetMap,
// ODbL 1.0; terén © ČÚZK, CC BY 4.0. Viz docs/IPR-BOLZANOVA-KONEC.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { source } from '../../tools/ipr-3d/candidates/p1-vychod.mjs';
import { proposeGableEnd } from '../../tools/ipr-3d/gable-end.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const read = file => readFileSync(new URL('../../' + file, import.meta.url));
const data = file => read('public/data/' + file);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(data('world/pipeline.json')));
const terrain = decodeTerrain(data('terrain.bin')), datum = terrain.waterLevelAsl;
const far = decodeLod(data('world/lod.bin')).tiles;
const tile = file => decodeTile(data('world/' + file));
const raw = rawDirectory(process.argv.find(a => a.startsWith('--raw='))?.slice(6));
const archive = join(raw, source.file);
assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
const sheet = readShapeArchive(archive, source.stem, krovakBounds([900, -100, 1600, 600]));
const objects = prepareObjects(sheet, datum);
const target = tileFile(2, 0), east = tile(target);
const selection = [{ id: 30761520, iprId: 84471, slot: 30 }, { id: 30761519, iprId: 84400, slot: 31 }];
const pair = acceptedObjects(matchBuildings(east.buildings, objects, selection), objects);
assert.equal(pair.length, 2);
const encoded = encodeTiles(pair);
assert.deepEqual(encoded.map(t => t.file), [target]);
const [{ bytes }] = encoded;
assert.deepEqual(encodeTiles(pair)[0].bytes, bytes);
assert.equal(sha(bytes), '102ff45d3a0ea8786d8a59650e3228b40beb7852767b51f3664739cb9c232016');
const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, 2, 0);

const levels = rec => Array.from({ length: rec.p.length / 2 }, (_, i) =>
  sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
function place({ tx, tz, buildings }, id, faces) {
  const rec = buildings.find(b => b.id === id), h = levels(rec), base = Math.min(...h);
  const roof = faces && fitIprRoof(rec, faces, base);
  if (faces) assert.ok(roof);
  const coarse = roof ? rec : far.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === id);
  const heights = levels(coarse), low = Math.min(...heights);
  const b = { ...coarse, h: coarse.h + Math.max(...heights) - low };
  function meshes(iprRoof) {
    const info = { rec, base, top: rec.h + Math.max(...h), iprRoof };
    return [buildTileGeometry([info], () => false),
      buildLodGeometry([{ b, base: low, tx, tz }], undefined, true, roof ? new Map([[id, info]]) : undefined)];
  }
  const before = meshes(roof);
  const end = roof && proposeGableEnd(rec, roof);
  const next = end ? { ...roof, joins: [...roof.joins, end.near], farJoins: [...roof.farJoins, end.far] } : roof;
  if (end) assert.equal(proposeGableEnd(rec, next), null);
  const after = meshes(next);
  if (!end) assert.deepEqual(after, before);
  return { rec, roof, end, before, after };
}

// Kontroly: nic nepřidat ani před kvantováním, ani na sousední 1678.
for (const { id, slot } of selection) {
  assert.equal(place(east, id, pair.find(o => o.slot === slot).faces).end, null);
}
assert.equal(place(east, selection[0].id, decoded.get(30)).end, null);
const west = place(tile(tileFile(1, 0)), 274732141);
const house = place(east, selection[1].id, decoded.get(31));
assert.ok(house.end);

function triangles(mesh) {
  assert.ok(mesh.position instanceof Float32Array);
  return Array.from({ length: mesh.index.length / 3 }, (_, i) =>
    [0, 1, 2].map(j => new Vector3().fromArray(mesh.position, 3 * mesh.index[3 * i + j])));
}
const key = t => t.flatMap(p => p.toArray()).join(',');
const normal = ([a, b, c]) => b.clone().sub(a).cross(c.clone().sub(a));
function difference(lod) {
  const old = triangles(house.before[lod]);
  const extra = triangles(house.after[lod]).filter(t => {
    const i = old.findIndex(o => key(o) === key(t));
    if (i < 0) return true;
    old.splice(i, 1);
    return false;
  });
  assert.equal(old.length, 0);
  assert.equal(extra.length, 2);
  const { a, b, nx, nz } = lod ? house.end.far : house.end.near;
  const [u, v] = [a, b].map(p => new Vector3(...p.map(Math.fround)));
  const eave = Math.fround(house.roof.eave);
  const length = Math.hypot(u.x - v.x, u.z - v.z);
  const normals = extra.map(normal);
  const area = normals.reduce((s, n) => s + n.length() / 2, 0);
  const orientation = normals.map(n => n.normalize().dot(new Vector3(nx, 0, nz)));
  assert.ok(orientation.every(cos => cos > 0));
  assert.ok(Math.abs(area - length * ((u.y + v.y) / 2 - eave)) < 1e-12);
  // Horní hrana, obě svislice a úhlopříčka musí mít jediný protějšek
  // v opačném směru. Spodní průčelí má nedělenou hranu přes celý dům.
  const edges = ts => ts.flatMap(t => t.map((p, i) => [p, t[(i + 1) % 3]]));
  const all = edges(triangles(house.after[lod]));
  for (const [p, q] of edges(extra)) {
    if (p.y === eave && q.y === eave) continue;
    assert.equal(all.filter(([s, t]) => s.equals(p) && t.equals(q)).length, 1);
    assert.equal(all.filter(([s, t]) => s.equals(q) && t.equals(p)).length, 1);
  }
  return { length, area, orientation, normals, u, v };
}

// Paprsek jako v #655, ale počítat i vícenásobné zásahy a bez ořezu rubu.
function shoot(pair, seam, d, asl) {
  const [dx, dz] = seam.towardB;
  const at = i => seam.to[i] + (seam.from[i] - seam.to[i]) * d / seam.length;
  const center = new Vector3(at(0), asl - datum, at(1));
  const hits = [];
  for (const cull of [true, false]) for (const sign of [1, -1]) {
    const dir = new Vector3(dx * sign, 0, dz * sign);
    const ray = new Ray(center.clone().addScaledVector(dir, -.00012), dir);
    hits.push(pair.filter(t => ray.intersectTriangle(...t, cull, new Vector3())?.distanceTo(center) <= .00012).length);
  }
  return hits;
}

function section(i, j, fixed) {
  const buildings = [west, house].map((h, k) => ({ rec: h.rec, lod0: (fixed ? h.after : h.before)[k ? j : i] }));
  const seams = partyWalls(buildings, datum);
  assert.equal(seams.length, 1);
  const [seam] = seams;
  assert.ok(seam.exact);
  const parts = seam.lod0, open = parts.filter(s => s.state === 'otevřený');
  assert.ok(parts.every(s => ['krytý', 'otevřený'].includes(s.state)));
  assert.equal(open.length, fixed ? 0 : 1);
  const missing = open.reduce((s, p) => s + p.length, 0);
  const area = open.reduce((s, p) => s + p.length * (p.from.open + p.to.open) / 2, 0);
  if (!fixed) {
    assert.equal(open[0].to.s, seam.length);
    assert.equal(Math.round(missing * 1e6), 355);
  }
  const max = Math.max(...parts.flatMap(s => [s.from.step, s.to.step]));
  const pair = buildings.flatMap(b => triangles(b.lod0));
  const distances = [.00009, .00018, .00027, .001, .01];
  const rays = distances.map(d => {
    const hits = shoot(pair, seam, d, 220);
    assert.deepEqual(hits, fixed || d >= .001 ? [1, 0, 1, 1] : [0, 0, 0, 0]);
    return { d, hits };
  });
  return { length: seam.length, max, missing, area, rays };
}
const sections = {};
for (const i of [0, 1]) for (const j of [0, 1]) {
  const before = section(i, j, false), after = section(i, j, true);
  assert.equal(before.max, after.max);
  assert.equal(Math.round(after.max * 100), i ? 656 : 1162);
  sections['' + i + j] = { before, after };
}
const published = JSON.parse(read('src/data/iprBuildingTiles.json'));
const released = Object.entries(published).flatMap(([file, links]) => {
  const t = tile(file);
  const faces = decodeIprTile(Uint8Array.from(data('ipr-3d/' + file)).buffer, t.tx, t.tz);
  return links.map(({ id, slot }) => {
    const result = place(t, id, faces.get(slot));
    assert.equal(result.end, null);
    return { id, lods: result.after.map(g => sha(triangles(g).map(key).join(';'))) };
  });
});
assert.ok(released.length >= 17);
console.log(JSON.stringify({ pipeline, input: source.sha256, tile: sha(bytes),
  added: [0, 1].map(difference), sections, released }, null, 2));
