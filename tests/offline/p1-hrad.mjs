// Vstupy mimo repozitář a reprodukce zkušebního převodu: docs/IPR-p1-hrad.md.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, deferred, excluded } from '../../tools/ipr-3d/candidates/p1-hrad.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const option = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = rawDirectory(option('raw'));
const trial = option('trial');
assert.ok(trial, 'Zadejte --trial=/…/výstup-převodu.');
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const border = join(dir, 'praha1.geojson');
assert.equal((await fileDigest(border)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { geometry } = json(border).features.find(f => f.properties.kod_mc === 500054);
assert.equal(geometry.type, 'Polygon');
const district = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const catalog = json(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url));
const north = catalog.sheets.find(s => s.sheet === '57-0');
const data = new URL('../../public/data/', import.meta.url);
const world = new URL('world/', data);
const terrain = decodeTerrain(readFileSync(new URL('terrain.bin', data)));
const lod = decodeLod(readFileSync(new URL('lod.bin', world))).tiles.find(t => t.tx === -3 && t.tz === -2);
const target = tileFile(...batch.tile);
const bounds = [-1600, -1100, -900, -400];
async function sheet({ file, sha256, bytes }, layer) {
  const path = join(dir, file);
  assert.deepEqual(await fileDigest(path), { sha256, bytes });
  return readShapeArchive(path, layer, krovakBounds(bounds));
}
const southFaces = await sheet(SOURCES.buildings, 'BD3_Prah71');
const northFaces = await sheet({ ...north, file: north.name + '.zip' }, 'BD3_Prah70');
const objects = prepareObjects([...southFaces, ...northFaces], terrain.waterLevelAsl);
assert.equal(objects.length, 291);

const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const local = [], occurrences = new Map();
for (const name of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  for (const [index, rec] of decodeTile(readFileSync(new URL(name, world))).buildings.entries()) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
    const x = Math.min(...xs), u = Math.max(...xs), z = Math.min(...zs), v = Math.max(...zs);
    if (u < bounds[0] || v < bounds[1] || x > bounds[2] || z > bounds[3]) continue;
    local.push({ name, index, rec, center: [(x + u) / 2, (z + v) / 2] });
  }
}
// Do porovnání vstupuje i okolí. Index odliší části s opakovaným OSM ID.
const input = local.map(({ rec }, id) => ({ ...rec, id }));
const matches = matchBuildings(input, objects, input);
const inDistrict = p => inRing(p, district[0]) && !district.slice(1).some(r => inRing(p, r));
const tile = local.flatMap(({ name, index, rec, center }, i) => {
  if (name !== target) return [];
  const inside = inDistrict(center);
  const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
  const area = multiArea([footprint]);
  const overlap = multiArea(polygon.intersection(district, footprint));
  assert.ok(Math.abs(overlap - (inside ? area : 0)) < 0.001, 'Přesah přes hranici MČ: ' + rec.id);
  const { status, reason, candidates: scores } = matches[i];
  return [{ index, id: rec.id, inside, area, hidden: isHiddenBuilding(rec),
    lod: lod.buildings.some(b => b.id === rec.id), status, reason, scores }];
});
const inventory = tile.filter(b => b.inside);
assert.deepEqual([local.length, tile.length, inventory.length], [365, 139, 46]);
const paired = inventory.filter(b => b.status === 'accepted');
assert.equal(paired.length, 18);
assert.equal(tile.filter(b => !b.inside && b.status === 'accepted').length, 61);
const present = objects.filter(o => {
  if (!o.faces.some(f => f.kind === 1)) return false;
  const points = o.footprint.flat(2);
  const center = [0, 1].map(i => {
    const values = points.map(p => p[i]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  });
  const [x, z] = center;
  return x >= -1500 && x < -1000 && z >= -1000 && z < -500 && inDistrict(center);
});
assert.equal(present.length, 31);
const unpaired = present.filter(o => !paired.some(b => b.scores[0].id === o.id)).map(o => o.id);
assert.equal(unpaired.length, 13);
assert.equal(inventory.filter(b => b.lod).length, 14);
assert.deepEqual(inventory.filter(b => b.hidden).map(b => b.id), [251243578, 455283563, 1138679705]);
assert.deepEqual(candidates, []);
const records = local.filter(r => r.name === target).map(r => r.rec);
for (const { id, iprId } of excluded) {
  assert.equal(occurrences.get(id), 1);
  const row = inventory.find(b => b.id === id);
  assert.equal(row.scores[0].id, iprId);
  assert.equal(row.status, row.hidden ? 'rejected' : 'accepted');
}
assert.ok(matchBuildings(records, objects, excluded).every(m => m.status === 'rejected'));

// Sloty čteme jen ze zkušebního převodu, nikoli z registru hry.
const links = json(join(trial, 'osm-links.json')).buildings;
const selection = deferred.map(({ id, iprId }) => {
  assert.ok(paired.some(b => b.id === id && b.lod && !b.hidden && b.scores[0].id === iprId));
  return { id, iprId, slot: links.find(l => l.id === id).slot };
});
const selected = acceptedObjects(matchBuildings(records, objects, selection), objects);
assert.equal(selected.length, selection.length);
const files = encodeTiles(selected);
assert.deepEqual(files.map(f => f.file), [target]);
const bytes = readFileSync(join(trial, target));
assert.deepEqual(files[0].bytes, bytes, 'Výřez převodníku změnil výsledek proti oběma listům s lemem.');
const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile);
const roofs = bindIprBuildingTile(decoded, new Map(selection.map(s => [s.slot, s.id])), links);
assert.equal(roofs.size, selection.length);

