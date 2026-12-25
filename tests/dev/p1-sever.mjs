// Spouštět zvlášť proti main (--mode=main) a dočasnému převodu. Viz docs/IPR-p1-sever.md.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Triangle, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { asPolygon, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { batch, candidates, excluded } from '../../tools/ipr-3d/candidates/p1-sever.mjs';

const data = name => readFileSync(new URL(`../../public/data/${name}`, import.meta.url));

// Nezávisle na registru: oba listy a všechny konkurenční nároky v lemu.
// Výstup má jeden řádek na obrys, včetně dílů se stejným OSM ID.
async function inventory(raw) {
  const { acceptedObjects, matchBuildings, prepareObjects } = await import('../../tools/ipr-3d/pilot.mjs');
  const { krovakBounds } = await import('../../tools/ipr-3d/projection.mjs');
  const { readShapeArchive } = await import('../../tools/ipr-3d/shapefile.mjs');
  const { fileDigest, rawDirectory } = await import('../../tools/ipr-3d/sources.mjs');
  const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
  const faces = [], bounds = krovakBounds([-225, -725, 725, 225]);
  for (const [sheet, stem] of [['57-1', 'BD3_Prah71'], ['56-1', 'BD3_Prah61']]) {
    const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
    const path = join(rawDirectory(raw), name + '.zip');
    assert.deepEqual(await fileDigest(path), { bytes, sha256 });
    for (const face of readShapeArchive(path, stem, bounds)) faces.push(face);
  }
  const objects = prepareObjects(faces, decodeTerrain(data('terrain.bin')).waterLevelAsl);
  const local = [], counts = new Map(), target = tileFile(...batch.tile);
  for (const file of readdirSync(new URL('../../public/data/world/', import.meta.url)).sort()) {
    if (!/^t_-?\d+_-?\d+\.bin$/.test(file)) continue;
    for (const [index, rec] of decodeTile(data(`world/${file}`)).buildings.entries()) {
      counts.set(rec.id, 1 + (counts.get(rec.id) ?? 0));
      const x = rec.p.filter((_, i) => !(i % 2)), z = rec.p.filter((_, i) => i % 2);
      if (Math.max(...x) >= -100 && Math.min(...x) <= 600 && Math.max(...z) >= -600 && Math.min(...z) <= 100) {
        local.push({ file, index, rec });
      }
    }
  }
  const input = local.map(({ rec }, i) => ({ ...rec, id: i }));
  const rows = matchBuildings(input, objects, input).filter(row => local[row.osmIds[0]].file === target);
  const accepted = acceptedObjects(rows, objects);
  assert.equal(rows.length, 384);
  assert.equal(accepted.length, 255);
  const report = rows.map(({ osmIds, status, reason, candidates: scores }) => {
    const { index, rec: { id } } = local[osmIds[0]];
    const selected = candidates.find(o => o.id === id);
    if (selected) {
      assert.equal(counts.get(id), 1);
      assert.equal(status, 'accepted');
      assert.equal(scores[0].id, selected.iprId);
    }
    const rejection = excluded.find(o => o.id === id);
    if (rejection) assert.equal(scores[0].id, rejection.iprId);
    return { index, id, status, reason, scores, review: selected ? 'k revizi' : rejection?.exclude ?? 'mimo výběr' };
  });
  assert.equal(report.filter(r => r.review !== 'mimo výběr').length, candidates.length + excluded.length);
  console.log(JSON.stringify(report, null, 2));
}

// Nad skutečnými indexy obou LOD, ne nad vstupním PolygonZ. Při nulové první
// polovině čtyřúhelníku může druhá zmizet zvenku i se správnou normálou.
function checkGables({ position, normal, index }, eave) {
  let checked = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (Math.abs(n.y) > 1e-4) continue;
    const point = j => new Vector3().fromArray(position, 3 * index[i + j]);
    const tri = new Triangle(point(0), point(1), point(2));
    if (Math.max(tri.a.y, tri.b.y, tri.c.y) <= eave + 1e-4 || !tri.getArea()) continue;
    const center = tri.getMidpoint(new Vector3());
    const hit = side => new Ray(center.clone().addScaledVector(n, side * .01), n.clone().multiplyScalar(-side))
      .intersectTriangle(tri.a, tri.b, tri.c, true, new Vector3());
    assert.ok(hit(1) && !hit(-1), `Obrácený líc štítu v ${center.toArray()}`);
    checked++;
  }
  assert.equal(checked, 107);
}

