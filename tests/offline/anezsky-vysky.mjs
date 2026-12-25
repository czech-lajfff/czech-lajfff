// #550 · datový podklad © IPR Praha (CC BY 4.0), © přispěvatelé OpenStreetMap (ODbL).
// Dočasný výběr v paměti. Spustit z kořene projektu, viz docs/IPR-ANEZSKY-VYSKY.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Line3, Vector3 } from 'three';
import polygon from 'polygon-clipping';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-sever-0.mjs';
import { asPolygon, inRing, multiArea, ringArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { checkPublished } from './ipr-rebuild.mjs';

const arg = key => process.argv.find(a => a.startsWith('--' + key + '='))?.slice(key.length + 3);
const file = tileFile(...batch.tile),
  id = 142216485,
  slot = 101;
const data = path => readFileSync('public/data/' + path);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(data('terrain.bin'));
const osm = data('world/' + file),
  tile = decodeTile(osm);
const rec = tile.buildings.find(b => b.id === id);
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);

function convert(path) {
  const objects = prepareObjects(readShapeArchive(path, 'BD3_Prah71', krovakBounds(batch.bounds)), terrain.waterLevelAsl);
  const selection = [{ slot, ...candidates[0] }];
  const rows = matchBuildings(tile.buildings, objects, selection);
  const accepted = acceptedObjects(rows, objects);
  assert.deepEqual(
    accepted.map(o => o.id),
    [71038]
  );
  const [object] = accepted;
  assert.deepEqual(object.invalid, []);
  const files = encodeTiles(accepted);
  assert.deepEqual(
    files.map(f => f.file),
    [file]
  );
  const [{ bytes, slots, vertices, triangles }] = files;
  assert.deepEqual(slots, [slot]);
  const manifest = JSON.parse(data('ipr-3d/manifest.json'));
  const links = JSON.parse(data('ipr-3d/osm-links.json'));
  const current = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
  assert.ok(!current[file] && !manifest.tiles.some(t => t.file === file));
  assert.ok(!manifest.objects.some(o => o.slot === slot || o.id === object.id));
  assert.ok(!links.buildings.some(o => o.id === id));
  manifest.objects.push({ slot, id: object.id, dates: object.dates });
  manifest.tiles.push({ file, slots, vertices, triangles, bytes: bytes.length, sha256: sha(bytes) });
  links.sources['world/' + file] = sha(osm);
  links.buildings.push({ slot, id });
  const bound = bindIprBuildingTile(
    decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile),
    new Map([[slot, id]]),
    links.buildings
  );
  assert.deepEqual([...bound.keys()], [id]);
  const y = object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1] + terrain.waterLevelAsl));
  return {
    bytes,
    manifest,
    links,
    registry: { ...current, [file]: selection },
    faces: bound.get(id),
    match: rows[0],
    source: [Math.min(...y), Math.max(...y)],
  };
}

async function preview({ bytes, manifest, links, registry }, port) {
  const { createServer } = await import('vite');
  const server = await createServer({
    server: { host: 'localhost', port, strictPort: true },
    plugins: [
      {
        name: 'anezsky-vysky',
        enforce: 'pre',
        load(id) {
          if (id.endsWith('/src/data/iprBuildingTiles.json')) return JSON.stringify(registry);
        },
        configureServer(server) {
          for (const [name, body] of [
            [file, bytes],
            ['manifest.json', JSON.stringify(manifest)],
            ['osm-links.json', JSON.stringify(links)],
          ]) {
            server.middlewares.use('/data/ipr-3d/' + name, (_, res) => {
              res.setHeader('Content-Type', name === file ? 'application/octet-stream' : 'application/json');
              res.end(body);
            });
          }
        },
      },
    ],
  });
  await server.listen();
  server.printUrls();
}

assert.deepEqual(candidates, [{ id, iprId: 71038 }]);
checkPublished();
const source = SOURCES.buildings,
  path = join(rawDirectory(arg('raw')), source.file);
