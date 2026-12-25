// Jen v pracovní kopii: npx vite-node tests/offline/p1-vychod-sever.mjs --raw=/…/data-raw
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { TILE_SIZE, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, excluded, source } from '../../tools/ipr-3d/candidates/p1-vychod-sever.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const raw = rawDirectory(process.argv.find(arg => arg.startsWith('--raw='))?.slice(6));
const archive = join(raw, source.file);
assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
const data = new URL('../../public/data/', import.meta.url);
const world = new URL('world/', data);
const terrain = decodeTerrain(readFileSync(new URL('terrain.bin', data)));
const faces = readShapeArchive(archive, batch.stem, krovakBounds(batch.bounds));
assert.deepEqual(new Set(faces.map(f => f.sheet)), new Set(['Prah61']));
const objects = prepareObjects(faces, terrain.waterLevelAsl);
const target = tileFile(...batch.tile);
const [x0, z0, x1, z1] = batch.bounds;

// Zachovat i konkurenční nároky v lemu a různé části se stejným OSM ID.
const local = [], occurrences = new Map();
for (const file of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  for (const [index, rec] of decodeTile(readFileSync(new URL(file, world))).buildings.entries()) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    if (Math.min(...xs) <= x1 && Math.max(...xs) >= x0 && Math.min(...zs) <= z1 && Math.max(...zs) >= z0) {
      local.push({ file, index, rec });
    }
  }
}
assert.equal(local.length, 520);
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1, slot: i + 1 }));
const matches = matchBuildings(input, objects, input);
const accepted = acceptedObjects(matches, objects);
const bySlot = new Map(accepted.map(o => [o.slot, o]));
const inventory = local.flatMap(({ file, index, rec }, i) => {
  if (file !== target) return [];
  const { status, reason, candidates: scores } = matches[i];
  const object = bySlot.get(i + 1);
  const review = object && inspect(rec, object);
  const proposed = candidates.some(c => c.id === rec.id);
  const exclude = excluded.find(c => c.id === rec.id)?.exclude;
  return [{ index, id: rec.id, hidden: isHiddenBuilding(rec), proposed, exclude, status, reason, scores, review }];
});
assert.equal(inventory.length, 273);
assert.equal(inventory.filter(r => r.status === 'accepted').length, 187);
assert.deepEqual(inventory.filter(r => r.hidden).map(r => r.id).sort(), [482524693, 482524694, 482524695]);
for (const { id, iprId } of excluded) {
  const row = inventory.find(r => r.id === id);
  assert.ok(row?.exclude && !row.proposed, String(id));
  if (iprId === undefined) assert.ok(row.hidden, String(id));
  else assert.equal(row.scores[0]?.id, iprId, String(id));
}

// Zkouška nad skutečnými indexy. Nulová polovina klínu není důkaz orientace druhé.
function gables({ position, normal, index }, eave) {
  let count = 0, reversed = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (n.y !== 0) continue;
    const tri = [0, 1, 2].map(j => new Vector3().fromArray(position, 3 * index[i + j]));
    const [a, b, c] = tri;
    if (Math.max(a.y, b.y, c.y) <= Math.fround(eave)) continue;
    if (!b.clone().sub(a).cross(c.clone().sub(a)).lengthSq()) continue;
    const mid = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    const hit = sign => new Ray(mid.clone().addScaledVector(n, sign * 0.01), n.clone().multiplyScalar(-sign))
      .intersectTriangle(a, b, c, true, new Vector3());
    if (!hit(1) || hit(-1)) reversed++;
    count++;
  }
  return { count, reversed };
}

function pairs(p) {
  return Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
}

function coverage(footprint, tris) {
  const patches = tris.map(t => asPolygon(t.map(([x, , z]) => [x, z])));
  const covered = polygon.union(...patches);
  return {
    missing: multiArea(polygon.difference(footprint, covered)),
    extra: multiArea(polygon.difference(covered, footprint)),
    overlap: patches.reduce((sum, p) => sum + multiArea(p), 0) - multiArea(covered),
    triangles: tris.length,
    peak: Math.max(...tris.flat().map(p => p[1])) + terrain.waterLevelAsl,
  };
}