async function audit(dir) {
  const { isHiddenBuilding } = await import('../../src/world/landmarkRules.ts');
  const { fitIprRoof } = await import('../../src/world/iprRoof.ts');
  const { sampleHeight } = await import('../../src/world/heightfield.ts');
  const { buildTileGeometry, buildLodGeometry } = await import('../../src/world/buildingGeometry.ts');
  const [tx, tz] = batch.tile, file = tileFile(tx, tz);
  const terrain = decodeTerrain(data('terrain.bin'));
  assert.equal(candidates.length, 1);
  const [{ id, iprId }] = candidates;
  const records = decodeTile(data(`world/${file}`)).buildings.filter(b => b.id === id);
  assert.equal(records.length, 1);
  const [rec] = records;
  assert.ok(!rec.holes?.length && !isHiddenBuilding(rec));
  const links = JSON.parse(readFileSync(join(dir, 'osm-links.json')));
  const { slot } = links.buildings.find(b => b.id === id);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
  assert.equal(manifest.objects.find(o => o.slot === slot).id, iprId);
  const bytes = readFileSync(join(dir, file));
  const faces = decodeIprTile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), tx, tz);
  const ground = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...ground);
  const roof = fitIprRoof(rec, faces.get(slot), base);
  assert.ok(roof && roof.seamWidth < .425 && Math.abs(roof.eave + terrain.waterLevelAsl - 201.43) < .01);
  assert.deepEqual([roof.near.length, roof.far.length], [104, 103]);
  const footprint = asPolygon(Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[2 * i], rec.p[2 * i + 1]]));
  for (const tris of [roof.near, roof.far]) {
    assert.equal(Math.max(...tris.flat().map(p => p[1])), 23.6);
    const covered = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
    assert.ok(multiArea(polygon.xor(footprint, covered)) < .001);
  }
  const info = { rec, base, top: Math.max(...ground) + rec.h, iprRoof: roof };
  checkGables(buildTileGeometry([info], isHiddenBuilding), roof.eave);
  checkGables(buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[id, info]])), roof.eave);
  console.log(`✓ OSM ${id} → IPR ${iprId}: výšky a líce štítů v obou LOD.`);
}

const dir = process.argv.find(arg => arg.startsWith('--audit='))?.slice(8);
const raw = process.argv.find(arg => arg.startsWith('--raw='))?.slice(6);
if (raw) await inventory(raw);
else if (dir) await audit(dir);
else {
  // tests/select.mjs spouští změněný skript bez argumentů. V tomto PR registr
  // ještě neobsahuje dávku; po integraci se automaticky ověří i její hřeben.
  if (!process.argv.some(arg => arg.startsWith('--mode='))) {
    const registry = JSON.parse(readFileSync(new URL('../../src/data/iprBuildingTiles.json', import.meta.url)));
    if (!registry[tileFile(...batch.tile)]) process.argv.push('--mode=main');
  }
  const { checkIprBuildingBatch } = await import('./lib/ipr-building-batch.mjs');
  await checkIprBuildingBatch({
    label: 'p1-sever',
    tile: batch.tile,
    // Kontrolní vrchol paty OSM 173673013 jižně od dávky; porovnává se celá geometrie obou LOD.
    previous: [{ tile: [0, 0], ridge: [147.9, 5.02, -2.9] }],
    views: [
      ['tyn', [172, 9, -52], [148, 18, -44]],
      ['od-chramu', [129, 32, -19], [146, 19, -36]],
      ['od-dvora', [174, 36, -65], [145, 19, -36]],
      ['pres-hranu', [154, 48, 31], [138, 20, -32]],
    ],
    ridges: [[149.8, 23.6, -47.9]],
    routes: [
      [[132, 2.4], [141.1, -2.9], [145.8, -14.1], [137, -28.4], [128.5, -42]],
      [[145, -56.55], [154, -57], [165, -57.5]],
    ],
    entrances: [
      { osm: 3243128388, type: 'pub' },
      { osm: 10098201820, type: 'shop' },
      { osm: 14131188708, type: 'restaurant' },
    ],
  });
}
