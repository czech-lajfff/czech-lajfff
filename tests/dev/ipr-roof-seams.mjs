// npx vite-node tests/dev/ipr-roof-seams.mjs [--raw=/…/data-raw]
// Bez archivů jen vydané střechy. S nimi navíc převod v paměti, bez registrace.
// Zdroje, otisky, licence a význam sloupců: docs/IPR-LOD1-SPARY.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const json = file => JSON.parse(readFileSync(file));
const data = file => readFileSync('public/data/' + file);
const terrain = decodeTerrain(data('terrain.bin'));
const blocks = decodeLod(data('world/lod.bin')).tiles;
const reserve = new Map();
const raw = process.argv.find(s => s.startsWith('--raw='))?.slice(6);
const sheets = json('tools/ipr-3d/inventory-snapshot.json').sheets;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = ({ bytes, tx, tz }) => decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);

// Stejný krátký úsek i po opravě, nikoli nová sonda odvozená z nalezené díry.
// Oko a střed spáry z #642 (datový podklad © IPR Praha, CC BY 4.0).
const petrin = [
  [[-1631.705654, 94.295467, 407.529282], [-1631.650879, 94.116582, 407.599991]],
  [[-1633.289394, 95.500041, 411.899994], [-1633.199951, 95.321156, 411.899994]],
  [[-1634.724885, 94.291965, 422.346000], [-1634.775208, 94.113079, 422.272057]],
];
const strahov = [
  [[-2174.580608, 112.469453, 162.943593], [-2174.650024, 112.290567, 162.999996]],
  [[-2174.983856, 111.906129, 161.283237], [-2175.070740, 111.727243, 161.261997]],
];

// Řez AP a BP v polovině délky podle #641.
const gazebo = [
  [[-601.631674, 12.245363, 1002.836461], [-601.55, 12.066477, 1002.8]],
  [[-599.265300, 12.295363, 1002.828738], [-599.35, 12.116477, 1002.8]],
];

// Jen jednoduché valby bez stupňů, detailů a T-spojů. Na skutečné síti
// Float32 musí zůstat nepárový právě obvod domu, nikoli vnitřní hrana.
function seams(mesh, surface, joins, probes) {
  const edges = new Map(), triangles = [];
  for (let i = 0; i < mesh.index.length; i += 3) {
    const tri = Array.from(mesh.index.subarray(i, i + 3), k => new Vector3().fromArray(mesh.position, k * 3));
    const [a, b, c] = tri;
    const n = new Vector3().fromArray(mesh.normal, mesh.index[i] * 3);
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    assert.ok(cross.dot(n) > 0);
    if (!n.y) continue;
    assert.ok(cross.y > 0);
    triangles.push(tri);
    for (let j = 0; j < 3; j++) {
      const u = tri[j], v = tri[(j + 1) % 3];
      const key = [u, v].map(p => [p.x, p.z].join()).sort().join('/');
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push([u, v]);
    }
  }
  assert.equal(triangles.length, surface.length);
  let perimeter = 0, pairs = 0, max = 0, gaps = 0;
  for (const pair of edges.values()) {
    const [[a, b]] = pair;
    if (pair.length === 1) {
      perimeter += Math.hypot(a.x - b.x, a.z - b.z);
      continue;
    }
    assert.equal(pair.length, 2);
    const [d, c] = pair[1];
    assert.deepEqual([a.x, a.z, b.x, b.z], [c.x, c.z, d.x, d.z]);
    pairs++;
    const dy = Math.max(Math.abs(a.y - c.y), Math.abs(b.y - d.y));
    max = Math.max(max, dy);
    if (dy > .001) gaps++;
  }
  const length = joins.reduce((s, { a, b }) => s + Math.hypot(a[0] - b[0], a[2] - b[2]), 0);
  assert.ok(Math.abs(perimeter - length) < .001);
  const hits = probes.map(([eye, mid]) => {
    const start = new Vector3(...eye), dir = new Vector3(...mid).sub(start).normalize();
    const cast = shift => {
      const ray = new Ray(start.clone().setY(start.y + shift), dir);
      return triangles.filter(t => {
        const q = ray.intersectTriangle(...t, true, new Vector3());
        return q && q.distanceTo(ray.origin) < .4;
      }).length;
    };
    assert.deepEqual([cast(-.05), cast(.05)], [1, 1]);
    return cast(0);
  });
  if (gaps || hits.some(n => n !== 1)) process.exitCode = 1;
  return { pairs, gaps, max, hits };
}

