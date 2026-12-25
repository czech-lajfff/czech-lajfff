// Senovážné náměstí 1463/5. Režim davka vyžaduje dočasný převod listu 56-1, viz docs/IPR-p1-vychod.md.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { inRing } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { batch, candidates, pending, probe, rejected, source } from '../../tools/ipr-3d/candidates/p1-vychod.mjs';

const scene = {
  label: 'p1-vychod',
  tile: batch.tile,
  previous: [],
  views: [
    ['namesti', [684, null, 184], [684, 28, 168]],
    ['zapad', [661, 38, 158], [686, 31, 159]],
    ['vychod', [707, 38, 158], [682, 31, 159]],
    ['dvur', [686, 43, 125], [688, 30, 144]],
    ['okap', [679, 30, 170], [681, 29, 168.4]],
    ['hranice', [486, 94, 139], [613, 24, 153]],
  ],
  ridges: [[675.98, 35, 160.49]],
  routes: [
    [[664.4, 181.5], [684, 178.6], [708.7, 175]],
    [[495, 48], [500.8, 44.6], [505.9, 41.2]],
  ],
  entrances: [
    { osm: 296482466, type: 'shop' },
    { osm: 4325929802, type: 'restaurant' },
  ],
};

// Stejný výběr podle středu obálky jako praha1.mjs, ale párovat i konkurenty z lemu.
async function inventory(raw, border) {
  const zip = join(rawDirectory(raw), source.file);
  assert.deepEqual(await fileDigest(zip), { bytes: source.bytes, sha256: source.sha256 });
  assert.equal((await fileDigest(border)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const features = JSON.parse(readFileSync(border, 'utf8')).features;
  const { type, coordinates } = features.find(f => f.properties.kod_mc === 500054).geometry;
  const district = (type === 'Polygon' ? [coordinates] : coordinates)
    .map(p => p.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
  const world = 'public/data/world', target = tileFile(...batch.tile);
  const local = [], [west, north, east, south] = batch.bounds;
  for (const file of readdirSync(world).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
    const { buildings } = decodeTile(readFileSync(join(world, file)));
    buildings.forEach((rec, index) => {
      const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
      const x = Math.min(...xs), z = Math.min(...zs), u = Math.max(...xs), v = Math.max(...zs);
      if (x > east || z > south || u < west || v < north) return;
      const center = [(x + u) / 2, (z + v) / 2];
      const inside = district.some(([outer, ...holes]) => inRing(center, outer) && !holes.some(r => inRing(center, r)));
      local.push({ file, index, rec, inside });
    });
  }

  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const objects = prepareObjects(readShapeArchive(zip, source.stem, krovakBounds(batch.bounds)), terrain.waterLevelAsl);
  // Samostatné klíče pro dva díly 30774543. Produkční vazby tím nevznikají.
  const input = local.map(({ rec }, i) => ({ ...rec, id: i + 1 }));
  const matches = matchBuildings(input, objects, input);
  acceptedObjects(matches, objects);
  const rows = local.flatMap(({ file, index, rec, inside }, i) => {
    if (file !== target || !inside) return [];
    const { status, reason, candidates: scores } = matches[i];
    const exclude = rejected.find(b => b.id === rec.id)?.exclude;
    return [{ index, id: rec.id, status, reason, scores, exclude }];
  });
  assert.deepEqual([local.length, objects.length, rows.length], [437, 381, 241]);
  assert.equal(rows.filter(r => r.status === 'accepted').length, 115);
  for (const { id, iprId } of [probe, ...pending]) {
    assert.equal(local.filter(o => o.rec.id === id).length, 1);
    const row = rows.find(r => r.id === id);
    assert.equal(row.status, 'accepted', String(id));
    assert.equal(row.scores[0].id, iprId, String(id));
  }
  assert.ok(rejected.every(b => rows.some(r => r.id === b.id && r.exclude)));
  console.log(JSON.stringify(rows, null, 2));
}

// Nezávisle na kameře: na indexované geometrii ověřit líce a změřit otvor u okapu.
// Spouští se přes vite-node nad výstupem převodníku mimo pracovní kopii.
async function inspect(dir) {
  const { sampleHeight } = await import('../../src/world/heightfield.ts');
  const { fitIprRoof } = await import('../../src/world/iprRoof.ts');
  const { isHiddenBuilding } = await import('../../src/world/landmarkRules.ts');
  const { buildTileGeometry, buildLodGeometry } = await import('../../src/world/buildingGeometry.ts');

  const [tx, tz] = batch.tile, file = tileFile(tx, tz);
  const links = JSON.parse(readFileSync(join(dir, 'osm-links.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const slot = links.buildings.find(b => b.id === probe.id)?.slot;
  assert.equal(manifest.objects.find(b => b.slot === slot)?.id, probe.iprId);
  const bytes = Uint8Array.from(readFileSync(join(dir, file))).buffer;
  const faces = decodeIprTile(bytes, tx, tz).get(slot);
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const rec = decodeTile(readFileSync(join('public/data/world', file))).buildings.find(b => b.id === probe.id);
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
  const iprRoof = fitIprRoof(rec, faces, base);
  assert.ok(iprRoof && iprRoof.seamWidth < 0.9);
  const info = { rec, base, top, iprRoof };
  const near = buildTileGeometry([info], isHiddenBuilding);
  const far = buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[rec.id, info]]));

  // Bod, vnější normála x/z. Poslední bod je v těžišti chybějícího trojúhelníku.
  const checks = [
    ['západ', [676.537, 30.105, 164.776], [-0.992, 0.129]],
    ['východ', [691.285, 30.061, 159.355], [0.999, -0.054]],
    ['ulice', [683.538, 29.45, 168.097], [0.114, 0.993]],
    ['dvůr', [689.18, 29.872, 142.315], [0.112, -0.994]],
    ['bok', [680.90994, 28.9, 168.44971], [0.98058, -0.19612]],
  ];
  for (const [lod, g] of [['LOD0', near], ['LOD1', far]]) {
    for (const [name, point, [nx, nz]] of checks) {
      const p = new Vector3(...point), n = new Vector3(nx, 0, nz).normalize();
      const hit = sign => {
        const ray = new Ray(p.clone().addScaledVector(n, sign * 0.01), n.clone().multiplyScalar(-sign));
        const vertex = i => new Vector3().fromArray(g.position, 3 * g.index[i]);
        for (let i = 0; i < g.index.length; i += 3) {
          const q = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), true, new Vector3());
          if (q && q.distanceTo(p) < 0.001) return true;
        }
        return false;
      };
      const front = hit(1), back = hit(-1);
      console.log(lod, name, 'líc:', front, 'rub:', back);
      assert.ok(!back, 'Obrácený líc: ' + name);
      if (!front) {
        assert.equal(name, 'bok', 'Nečekaná mezera');
        assert.ok(!candidates.some(b => b.id === rec.id), 'Neuzavřená střecha nesmí do výběru.');
      }
    }
  }
}

const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
if (arg('raw')) await inventory(arg('raw'), arg('hranice'));
else if (arg('kontrola')) await inspect(arg('kontrola'));
else {
  const { checkIprBuildingBatch } = await import('./lib/ipr-building-batch.mjs');
  if (!arg('mode')) process.argv.push('--mode=main');
  await checkIprBuildingBatch(scene);
}