assert.deepEqual(await fileDigest(path), { bytes: source.bytes, sha256: source.sha256 });
const result = convert(path);
assert.deepEqual(convert(path), result);
assert.equal(sha(result.bytes), 'e23d61f193bf91496e0f5c529c11bcdd76dab03f1f0995f2ddd1bd3c5a51e21d');
console.log(worldPipelineHash(), result.manifest.tiles.at(-1), result.manifest.objects.at(-1), result.match, result.source);
if (arg('port')) await preview(result, Number(arg('port')));
else await audit(result.faces);

// Šest skutečných hran L, tedy i oba líce do otevřeného dvora.
function clearance(records) {
  function distance([x, z], [a, b], [c, d]) {
    const dx = c - a,
      dz = d - b;
    const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - a - t * dx, z - b - t * dz);
  }
  const gap = (p, q) => Math.min(...p.flatMap(v => q.map((a, i) => distance(v, a, q[(i + 1) % q.length]))));
  const ring = points(rec.p),
    contour = asPolygon(ring);
  const nearest = [];
  for (const other of records) {
    if (other.id === id) continue;
    const q = points(other.p);
    if (q.every(([x]) => x < 101) || q.every(([x]) => x > 160) || q.every(([, z]) => z < -601) || q.every(([, z]) => z > -539))
      continue;
    assert.equal(multiArea(polygon.intersection(contour, asPolygon(q))), 0, 'Přesah ' + other.id);
    const d = Math.min(gap(ring, q), gap(q, ring));
    if (d < 20) nearest.push({ id: other.id, d });
  }
  nearest.sort((a, b) => a.d - b.d);
  assert.ok(nearest.length && nearest.every(o => o.d > 0));
  return nearest;
}

// Rozdělit T-spoje na dílčí hrany. Kromě spodku zapuštěného v terénu musí
// mít každá hrana právě jednu opačnou i ve 3D (nejen v průmětu).
function closure(triangles) {
  const edges = new Map(),
    points = triangles.flat().map(p => new Vector3(...p));
  const distinct = new Map(points.map(v => [v.toArray().join(), v]));
  const bottom = Math.min(...points.map(p => p.y));
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[i % 3 === 2 ? i - 2 : i + 1];
    if (a.y === bottom && b.y === bottom) continue;
    const edge = new Line3(a, b);
    const split = [...distinct]
      .filter(([, p]) => edge.closestPointToPoint(p, true, new Vector3()).distanceTo(p) < 0.0001)
      .sort(([, p], [, q]) => p.distanceTo(a) - q.distanceTo(a));
    for (let k = 1; k < split.length; k++) {
      const key = split[k - 1][0] + '/' + split[k][0];
      assert.ok(!edges.has(key), 'Dvojí hrana ' + key);
      edges.set(key, split[k][0] + '/' + split[k - 1][0]);
    }
  }
  for (const [key, reverse] of edges) assert.ok(edges.has(reverse), 'Otevřená hrana ' + key);
  return edges.size / 2;
}

// Kontrola až po zápisu Float32. Sjednocení samo neodhalí dvojí krytinu ani otočený líc.
function surface({ position, index }, eave) {
  const ring = points(rec.p),
    caps = [],
    triangles = [];
  let fills = 0,
    area = 0;
  for (let i = 0; i < index.length; i += 3) {
    const tri = [0, 1, 2].map(j => Array.from(position.subarray(3 * index[i + j], 3 * index[i + j] + 3)));
    triangles.push(tri);
    const footprint = tri.map(([x, , z]) => [x, z]),
      a = ringArea(footprint);
    if (a) {
      assert.ok(a < 0, 'Rub krytiny');
      caps.push(asPolygon(footprint));
      area -= a;
    } else if (tri.some(p => p[1] > eave + 0.0001)) {
      const [[x, y, z], [u, v, w], [p, q, r]] = tri;
      const nx = (v - y) * (r - z) - (w - z) * (q - y),
        nz = (u - x) * (q - y) - (v - y) * (p - x);
      const k = 0.01 / Math.hypot(nx, nz);
      const probe = sign => [(x + u + p) / 3 + sign * k * nx, (z + w + r) / 3 + sign * k * nz];
      assert.ok(inRing(probe(-1), ring) && !inRing(probe(1), ring), 'Rub výplně');
      fills++;
    }
  }
  const cover = polygon.union(...caps);
  const delta = multiArea(polygon.xor(cover, asPolygon(ring))),
    duplicate = area - multiArea(cover);
  assert.ok(delta < 0.001 && Math.abs(duplicate) < 0.001 && fills > 0, 'Mezera nebo přesah');
  return { triangles: triangles.length, pairs: closure(triangles), fills, area, delta, duplicate };
}

