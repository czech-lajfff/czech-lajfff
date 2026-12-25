// npx vite-node tests/offline/p1-hrad-zapad.mjs --ipr=/…/výstup-převodníku
// Volitelná inventura: doplnit --raw=/…/data-raw --mc=/…/praha1.geojson.
// Nevytváří soubory, nepřiděluje sloty ani nemění registr.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, probe, rejected } from '../../tools/ipr-3d/candidates/p1-hrad-zapad.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { matchBuildings, acceptedObjects, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';

const arg = key => process.argv.find(a => a.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = arg('ipr');
assert.ok(dir, 'Zadejte --ipr=… s výstupem pokusného převodu.');
const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(read('terrain.bin'));
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
const links = JSON.parse(readFileSync(join(dir, 'osm-links.json')));
const file = tileFile(...batch.tile);
assert.equal(manifest.terrainSha256, sha(read('terrain.bin')));
assert.equal(manifest.waterLevelAsl, terrain.waterLevelAsl);
assert.equal(links.sources['world/' + file], sha(read('world/' + file)));
const bytes = readFileSync(join(dir, file));
assert.equal(sha(bytes), manifest.tiles.find(t => t.file === file).sha256);
const { id, iprId } = probe;
assert.deepEqual(candidates, []);
assert.equal(new Set(rejected.map(row => row.id)).size, 12);
assert.ok(rejected.some(row => row.id === id && row.iprId === iprId));
const linked = manifest.objects.filter(o => o.id === iprId);
assert.equal(linked.length, 1);
const [{ slot, dates }] = linked;
assert.deepEqual(dates, ['200908']);
assert.deepEqual(manifest.tiles.find(t => t.file === file).slots, [slot]);
const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile);
const bound = bindIprBuildingTile(decoded, new Map([[slot, id]]), links.buildings);
assert.equal(bound?.get(id)?.length, 17);

const lod = decodeLod(read('world/lod.bin'));
function levels(p) {
  const h = Array.from({ length: p.length / 2 }, (_, i) => sampleHeight(terrain, p[2 * i], p[2 * i + 1]));
  return [Math.min(...h), Math.max(...h)];
}
function placed(tile, rec, far) {
  const [base, max] = levels(rec.p);
  const iprRoof = rec.id === id ? fitIprRoof(rec, bound.get(id), base) : undefined;
  const info = { rec, base, top: max + rec.h, iprRoof };
  const [low, high] = levels(far.p);
  const b = { ...far, h: far.h + (high - low) };
  const { tx, tz } = tile;
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = buildLodGeometry([{ b, base: low, tx, tz }], undefined, true, iprRoof && new Map([[id, info]]));
  assert.ok(lod0 && lod1);
  return { rec, tile: tileFile(tx, tz), iprRoof, lod0, lod1 };
}

// V obou úrovních zkoušíme indexy, nikoli jen normály pro osvětlení.
function checkFaces({ index, position, normal }, eave, surface) {
  const planes = surface.map(t => t.map(p => new Vector3(...p)));
  let front = 0, back = 0, buried = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (n.y !== 0) continue;
    const [a, b, c] = Array.from(index.subarray(i, i + 3), k => new Vector3().fromArray(position, 3 * k));
    const low = Math.min(a.y, b.y, c.y);
    if (low < eave - .0001) continue;
    const center = a.clone().add(b).add(c).divideScalar(3);
    const hit = sign => new Ray(center.clone().addScaledVector(n, sign * .01), n.clone().multiplyScalar(-sign))
      .intersectTriangle(a, b, c, true, new Vector3());
    assert.ok(hit(1), 'Svislá výplň není vidět z líce.');
    front++;
    if (hit(-1)) back++;
    // Správný líc ještě nedokazuje správný styk. Zkontrolovat, jestli
    // je vyšší deska pouze za lícem, nebo i před ním (překryv u sedla).
    const covered = sign => {
      const start = center.clone().addScaledVector(n, sign * .002).setY(100);
      const down = new Ray(start, new Vector3(0, -1, 0));
      return planes.some(t => down.intersectTriangle(...t, true, new Vector3())?.y > center.y);
    };
    assert.ok(covered(-1));
    if (covered(1)) buried++;
  }
  assert.equal(back, 0);
  return { front, back, buried };
}

