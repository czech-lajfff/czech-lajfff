// Pouze čtení. Ověřuje aktuálně vydané střechy geometrickými invarianty, ne pevnými počty.
// Spouštět přes vite-node nad výstupem převodníku v dočasné kopii.
// Nezakrytý průhled je blokér (návratový kód 1), nikoli nová očekávaná hodnota.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { ringArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';

const dir = process.argv.find(arg => arg.startsWith('--dir='))?.slice(6);
assert.ok(dir, 'Zadej --dir=… s převodem obou střech.');
const read = file => readFileSync(join(dir, file));
const data = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(read('manifest.json'));
const links = JSON.parse(read('osm-links.json'));
const terrain = decodeTerrain(data('terrain.bin'));
const lod = decodeLod(data('world/lod.bin')).tiles;
assert.equal(manifest.terrainSha256, sha(data('terrain.bin')));
assert.equal(manifest.waterLevelAsl, terrain.waterLevelAsl);
const asl = y => +(y + terrain.waterLevelAsl).toFixed(4);

// Nezaměnit plné pokrytí v půdorysu za těsnost na hranách ve 3D.
const area = multi => multi.reduce((sum, rings) => sum + rings.reduce((s, r, i) =>
  s + (i ? -1 : 1) * Math.abs(ringArea(r)), 0), 0);
const footprint = rec => [rec.p, ...(rec.holes ?? [])].map(ring =>
  Array.from({ length: ring.length / 2 }, (_, i) => [ring[i * 2], ring[i * 2 + 1]]));
function coverage(rec, surface) {
  const shape = footprint(rec);
  const parts = surface.map(tri => [tri.map(([x, , z]) => [x, z])]);
  const union = polygon.union(...parts);
  const missing = area(polygon.difference(shape, union)), extra = area(polygon.difference(union, shape));
  const overlap = parts.reduce((s, p) => s + area([p]), 0) - area(union);
  assert.ok(Math.max(missing, extra, Math.abs(overlap)) < 1e-6, JSON.stringify({ missing, extra, overlap }));
}

// Skutečné indexy po zaokrouhlení Float32. Paprsek jen na krátkém úseku,
// aby zásah na protější fasádě nemohl zakrýt chybějící trojúhelník.
function inspect(mesh, roof, far, id) {
  const { position, index, normal } = mesh;
  const triangles = Array.from({ length: index.length / 3 }, (_, i) =>
    [0, 1, 2].map(j => new Vector3().fromArray(position, 3 * index[3 * i + j])));
  const hits = (p, dir, radius, cull = true) => {
    const ray = new Ray(p.clone().addScaledVector(dir, -radius), dir);
    return triangles.filter(t => {
      const q = ray.intersectTriangle(...t, cull, new Vector3());
      return q && q.distanceTo(p) < radius;
    }).length;
  };
  const surface = far ? roof.far : roof.near, joins = far ? roof.farJoins : roof.joins;
  assert.ok(surface.length > 0 && joins.length > 0, `Prázdná střecha nebo obvod OSM ${id}, LOD${far ? 1 : 0}.`);
  const probe = (p, n) => {
    const sides = [hits(p, n.clone().negate(), .03), hits(p, n, .03)];
    assert.deepEqual(sides, [1, 0], 'Líc a rub u ' + p.toArray());
  };
  for (const { a, b, nx, nz } of joins) {
    const p = new Vector3(...a).lerp(new Vector3(...b), .54);
    if (p.y - roof.eave < .001) continue;
    p.y = (p.y + roof.eave) / 2;
    probe(p, new Vector3(nx, 0, nz));
  }
  let testedFill = false;
  const edges = new Map();
  for (const [i, tri] of triangles.entries()) {
    const [a, b, c] = tri;
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    const n = new Vector3().fromArray(normal, 3 * index[i * 3]);
    assert.ok(cross.dot(n) > 0, 'Nulová nebo obrácená plocha');
    if (!n.y) {
      if (Math.max(a.y, b.y, c.y) > roof.eave + .001) {
        probe(a.clone().add(b).add(c).divideScalar(3), n);
        testedFill = true;
      }
      continue;
    }
    assert.ok(cross.y > 0);
    for (let j = 0; j < 3; j++) {
      const u = tri[j], v = tri[(j + 1) % 3];
      const key = [u, v].map(p => [p.x, p.z].join()).sort().join('/');
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push([u, v]);
    }
  }
  assert.ok(testedFill, `Střecha OSM ${id}, LOD${far ? 1 : 0}, nemá zkoušenou svislou výplň.`);

  // Obě valby mají jednoduchou triangulaci bez T-spojů. Na společné
  // hraně směřují indexy opačně. Výšku porovnáváme v OBOU koncích.
  const gaps = [];
  let perimeter = 0, boundaryEdges = 0, pairedEdges = 0;
  for (const pair of edges.values()) {
    if (pair.length === 1) {
      const [[a, b]] = pair;
      boundaryEdges++;
      perimeter += Math.hypot(a.x - b.x, a.z - b.z);
      continue;
    }
    assert.equal(pair.length, 2);
    pairedEdges++;
    const [[a, b], [d, c]] = pair;
    assert.ok(a.x === c.x && a.z === c.z && b.x === d.x && b.z === d.z);
    const dy = [a.y - c.y, b.y - d.y];
    if (Math.max(...dy.map(Math.abs)) <= .001) continue;
    // Kolmo k hraně od nižší plochy šikmo dolů pod vyšší plochu.
    const t = Math.abs(dy[0]) > Math.abs(dy[1]) ? .25 : .75;
    const p = a.clone().lerp(b, t), q = c.clone().lerp(d, t);
    const side = Math.sign(p.y - q.y);
    const dir = new Vector3(b.z - a.z, 0, a.x - b.x).normalize().multiplyScalar(side);
    dir.y = -2;
    dir.normalize();
    const mid = p.clone().lerp(q, .5);
    // Pozitivní kontroly o 5 cm výš i níž musí narazit do krytiny.
    for (const shift of [-.05, .05]) assert.ok(hits(mid.clone().setY(mid.y + shift), dir, .2, false));
    const open = !hits(mid, dir, .2, false);
    gaps.push({ from: a.toArray(), to: b.toArray(), dy, open, eye: mid.clone().addScaledVector(dir, -.2).toArray(), mid: mid.toArray() });
  }
  assert.ok(boundaryEdges > 0 && pairedEdges > 0, `Chybí obvodová nebo párová hrana OSM ${id}, LOD${far ? 1 : 0}.`);
  // Hrana krytiny může po sloučení rovin sousedit se dvěma výplněmi.
  const length = joins.reduce((s, { a, b }) => s + Math.hypot(a[0] - b[0], a[2] - b[2]), 0);
  assert.ok(Math.abs(perimeter - length) < .001,
    `Obvod LOD${far ? 1 : 0} OSM ${id}: hrany ${perimeter}, napojení ${length}.`);
  console.log({ id, lod: far ? 1 : 0, pairedEdges, boundaryEdges, perimeter,
    ridge: asl(Math.max(...surface.flat().map(v => v[1]))) });
  for (const gap of gaps) console.log('Nesoulad hran', JSON.stringify(gap));
  return gaps.filter(g => g.open).length;
}

