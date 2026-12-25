// V dočasné kopii: npx vite-node tests/offline/p1-centrum.mjs --raw=/…/data-raw
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { pointInRing } from '../../src/core/util';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-centrum.mjs';
import { asPolygon, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const raw = rawDirectory(process.argv.find(arg => arg.startsWith('--raw='))?.slice(6));
const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const west = join(raw, SOURCES.buildings.file);
const east = join(raw, 'BD3_Prah_6-1_shp.zip');
for (const path of [west, east]) {
  const { bytes, sha256 } = sheets.find(s => path === join(raw, s.name + '.zip'));
  assert.deepEqual(await fileDigest(path), { bytes, sha256 });
}

const data = new URL('../../public/data/', import.meta.url);
const terrain = decodeTerrain(readFileSync(new URL('terrain.bin', data)));
const target = tileFile(...batch.tile);
const extent = [-100, -100, 600, 600];
const bounds = krovakBounds(extent);
const objects = prepareObjects([
  ...readShapeArchive(west, 'BD3_Prah71', bounds),
  ...readShapeArchive(east, 'BD3_Prah61', bounds),
], terrain.waterLevelAsl);

// Řezané části se stejným ID musejí při kontrole dvojího nároku soutěžit zvlášť.
const local = [], occurrences = new Map();
const world = new URL('world/', data);
for (const file of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  for (const rec of decodeTile(readFileSync(new URL(file, world))).buildings) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const x = rec.p.filter((_, i) => !(i % 2)), z = rec.p.filter((_, i) => i % 2);
    if (Math.max(...x) >= extent[0] && Math.min(...x) <= extent[2] &&
        Math.max(...z) >= extent[1] && Math.min(...z) <= extent[3]) {
      local.push({ rec, file });
    }
  }
}
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1, slot: i + 1 }));
const matches = matchBuildings(input, objects, input);
const accepted = new Map(acceptedObjects(matches, objects).map(o => [o.slot, o]));
const selected = new Map(candidates.map(c => [c.id, c.iprId]));
assert.equal(selected.size, 1);

// U trojúhelníkového štítu může první polovina čtyřúhelníku zaniknout.
// Kontrolujeme skutečné pořadí indexů, ne jen normály z atributu.
function gableHits({ position, normal, index }, eave, outline) {
  const walls = [], slopes = [];
  let front = 0, back = 0;
  for (let i = 0; i < index.length; i += 3) {
    const tri = Array.from(index.subarray(i, i + 3), k => new Vector3().fromArray(position, 3 * k));
    const [a, b, c] = tri;
    if (Math.min(a.y, b.y, c.y) < eave - 1e-4) continue;
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    if (cross.length() < 1e-6) {
      assert.ok(!outline, 'Nulová plocha nad okapem čp. 514');
      continue;
    }
    if (Math.abs(cross.y) > 1e-6) {
      if (outline) assert.ok(cross.y > 0, 'Obrácený svah čp. 514');
      slopes.push(tri);
      continue;
    }
    const n = new Vector3().fromArray(normal, 3 * index[i]).normalize();
    const center = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    const hit = side => new Ray(center.clone().addScaledVector(n, side * 0.01), n.clone().multiplyScalar(-side))
      .intersectTriangle(a, b, c, true, new Vector3());
    const outside = !!hit(1);
    assert.notEqual(outside, !!hit(-1));
    assert.equal(outside, cross.dot(n) > 0);
    if (outline) {
      // Nevěřit jen atributu: i společné otočení indexů a normál musí selhat.
      const inside = d => pointInRing(center.x + d * n.x, center.z + d * n.z, outline);
      assert.ok(!inside(.001) && inside(-.001), 'Normála nemíří ven z čp. 514');
      for (const k of index.subarray(i, i + 3)) {
        const vertexNormal = new Vector3().fromArray(normal, 3 * k);
        assert.equal(vertexNormal.y, 0);
        assert.ok(vertexNormal.distanceTo(n) < 1e-6);
      }
      assert.ok(cross.normalize().dot(n) > .999999, 'Obrácený líc nebo chybná normála čp. 514');
    }
    walls.push({ tri, i });
    if (outside) front++;
    else back++;
  }
  return { front, back, walls, slopes };
}

// Čp. 514 nemá stupně ani detaily. Každý úsek obvodu LOD0 musí mít v obou
// sítích dvě různé poloviny a společnou hranu s právě jedním svahem.
function checkCorner({ front, back, walls, slopes }, { joins, eave }) {
  assert.equal(back, 0, 'Obrácený líc čp. 514');
  assert.equal(front, 26, 'Počet líců čp. 514');
  assert.equal(joins.length, 13);
  assert.equal(slopes.length, 33);
  const point = p => new Vector3(...p.map(Math.fround));
  const low = ([x, , z]) => point([x, eave, z]);
  const has = (tri, p) => tri.some(v => v.equals(p));
  const remaining = new Set(walls);
  function take(...vertices) {
    const wall = walls.find(w => vertices.every(p => has(w.tri, p)));
    assert.ok(wall && remaining.delete(wall), 'Chybí konkrétní polovina výplně čp. 514: ' +
      vertices.map(p => p.toArray().join(',')).join(' / '));
    return wall.i;
  }

  // Druhý úsek hrany (17; 271,8) → (26,3; 280,4), nikoli pořadí indexů.
  const start = point([22.46202108, 19.5, 276.85089301]);
  const end = point([26.16792620, 19.71400311, 280.27786175]);
  assert.equal(Math.fround(eave), Math.fround(19.45909219));
  let restored;
  for (const { a, b } of joins) {
    const A = point(a), B = point(b);
    const lower = take(low(a), B, low(b));
    const upper = take(low(a), A, B);
    assert.equal(slopes.filter(t => has(t, A) && has(t, B)).length, 1, 'Styk výplně se svahem');
    if (A.equals(start) && B.equals(end)) restored = { lower, upper };
  }
  assert.equal(remaining.size, 0);
  assert.ok(restored, 'Chybí obnovená hrana po #659');
  return restored;
}

