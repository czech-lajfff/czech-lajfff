// Použití a příprava dočasného výstupu: docs/IPR-p1-vychod-2.md
import assert from 'node:assert/strict';
import { readFileSync as read, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile, tileOf } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, rejected, source } from '../../tools/ipr-3d/candidates/p1-vychod-2.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(a => a.startsWith('--' + key + '='))?.slice(key.length + 3);
const out = arg('out'), district = arg('district');
assert.ok(out && district && arg('raw'), 'Zadejte --raw=… --district=… --out=… podle docs/IPR-p1-vychod-2.md');
const sheets = JSON.parse(read('tools/ipr-3d/inventory-snapshot.json')).sheets;
const { name, bytes, sha256, url } = sheets.find(s => s.sheet === source.sheet);
assert.equal(source.file, name + '.zip');
assert.equal(source.url, url);
assert.equal(source.sha256, sha256);
assert.equal(source.bytes, bytes);
const archive = join(rawDirectory(arg('raw')), source.file);
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
assert.equal((await fileDigest(district)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { geometry } = JSON.parse(read(district)).features.find(f => f.properties.kod_mc === 500054);
assert.equal(geometry.type, 'Polygon');
const [outer, ...holes] = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));

const terrain = decodeTerrain(read('public/data/terrain.bin'));
const datum = terrain.waterLevelAsl, target = tileFile(...batch.tile);
const objects = prepareObjects(readShapeArchive(archive, source.stem, krovakBounds(batch.bounds)), datum);
const inside = c => inRing(c, outer) && !holes.some(r => inRing(c, r));
const center = (x, z) => [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...z) + Math.max(...z)) / 2];
const world = 'public/data/world';
const local = [], counts = new Map();
const [x0, z0, x1, z1] = batch.bounds;
for (const tile of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  const { tx, tz, buildings } = decodeTile(read(join(world, tile)));
  for (const [index, rec] of buildings.entries()) {
    counts.set(rec.id, (counts.get(rec.id) ?? 0) + 1);
    const x = rec.p.filter((_, i) => !(i % 2)), z = rec.p.filter((_, i) => i % 2);
    if (Math.max(...x) < x0 || Math.min(...x) > x1 || Math.max(...z) < z0 || Math.min(...z) > z1) continue;
    local.push({ rec, index, tile, tx, tz, inside: inside(center(x, z)) });
  }
}

// Klíč párování je pořadí záznamu, aby části stejného OSM ID nesplynuly.
const input = local.map(({ rec }, i) => ({ ...rec, id: i }));
const matches = matchBuildings(input, objects, input);
acceptedObjects(matches, objects); // případné neplatné nosné plochy změní verdikt
const inventory = local.flatMap(({ rec, tile, inside, index }, i) => {
  if (tile !== target) return [];
  const { status, reason, candidates: scores } = matches[i];
  return [{ index, id: rec.id, inside, hidden: isHiddenBuilding(rec), status, reason, scores }];
});
assert.equal(inventory.length, 123);
const districtRows = inventory.filter(r => r.inside);
assert.equal(districtRows.length, 24);
const accepted = districtRows.filter(r => r.status === 'accepted');
assert.equal(accepted.length, 14);
const districtIpr = objects.filter(o => {
  if (!o.faces.some(f => f.kind === 1)) return false;
  const points = o.footprint.flat(2);
  const c = center(points.map(p => p[0]), points.map(p => p[1]));
  return tileFile(...tileOf(...c)) === target && inside(c);
});
const unpaired = districtIpr.map(o => o.id).filter(id => !accepted.some(r => r.scores[0].id === id));
assert.equal(districtIpr.length, 21);
assert.equal(unpaired.length, 7);
const excluded = new Set(rejected.map(r => r.id));
assert.equal(excluded.size, rejected.length);
for (const { id, iprId, exclude } of rejected) {
  const row = inventory.find(r => r.id === id);
  assert.equal(row.scores[0]?.id, iprId, String(id));
  assert.ok(row.inside || row.hidden);
  row.exclude = exclude;
}
assert.equal(inventory.filter(r => r.hidden).length, 4);
assert.ok(inventory.every(r => !r.hidden || excluded.has(r.id)));
assert.equal(districtRows.filter(r => excluded.has(r.id)).length + candidates.length, 12);

