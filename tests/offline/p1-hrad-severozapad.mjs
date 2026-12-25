// Pouze čtení: npx vite-node tests/offline/p1-hrad-severozapad.mjs --out=/…/out1
// Výstup pokusného produkčního převodu, nikoli nová čísla slotů nebo registr.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Triangle, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, deferred } from '../../tools/ipr-3d/candidates/p1-hrad-severozapad.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv.find(a => a.startsWith('--out='))?.slice(6);
assert.ok(out, 'Zadejte --out=… s pokusným převodem.');
const data = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const [tx, tz] = batch.tile;
const file = tileFile(tx, tz);
const bytes = readFileSync(join(out, file));
const links = JSON.parse(readFileSync(join(out, 'osm-links.json')));
const manifest = JSON.parse(readFileSync(join(out, 'manifest.json')));
assert.equal(sha(bytes), manifest.tiles.find(t => t.file === file).sha256);
assert.equal(sha(data('terrain.bin')), manifest.terrainSha256);
assert.equal(sha(data('world/' + file)), links.sources['world/' + file]);
const terrain = decodeTerrain(data('terrain.bin'));
const world = decodeTile(data('world/' + file));
const far = decodeLod(data('world/lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz);
const trial = process.argv.includes('--trial');
const selection = trial ? [...candidates, ...deferred] : candidates;
assert.equal(selection.length, trial ? 6 : 1);

const slots = new Map(selection.map(({ id, iprId }) => {
  const { slot } = links.buildings.find(o => o.id === id);
  assert.equal(manifest.objects.find(o => o.slot === slot).id, iprId);
  return [slot, id];
}));
assert.equal(slots.size, selection.length);
const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
const roofs = bindIprBuildingTile(decoded, slots, links.buildings);
assert.ok(roofs);

// Volitelně zopakovat i široký výběr přes hranice listů a dlaždic.
async function inventory(raw, boundary) {
  const sheets = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url))).sheets;
  const bounds = [-2600, -1100, -1900, -400];
  const faces = [];
  for (const sheet of ['57-0', '57-1', '58-0', '58-1']) {
    const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
    const archive = join(rawDirectory(raw), name + '.zip');
    assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
    const stem = name.replace(/_(\d)-(\d)_shp$/, '$1$2');
    faces.push(...readShapeArchive(archive, stem, krovakBounds(bounds)));
  }
  const objects = prepareObjects(faces, terrain.waterLevelAsl);
  assert.ok(boundary, 'K --raw připojte --boundary=… s výřezem MČ.');
  const geo = readFileSync(boundary);
  assert.equal(sha(geo), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const { type, coordinates } = JSON.parse(geo).features.find(f => f.properties.kod_mc === 500054).geometry;
  const district = (type === 'Polygon' ? [coordinates] : coordinates)
    .map(p => p.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
  const local = [], counts = new Map();
  for (const tile of readdirSync(new URL('../../public/data/world/', import.meta.url)).sort()) {
    if (!/^t_-?\d+_-?\d+\.bin$/.test(tile)) continue;
    for (const rec of decodeTile(data('world/' + tile)).buildings) {
      counts.set(rec.id, (counts.get(rec.id) ?? 0) + 1);
      const x = rec.p.filter((_, i) => !(i % 2)), z = rec.p.filter((_, i) => i % 2);
      if (Math.max(...x) < bounds[0] || Math.max(...z) < bounds[1] ||
          Math.min(...x) > bounds[2] || Math.min(...z) > bounds[3]) continue;
      const c = [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...z) + Math.max(...z)) / 2];
      const inside = district.some(([r, ...holes]) => inRing(c, r) && !holes.some(h => inRing(c, h)));
      local.push({ tile, rec, inside });
    }
  }
  // Rozlišit řezané části se stejným ID, pro rozhodnutí vrátit původní ID.
  const byId = new Map(links.buildings.map(({ id, slot }) => [id, slot]));
  const input = local.map(({ rec }, id) => ({ ...rec, id, slot: byId.get(rec.id) }));
  const rows = matchBuildings(input, objects, input);
  const accepted = acceptedObjects(rows, objects);
  assert.equal(objects.length, 424);
  assert.equal(local.length, 270);
  // Užší výřez produkčního převodu nesmí ztratit žádný díl střechy.
  const wide = encodeTiles(accepted.filter(o => slots.has(o.slot)));
  assert.deepEqual(wide.map(t => t.file), [file]);
  assert.deepEqual(Buffer.from(wide[0].bytes), bytes);
  const target = rows.filter(r => local[r.osmIds[0]].tile === file && local[r.osmIds[0]].inside);
  assert.equal(target.length, 17);
  assert.equal(world.buildings.length, 112);
  assert.ok(world.buildings.every(b => !isHiddenBuilding(b) && !isChurchBuilding(b)));
  assert.equal(target.filter(r => r.status === 'accepted').length, 11);
  for (const { id, iprId } of [...candidates, ...deferred]) {
    const row = target.find(r => local[r.osmIds[0]].rec.id === id);
    assert.equal(counts.get(id), 1);
    assert.equal(row.status, 'accepted');
    assert.equal(row.candidates[0].id, iprId);
  }
  console.table(target.map(({ osmIds, status, candidates: [best] }) => ({
    osm: local[osmIds[0]].rec.id, status, ipr: best?.id, iou: best?.iou, offset: best?.offset,
  })));
  // Hledání dotyků se sousedy i mimo MČ. Bez geometrie zde hodnotíme jen půdorysy.
  const cross = partyWalls(local).filter(w => w.pair.some(b => b.tile === file) && w.pair.some(b => b.tile !== file));
  assert.ok(cross.every(w => !w.pair.some(b => selection.some(c => c.id === b.id))));
  console.table(cross.map(w => ({ a: w.pair[0].id, b: w.pair[1].id, length: w.length, exact: w.exact })));
}
const raw = process.argv.find(a => a.startsWith('--raw='))?.slice(6);
if (raw) await inventory(raw, process.argv.find(a => a.startsWith('--boundary='))?.slice(11));