for (const { tx, id, iprId } of [
  { tx: -4, id: 27580898, iprId: 82892 },
  { tx: -5, id: 34686714, iprId: 78123 },
]) {
  const tz = 0, file = tileFile(tx, tz);
  const bytes = read(file), osm = data('world/' + file);
  const tile = manifest.tiles.find(t => t.file === file);
  assert.equal(sha(bytes), tile.sha256);
  assert.equal(sha(osm), links.sources['world/' + file]);
  const approved = new Map(tile.slots.map(slot => [slot, links.buildings.find(b => b.slot === slot)?.id]));
  const faces = bindIprBuildingTile(decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz), approved, links.buildings);
  const pairs = links.buildings.filter(b => b.id === id);
  assert.equal(pairs.length, 1);
  const [{ slot }] = pairs;
  assert.equal(approved.get(slot), id);
  assert.ok(faces?.has(id));
  assert.equal(manifest.objects.find(o => o.slot === slot).id, iprId);
  const rec = decodeTile(osm).buildings.find(b => b.id === id);
  const far = lod.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === id);
  assert.deepEqual(far.p, rec.p);
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[i * 2], rec.p[i * 2 + 1]));
  const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
  const iprRoof = fitIprRoof(rec, faces.get(id), base);
  assert.ok(iprRoof && iprRoof.eave > Math.max(...heights));
  const info = { rec, base, top, iprRoof };
  const block = [{ b: { ...far, h: far.h + Math.max(...heights) - base }, base, tx, tz }];
  const lod0 = buildTileGeometry([info], () => false);
  const lod1 = buildLodGeometry(block, undefined, true, new Map([[id, info]]));
  const old = buildLodGeometry(block, undefined, true);
  const vertices = (lod1.position.length - old.position.length) / 3, indices = lod1.index.length - old.index.length;
  assert.ok(vertices <= IPR_LOD_RESERVE.vertices && indices <= IPR_LOD_RESERVE.indices);
  console.log({ id, iprId, terrain: heights.map(asl), top: asl(top), eave: asl(iprRoof.eave), vertices, indices });
  for (let x = tx - 1; x <= tx + 1; x++) for (let z = -1; z <= 1; z++) {
    for (const other of decodeTile(data('world/' + tileFile(x, z))).buildings) {
      if (other.id === id) continue;
      assert.deepEqual(partyWalls([{ rec }, { rec: other }]), []);
      assert.ok(area(polygon.intersection(footprint(rec), footprint(other))) < 1e-6,
        'Překryv s OSM ' + other.id);
    }
  }
  for (const [level, mesh] of [lod0, lod1].entries()) {
    const digest = createHash('sha256').update(mesh.position).update(mesh.index).digest('hex');
    console.log('LOD' + level, 'SHA-256 pozic a indexů:', digest);
    coverage(rec, level ? iprRoof.far : iprRoof.near);
    const holes = inspect(mesh, iprRoof, level, id);
    if (holes) {
      console.error('BLOKÉR: OSM ' + id + ', LOD' + level + ', průchozí sondy: ' + holes);
      process.exitCode = 1;
    }
  }
}