// Číslo slotu přečteme až z dočasného převodu. Porovnáme i bajty proti
// nezávislému výběru s konkurencí ze sousedních dlaždic.
assert.equal(candidates.length, 1);
const [{ id, iprId }] = candidates;
const candidate = districtRows.find(r => r.id === id);
assert.equal(counts.get(id), 1);
assert.ok(!excluded.has(id));
assert.ok(candidate && !candidate.hidden && candidate.status === 'accepted');
assert.equal(candidate.scores[0].id, iprId);
const object = objects.find(o => o.id === iprId);
assert.deepEqual(object.invalid, []);
const manifest = JSON.parse(read(join(out, 'manifest.json')));
const links = JSON.parse(read(join(out, 'osm-links.json')));
assert.ok(Object.values(manifest.inputs).some(s => s.sha256 === sha256));
assert.equal(manifest.terrainSha256, (await fileDigest('public/data/terrain.bin')).sha256);
assert.equal(links.sources['world/' + target], (await fileDigest(join(world, target))).sha256);
const entries = manifest.objects.filter(o => o.id === iprId);
assert.equal(entries.length, 1);
const [{ slot }] = entries;
const files = encodeTiles([{ slot, ...object }]);
assert.deepEqual(files.map(f => f.file), [target]);
const binary = read(join(out, target));
assert.equal((await fileDigest(join(out, target))).sha256, manifest.tiles.find(t => t.file === target).sha256);
assert.deepEqual(binary, files[0].bytes);
const decoded = decodeIprTile(Uint8Array.from(binary).buffer, ...batch.tile);
const bound = bindIprBuildingTile(decoded, new Map([[slot, id]]), links.buildings);
assert.ok(bound?.has(id));

const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const levels = p => pairs(p).map(([x, z]) => sampleHeight(terrain, x, z));
const { rec } = local.find(r => r.rec.id === id);
const base = Math.min(...levels(rec.p));
assert.ok(fitIprRoof(rec, object.faces, base));
const roof = fitIprRoof(rec, bound.get(id), base);
assert.ok(roof && roof.seamWidth < 0.21);
const footprint = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
const peaks = [roof.near, roof.far].map(tris => {
  const patches = tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))[0]);
  const covered = polygon.union(...patches);
  assert.ok(multiArea(polygon.difference(footprint, covered)) < 0.01);
  assert.ok(multiArea(polygon.difference(covered, footprint)) < 0.01);
  assert.ok(multiArea(patches) - multiArea(covered) < 0.01);
  return Math.max(...tris.flat().map(p => p[1])) + datum;
});
assert.ok(peaks.every(y => Math.abs(y - 222.6) < 0.01));

// Západní soused patří do 1/0. I u ponechaných sousedů použijeme
// v LOD1 skutečný (někdy zjednodušený) záznam z lod.bin.
const lod = decodeLod(read(join(world, 'lod.bin'))).tiles;
const block = [274732141, 30761513, 30761515, 30761521, 30761519, id, 30761536, 30761537];
function place(osm, iprRoof) {
  const records = local.filter(r => r.rec.id === osm);
  assert.equal(records.length, 1, String(osm));
  const [{ rec, tile, tx, tz }] = records;
  const h = levels(rec.p);
  const info = { rec, base: Math.min(...h), top: Math.max(...h) + rec.h, iprRoof };
  const b = lod.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === osm);
  const heights = levels(b.p), base = Math.min(...heights);
  const list = [{ b: { ...b, h: b.h + (Math.max(...heights) - base) }, base, tx, tz }];
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = buildLodGeometry(list, undefined, true, iprRoof ? new Map([[osm, info]]) : undefined);
  assert.ok(lod0 && lod1, String(osm));
  return { rec, tile, lod0, lod1 };
}
const placed = block.map(osm => place(osm, osm === id ? roof : undefined));
const walls = partyWalls(placed, datum);
const seams = walls.filter(w => w.pair.some(p => p.id === id) || w.pair[0].tile !== w.pair[1].tile ||
  (w.from[0] < 1000 && w.to[0] > 1000));
assert.equal(seams.length, 6);
assert.deepEqual(seams.filter(w => w.exact).map(w => w.pair.map(p => p.id)), [
  [30761515, 30761521], [274732141, 30761519], [30761519, id],
]);
for (const w of seams.filter(w => w.exact)) for (const side of [w.lod0, w.lod1]) {
  assert.ok(side.length && side.every(s => s.state === 'krytý' || s.state === 'shoda'), w.pair.map(p => p.id).join('/'));
}
// Proč nepřidat rovnou i 1679/3? Samostatný pokus v paměti, bez
// zápisu do vazeb. Stav odmítnutého štítu jen hlásíme, nevynucujeme vadu.
const west = 30761519;
const neighbor = districtRows.find(r => r.id === west);
assert.equal(neighbor.status, 'accepted');
assert.equal(neighbor.scores[0].id, 84400);
const trial = encodeTiles([{ slot, ...objects.find(o => o.id === 84400) }]);
assert.deepEqual(trial.map(f => f.file), [target]);
const westFaces = decodeIprTile(Uint8Array.from(trial[0].bytes).buffer, ...batch.tile).get(slot);
const westRec = placed.find(b => b.rec.id === west).rec;
const westRoof = fitIprRoof(westRec, westFaces, Math.min(...levels(westRec.p)));
assert.ok(westRoof);
const alternative = partyWalls([
  placed.find(b => b.rec.id === 274732141), place(west, westRoof), placed.find(b => b.rec.id === id),
], datum);
assert.equal(alternative.filter(w => w.exact).length, 2);

console.log(JSON.stringify({
  inventory, unpaired, area: multiArea([footprint]), eave: roof.eave + datum,
  peaks, triangles: [roof.near.length, roof.far.length], seamWidth: roof.seamWidth, seams, alternative,
}, null, 2));