// Svislé plochy: orientace hotových indexů vůči normále, nikoli jen deklarovaná normála.
function measure(g, tris, footprint, risers) {
  const vertices = Array.from(g.index, i => new Vector3().fromArray(g.position, i * 3));
  const end = vertices.length - 3 * tris.length;
  let reversed = 0, flat = 0;
  for (let i = 0; i < end; i += 3) {
    const n = new Vector3().fromArray(g.normal, 3 * g.index[i]);
    assert.equal(n.y, 0);
    const [a, b, c] = vertices.slice(i, i + 3);
    // U obvodových stěn ověřit, že kladná strana normály leží vně OSM.
    const has = ([x, , z]) => [a, b, c].some(p => p.x === Math.fround(x) && p.z === Math.fround(z));
    if (!risers.some(r => has(r.a) && has(r.b))) {
      const x = (Math.min(a.x, b.x, c.x) + Math.max(a.x, b.x, c.x)) / 2;
      const z = (Math.min(a.z, b.z, c.z) + Math.max(a.z, b.z, c.z)) / 2;
      for (const sign of [-1, 1]) {
        assert.equal(inRing([x + sign * n.x * 0.00025, z + sign * n.z * 0.00025], footprint), sign < 0);
      }
    }
    const cross = b.sub(a).cross(c.sub(a));
    if (!cross.length()) flat++;
    else if (cross.dot(n) < 0) reversed += cross.length() / 2;
  }
  return { triangles: tris.length, peak: Math.max(...tris.flat().map(p => p[1])) + terrain.waterLevelAsl, reversed, flat };
}

const probes = [[], []];
const checked = selection.map(({ id, slot }) => {
  const rec = records.find(b => b.id === id);
  const ground = pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  const base = Math.min(...ground);
  assert.ok(fitIprRoof(rec, selected.find(o => o.slot === slot).faces, base));
  const roof = fitIprRoof(rec, roofs.get(id), base);
  assert.ok(roof);
  const info = { rec, base, top: Math.max(...ground) + rec.h, iprRoof: roof };
  const geometry = [buildTileGeometry([info], () => false),
    buildLodGeometry([{ b: rec, base, tx: -3, tz: -2 }], undefined, true, new Map([[id, info]]))];
  assert.ok(!rec.holes?.length && !roof.details.length);
  const footprint = asPolygon(pairs(rec.p));
  const levels = [roof.near, roof.far].map((tris, level) => {
    const covered = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))[0]));
    assert.ok(multiArea(polygon.difference(footprint, covered)) < 0.01);
    assert.ok(multiArea(polygon.difference(covered, footprint)) < 0.01);
    // Centimetr od konce společné hrany, milimetr dovnitř každého z obou domů.
    if (id === 1568419072 || id === 1568419075) {
      const z = -531.7004 + (id === 1568419072 ? 0.001 : -0.001);
      const ray = new Ray(new Vector3(-1172.49, 500, z), new Vector3(0, -1, 0));
      const hits = tris.map(t => ray.intersectTriangle(...t.map(p => new Vector3(...p)), true, new Vector3()));
      probes[level].push(Math.max(...hits.filter(Boolean).map(p => p.y)) + terrain.waterLevelAsl);
    }
    return measure(geometry[level], tris, footprint[0][0], level ? roof.farRisers : roof.risers);
  });
  assert.ok(Math.abs(levels[0].peak - levels[1].peak) < 0.1);
  return { id, levels, seam: roof.seamWidth, eave: roof.eave + terrain.waterLevelAsl };
});
for (const [a, b] of probes) assert.ok(Math.abs(Math.abs(a - b) - 4.403) < 0.01, 'Změna styku u Daliborky: zopakovat revizi.');
console.log(JSON.stringify({ checked, probes, inventory, unpaired }, null, 2));