function measure(tx, tz, id, faces, probes, order) {
  const rec = decodeTile(data('world/' + tileFile(tx, tz))).buildings.find(b => b.id === id);
  const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  const outline = [rec.p, ...(rec.holes ?? [])].map(ring);
  const heights = outline[0].map(([x, z]) => sampleHeight(terrain, x, z));
  const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
  const roof = fitIprRoof(rec, faces, base);
  assert.ok(roof, String(id));
  const info = { rec, base, top, iprRoof: roof };
  const b = blocks.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === id);
  const levels = ring(b.p).map(([x, z]) => sampleHeight(terrain, x, z));
  const low = Math.min(...levels);
  const block = [{ b: { ...b, h: b.h + Math.max(...levels) - low }, base: low, tx, tz }];
  const far = buildLodGeometry(block, undefined, true, new Map([[id, info]]));
  const meshes = [buildTileGeometry([info], () => false), far];
  // Přírůstky náhrad jsou sčitatelné. Altán nemá vlastníka obou dílů.
  if (!order) {
    const file = tileFile(tx, tz), old = buildLodGeometry(block, undefined, true);
    const delta = reserve.get(file) ?? { vertices: 0, indices: 0 };
    delta.vertices += (far.position.length - old.position.length) / 3;
    delta.indices += far.index.length - old.index.length;
    reserve.set(file, delta);
  }
  for (const [lod, surface] of [roof.near, roof.far].entries()) {
    const mesh = meshes[lod], joins = lod ? roof.farJoins : roof.joins, steps = lod ? roof.farRisers : roof.risers;
    // Numericky shodné průsečíky sjednotit jen pro booleovské operace v půdorysu.
    const snap = ([x, z]) => probes ? [x, z] : [Math.round(x * 1e8) / 1e8, Math.round(z * 1e8) / 1e8];
    const parts = surface.map(t => [t.map(([x, , z]) => snap([x, z]))]);
    const footprint = outline.map(r => r.map(snap));
    const union = polygon.union(...parts);
    const area = multiArea(union);
    const overlap = parts.reduce((s, p) => s + multiArea([p]), 0) - area;
    const missing = multiArea(polygon.difference(footprint, union)), extra = multiArea(polygon.difference(union, footprint));
    assert.ok(Math.max(missing, extra) < 1e-6, 'Díra nebo přesah: ' + id);
    const fill = joins.filter(j => Math.max(j.a[1], j.b[1]) - roof.eave >= .001)
      .map(j => ({ ...j, lowA: roof.eave, lowB: roof.eave }));
    const wallArea = [...fill, ...steps].reduce((sum, { a, b, lowA, lowB }) =>
      sum + Math.hypot(a[0] - b[0], a[2] - b[2]) * (a[1] + b[1] - lowA - lowB) / 2, 0);
    const row = { id, order, lod, area, overlap, missing, extra, eave: roof.eave,
      strip: roof.far.filter(t => roof.near.includes(t)).length, wallArea, fills: fill.length,
      skin: surface.reduce((s, t) => s + Math.hypot(...roofNormal(t)) / 2, 0), triangles: surface.length,
      joins: joins.length, steps: steps.length, walls: mesh.index.length / 3 - surface.length - (lod ? 0 : roof.details.length),
      total: mesh.index.length / 3, digest: createHash('sha256').update(mesh.position).update(mesh.normal).update(mesh.index).digest('hex') };
    if (probes) {
      assert.equal(steps.length + roof.details.length, 0);
      assert.ok(Math.abs(overlap) < 1e-6);
      Object.assign(row, seams(mesh, surface, joins, probes));
    }
    console.log(JSON.stringify(row));
  }
}

const catalog = json('src/data/iprBuildingTiles.json');
for (const [file, rows] of Object.entries(catalog)) {
  const { tx, tz } = decodeTile(data('world/' + file));
  const tile = decode({ tx, tz, bytes: data('ipr-3d/' + file) });
  for (const { id, slot } of rows) measure(tx, tz, id, tile.get(slot), id === 34686714 ? strahov : undefined);
}

if (raw) {
  // Čísla slotů jsou pouze lokální pro jednotlivé pokusy, nikoli návrh registru.
  for (const [sheet, rows] of [
    ['57-1', [[-4, 0, 27580898, 82892, 101, petrin], [-5, 0, 34686714, 78123, 102, strahov],
      [-2, 2, 1270978284, 94591, 18, gazebo], [-4, 1, 30029078, 87856, 18],
      [-1, 0, 30279218, 86148, 18], [-1, 0, 30279217, 85996, 19]]],
    ['56-1', [[1, 0, 30751771, 83757, 30]]],
    ['56-2', [[1, 2, 31518935, 99401, 100]]],
  ]) {
    const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
    const path = join(rawDirectory(raw), name + '.zip');
    assert.deepEqual(await fileDigest(path), { bytes, sha256 });
    const records = readShapeArchive(path, 'BD3_Prah' + sheet.slice(1).replace('-', ''), krovakBounds([-2600, -100, 1100, 1600]));
    const objects = prepareObjects(records.filter(r => rows.some(row => row[3] === r.id)), terrain.waterLevelAsl);
    for (const [tx, tz, id, , slot, probes] of rows) {
      if (catalog[tileFile(tx, tz)]?.some(r => r.id === id)) continue; // např. D4 po začlenění
      const group = rows.filter(r => r[0] === tx && r[1] === tz);
      const tiles = encodeTiles(group.map(r => ({ ...objects.find(o => o.id === r[3]), slot: r[4] })));
      console.error(id, tiles.map(t => sha(t.bytes)).join(' '));
      const parts = tiles.map(t => decode(t).get(slot));
      assert.equal(parts.length, probes === gazebo ? 2 : 1);
      if (parts.length === 1) measure(tx, tz, id, parts[0], probes);
      else {
        measure(tx, tz, id, parts.flat(), probes, 'S+J');
        measure(tx, tz, id, parts.reverse().flat(), probes, 'J+S');
      }
    }
  }
}

for (const [file, { vertices, indices }] of reserve) {
  console.error(file, 'Δ vrcholů / indexů:', vertices, indices);
  assert.ok(vertices <= IPR_LOD_RESERVE.vertices && indices <= IPR_LOD_RESERVE.indices, file);
}