const tile = decodeTile(read('world/' + file));
const far = lod.tiles.find(t => tileFile(t.tx, t.tz) === file);
assert.ok(tile.buildings.every(b => !isHiddenBuilding(b) && !isChurchBuilding(b)));
const only = (list, osmId) => {
  const matches = list.filter(b => b.id === osmId);
  assert.equal(matches.length, 1);
  return matches[0];
};
function at(osmId, nearTile = tile, farTile = far) {
  return placed(nearTile, only(nearTile.buildings, osmId), only(farTile.buildings, osmId));
}
const house = at(id);
const { rec, iprRoof: roof } = house;
assert.ok(roof && roof.seamWidth === 0 && Math.abs(roof.eave + terrain.waterLevelAsl - 263.43) < .01);
assert.deepEqual([roof.near.length, roof.far.length, roof.risers.length, roof.farRisers.length], [31, 29, 8, 8]);
const outline = asPolygon(Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[i * 2], rec.p[i * 2 + 1]]));
const excessArea = surface => surface.reduce((sum, t) => sum + roofNormal(t)[1] / 2, 0) - multiArea(outline);
for (const [level, triangles, count] of [['lod0', roof.near, 66], ['lod1', roof.far, 63]]) {
  const coverage = polygon.union(...triangles.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
  const delta = multiArea(polygon.xor(coverage, outline));
  assert.ok(delta < .001);
  assert.ok(triangles.flat().some(([x, y, z]) => Math.hypot(x + 1647.1, y - 81.8, z + 590.4) < .001));
  // Reprodukce důvodu zamítnutí, nikoli širší tolerance pro vydání.
  const excess = excessArea(triangles);
  assert.ok(excess >= .01 && Math.abs(excess - .156108) < .00001);
  const hits = checkFaces(house[level], roof.eave, triangles);
  assert.deepEqual(hits, { front: count, back: 0, buried: 4 });
  console.error(level, { delta, excess, triangles: house[level].index.length / 3, ...hits });
}

// Ani na okraji sousední dlaždice nesmí přibýt styk. Zahrnout i oba díly 31770774.
const local = [];
for (const t of lod.tiles) {
  if (Math.abs(t.tx - tile.tx) > 1 || Math.abs(t.tz - tile.tz) > 1) continue;
  const name = tileFile(t.tx, t.tz);
  const near = decodeTile(read('world/' + name)).buildings;
  for (const b of near) {
    const xs = b.p.filter((_, i) => !(i % 2)), zs = b.p.filter((_, i) => i % 2);
    const [x, z, u, v] = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    if (x > -1400 || z > -400 || u < -2100 || v < -1100) continue;
    local.push({ name, b, center: [(x + u) / 2, (z + v) / 2] });
  }
  for (const list of [near, t.buildings]) {
    for (const other of list) {
      if (other.id === id || isHiddenBuilding(other)) continue;
      assert.deepEqual(partyWalls([house, { rec: other, tile: name }]), [], String(other.id));
    }
  }
}

// Pozitivní kontrola řezu na skutečné společné hraně u zahrady. V pokusné
// dávce jsou oba tyto domy beze změny. LOD1 má jiné, zjednodušené obrysy.
const walls = partyWalls([at(27124145), at(1568419042)], terrain.waterLevelAsl);
assert.equal(walls.length, 1);
const [wall] = walls;
assert.ok(wall.exact && Math.abs(wall.length - 36.601) < .001);
for (const level of ['lod0', 'lod1']) {
  assert.ok(Math.abs(wall[level].reduce((sum, s) => sum + s.length, 0) - wall.length) < .001);
  assert.deepEqual([...new Set(wall[level].map(s => s.state))], [level === 'lod0' ? 'krytý' : 'neznámý']);
}

// Na jihozápadě se dva obrysy z různých souborů téměř dotýkají.
// Odchylku až 21 mm nepovažujeme za potvrzené napojení.
const corner = decodeTile(read('world/' + tileFile(-5, -1)));
const farCorner = lod.tiles.find(t => t.tx === -5 && t.tz === -1);
const cross = partyWalls([at(483030236), at(31770781, corner, farCorner)], terrain.waterLevelAsl);
assert.equal(cross.length, 1);
assert.ok(!cross[0].exact && Math.abs(cross[0].length - 5.883) < .001);
for (const profile of [cross[0].lod0, cross[0].lod1]) {
  assert.ok(profile.length && profile.every(s => s.state === 'neznámý'));
}

// Volitelně zopakovat párování včetně konkurence v lemu. Klíčem je
// pořadí obrysu, protože dvě části v témže souboru mají ID 31770774.
if (arg('raw') || arg('mc')) {
  assert.ok(arg('raw') && arg('mc'), 'Inventura vyžaduje oba vstupy --mc a --raw.');
  const raw = rawDirectory(arg('raw'));
  const boundary = readFileSync(arg('mc'));
  assert.equal(sha(boundary), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const mc = JSON.parse(boundary).features.find(f => f.properties.kod_mc === 500054);
  const [outer, ...holes] = mc.geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
  const catalog = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
  const faces = [];
  for (const [sheet, stem] of [['57-0', 'BD3_Prah70'], ['57-1', 'BD3_Prah71']]) {
    const { name, bytes, sha256 } = catalog.sheets.find(s => s.sheet === sheet);
    const zip = join(raw, name + '.zip');
    assert.deepEqual(await fileDigest(zip), { bytes, sha256 });
    for (const f of readShapeArchive(zip, stem, krovakBounds([-2250, -1250, -1250, -250]))) faces.push(f);
  }
  const objects = prepareObjects(faces, terrain.waterLevelAsl);
  const records = local.map(({ b }, i) => ({ ...b, id: i }));
  const rows = matchBuildings(records, objects, records);
  const accepted = new Map(acceptedObjects(rows, objects).map(o => [o.id, o]));
  function trial(b, object) {
    // Každou shodu zvlášť, pouze v paměti s klíčem pokusného převodu.
    const files = encodeTiles([{ ...object, slot }]);
    assert.deepEqual(files.map(f => f.file), [file]);
    if (b.id === id) assert.deepEqual(files[0].bytes, bytes);
    const packed = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
    const [base] = levels(b.p);
    const describe = roof => roof && ({
      eave: roof.eave + terrain.waterLevelAsl, seam: roof.seamWidth,
      lod: [roof.near, roof.far].map(t => ({
        triangles: t.length, peak: Math.max(...t.flat().map(p => p[1])) + terrain.waterLevelAsl,
      })),
    });
    const original = fitIprRoof(b, object.faces, base);
    if (b.id === id) {
      // Stejný obrys před kvantováním: nad mez se dostane až dekódovaný výsledek.
      for (const surface of [original.near, original.far]) assert.ok(Math.abs(excessArea(surface)) < .01);
    }
    return { before: describe(original), after: describe(fitIprRoof(b, packed.get(slot), base)) };
  }
  const inventory = local.flatMap(({ b, name, center }, i) => {
    if (name !== file || !inRing(center, outer) || holes.some(r => inRing(center, r))) return [];
    const { status, candidates: scores } = rows[i];
    const review = rejected.find(r => r.id === b.id);
    if (review) assert.equal(scores[0]?.id, review.iprId);
    const check = status === 'accepted' ? trial(b, accepted.get(scores[0].id)) : undefined;
    const dmr = levels(b.p).map(y => y + terrain.waterLevelAsl);
    return [{ id: b.id, center, status, scores, dmr, check, decision: review?.exclude }];
  });
  assert.equal(local.length, 179);
  assert.equal(inventory.length, 24);
  assert.equal(inventory.filter(r => r.status === 'accepted').length, 8);
  assert.equal(inventory.filter(r => r.check?.after).length, 5);
  assert.equal(inventory.filter(r => r.decision).length, rejected.length);
  const match = inventory.find(r => r.id === id);
  assert.equal(match.status, 'accepted');
  assert.equal(match.scores.length, 1);
  console.log(JSON.stringify(inventory, null, 2));
}
