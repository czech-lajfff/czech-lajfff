// Pouze měření v dočasné kopii, viz docs/IPR-p1-sever-0.md. Neregistruje žádné sloty.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Triangle, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { batch, candidates, excluded } from '../../tools/ipr-3d/candidates/p1-sever-0.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(a => a.startsWith('--' + key + '='))?.slice(key.length + 3);
const target = tileFile(...batch.tile);
const data = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const middle = a => (Math.min(...a) + Math.max(...a)) / 2;

async function inventory(raw, boundary, datum) {
  assert.equal((await fileDigest(boundary)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const { geometry } = JSON.parse(readFileSync(boundary)).features.find(f => f.properties.kod_mc === 500054);
  assert.equal(geometry.type, 'Polygon');
  const [outer, ...holes] = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
  const inside = p => inRing(p, outer) && !holes.some(r => inRing(p, r));
  const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
  const faces = [], ml = new Map();
  for (const sheet of ['57-1', '56-1', '57-0', '56-0']) {
    const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
    const path = join(rawDirectory(raw), name + '.zip');
    assert.deepEqual(await fileDigest(path), { bytes, sha256 });
    const stem = 'BD3_Prah' + sheet.slice(1).replace('-', '');
    for (const f of readShapeArchive(path, stem, krovakBounds([-225, -1225, 725, -275]))) {
      ml.set(f.id, f.sheet);
      faces.push(f);
    }
  }
  const objects = prepareObjects(faces, datum);
  // Rozlišit i části se stejným ID. Soutěží všechny obrysy včetně 100m lemu před filtrem MČ.
  const local = [], counts = new Map();
  for (const file of readdirSync(new URL('../../public/data/world/', import.meta.url)).sort()) {
    if (!/^t_-?\d+_-?\d+\.bin$/.test(file)) continue;
    for (const [index, rec] of decodeTile(data('world/' + file)).buildings.entries()) {
      counts.set(rec.id, (counts.get(rec.id) ?? 0) + 1);
      const x = rec.p.filter((_, i) => !(i % 2)), z = rec.p.filter((_, i) => i % 2);
      if (Math.max(...x) < -100 || Math.min(...x) > 600 || Math.max(...z) < -1100 || Math.min(...z) > -400) continue;
      local.push({ file, index, rec, center: [middle(x), middle(z)] });
    }
  }
  const records = local.map(({ rec }, i) => ({ ...rec, id: i, slot: i + 1 }));
  const matches = matchBuildings(records, objects, records);
  const rows = matches.filter(r => local[r.osmIds[0]].file === target);
  const accepted = acceptedObjects(rows, objects);
  const district = rows.filter(r => inside(local[r.osmIds[0]].center));
  const reviewed = district.filter(r => {
    const [x, z] = local[r.osmIds[0]].center;
    return x >= 120 && x <= 195 && z >= -600 && z <= -498;
  });
  assert.equal(district.length, 44);
  assert.equal(district.filter(r => r.status === 'accepted').length, 16);
  assert.equal(reviewed.length, 9);
  const review = [...candidates, ...excluded];
  assert.deepEqual(new Set(review.map(r => r.id)), new Set(reviewed.map(r => local[r.osmIds[0]].rec.id)));
  for (const { id, iprId } of review) {
    const row = reviewed.find(r => local[r.osmIds[0]].rec.id === id);
    assert.equal(row?.candidates[0]?.id, iprId, String(id));
    assert.equal(counts.get(id), 1);
  }
  for (const { iprId } of candidates) {
    assert.equal(matches.filter(r => r.candidates[0]?.id === iprId).length, 1);
  }
  // Opačný pohled: střed obálky průmětu střechy IPR, nikoli sídlo záznamu OSM.
  const roofs = objects.filter(o => {
    const p = o.footprint.flat(2);
    if (!p.length) return false;
    const x = middle(p.map(v => v[0])), z = middle(p.map(v => v[1]));
    return x >= 0 && x < 500 && z >= -1000 && z < -500 && inside([x, z]);
  });
  const unpaired = roofs.filter(o => !district.some(r => r.status === 'accepted' && r.candidates[0].id === o.id));
  const stats = { local: local.length, objectCount: objects.length, tileRecords: rows.length,
    roofs: roofs.length, unpaired: unpaired.map(o => o.id) };
  return { local, accepted, district, reviewed, ml, stats };
}

// Z líce musí být vidět skutečný indexovaný trojúhelník, ne jen jeho osvětlovací normála.
function gables({ position, normal, index }, eave, ring) {
  let front = 0, back = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (Math.abs(n.y) > 1e-4) continue;
    const tri = new Triangle(...[0, 1, 2].map(j => new Vector3().fromArray(position, 3 * index[i + j])));
    if (Math.max(tri.a.y, tri.b.y, tri.c.y) <= eave + 1e-4) continue;
    const c = tri.getMidpoint(new Vector3());
    for (const side of [1, -1]) {
      const origin = c.clone().addScaledVector(n, side * .01);
      assert.equal(inRing([origin.x, origin.z], ring), side === -1);
      const ray = new Ray(origin, n.clone().multiplyScalar(-side));
      const hit = ray.intersectTriangle(tri.a, tri.b, tri.c, true, new Vector3());
      assert.equal(!!hit, side === 1, 'Štít v ' + c.toArray());
      if (hit && side === 1) front++;
      if (hit && side === -1) back++;
    }
  }
  assert.equal(front, 18);
  return { front, back };
}

async function audit(dir) {
  const { buildLodGeometry, buildTileGeometry } = await import('../../src/world/buildingGeometry.ts');
  const { sampleHeight } = await import('../../src/world/heightfield.ts');
  const { fitIprRoof } = await import('../../src/world/iprRoof.ts');
  const { isChurchBuilding, isHiddenBuilding } = await import('../../src/world/landmarkRules.ts');
  const terrain = decodeTerrain(data('terrain.bin')), datum = terrain.waterLevelAsl;
  const height = (x, z) => sampleHeight(terrain, x, z);
  const ground = rec => points(rec.p).map(p => height(...p));
  const { local, accepted, district, reviewed, ml, stats } = await inventory(arg('raw'), arg('boundary'), datum);
  const report = district.map(row => {
    const { index, rec, center } = local[row.osmIds[0]];
    const { status, reason, candidates: scores } = row;
    const id = rec.id, iprId = scores[0]?.id;
    const h = ground(rec), base = Math.min(...h), top = Math.max(...h) + rec.h;
    const item = { index, id, center, status, reason, scores, sheet: ml.get(iprId),
      review: excluded.find(c => c.id === id)?.exclude ?? (reviewed.includes(row) ? 'k revizi' : 'mimo výběr'),
      dmr: [base + datum, top - rec.h + datum], top: top + datum };
    if (isHiddenBuilding(rec) || isChurchBuilding(rec)) return { ...item, protected: true };
    const object = accepted.find(o => o.slot === row.slot);
    if (!object) return item;
    const files = encodeTiles([object]);
    if (files.length !== 1 || files[0].file !== target) return { ...item, tiles: files.map(f => f.file) };
    const decoded = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, ...batch.tile);
    const roof = fitIprRoof(rec, decoded.get(row.slot), base);
    if (!roof) return { ...item, fit: false };
    const y = object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1] + datum));
    return { ...item, dates: object.dates, source: [Math.min(...y), Math.max(...y)], eave: roof.eave + datum,
      details: [decoded.get(row.slot).filter(f => f.kind === 2).length, roof.details.length],
      seam: roof.seamWidth, lod: [roof.near, roof.far].map(t => [t.length, Math.max(...t.flat().map(p => p[1])) + datum]) };
  });
  assert.ok(!report.some(r => r.protected));

  // Porovnat skutečný výstup užšího převodu s celými objekty ze všech listů.
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
  const links = JSON.parse(readFileSync(join(dir, 'osm-links.json')));
  const selected = candidates.map(({ id, iprId }) => {
    const row = reviewed.find(r => local[r.osmIds[0]].rec.id === id);
    const object = accepted.find(o => o.slot === row.slot);
    assert.equal(object?.id, iprId);
    assert.deepEqual(object.invalid, []);
    const { slot } = manifest.objects.find(o => o.id === iprId);
    return { ...object, slot };
  });
  const files = encodeTiles(selected);
  assert.deepEqual(files.map(f => f.file), [target]);
  const bytes = readFileSync(join(dir, target));
  assert.deepEqual(files[0].bytes, bytes);
  const approved = new Map(selected.map((o, i) => [o.slot, candidates[i].id]));
  const bound = bindIprBuildingTile(decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile), approved, links.buildings);
  assert.ok(bound);

  const lodTiles = decodeLod(data('world/lod.bin')).tiles;
  const facing = {};
  function placed({ rec, file: tile }) {
    const { id } = rec, h = ground(rec), base = Math.min(...h);
    const iprRoof = bound.has(id) ? fitIprRoof(rec, bound.get(id), base) : undefined;
    const info = { rec, base, top: Math.max(...h) + rec.h, iprRoof };
    const lod0 = buildTileGeometry([info], isHiddenBuilding);
    const { tx, tz, buildings } = lodTiles.find(t => tileFile(t.tx, t.tz) === tile);
    const far = buildings.find(b => b.id === id);
    let lod1;
    if (far) {
      const heights = ground(far), min = Math.min(...heights);
      const b = { ...far, h: far.h + (Math.max(...heights) - min) };
      lod1 = buildLodGeometry([{ b, base: min, tx, tz }], height, true, iprRoof ? new Map([[id, info]]) : undefined);
    }
    if (bound.has(id)) {
      assert.ok(iprRoof && lod0 && lod1 && !rec.holes?.length);
      assert.ok(iprRoof.seamWidth < 1.35 && Math.abs(iprRoof.eave + datum - 193) < .001);
      const footprint = asPolygon(points(rec.p));
      for (const tris of [iprRoof.near, iprRoof.far]) {
        assert.equal(tris.length, 22);
        assert.ok(Math.abs(Math.max(...tris.flat().map(p => p[1])) - 12.3) < 1e-6);
        const union = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
        assert.ok(multiArea(polygon.xor(footprint, union)) < .001);
      }
      facing[id] = [lod0, lod1].map(mesh => ({ tris: mesh.index.length / 3, ...gables(mesh, iprRoof.eave, points(rec.p)) }));
    }
    return { rec, tile, lod0, lod1 };
  }
  const south = [179178954, 479256852, 498019996].map(id =>
    local.find(b => b.file === tileFile(0, -1) && b.rec.id === id));
  const block = [...reviewed.map(r => local[r.osmIds[0]]), ...south].map(placed);
  const walls = partyWalls(block, datum);
  const across = walls.filter(w => w.pair[0].tile !== w.pair[1].tile);
  assert.equal(across.length, 6);
  assert.ok(across.every(w => !w.exact));
  assert.equal(walls.filter(w => w.exact).length, 2);
  assert.ok(walls.filter(w => w.exact).every(w => w.lod0.length && w.lod0.every(s => s.state === 'krytý')));
  assert.ok(!walls.some(w => w.pair.some(b => bound.has(b.id))));
  const joint = walls.find(w => w.pair.some(b => b.id === 446648677));
  assert.ok(joint && !joint.exact && Math.abs(joint.length - 3.6995) < .001);
  for (const lod of ['lod0', 'lod1']) {
    assert.ok(joint[lod].length && joint[lod].every(s => s.state === 'neznámý'));
    assert.ok(walls.every(w => w[lod].every(s => s.state !== 'otevřený' && s.state !== 'odvrácený')));
  }
  return { datum, ...stats, report, facing,
    missingLod1: block.filter(b => !b.lod1).map(b => b.rec.id), walls };
}

