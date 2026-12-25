// npx vite-node tests/offline/p1-jih.mjs --raw=/…/data-raw --mc=/…/praha1.geojson
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, excluded, probes, sheet } from '../../tools/ipr-3d/candidates/p1-jih.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const dir = rawDirectory(arg('raw'));
const boundary = arg('mc');
assert.ok(boundary, 'Chybí --mc=…/praha1.geojson');
assert.equal((await fileDigest(boundary)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { geometry } = JSON.parse(readFileSync(boundary)).features.find(f => f.properties.kod_mc === 500054);
const district = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
  .map(p => p.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
const contains = p => district.some(([outer, ...holes]) => inRing(p, outer) && !holes.some(r => inRing(p, r)));
const data = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const terrain = decodeTerrain(data('terrain.bin'));
const target = tileFile(...batch.tile);
const extent = [-100, 900, 600, 1600]; // 0/2 a lem 100 m
const catalog = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const objects = [], sources = new Map();
let batchObjects;
for (const key of ['57-2', '57-1', '56-1', '56-2']) {
  const { name, bytes, sha256 } = catalog.sheets.find(s => s.sheet === key);
  const archive = join(dir, name + '.zip');
  assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
  const stem = name.replace('Prah_', 'Prah').replace('-', '').replace('_shp', '');
  if (key === sheet || key === '57-1') {
    const sample = prepareObjects(readShapeArchive(archive, stem, krovakBounds(batch.bounds)), terrain.waterLevelAsl);
    if (key === sheet) batchObjects = sample;
    else assert.equal(sample.length, 0, 'Ověřit hranici pokrytí listu 57-1.');
  }
  const faces = readShapeArchive(archive, stem, krovakBounds(extent));
  for (const object of prepareObjects(faces, terrain.waterLevelAsl)) {
    assert.ok(!sources.has(object.id), 'Prověřit objekt ve více listech: ' + object.id);
    sources.set(object.id, key);
    objects.push(object);
  }
}

// Do soutěže vstupují i obrysy za hranicí MČ. Klíčem je pořadí, ne opakované ID.
const local = [];
for (let tx = -1; tx <= 1; tx++) for (let tz = 1; tz <= 3; tz++) {
  const file = tileFile(tx, tz);
  for (const rec of decodeTile(data('world/' + file)).buildings) {
    const xs = rec.p.filter((_, i) => i % 2 === 0), zs = rec.p.filter((_, i) => i % 2 === 1);
    const x = Math.min(...xs), z = Math.min(...zs), u = Math.max(...xs), v = Math.max(...zs);
    if (u < extent[0] || v < extent[1] || x > extent[2] || z > extent[3]) continue;
    local.push({ rec, file, inside: contains([(x + u) / 2, (z + v) / 2]) });
  }
}
const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1, slot: i + 1 }));
const matches = matchBuildings(input, objects, input);
const accepted = new Map(acceptedObjects(matches, objects).map(o => [o.slot, o]));
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);

function checkRoof(rec, footprint, object) {
  const files = encodeTiles([object]);
  if (files.length !== 1 || files[0].file !== target) return { state: 'přesah nebo chybějící geometrie' };
  const base = Math.min(...pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  if (!fitIprRoof(rec, object.faces, base)) return { state: 'nelze osadit' };
  const decoded = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
  const roof = fitIprRoof(rec, decoded.get(object.slot), base);
  if (!roof) return { state: 'nelze osadit po kvantování' };
  const peaks = [roof.near, roof.far].map(t => Math.max(...t.flat().map(p => p[1])) + terrain.waterLevelAsl);
  if (Math.abs(peaks[0] - peaks[1]) >= 0.1) return { state: 'rozdíl hřebenů' };
  for (const tris of [roof.near, roof.far]) {
    const patches = tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))[0]);
    try {
      const covered = polygon.union(...patches);
      if (multiArea(polygon.difference(footprint, covered)) >= 0.01 ||
          multiArea(polygon.difference(covered, footprint)) >= 0.01) return { state: 'nesouhlas ploch' };
    } catch (error) {
      if (error.message.startsWith('Unable to find segment')) return { state: 'neověřená plocha', error: 'úsečka' };
      if (error.message === 'Maximum call stack size exceeded') return { state: 'neověřená plocha', error: 'zásobník' };
      throw error;
    }
  }
  return { state: 'osazeno ve zkoušce', peaks, eave: roof.eave + terrain.waterLevelAsl, seam: roof.seamWidth };
}

const rows = local.flatMap(({ rec, file, inside }, i) => {
  if (file !== target) return [];
  const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
  const area = multiArea([footprint]), part = multiArea(polygon.intersection(district, footprint));
  const { candidates: scores, reason } = matches[i];
  const object = accepted.get(i + 1);
  return [{
    id: rec.id, inside, crosses: part > 1e-6 && area - part > 1e-6, area,
    protected: isHiddenBuilding(rec) || isChurchBuilding(rec),
    sheet: sources.get(scores[0]?.id), scores, matched: !!object,
    ...(object && inside ? checkRoof(rec, footprint, object) : { state: object ? 'mimo MČ' : reason }),
  }];
});
const inDistrict = rows.filter(r => r.inside);
assert.equal(rows.length, 389);
assert.equal(inDistrict.length, 119);
assert.equal(rows.filter(r => r.crosses).length, 0);
assert.equal(inDistrict.filter(r => r.matched).length, 87);
assert.equal(inDistrict.filter(r => r.state === 'osazeno ve zkoušce').length, 60);
assert.deepEqual(candidates, []);
assert.equal(new Set([...probes, ...excluded].map(r => r.id)).size, 8);
for (const { id, iprId } of excluded) {
  assert.equal(inDistrict.find(r => r.id === id)?.scores[0]?.id, iprId, String(id));
}

// Užší okno pro převodník musí dát stejné plochy jako soutěž všech čtyř listů.
const selection = probes.map(({ id, iprId }) => {
  const slot = local.findIndex(r => r.rec.id === id && r.file === target) + 1;
  assert.equal(accepted.get(slot)?.id, iprId);
  const row = inDistrict.find(r => r.id === id);
  assert.ok(row && !row.protected && row.matched && row.sheet === sheet && row.scores[0].id === iprId, String(id));
  assert.equal(row.state, 'osazeno ve zkoušce');
  return { id, iprId, slot };
});
const records = local.filter(r => r.file === target).map(r => r.rec);
const narrow = matchBuildings(records, batchObjects, selection);
assert.deepEqual(encodeTiles(acceptedObjects(narrow, batchObjects)), encodeTiles(selection.map(r => accepted.get(r.slot))));
console.log(JSON.stringify({ records: local.length, objects: objects.length, rows }, null, 2));