// U těchto domů nejsou vnitřní stupně. Vnější stranu štítu určuje půdorys,
// nikoli znaménko uložené normály. Testujeme indexy po převodu na Float32.
function gables({ position, normal, index }, ring, eave, details) {
  let count = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (Math.abs(n.y) > 1e-4) continue;
    const point = j => new Vector3().fromArray(position, 3 * index[i + j]);
    const tri = new Triangle(point(0), point(1), point(2));
    if (Math.max(tri.a.y, tri.b.y, tri.c.y) <= eave + 1e-4 || !tri.getArea()) continue;
    // LOD0 pokusné šestice má navíc svislé detaily uvnitř obrysu.
    // Kontrolujeme jejich líc vůči normále, ale nepočítáme je jako štíty.
    const detail = details.some(t => t.every((p, j) => point(j).distanceTo(new Vector3(...p)) < .0005));
    const center = tri.getMidpoint(new Vector3());
    for (const side of [1, -1]) {
      const start = center.clone().addScaledVector(n, side * .001);
      const ray = new Ray(start, n.clone().multiplyScalar(-side));
      const hit = ray.intersectTriangle(tri.a, tri.b, tri.c, true, new Vector3());
      if (!detail) assert.equal(inRing([start.x, start.z], ring), side === -1, String(center.toArray()));
      assert.equal(!!hit, side === 1, String(center.toArray()));
    }
    if (!detail) count++;
  }
  assert.ok(count > 0);
  return count;
}