if (arg('mode')) {
  const { checkIprBuildingBatch } = await import('../dev/lib/ipr-building-batch.mjs');
  await checkIprBuildingBatch({
    label: 'p1-sever-0', tile: batch.tile,
    // Pata 179178954 v obou LOD sousední dlaždice; srovnává se otisk celé geometrie.
    previous: [{ tile: [0, -1], ridge: [141.6, -1.69, -489] }],
    ridges: [[126.8, 12.3, -572.9], [127.4, 12.3, -565.5], [135.1, 12.3, -574.8]],
    views: [
      ['dvur', [145, null, -555], [129, 8, -570]],
      ['ulice', [127, null, -592], [129, 9, -575]],
      ['od-brany', [152, 21, -588], [129, 10, -570]],
      ['detail', [115, 18, -561], [129, 10, -570]],
      ['hranice', [143, 50, -482], [130, 10, -570]],
    ],
    routes: [
      [[66.8, -494.8], [67.1, -498.6], [68.6, -514.2]],
      [[139.3, -587.8], [140.8, -580.8], [145.4, -563.8]],
    ],
    entrances: [
      { osm: 354686108, type: 'pharmacy' },
      { osm: 6564683186, type: 'restaurant' },
      { osm: 1322042433, type: 'pub' },
    ],
  });
} else {
  console.log(JSON.stringify(await audit(arg('audit')), null, 2));
}
