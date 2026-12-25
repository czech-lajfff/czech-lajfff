// npx vite-node tests/offline/p1-zapadni-okraj.mjs --raw=/…/data-raw --district=…/praha1.geojson --trial=…/C1
// C = pokusný převod obou geometrických shod (viz docs/IPR-p1-zapadni-okraj.md).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { isCityWall } from '../../src/world/cityWalls';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { batches } from '../../tools/ipr-3d/candidates/p1-zapadni-okraj.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const trial = file => readFileSync(join(arg('trial'), file));
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const height = (x, z) => sampleHeight(terrain, x, z);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const levels = p => {
  const values = pairs(p).map(v => height(...v));
  return [Math.min(...values), Math.max(...values)];
};

assert.equal((await fileDigest(arg('district'))).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { geometry } = JSON.parse(readFileSync(arg('district'))).features.find(f => f.properties.kod_mc === 500054);
assert.equal(geometry.type, 'Polygon');
const district = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const contains = p => inRing(p, district[0]) && !district.slice(1).some(r => inRing(p, r));

// Společný výřez obou dlaždic se 100m lemem. Spojit plochy před seskupením podle ID_BUD.
const bounds = [-3100, -100, -1900, 1100];
const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const faces = [];
for (const [sheet, stem] of [['57-1', 'BD3_Prah71'], ['58-1', 'BD3_Prah81']]) {
  const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
  const archive = join(rawDirectory(arg('raw')), name + '.zip');
  assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
  const source = readShapeArchive(archive, stem, krovakBounds(bounds));
  const previous = new Set(faces.map(f => f.id));
  assert.ok(source.length && source.every(f => !previous.has(f.id)), 'Znovu posoudit opakovaná ID přes šev listů.');
  faces.push(...source);
}
const objects = prepareObjects(faces, datum);
const local = [], occurrences = new Map();
const world = new URL('../../public/data/world/', import.meta.url);
for (const tile of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  const { tx, tz, buildings } = decodeTile(read('world/' + tile));
  for (const [index, rec] of buildings.entries()) {
    occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
    const points = pairs(rec.p);
    const [x, z, u, v] = [Math.min, Math.max].flatMap(fn => [0, 1].map(i => fn(...points.map(p => p[i]))));
    if (u < bounds[0] || v < bounds[1] || x > bounds[2] || z > bounds[3]) continue;
    local.push({ tile, tx, tz, index, rec, member: contains([(x + u) / 2, (z + v) / 2]) });
  }
}

// Identitou pro průzkum je pořadí záznamu, ne opakující se ID OSM.
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1 }));
const matches = matchBuildings(input, objects, input);
acceptedObjects(matches, objects);
const inventory = [], members = [];
for (const [key, { tile, candidates, rejected }] of Object.entries(batches)) {
  assert.equal(tile.join('/'), key);
  const reviewed = [...candidates, ...rejected];
  for (const [i, row] of local.entries()) {
    if (row.tile !== tileFile(...tile)) continue;
    const { rec, member, index } = row;
    const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
    const area = multiArea([footprint]), inside = multiArea(polygon.intersection(district, footprint));
    const { status, candidates: scores } = matches[i];
    inventory.push({ key, index, id: rec.id, occurrences: occurrences.get(rec.id), member, area, inside,
      hidden: isHiddenBuilding(rec), church: isChurchBuilding(rec), wall: isCityWall(rec), status, scores });
    assert.ok(Math.abs((member ? area : 0) - inside) < 0.001);
    if (!member) continue;
    const record = reviewed.find(r => r.id === rec.id);
    assert.ok(record);
    assert.equal(record.iprId, scores[0]?.id ?? null);
    assert.equal(occurrences.get(rec.id), 1);
    members.push({ ...row, status, ...record });
  }
  const rows = inventory.filter(r => r.key === key);
  assert.deepEqual(rows.filter(r => r.member).map(r => r.id).sort(), reviewed.map(r => r.id).sort());
  assert.deepEqual([rows.length, rows.filter(r => !r.member && r.status === 'accepted').length],
    key === '-6/0' ? [114, 67] : [38, 17]);
}

const matched = members.filter(m => m.status === 'accepted');
assert.deepEqual(matched.map(m => m.rec.id), [24450071, 53921697]);
const target = tileFile(...batches['-5/1'].tile);
const manifest = JSON.parse(trial('manifest.json'));
const selection = matched.map(({ id, iprId }) => ({ id, iprId, slot: manifest.objects.find(o => o.id === iprId).slot }));
const records = matched.map(m => m.rec);
const encoded = encodeTiles(acceptedObjects(matchBuildings(records, objects, selection), objects));
assert.deepEqual(encoded.map(f => f.file), [target]);
const bytes = trial(target);
assert.deepEqual(Uint8Array.from(bytes), Uint8Array.from(encoded[0].bytes));
const bound = bindIprBuildingTile(decodeIprTile(Uint8Array.from(bytes).buffer, ...batches['-5/1'].tile),
  new Map(selection.map(s => [s.slot, s.id])), JSON.parse(trial('osm-links.json')).buildings);
