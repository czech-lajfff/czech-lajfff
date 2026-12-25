// npx vite-node tests/offline/p1-sever-2.mjs --raw=… --mc=… --audit=… (viz docs/IPR-p1-sever-2.md)
// Nic neregistruje. Sloty čte výhradně z pokusného výstupu převodníku.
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
import { isChurchBuilding, isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { batch, candidates, excluded, sheet, stem } from '../../tools/ipr-3d/candidates/p1-sever-2.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = new URL('../../public/data/', import.meta.url);
const read = file => readFileSync(new URL(file, dir));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(read('terrain.bin')), datum = terrain.waterLevelAsl;
const target = tileFile(...batch.tile);
const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const source = sheets.find(s => s.sheet === sheet);
const review = [...candidates, ...excluded];
assert.equal(new Set(review.map(r => r.id)).size, review.length);
assert.ok(review.length <= 12);

async function inventory(raw, mc) {
  const geo = readFileSync(mc);
  assert.equal(sha(geo), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const { geometry } = JSON.parse(geo).features.find(f => f.properties.kod_mc === 500054);
  assert.equal(geometry.type, 'Polygon');
  const [outer, ...holes] = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
  const archive = join(rawDirectory(raw), source.name + '.zip');
  assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
  const objects = prepareObjects(readShapeArchive(archive, stem, krovakBounds([775, -725, 1725, 225])), datum);
  const local = [], counts = new Map();
  for (const file of readdirSync(new URL('world/', dir)).sort()) {
    if (!/^t_-?\d+_-?\d+\.bin$/.test(file)) continue;
    for (const rec of decodeTile(read('world/' + file)).buildings) {
      counts.set(rec.id, 1 + (counts.get(rec.id) ?? 0));
      const x = rec.p.filter((_, i) => !(i % 2)), z = rec.p.filter((_, i) => i % 2);
      if (Math.max(...x) < 900 || Math.min(...x) > 1600 || Math.max(...z) < -600 || Math.min(...z) > 100) continue;
      const center = [x, z].map(v => (Math.min(...v) + Math.max(...v)) / 2);
      local.push({ file, rec, inside: inRing(center, outer) && !holes.some(r => inRing(center, r)) });
    }
  }
  // I stejná OSM ID mohou znamenat několik dílů. Nároky posoudit před filtrem na MČ.
  const input = local.map(({ rec }, id) => ({ ...rec, id }));
  const matches = matchBuildings(input, objects, input);
  const rows = matches.filter(r => local[r.osmIds[0]].file === target);
  const accepted = acceptedObjects(rows, objects);
  const district = rows.filter(r => local[r.osmIds[0]].inside);
  assert.equal(district.length, 45);
  assert.equal(district.filter(r => r.status === 'accepted').length, 32);
  for (const entry of review) {
    assert.equal(counts.get(entry.id), 1);
    const match = district.find(r => local[r.osmIds[0]].rec.id === entry.id);
    assert.equal(match?.candidates[0]?.id, entry.iprId, String(entry.id));
    if (!entry.exclude) assert.equal(match.status, 'accepted');
  }
  const selected = candidates.map(({ id, iprId }) => {
    const object = accepted.find(o => o.id === iprId);
    const roof = object.faces.filter(f => f.kind === 1).flatMap(f => f.points);
    const competitors = matches.filter(r => r.candidates[0]?.id === iprId && local[r.osmIds[0]].rec.id !== id);
    const heights = roof.map(p => p[1] + datum);
    return { id, iprId, dates: object.dates, minX: Math.min(...roof.map(p => p[0])),
      min: Math.min(...heights), max: Math.max(...heights),
      competingIou: Math.max(0, ...competitors.map(r => r.candidates[0].iou)) };
  });
  const records = district.map(({ osmIds, status, reason, candidates: scores }) => {
    const { rec } = local[osmIds[0]];
    const decision = review.find(e => e.id === rec.id);
    return { id: rec.id, status, reason, scores, protected: isHiddenBuilding(rec) || isChurchBuilding(rec),
      decision: decision ? decision.exclude ?? 'k revizi' : 'mimo ruční výběr' };
  });
  return { objects: objects.length, local: local.length, tile: rows.length, accepted: accepted.length, selected, records };
}

// Oba směry s potlačením rubu, po převodu na skutečné indexované trojúhelníky.
function gables({ position, normal, index }, eave) {
  let checked = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (Math.abs(n.y) > 1e-4) continue;
    const point = j => new Vector3().fromArray(position, 3 * index[i + j]);
    const tri = new Triangle(point(0), point(1), point(2));
    if (Math.max(tri.a.y, tri.b.y, tri.c.y) <= eave + 1e-4) continue;
    const center = tri.getMidpoint(new Vector3());
    for (const sign of [1, -1]) {
      const ray = new Ray(center.clone().addScaledVector(n, sign * .01), n.clone().multiplyScalar(-sign));
      assert.equal(!!ray.intersectTriangle(tri.a, tri.b, tri.c, true, new Vector3()), sign === 1,
        'Líc štítu v ' + center.toArray());
    }
    checked++;
  }
  assert.ok(checked > 0);
  return checked;
}

function audit(out) {
  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json')));
  const links = JSON.parse(readFileSync(join(out, 'osm-links.json')));
  const bytes = readFileSync(join(out, target));
  const tileInfo = manifest.tiles.find(t => t.file === target);
  assert.equal(sha(bytes), tileInfo.sha256);
  assert.equal(manifest.waterLevelAsl, datum);
  assert.equal(sha(read('terrain.bin')), manifest.terrainSha256);
  assert.equal(sha(read('world/' + target)), links.sources['world/' + target]);
  assert.ok(Object.values(manifest.inputs).some(s => s.sha256 === source.sha256));
  const selection = new Map(candidates.map(({ id, iprId }) => {
    const { slot } = links.buildings.find(r => r.id === id);
    assert.equal(manifest.objects.find(o => o.slot === slot).id, iprId);
    return [slot, id];
  }));
  assert.deepEqual(new Set(selection.keys()), new Set(tileInfo.slots));
  const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile);
  const bound = bindIprBuildingTile(decoded, selection, links.buildings);
  assert.equal(bound?.size, candidates.length);

  const lodTiles = decodeLod(read('world/lod.bin')).tiles;
  const height = (x, z) => sampleHeight(terrain, x, z);
  const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  const levels = p => {
    const y = points(p).map(([x, z]) => height(x, z));
    return [Math.min(...y), Math.max(...y)];
  };
  const buildings = [], roofs = [];
  // Kontroly na hraně x = 1000 zůstávají výchozí. Vzdálená zástavba
  // bez IPR má vlastní zjednodušené obrysy, ne automaticky půdorys LOD0.
  const block = [...candidates.map(r => r.id), 176619056, 2360967, 176619071];
  for (const [tx, ids] of [[2, block], [1, [176619069, 2360969]]]) {
    const tz = -1, tile = tileFile(tx, tz);
    const world = decodeTile(read('world/' + tile));
    const lod = lodTiles.find(t => t.tx === tx && t.tz === tz);
    for (const id of ids) {
      const rec = world.buildings.find(b => b.id === id), far = lod.buildings.find(b => b.id === id);
      assert.ok(rec && far && !isHiddenBuilding(rec) && !isHiddenBuilding(far));
      const [base, max] = levels(rec.p), [low, high] = levels(far.p);
      const iprRoof = bound.has(id) ? fitIprRoof(rec, bound.get(id), base) : undefined;
      if (bound.has(id)) assert.ok(iprRoof && !rec.holes?.length, String(id));
      const info = { rec, base, top: max + rec.h, iprRoof };
      const lod0 = buildTileGeometry([info], isHiddenBuilding);
      const b = { ...far, h: far.h + high - low };
      const lod1 = buildLodGeometry([{ b, base: low, tx, tz }], height, true, iprRoof ? new Map([[id, info]]) : undefined);
      buildings.push({ rec, tile, lod0, lod1, far: iprRoof ? rec : b });
      if (!iprRoof) continue;
      const footprint = asPolygon(points(rec.p));
      const lods = [iprRoof.near, iprRoof.far].map((tris, i) => {
        const projected = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
        const error = multiArea(polygon.xor(footprint, projected));
        assert.ok(error < .001, 'Nesouhlasí obrys ' + id);
        const mesh = i ? lod1 : lod0;
        const meshTop = Math.max(...mesh.position.filter((_, j) => j % 3 === 1)) + datum;
        return { triangles: tris.length, total: mesh.index.length / 3, error, meshTop,
          top: datum + Math.max(...tris.flat().map(p => p[1])), gables: gables(mesh, iprRoof.eave) };
      });
      assert.ok(Math.abs(lods[0].top - lods[1].top) < .01);
      const nearest = TOWERS.map(({ key, c, w, d }) => ({
        key, center: c, radius: Math.hypot(w, d) / 2,
        distance: Math.min(...points(rec.p).map(([x, z]) => Math.hypot(x - c[0], z - c[1]))),
      })).sort((a, b) => a.distance - b.distance)[0];
      roofs.push({ id, nearest, area: multiArea(footprint), ground: [base + datum, max + datum],
        eave: iprRoof.eave + datum, seam: iprRoof.seamWidth,
        sourceDetails: bound.get(id).filter(f => f.kind === 2).length, keptDetails: iprRoof.details.length, lods });
    }
  }
  assert.equal(roofs.length, candidates.length);
  const walls = partyWalls(buildings, datum).filter(r => r.pair.some(b => bound.has(b.id)) || r.pair[0].tile !== r.pair[1].tile);
  const adjacent = walls.filter(r => r.exact && r.pair.some(b => bound.has(b.id)));
  assert.equal(adjacent.length, 3);
  assert.ok(adjacent.some(r => r.pair.every(b => bound.has(b.id)) && Math.abs(r.length - 25.503) < .001));
  for (const r of adjacent) for (const key of ['lod0', 'lod1']) {
    assert.ok(r[key].length && r[key].every(s => s.state === 'krytý' || s.state === 'shoda'), key);
  }
  const cross = walls.filter(r => r.exact && r.pair[0].tile !== r.pair[1].tile);
  assert.equal(cross.length, 3);
  assert.ok(cross.every(r => r.lod0.length && r.lod0.every(s => s.state === 'krytý')));
  const farWalls = partyWalls(buildings.map(b => ({ rec: b.far, tile: b.tile, lod1: b.lod1 })), datum);
  for (const r of adjacent) {
    const far = farWalls.find(f => f.exact && f.pair.every((b, i) => b.id === r.pair[i].id));
    assert.ok(far && Math.abs(far.length - r.length) < .001, 'Změna styku v LOD1');
  }
  return { sha256: sha(bytes), roofs, walls,
    farEdges: farWalls.map(({ pair, exact, length, offset }) => ({ pair, exact, length, offset })) };
}

const report = {};
if (arg('raw')) {
  assert.ok(arg('mc'), 'Chybí --mc=… s ověřenou hranicí Prahy 1.');
  report.inventory = await inventory(arg('raw'), arg('mc'));
}
if (arg('audit')) report.audit = audit(arg('audit'));
assert.ok(report.inventory || report.audit, 'Zadejte --raw=… a --mc=… nebo --audit=…');
console.log(JSON.stringify(report, null, 2));
