// npx vite-node tests/offline/ipr-pstrossova.mjs --ipr=/…/gen1 --mc=/…/praha1.geojson [--strict]
// Datový podklad © IPR Praha; obrysy © přispěvatelé OpenStreetMap. Jen čtení.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, markShopEdges } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-narodni.mjs';
import { gaps } from '../../tools/ipr-3d/check-pstrossova.mjs';
import { asPolygon, cross, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkPublished } from './ipr-rebuild.mjs';

checkPublished();
const opt = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const dir = opt('ipr');
assert.ok(dir && opt('mc'), 'Vyžaduje --ipr a --mc podle docs/IPR-REVIZE-PSTROSSOVA.md.');
const read = file => readFileSync('public/data/' + file);
const trial = file => readFileSync(join(dir, file));
const sha = data => createHash('sha256').update(data).digest('hex');
const manifest = JSON.parse(trial('manifest.json')), links = JSON.parse(trial('osm-links.json'));
const published = JSON.parse(read('ipr-3d/manifest.json'));
for (const k of ['attribution', 'license', 'inputs', 'terrainSha256', 'waterLevelAsl']) assert.deepEqual(manifest[k], published[k]);
for (const t of published.tiles) {
  assert.deepEqual(manifest.tiles.find(m => m.file === t.file), t);
  assert.ok(trial(t.file).equals(read('ipr-3d/' + t.file)));
}
const [tx, tz] = batch.tile, file = tileFile(tx, tz);
assert.equal(candidates.length, 1);
const [{ id, iprId }] = candidates;
const { slot } = manifest.objects.find(o => o.id === iprId);
assert.equal(manifest.tiles.length, published.tiles.length + 1);
assert.deepEqual(manifest.objects.filter(o => o.slot !== slot), published.objects);
const original = JSON.parse(read('ipr-3d/osm-links.json'));
assert.deepEqual(links.bridges, original.bridges);
assert.deepEqual(links.buildings.filter(b => b.slot !== slot), original.buildings);
const bytes = trial(file), digest = sha(bytes);
assert.equal(digest, manifest.tiles.find(t => t.file === file).sha256);
assert.equal(sha(read('world/' + file)), links.sources['world/' + file]);
const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
assert.deepEqual([...decoded.keys()], [slot]);
const faces = bindIprBuildingTile(decoded, new Map([[slot, id]]), links.buildings).get(id);
const tile = decodeTile(read('world/' + file));
const far = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz);
const terrain = decodeTerrain(read('terrain.bin'));
const height = (x, z) => sampleHeight(terrain, x, z);
const boundary = readFileSync(opt('mc'));
assert.equal(sha(boundary), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { type, coordinates } = JSON.parse(boundary).features.find(f => f.properties.kod_mc === 500054).geometry;
const district = (type === 'Polygon' ? [coordinates] : coordinates).map(p => p.map(r => r.map(([x, y]) => toLocal(y, x))));
const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
function levels(p) {
  const hs = ring(p).map(([x, z]) => height(x, z));
  return [Math.min(...hs), Math.max(...hs)];
}

function house(osm, active = false) {
  const rec = tile.buildings.find(b => b.id === osm);
  const shape = asPolygon(ring(rec.p));
  assert.equal(multiArea(polygon.difference(shape, district)), 0);
  const [base, max] = levels(rec.p);
  const info = { rec, base, top: max + rec.h, streetHeight: height };
  markShopEdges([info], tile.pois);
  if (active) {
    info.iprRoof = fitIprRoof(rec, faces, base);
    assert.ok(info.iprRoof);
  }
  const b = far.buildings.find(b => b.id === osm);
  const [low, high] = levels(b.p);
  const row = { b: { ...b, h: b.h + (high - low) }, base: low, tx, tz };
  return { info, shape, lod0: { rec, mesh: buildTileGeometry([info], () => false) },
    lod1: { rec: active ? rec : b, mesh: buildLodGeometry([row], height, true, active ? new Map([[osm, info]]) : undefined) } };
}

const candidate = house(id, true), fallback = house(id);
const { iprRoof: roof } = candidate.info;
const sections = [];
for (const osm of [28785267, 28785328]) {
  const neighbour = house(osm);
  for (const [mode, building] of [['A', fallback], ['B', candidate]]) {
    for (const a of ['lod0', 'lod1']) for (const b of ['lod0', 'lod1']) {
      const row = ({ rec, mesh }) => ({ rec, lod0: mesh });
      const cuts = partyWalls([row(building[a]), row(neighbour[b])], terrain.waterLevelAsl);
      assert.equal(cuts.length, 1);
      const [{ exact, from, to, length, lod0: spans }] = cuts;
      assert.ok(exact && spans.length);
      sections.push({ osm, mode, a, b, from, to, length, spans });
    }
  }
}

function inspect(level, surface) {
  const g = candidate[level].mesh;
  const triangles = [], slopes = [], steep = [];
  let walls = 0;
  for (let i = 0; i < g.index.length; i += 3) {
    const indices = Array.from(g.index.subarray(i, i + 3));
    const t = indices.map(j => Array.from(g.position.subarray(3*j, 3*j+3)));
    if (t.some(p => p[1] < roof.eave - .0001)) continue;
    const n = cross(t), ny = g.normal[indices[0]*3+1];
    assert.ok(n.reduce((s, v, j) => s + v * g.normal[indices[0]*3+j], 0) > 0 && n[1] >= 0);
    triangles.push(t);
    if (!ny) {
      walls++;
      if (level === 'lod1') assert.ok(indices.every(j => g.extra[4*j+2] === 1));
      continue;
    }
    slopes.push(t);
    if (ny < .3) steep.push({ i, indices, points: t, ny, area: Math.hypot(...n) / 2,
      windows: level === 'lod1' && indices.some(j => g.extra[4*j+2] !== 1) });
  }
  // Neztratit ani jediný tenký pás mezi triangulací a indexy.
  assert.deepEqual(slopes, surface.map(t => t.map(p => p.map(Math.fround))));
  const { gap, outside, overlap, union } = coverage(slopes, candidate.shape);
  assert.ok([gap, outside, overlap].every(v => v < LIMIT));
  return { slopes: slopes.length, walls, gap, outside, overlap, union, steep, cuts: gaps(triangles),
    sha256: sha(JSON.stringify(triangles)) };
}
const lod0 = inspect('lod0', roof.near), lod1 = inspect('lod1', roof.far);
// Oddělit chybějící průmět před dosazením pásu od otevřeného svislého boku po něm.
function sourceStats(input) {
  const tiles = input.filter(f => f.kind === 1).map(f => f.points);
  const used = tiles.filter(t => Math.abs(cross(t)[1]) >= .02);
  const { union, gap, outside, overlap, shape } = coverage(used, candidate.shape);
  const missing = polygon.difference(candidate.shape, polygon.union(...shape));
  // Řezy ve směru +z, nikoliv kolmá vzdálenost nebo odhad šířky ze seamWidth.
  const strips = missing.map(part => {
    const sections = [-454, -446.5, -443.9, -435].flatMap(x => {
      const zs = part.flatMap(ring => ring.slice(1).flatMap(([u, v], j) => {
        const [a, b] = ring[j];
        return (a > x) === (u > x) ? [] : [b + (x-a) * (v-b) / (u-a)];
      })).sort((a, b) => a - b);
      return zs.length ? [{ x, zs }] : [];
    });
    return { area: multiArea([part]), sections };
  });
  assert.ok(Math.abs(gap - multiArea(missing)) < 1e-6);
  return { count: tiles.length, used: used.length, union, gap, outside, overlap, strips };
}
const report = { source: sourceStats(faces), digest, area: multiArea(candidate.shape), eave: roof.eave, seam: roof.seamWidth, lod0, lod1, sections };
if (opt('raw')) {
  const { file: zip, bytes: size, sha256 } = SOURCES.buildings;
  const archive = join(rawDirectory(opt('raw')), zip);
  assert.deepEqual(await fileDigest(archive), { bytes: size, sha256 });
  const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah71', krovakBounds(batch.bounds)), terrain.waterLevelAsl);
  const object = objects.find(o => o.id === iprId);
  assert.equal(multiArea(polygon.difference(object.footprint, district)), 0);
  const files = encodeTiles([{ slot, faces: object.faces }]);
  assert.equal(files.length, 1);
  assert.ok(files[0].bytes.equals(bytes));
  report.beforeQuantization = sourceStats(object.faces);
}
console.log(JSON.stringify(report, null, 2));
for (const s of sections) assert.ok(s.spans.every(p => p.state === 'krytý'), [s.mode, s.osm, s.a, s.b].join('/'));
if (process.argv.includes('--strict')) {
  const holes = [lod0, lod1].flatMap(l => l.cuts.filter(c => !c.front));
  const windows = lod1.steep.filter(t => t.windows);
  assert.ok(!holes.length && !windows.length, 'Řezy bez líce: ' + holes.length + ', krytina s okny: ' + windows.length);
}
