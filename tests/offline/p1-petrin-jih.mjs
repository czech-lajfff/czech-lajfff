// Zkušební výstupy převodníku mimo hru. Postup a vstupy: docs/IPR-p1-petrin-jih.md.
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
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, probe, rejected } from '../../tools/ipr-3d/candidates/p1-petrin-jih.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const { IPR_DIR, IPR_PROBE, IPR_MC, IPR_SHEETS } = process.env;
assert.ok(IPR_DIR && IPR_PROBE && IPR_MC && IPR_SHEETS, 'Chybí vstupy, viz docs/IPR-p1-petrin-jih.md.');
const data = new URL('../../public/data/', import.meta.url);
const read = file => readFileSync(new URL(file, data));
const file = tileFile(...batch.tile);
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const height = (x, z) => sampleHeight(terrain, x, z);
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const span = p => [Math.min(...p), Math.max(...p)];

// Každý řezaný obrys má v párování vlastní pořadové číslo. Výběr MČ až po kontrole konkurence.
assert.equal((await fileDigest(IPR_MC)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const district = JSON.parse(readFileSync(IPR_MC)).features.find(f => f.properties.kod_mc === 500054);
const [outer, ...holes] = district.geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const local = [], counts = new Map();
for (const tile of readdirSync(new URL('world/', data)).filter(n => /^t_-?\d+_-?\d+\.bin$/.test(n)).sort()) {
  const { tx, tz, buildings } = decodeTile(read('world/' + tile));
  for (const rec of buildings) {
    counts.set(rec.id, (counts.get(rec.id) ?? 0) + 1);
    const p = points(rec.p);
    const [x, u] = span(p.map(v => v[0])), [z, v] = span(p.map(v => v[1]));
    if (x > -1400 || u < -2100 || z > 1100 || v < 400) continue;
    const c = [(x + u) / 2, (z + v) / 2];
    local.push({ rec, tile, tx, tz, target: tile === file && inRing(c, outer) && !holes.some(r => inRing(c, r)) });
  }
}
const catalog = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const source = [], sheets = new Map();
for (const sheet of ['57-1', '58-1']) {
  const { name, bytes, sha256 } = catalog.sheets.find(s => s.sheet === sheet);
  const path = join(IPR_SHEETS, name + '.zip');
  assert.deepEqual(await fileDigest(path), { bytes, sha256 });
  for (const face of readShapeArchive(path, 'BD3_Prah' + sheet[1] + '1', krovakBounds([-2150, 350, -1350, 1150]))) {
    if (sheets.has(face.id)) assert.equal(sheets.get(face.id), sheet);
    sheets.set(face.id, sheet);
    source.push(face);
  }
}
const objects = prepareObjects(source, datum);
assert.equal(local.filter(b => b.tile === file).length, 51);
assert.deepEqual(local.filter(b => isHiddenBuilding(b.rec)).map(b => b.rec.id),
  [453258654, 456174848, 467431208, 467431211]);
const records = local.map(({ rec }, i) => ({ ...rec, id: i }));
const rows = matchBuildings(records, objects, records);
const inventory = local.flatMap(({ target, rec }, i) => {
  if (!target) return [];
  assert.ok(!isHiddenBuilding(rec));
  const { status, candidates: scores } = rows[i];
  return [{ id: rec.id, status, scores }];
});
assert.equal(inventory.length, 26);
assert.deepEqual(inventory.filter(r => r.status === 'accepted').map(r => r.id),
  [7670468, 30029078, 34687007, 108855005, 570947100, 570947101, 570947102, 570947103]);
assert.equal(inventory.filter(r => !r.scores.length).length, 1);
for (const { id, iprId } of [...candidates, ...rejected]) {
  const row = inventory.find(r => r.id === id);
  assert.equal(row.scores[0].id, iprId);
  assert.equal(sheets.get(iprId), '57-1');
  assert.equal(counts.get(id), 1);
}

async function decode(dir, selection) {
  const json = name => JSON.parse(readFileSync(join(dir, name)));
  const manifest = json('manifest.json'), links = json('osm-links.json');
  assert.equal(manifest.terrainSha256, (await fileDigest(new URL('terrain.bin', data))).sha256);
  assert.equal(links.sources['world/' + file], (await fileDigest(new URL('world/' + file, data))).sha256);
  assert.equal(manifest.tiles.find(t => t.file === file).sha256, (await fileDigest(join(dir, file))).sha256);
  const full = [];
  const approved = new Map(selection.map(({ id, iprId }) => {
    const matches = manifest.objects.filter(o => o.id === iprId);
    assert.equal(matches.length, 1);
    assert.equal(inventory.find(r => r.id === id).status, 'accepted');
    full.push({ ...objects.find(o => o.id === iprId), slot: matches[0].slot });
    return [matches[0].slot, id];
  }));
  // Širší okno dvou listů musí dát stejné bajty jako výřez převodníku.
  const tiles = encodeTiles(full);
  assert.deepEqual(tiles.map(t => t.file), [file]);
  const bytes = readFileSync(join(dir, file));
  assert.deepEqual(tiles[0].bytes, bytes);
  const faces = decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile);
  const bound = bindIprBuildingTile(faces, approved, links.buildings);
  assert.equal(bound?.size, selection.length);
  return bound;
}

const solo = await decode(IPR_DIR, candidates);
const trial = await decode(IPR_PROBE, [...candidates, probe]);
const house = candidates[0].id;
assert.deepEqual(solo.get(house), trial.get(house));

// Nejen normála pro osvětlení: skutečné pořadí indexů, pak výška horní desky po obou stranách.
function audit(mesh, surface, eave, footprint) {
  const planes = surface.map(t => t.map(p => new Vector3(...p)));
  const union = polygon.union(...surface.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
  assert.ok(multiArea(polygon.xor(footprint, union)) < 0.01);
  const overlap = surface.reduce((s, t) => s + roofNormal(t)[1] / 2, 0) - multiArea(union);
  let vertical = 0, conflicts = 0;
  for (let i = 0; i < mesh.index.length; i += 3) {
    const n = new Vector3().fromArray(mesh.normal, 3 * mesh.index[i]);
    if (Math.abs(n.y) > 0.0001) continue;
    const tri = Array.from(mesh.index.subarray(i, i + 3), k => new Vector3().fromArray(mesh.position, k * 3));
    if (tri.some(p => p.y < eave - 1e-4)) continue;
    const [a, b, c] = tri;
    if (!b.clone().sub(a).cross(c.clone().sub(a)).lengthSq()) continue;
    vertical++;
    const mid = a.clone().add(b).add(c).divideScalar(3);
    for (const side of [1, -1]) {
      const start = mid.clone().addScaledVector(n, side * 0.002);
      const ray = new Ray(start, n.clone().multiplyScalar(-side));
      assert.equal(!!ray.intersectTriangle(a, b, c, true, new Vector3()), side === 1);
      const down = new Ray(start.clone().setY(300), new Vector3(0, -1, 0));
      const high = planes.some(t => down.intersectTriangle(...t, true, new Vector3())?.y > mid.y);
      if (high !== (side === -1)) conflicts++;
    }
  }
  return { vertical, conflicts, overlap };
}

const far = decodeLod(read('world/lod.bin')).tiles;
const passages = decodeBase(read('world/base.bin')).passages.filter(r => !r.arc).map(r => r.p);
const checks = [];
function placed({ rec, tx, tz, tile }) {
  const [base, max] = span(points(rec.p).map(p => height(...p)));
  const iprRoof = trial.has(rec.id) ? fitIprRoof(rec, trial.get(rec.id), base) : undefined;
  const info = { rec, base, top: max + rec.h, iprRoof, wall: isCityWall(rec) ? { height, passages } : undefined };
  const matches = far.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => b.id === rec.id);
  assert.equal(matches.length, 1, String(rec.id));
  const [b] = matches;
  const [low, high] = span(points(b.p).map(p => height(...p)));
  const block = isCityWall(b) ? { b, base: 0 } : { b: { ...b, h: b.h + (high - low) }, base: low };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const roofs = iprRoof ? new Map([[rec.id, info]]) : undefined;
  const lod1 = buildLodGeometry([{ ...block, tx, tz }], height, true, roofs);
  assert.ok(lod0 && lod1);
  if (trial.has(rec.id)) {
    assert.ok(iprRoof && !rec.holes?.length);
    const iprId = [...candidates, probe].find(p => p.id === rec.id).iprId;
    const raw = objects.find(o => o.id === iprId);
    assert.ok(fitIprRoof(rec, raw.faces, base));
    assert.ok(!raw.invalid.length);
    const fp = asPolygon(points(rec.p));
    const metrics = [audit(lod0, iprRoof.near, iprRoof.eave, fp), audit(lod1, iprRoof.far, iprRoof.eave, fp)];
    if (rec.id === house) {
      assert.deepEqual(metrics.map(m => m.vertical), [32, 32]);
      assert.ok(metrics.every(m => !m.conflicts && Math.abs(m.overlap) < 0.01));
      assert.ok(iprRoof.seamWidth < 1.8);
      assert.ok(Math.abs(iprRoof.eave + datum - 288.099) < 0.001);
      assert.ok(Math.abs(multiArea(fp) - 95.325) < 0.001);
      assert.equal(iprRoof.near.length, 20);
      assert.equal(iprRoof.far.length, 20);
      for (const surface of [iprRoof.near, iprRoof.far]) assert.equal(Math.max(...surface.flat().map(p => p[1])), 104.8);
    } else {
      assert.ok(metrics.every(m => m.vertical === 98 && m.conflicts === 3 && m.overlap > 0.1));
    }
    checks.push({ id: rec.id, base: base + datum, top: info.top + datum, eave: iprRoof.eave + datum, metrics });
  }
  return { rec, tile, lod0, lod1 };
}

// Hladová zeď je uložená v severní dlaždici. Vyhledání dvojic bez ohledu na místo uložení.
const targets = new Set(inventory.map(r => r.id));
const edges = partyWalls(local);
assert.ok(!edges.some(w => w.pair.some(b => b.id === house)));
const across = edges.filter(w => w.pair[0].tile !== w.pair[1].tile &&
  w.pair.some(b => b.tile === file && targets.has(b.id)));
assert.equal(across.length, 7);
const ids = new Set(across.flatMap(w => w.pair.map(b => b.id)));
assert.deepEqual(ids, new Set([probe.id, 1132256447, 108855005, 159477035]));
const buildings = [house, probe.id, 1132256447, 108855005, 159477035].map(id => {
  const matches = local.filter(b => b.rec.id === id);
  assert.equal(matches.length, 1);
  return placed(matches[0]);
});
const walls = partyWalls(buildings, datum);
assert.equal(walls.length, 7);
assert.equal(walls.filter(w => w.exact).length, 5);
for (const wall of walls) {
  assert.notEqual(wall.pair[0].tile, wall.pair[1].tile);
  const measured = wall.pair.some(b => b.id === probe.id);
  for (const lod of ['lod0', 'lod1']) {
    // Zjednodušený obrys LOD1 na dvou původních budovách neumožňuje odečíst oba profily.
    const expected = wall.exact && (measured || lod === 'lod0') ? 'krytý' : 'neznámý';
    assert.ok(wall[lod].length && wall[lod].every(c => c.state === expected));
  }
}
console.log(JSON.stringify({ inventory, checks, walls }, null, 2));