// Tři vady na kopii skutečných indexů LOD1. Záměna za druhou polovinu
// téhož úseku zachová i součet 26/0 a směr normály.
function checkMutations(mesh, roof, outline, { lower, upper }) {
  const change = replacement => {
    const index = Array.from(mesh.index);
    index.splice(upper, 3, ...replacement);
    return gableHits({ ...mesh, index: Uint32Array.from(index) }, roof.eave, outline);
  };
  const [a, b, c] = mesh.index.subarray(upper, upper + 3);
  assert.throws(() => checkCorner(change([]), roof), /Počet líců/);
  assert.throws(() => checkCorner(change([a, c, b]), roof), /Obrácený líc/);
  assert.throws(() => checkCorner(change(mesh.index.subarray(lower, lower + 3)), roof), /Chybí konkrétní/);
}

const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const block = new Set([30279205, 30279206, 30279207, 30279208, 30279209, 30279210, 30279211, 30279226, 30279227, 30279228]);

function inspect(rec, match) {
  if (isHiddenBuilding(rec)) return { result: 'vlastní model' };
  const object = accepted.get(match.slot);
  if (!object) return { result: match.reason };
  const files = encodeTiles([object]);
  if (files.length !== 1 || files[0].file !== target) return { result: 'přesah' };

  const ground = pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  const base = Math.min(...ground);
  if (!fitIprRoof(rec, object.faces, base)) return { result: 'neosazeno' };
  const decoded = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
  const roof = fitIprRoof(rec, decoded.get(object.slot), base);
  if (!roof) return { result: 'neosazeno po kvantování' };
  if (roof.seamWidth > 5) return { result: 'styk nad 5 m' };
  if (!block.has(rec.id)) return { result: 'mimo ruční výběr' };

  const info = { rec, base, top: Math.max(...ground) + rec.h, iprRoof: roof };
  const near = buildTileGeometry([info], isHiddenBuilding);
  const far = buildLodGeometry([{ b: rec, base, tx: 0, tz: 0 }], undefined, true, new Map([[rec.id, info]]));
  const outline = selected.has(rec.id) ? rec.p : undefined;
  const hits = [near, far].map(mesh => gableHits(mesh, roof.eave, outline));
  const gables = hits.map(({ front, back }) => ({ front, back }));
  if (!outline) return { result: gables.some(g => g.back) ? 'obrácený líc' : 'k další kontrole', gables };

  assert.equal(occurrences.get(rec.id), 1);
  assert.equal(object.id, selected.get(rec.id));
  assert.deepEqual([rec.id, object.id], [30279227, 84423]);
  checkCorner(hits[0], roof);
  const restored = checkCorner(hits[1], roof);
  checkMutations(far, roof, outline, restored);
  // Užší výřez převodníku ze samotného 57‑1 musí dát stejné bajty.
  const source = readShapeArchive(west, 'BD3_Prah71', krovakBounds(batch.bounds));
  const narrow = prepareObjects(source, terrain.waterLevelAsl);
  const links = [{ id: rec.id, iprId: object.id, slot: object.slot }];
  assert.deepEqual(encodeTiles(acceptedObjects(matchBuildings([rec], narrow, links), narrow)), files);
  const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
  for (const tris of [roof.near, roof.far]) {
    const covered = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))[0]));
    assert.ok(multiArea(polygon.difference(footprint, covered)) < 0.01);
    assert.ok(multiArea(polygon.difference(covered, footprint)) < 0.01);
    assert.ok(Math.abs(Math.max(...tris.flat().map(p => p[1])) - 23.1) < 0.01);
  }
  return { result: 'k revizi', gables, eaveBpv: roof.eave + terrain.waterLevelAsl, seam: roof.seamWidth };
}

const counts = {};
const inventory = [];
for (const [i, { rec, file }] of local.entries()) {
  if (file !== target) continue;
  const row = inspect(rec, matches[i]);
  inventory.push({ id: rec.id, status: matches[i].status, scores: matches[i].candidates, ...row });
  counts[row.result] = (counts[row.result] ?? 0) + 1;
}
assert.equal(inventory.length, 274);
assert.equal(inventory.filter(r => r.status === 'accepted').length, 187);
assert.equal(counts['vlastní model'], 14);
assert.equal(counts['mimo ruční výběr'], 137);
assert.equal(counts['k další kontrole'], 6);
assert.equal(counts['k revizi'], candidates.length);
console.log(JSON.stringify({ counts, inventory }, null, 2));