assert.equal(bound?.size, 2);
const roofs = new Map(), checks = [];
for (const { id, iprId, rec } of matched) {
  const [base, max] = levels(rec.p);
  const object = objects.find(o => o.id === iprId);
  assert.deepEqual(object.invalid, []);
  const original = fitIprRoof(rec, object.faces, base);
  const roof = fitIprRoof(rec, bound.get(id), base);
  const check = { id, iprId, terrain: [base + datum, max + datum], top: max + rec.h + datum,
    originalFit: !!original, decodedFit: !!roof };
  checks.push(check);
  assert.equal(check.originalFit, check.decodedFit);
  if (!roof) continue;
  assert.ok(!isHiddenBuilding(rec) && !isChurchBuilding(rec) && !isCityWall(rec));
  const footprint = asPolygon(pairs(rec.p));
  assert.ok(!rec.holes?.length && roof.seamWidth < 0.01);
  const peaks = [roof.near, roof.far].map(tris => {
    const covered = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
    assert.ok(multiArea(polygon.difference(footprint, covered)) < 0.01);
    assert.ok(multiArea(polygon.difference(covered, footprint)) < 0.01);
    return Math.max(...tris.flat().map(p => p[1])) + datum;
  });
  assert.ok(peaks.every(p => Math.abs(p - 338.1) < 0.01));
  Object.assign(check, { eave: roof.eave + datum, peaks, seam: roof.seamWidth,
    triangles: [roof.near.length, roof.far.length], steps: [roof.risers.length, roof.farRisers.length] });
  roofs.set(id, roof);
}
assert.deepEqual([...roofs.keys()], [24450071]);
assert.deepEqual(Object.values(batches).flatMap(b => b.candidates), [{ id: 24450071, iprId: 83821 }]);

// Vlastní koruna bašty a všechny sousední obrysy. Nepřisuzovat malému objektu chybějící LOD1.
const passages = decodeBase(read('world/base.bin')).passages.filter(r => !r.arc).map(r => r.p);
const far = decodeLod(read('world/lod.bin')).tiles;
function placed({ rec, tile, tx, tz }) {
  const [base, max] = levels(rec.p);
  const iprRoof = roofs.get(rec.id);
  const info = { rec, base, top: max + rec.h, iprRoof, streetHeight: height,
    ...(isCityWall(rec) ? { wall: { height, passages } } : {}) };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const b = far.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === rec.id);
  if (!b) return { rec, tile, lod0 };
  const [low, high] = levels(b.p);
  const item = isCityWall(b) ? { b, base: 0 } : { b: { ...b, h: b.h + high - low }, base: low };
  const lod1 = buildLodGeometry([{ ...item, tx, tz }], height, true, iprRoof && new Map([[rec.id, info]]));
  return { rec, tile, lod0, lod1 };
}
const own = new Set(members.map(m => m.id));
const relevant = w => w.pair.some(p => own.has(p.id));
const neighbors = new Set(partyWalls(local).filter(relevant).flatMap(w => w.pair.map(p => p.id)));
const meshes = local.filter(l => own.has(l.rec.id) || neighbors.has(l.rec.id)).map(placed);
const walls = partyWalls(meshes, datum).filter(relevant);
assert.equal(walls.length, 9);
assert.ok(!walls.some(w => w.pair.some(p => roofs.has(p.id))));
const cross = walls.filter(w => w.pair[0].tile !== w.pair[1].tile);
assert.equal(cross.length, 1);
assert.deepEqual(cross[0].pair.map(p => p.id).sort(), [1132256490, 1132256491]);
for (const lod of ['lod0', 'lod1']) {
  const mesh = meshes.find(m => roofs.has(m.rec.id))[lod];
  // Dva vnitřní stupně u nižší přístavby čp. 207. Paprsek z nižší strany
  // musí vidět právě jeden líc, z opačné žádný (ořez podle indexů).
  const vertex = i => new Vector3().fromArray(mesh.position, mesh.index[i] * 3);
  for (const [x, z, nx, nz] of [[-2030.2968, 531.11535, -0.979, 0.204], [-2031.30656, 533.80131, -0.196, -0.981]]) {
    const center = new Vector3(x, 148.1, z);
    const hits = [1, -1].map(sign => {
      const direction = new Vector3(-sign * nx, 0, -sign * nz).normalize();
      const ray = new Ray(center.clone().addScaledVector(direction, -0.01), direction);
      let count = 0;
      for (let i = 0; i < mesh.index.length; i += 3) {
        const hit = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), true, new Vector3());
        if (hit && hit.distanceTo(center) < 0.001) count++;
      }
      return count;
    });
    assert.deepEqual(hits, [1, 0], lod);
  }
  assert.ok(cross[0][lod].length && cross[0][lod].every(s => s.state === 'shoda'));
}
console.log(JSON.stringify({ inventory, checks, walls }, null, 2));