async function audit(faces) {
  const { buildLodGeometry, buildTileGeometry, markShopEdges, markGableEdges, markFreeEdges, markArcades } = await import(
    '../../src/world/buildingGeometry.ts'
  );
  const { sampleHeight } = await import('../../src/world/heightfield.ts');
  const { fitIprRoof } = await import('../../src/world/iprRoof.ts');
  const { collectIprLodNeighbours } = await import('../../src/world/iprLodSeams.ts');
  const { isHiddenBuilding, isChurchBuilding } = await import('../../src/world/landmarkRules.ts');
  assert.ok(!isHiddenBuilding(rec) && !isChurchBuilding(rec) && !rec.holes?.length);
  const height = (x, z) => sampleHeight(terrain, x, z);
  const placed = tile.buildings.map(rec => {
    const h = points(rec.p).map(p => height(...p));
    return { rec, streetHeight: height, base: Math.min(...h), top: Math.max(...h) + rec.h };
  });
  markShopEdges(placed, tile.pois);
  markGableEdges(placed, tile.roads);
  markFreeEdges(placed);
  markArcades(placed, tile.roads);
  const info = placed.find(o => o.rec.id === id);
  const neighbours = collectIprLodNeighbours(tile.buildings, [rec]);
  assert.equal(neighbours.size, 0);
  const lodTiles = decodeLod(data('world/lod.bin')).tiles;
  const near = [],
    far = [];
  for (const { tx, tz, buildings } of lodTiles) {
    if (Math.abs(tx) > 1 || Math.abs(tz + 2) > 1) continue;
    near.push(...decodeTile(data('world/' + tileFile(tx, tz))).buildings);
    far.push(...buildings);
  }
  assert.equal(near.filter(b => b.id === id).length, 1);
  assert.equal(far.filter(b => b.id === id).length, 1);
  const [b] = far.filter(b => b.id === id);
  assert.deepEqual(b.p, rec.p);
  console.log('Sousedé LOD0/1', clearance(near), clearance(far));
  const { top, base, gableEdge } = info;
  const roof = fitIprRoof(rec, faces, base);
  assert.ok(roof && !roof.risers.length && !roof.details.length);
  const list = [{ b: { ...b, h: top - base }, base, tx: 0, tz: -2 }];
  const a = buildTileGeometry([info], isHiddenBuilding);
  const a1 = buildLodGeometry(list, height, true);
  const candidate = { ...info, iprRoof: roof };
  const b0 = buildTileGeometry([candidate], isHiddenBuilding);
  const b1 = buildLodGeometry(list, height, true, new Map([[id, candidate]]), neighbours);
  const levels = g => [...new Set(g.position.filter((_, i) => i % 3 === 1))].sort((a, b) => a - b);
  const raw = polygon.union(...faces.map(f => asPolygon(f.points.map(([x, , z]) => [x, z]))));
  const shared = multiArea(polygon.intersection(raw, asPolygon(points(rec.p))));
  console.log({
    base,
    top,
    gableEdge,
    seam: roof.seamWidth,
    eave: roof.eave,
    raw: multiArea(raw),
    shared,
    levels: [a, a1, b0, b1].map(levels),
    triangles: [a, a1, b0, b1].map(g => g.index.length / 3),
  });
  const peak = levels(b0).at(-1);
  assert.ok(Math.abs(peak - 12.3) < 0.001 && Math.abs(peak - levels(b1).at(-1)) < 0.001);
  console.log(
    'Krytí B',
    [b0, b1].map(g => surface(g, roof.eave))
  );
}