// Každou shodu zvlášť, nikoli nečitelnou dlaždici se 187 objekty.
function inspect(rec, object) {
  const [tx, tz] = batch.tile;
  const outline = pairs(rec.p);
  const x = tx * TILE_SIZE, z = tz * TILE_SIZE;
  const files = encodeTiles([object]);
  if (files.length !== 1 || files[0].file !== target ||
      outline.some(([u, v]) => u < x || u > x + TILE_SIZE || v < z || v > z + TILE_SIZE)) {
    return { reason: 'hranice', tiles: files.map(f => f.file) };
  }
  const ground = outline.map(([x, z]) => sampleHeight(terrain, x, z));
  const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
  if (!fitIprRoof(rec, object.faces, base)) return { reason: 'osazení' };
  const decoded = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, tx, tz);
  const roof = fitIprRoof(rec, decoded.get(object.slot), base);
  if (!roof) return { reason: 'kvantování' };
  const footprint = [rec.p, ...(rec.holes ?? [])].map(ring => asPolygon(pairs(ring))[0][0]);
  let lod;
  try {
    lod = [roof.near, roof.far].map(tris => coverage(footprint, tris));
  } catch (e) {
    return { reason: 'sjednocení', error: e.message };
  }
  const placed = { rec, base, top, iprRoof: roof };
  const near = buildTileGeometry([placed], isHiddenBuilding);
  const far = buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[rec.id, placed]]));
  const walls = [near, far].map(g => gables(g, roof.eave));
  const result = { lod, walls, area: multiArea([footprint]), base: base + terrain.waterLevelAsl,
    eave: roof.eave + terrain.waterLevelAsl, seam: roof.seamWidth, delta: roof.eave - top };
  if (lod.some(l => l.missing >= 0.01 || l.extra >= 0.01 || l.overlap >= 0.01) ||
      Math.abs(lod[0].peak - lod[1].peak) >= 0.1 || roof.far.length > roof.near.length) result.reason = 'LOD';
  else if (result.seam >= 0.9) result.reason = 'styk';
  else if (Math.abs(result.delta) > 3) result.reason = 'výška';
  else if (walls.some(w => w.reversed)) result.reason = 'orientace';
  return result;
}

// Výšky ručně ověřených domů, ne automatické schválení všech geometrických shod.
const peaks = new Map([[179172304, 208.40], [2390722, 211.28]]);
assert.equal(candidates.length, peaks.size);
const selected = candidates.map(({ id, iprId }) => {
  assert.equal(occurrences.get(id), 1, String(id));
  const i = local.findIndex(row => row.file === target && row.rec.id === id);
  const object = bySlot.get(i + 1);
  assert.equal(object?.id, iprId, String(id));
  assert.deepEqual(object.invalid, []);
  const row = inventory.find(r => r.id === id);
  assert.equal(row.hidden, false);
  assert.equal(row.review.reason, undefined, String(id));
  assert.ok(row.review.walls.every(w => w.count > 0));
  assert.ok(row.review.lod.every(l => Math.abs(l.peak - peaks.get(id)) < 0.1), String(id));
  return object;
});
assert.equal(new Set(selected.map(o => o.id)).size, candidates.length);
const files = encodeTiles(selected);
assert.deepEqual(files.map(f => f.file), [target]);
const roofs = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
assert.deepEqual(new Set(roofs.keys()), new Set(selected.map(o => o.slot)));
for (const object of selected) {
  const { rec } = local[object.slot - 1];
  const base = Math.min(...pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const roof = fitIprRoof(rec, roofs.get(object.slot), base);
  assert.ok(roof, String(rec.id));
  const [outer, ...holes] = [rec.p, ...(rec.holes ?? [])].map(pairs);
  for (const { a, b, nx, nz } of [...roof.joins, ...roof.farJoins]) {
    const inside = d => {
      const p = [(a[0] + b[0]) / 2 + d * nx, (a[2] + b[2]) / 2 + d * nz];
      return inRing(p, outer) && !holes.some(h => inRing(p, h));
    };
    assert.ok(!inside(0.001) && inside(-0.001), 'Normála nesměřuje ven: ' + rec.id);
  }
}
console.log(JSON.stringify({ inventory }, null, 2));