const buildings = selection.map(({ id, iprId }) => {
  const records = world.buildings.filter(b => b.id === id);
  const blocks = far.buildings.filter(b => b.id === id);
  assert.equal(records.length, 1);
  assert.equal(blocks.length, 1);
  const [rec] = records;
  assert.ok(!rec.holes?.length && !isHiddenBuilding(rec) && !isHiddenBuilding(blocks[0]));
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2 * i], rec.p[2 * i + 1]]);
  const ground = ring.map(([x, z]) => sampleHeight(terrain, x, z));
  const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
  const iprRoof = fitIprRoof(rec, roofs.get(id), base);
  assert.ok(iprRoof && iprRoof.seamWidth < 1 && !iprRoof.risers.length && !iprRoof.farRisers.length, String(id));
  const proposed = candidates.some(c => c.id === id);
  if (proposed) assert.equal(iprRoof.details.length, 0);
  const info = { rec, base, top, iprRoof };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = buildLodGeometry([{ b: blocks[0], base, tx, tz }], undefined, true, new Map([[id, info]]));
  const levels = [lod0, lod1].map((mesh, i) => {
    const tris = i ? iprRoof.far : iprRoof.near;
    const patches = tris.map(t => asPolygon(t.map(([x, , z]) => [x, z])));
    const covered = polygon.union(...patches);
    const excess = patches.reduce((sum, p) => sum + multiArea(p), 0) - multiArea(covered);
    if (proposed) assert.ok(excess < .01);
    // Stejné x/z ještě neznamená souvislou střechu. Zachytíme zejména
    // rozdíl mezi hranou plochy a výplní v čp. 193.
    const vertices = tris.flat();
    let split = 0;
    for (const [x, y, z] of vertices) for (const [u, v, w] of vertices) {
      if (Math.hypot(u - x, w - z) < 1e-6) split = Math.max(split, Math.abs(y - v));
    }
    if (proposed) assert.ok(split < (i ? .033 : .001));
    assert.ok(multiArea(polygon.xor(asPolygon(ring), covered)) < .01, String(id));
    const peak = Math.max(...tris.flat().map(p => p[1])) + terrain.waterLevelAsl;
    return { peak, split, excess, triangles: tris.length, gables: gables(mesh, ring, iprRoof.eave, i ? [] : iprRoof.details) };
  });
  assert.ok(Math.abs(levels[0].peak - levels[1].peak) < .1);
  console.log({ id, iprId, levels, seam: iprRoof.seamWidth, eave: iprRoof.eave + terrain.waterLevelAsl });
  return { rec, tile: file, iprId, lod0, lod1, levels };
});

// Zachytí i úplné zmizení štítu, které by paprsky nad zbylými indexy neodhalily.
const [checked] = buildings;
assert.deepEqual(checked.levels.map(l => [l.triangles, l.gables]), [[18, 28], [16, 27]]);
assert.ok(checked.levels.every(l => Math.abs(l.peak - 280.2) < .01));

// V konečné dávce měřit obě strany čp. 194 vůči původním sousedům.
// LOD1 používá u nich zjednodušený obrys, proto samostatný řez.
if (!trial) {
  for (const [lod, tile] of [['lod0', world], ['lod1', far]]) {
    const neighbours = deferred.slice(0, 2).map(({ id }) => {
      const b = tile.buildings.find(r => r.id === id);
      const h = Array.from({ length: b.p.length / 2 }, (_, i) => sampleHeight(terrain, b.p[2 * i], b.p[2 * i + 1]));
      const base = Math.min(...h), top = Math.max(...h) + b.h;
      const mesh = lod === 'lod0' ? buildTileGeometry([{ rec: b, base, top }], isHiddenBuilding)
        : buildLodGeometry([{ b: { ...b, h: top - base }, base, tx, tz }], undefined, true);
      assert.ok(mesh);
      return { rec: b, tile: file, [lod]: mesh };
    });
    const borders = partyWalls([checked, ...neighbours], terrain.waterLevelAsl);
    // Jen východní strana je v dosahu sondy; není to důkaz uzavřeného styku.
    assert.equal(borders.length, 1);
    const [border] = borders;
    assert.equal(border.pair[1].id, 42747847);
    assert.ok(!border.exact && Math.abs(border.length - 9.589) < .001);
    assert.ok(border[lod].length && border[lod].every(s => s.state === 'neznámý'));
    console.log({ lod, offset: border.offset, length: border.length });
  }
}
if (trial) {
  const walls = partyWalls(buildings, terrain.waterLevelAsl);
  for (const wall of walls) {
    const pair = wall.pair.map(b => b.id).join('/');
    for (const lod of ['lod0', 'lod1']) {
      const parts = wall[lod];
      assert.ok(parts.length);
      const states = [...new Set(parts.map(p => p.state))];
      const step = wall.exact ? Math.max(...parts.flatMap(p => [p.from.step, p.to.step])) : null;
      console.log({ pair, lod, states, step, length: wall.length, offset: wall.offset });
      if (wall.exact) assert.ok(states.every(s => s === 'shoda' || s === 'krytý'), pair);
    }
  }
  assert.ok(walls.some(w => !w.exact && Math.abs(w.length - 9.589) < .001));
  assert.ok(walls.some(w => w.exact && Math.abs(w.length - 14.525) < .001));
}
