// npx vite-node tests/dev/ipr-zitna-side.mjs --raw=/…/data-raw [--save=A.json | --compare=A.json]
// Část #550. Jen měření v paměti, nikoli výběr do hry. Postup a licence: docs/IPR-ZITNA-BOK.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry.ts';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { fitIprRoof } from '../../src/world/iprRoof.ts';
import { asPolygon, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { BUILDING_BOUNDS, PRAHA1_BUILDING_BATCHES, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = name => readFileSync('public/data/' + name);
const buffer = bytes => Uint8Array.from(bytes).buffer;
const manifest = json('public/data/ipr-3d/manifest.json');
const catalog = json('src/data/iprBuildingTiles.json');
const terrainBytes = read('terrain.bin');
assert.equal(sha(terrainBytes), manifest.terrainSha256);
const terrain = decodeTerrain(buffer(terrainBytes));
assert.ok(!(arg('save') && arg('compare')));
const before = arg('compare') && json(arg('compare'));
const requireSide = arg('require');
assert.ok(requireSide === undefined || (arg('raw') && ['ipr3', 'all'].includes(requireSide)),
  'Pro povinné uzavření použijte --raw=/… a --require=ipr3 nebo --require=all.');
const report = {};

// Pevné řezy nezávislé na tom, zda fitIprRoof bok našel: špička A, horní B a spodní kóta v B.
// Datový podklad © IPR Praha, CC BY 4.0; obrysy © přispěvatelé OpenStreetMap, ODbL 1.0.
const probes = [
  {
    sheet: '56-2', file: 't_1_2.bin', slot: 100, id: 31518935, iprId: 99401,
    world: 'e5728cb1eb185a92fe035e402a2e2f9ef3baacf54f05066bcb0eb9da093c2770',
    digest: '199790440349744cb76591c5e6eecc71dd6430729af5e2083d4fccf9ec3ebe62',
    full: [[592.27798978, 60.0389765, 1121.71475479], [591.77166215, 60.5159765, 1126.54823786], 60.0409765],
    ipr3: [[592.29978740, 60, 1121.70204094], [591.8, 60.5, 1126.5], 60],
  },
  {
    sheet: '56-1', file: 't_1_0.bin', slot: 30, id: 30751771, iprId: 83757,
    world: '9703016abf6222e157c8733f83d40e243a204be35ad0307b64a350268a01007d',
    digest: '0ba3002cad57c7e213b3d68516d2746fbf4416158374cbadcc79dd44dca6f4aa',
    full: [[680.88915168, 27.7989765, 168.55498741], [680.85337060, 31.0799765, 168.41080803], 27.7989765],
    ipr3: [[680.92982736, 27.8, 168.54913679], [680.9, 31.1, 168.4], 27.8],
  },
];

// Včetně klínů menších než 0,01 m². Plošné krytí samo o sobě svislý otvor neodhalí.
function coverage(rec, triangles) {
  const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  const outline = [[rec.p, ...(rec.holes ?? [])].map(p => asPolygon(ring(p))[0][0])];
  const parts = triangles.map(t => asPolygon(t.map(([x, , z]) => [x, z])));
  const union = polygon.union(...parts);
  assert.ok(multiArea(polygon.xor(outline, union)) < 1e-6, 'Přesah nebo chybějící krytina');
  assert.ok(Math.abs(parts.reduce((s, p) => s + multiArea(p), 0) - multiArea(union)) < 1e-6, 'Dvojí krytí');
}

// V síti krytiny před Float32 hledej obě hrany boku, nikoli libovolné blízké plochy.
// Na každém dílčím intervalu právě jedna cesta nahoru a jedna opačná dole.
function checkEdges(surface, [tip, high, lowY]) {
  const a = new Vector3(...tip), b = new Vector3(...high);
  const d = b.clone().sub(a).setY(0), length = d.length();
  d.normalize();
  const project = p => {
    const v = new Vector3(...p).sub(a);
    return { x: v.dot(d), y: v.y, offset: Math.abs(v.x * d.z - v.z * d.x) };
  };
  const spans = [];
  for (const tri of surface) for (let i = 0; i < 3; i++) {
    const p = project(tri[i]), q = project(tri[(i + 1) % 3]);
    const start = Math.max(0, Math.min(p.x, q.x)), end = Math.min(length, Math.max(p.x, q.x));
    if (Math.max(p.offset, q.offset) > 1e-6 || end - start < 1e-6) continue;
    const matches = y => [p, q].every(v => Math.abs(v.y - (y - a.y) * v.x / length) < 1e-6);
    assert.notEqual(matches(b.y), matches(lowY), 'Nesouhlasící výšky hran');
    spans.push({ start, end, upper: matches(b.y), forward: p.x < q.x });
  }
  const cuts = [0, ...spans.flatMap(s => [s.start, s.end]), length].sort((x, y) => x - y);
  for (let i = 1; i < cuts.length; i++) {
    if (cuts[i] - cuts[i - 1] < 1e-6) continue;
    const mid = (cuts[i] + cuts[i - 1]) / 2;
    const edges = spans.filter(s => s.start < mid && mid < s.end);
    assert.equal(edges.length, 2, 'Mezera nebo překryv hran');
    assert.notEqual(edges[0].upper, edges[1].upper);
    assert.notEqual(edges[0].forward, edges[1].forward);
  }
}

function indexed(g) {
  const result = [];
  for (let i = 0; i < g.index.length; i += 3) {
    const vectors = array => Array.from(g.index.subarray(i, i + 3), j => new Vector3().fromArray(array, 3 * j));
    const points = vectors(g.position), normals = vectors(g.normal);
    const [a, b, c] = points;
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    if (normals[0].y === 0) assert.ok(cross.dot(normals[0]) > 0, 'Nulový nebo obrácený líc');
    result.push({ points, normals, cross });
  }
  return result;
}

function section(mesh, [tip, high, lowY, orientation = 1]) {
  const a = new Vector3(...tip), b = new Vector3(...high), low = b.clone().setY(lowY);
  const along = b.clone().sub(a).setY(0), length = along.length();
  along.normalize();
  const n = new Vector3(-along.z, 0, along.x).multiplyScalar(orientation);
  // Právě jeden svislý trojúhelník, nebo prázdná rovina. Nezaměnit se vzdálenější fasádou.
  const walls = mesh.filter(({ points, cross }) => {
    if (Math.abs(cross.y) > 1e-6 * cross.length()) return false;
    if (!points.every(p => Math.abs(n.dot(p.clone().sub(a))) < .0002)) return false;
    const d = points.map(p => along.dot(p.clone().sub(a)));
    return Math.max(...d) > .0002 && Math.min(...d) < length - .0002;
  });
  assert.ok(walls.length <= 1, 'Překryv v rovině boku');
  const [wall] = walls;
  if (wall) {
    for (const p of [a, b, low]) assert.ok(wall.points.some(q => q.distanceTo(p) < .0002));
    assert.ok(wall.cross.clone().normalize().dot(n) > .99999 && wall.normals.every(v => v.dot(n) > .99999));
  }

  const center = a.clone().add(b).add(low).divideScalar(3);
  const cuts = [];
  for (const p of [center, ...[a, b, low].map(q => center.clone().lerp(q, .5))]) {
    const side = sign => p.clone().addScaledVector(n, sign * .002);
    const height = sign => {
      const ray = new Ray(side(sign).setY(1000), new Vector3(0, -1, 0));
      return Math.max(...mesh.map(t => ray.intersectTriangle(...t.points, true, new Vector3())?.y ?? -Infinity));
    };
    const lower = height(1), upper = height(-1);
    assert.ok(Number.isFinite(lower) && lower < p.y && upper > p.y, 'Chybí nižší či vyšší plocha');
    const hits = (sign, cull) => {
      const ray = new Ray(side(sign), n.clone().multiplyScalar(-sign));
      return mesh.filter(t => {
        const hit = ray.intersectTriangle(...t.points, cull, new Vector3());
        return hit && hit.distanceTo(p) < .001;
      }).length;
    };
    const counts = [hits(1, true), hits(-1, true), hits(1, false), hits(-1, false)];
    assert.deepEqual(counts, wall ? [1, 0, 1, 1] : [0, 0, 0, 0]);
    cuts.push({ lower, upper, counts });
  }
  return { wall, cuts };
}

function inspect(key, mesh, surface, steps, cut, required) {
  const old = before?.[key];
  let added;
  if (before) {
    assert.ok(old && [0, 1].includes(steps.length - old.steps), key);
    if (steps.length > old.steps) {
      const { a, b, lowA, lowB, nx, nz } = steps.at(-1);
      assert.equal(a[1], lowA);
      const orientation = Math.sign((b[0] - a[0]) * nz - (b[2] - a[2]) * nx);
      checkEdges(surface, [a, b, lowB]);
      added = section(mesh, [a, b, lowB, orientation]).wall;
      assert.ok(added, key);
    }
  }
  const digest = skip => sha(new Float32Array(mesh.filter(t => t !== skip)
    .flatMap(t => [...t.points, ...t.normals].flatMap(p => p.toArray()))));
  if (old) assert.equal(digest(added), old.digest, key + ': ostatní plochy, normály i pořadí');
  const row = report[key] = { steps: steps.length, triangles: mesh.length, digest: digest() };
  if (cut) {
    checkEdges(surface, cut);
    const { wall, cuts } = section(mesh, cut);
    if (required) assert.ok(wall, key + ': otevřený bok');
    if (added) assert.equal(wall, added);
    row.cuts = cuts;
    row.area = wall ? wall.cross.length() / 2 : 0;
    console.log(key, row.area.toFixed(6), 'm²', cuts[0]);
  } else if (added) console.log(key, '+1 bok, m²:', (added.cross.length() / 2).toFixed(6));
}

function measure(file, rows, bytes, full) {
  const { buildings, tx, tz } = decodeTile(buffer(read('world/' + file)));
  const decoded = decodeIprTile(buffer(bytes), tx, tz);
  for (const row of rows) {
    const { id, slot } = row, rec = buildings.find(b => b.id === id);
    const ys = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
    const base = Math.min(...ys), top = Math.max(...ys) + rec.h;
    for (const stage of full ? ['full', 'ipr3'] : ['ipr3']) {
      const key = id + '/' + stage;
      const faces = stage === 'full' ? full.find(o => o.slot === slot).faces : decoded.get(slot);
      const iprRoof = fitIprRoof(rec, faces, base);
      // Některé vydané domy lze osadit až po kvantování. I odmítnutí musí v A/B souhlasit.
      if (!iprRoof && stage === 'full' && !row.full) {
        console.log(key, 'nelze osadit');
        if (before) assert.equal(before[key], null, key);
        report[key] = null;
        continue;
      }
      assert.ok(iprRoof, key);
      if (row[stage]) {
        coverage(rec, iprRoof.near);
        coverage(rec, iprRoof.far);
      }
      const info = { rec, base, top, iprRoof };
      const near = buildTileGeometry([info], () => false);
      const far = buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[id, info]]));
      const required = requireSide === 'all' || requireSide === stage;
      const nearKey = key + '/LOD0', farKey = key + '/LOD1';
      inspect(nearKey, indexed(near), iprRoof.near, iprRoof.risers, row[stage], required);
      inspect(farKey, indexed(far), iprRoof.far, iprRoof.farRisers, row[stage], required);
      if (row[stage]) assert.equal(report[nearKey].area, report[farKey].area, key);
      if (before) assert.equal(report[nearKey].triangles - before[nearKey].triangles,
        report[farKey].triangles - before[farKey].triangles, key + ': rozdílný přírůstek v LOD');
    }
  }
}

// Stejný převod jako ve hře, ale bez zápisu, registrace a bez použití cizích větví.
const sheets = json('tools/ipr-3d/inventory-snapshot.json').sheets;
async function source(sheet, bounds, rows) {
  const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
  const file = join(rawDirectory(arg('raw')), name + '.zip');
  assert.deepEqual(await fileDigest(file), { bytes, sha256 });
  const selected = rows.map(r => ({ slot: r.slot, id: r.iprId ?? manifest.objects.find(o => o.slot === r.slot).id }));
  const records = readShapeArchive(file, 'BD3_Prah' + sheet.slice(1).replace('-', ''), krovakBounds(bounds));
  const objects = prepareObjects(records.filter(r => selected.some(o => o.id === r.id)), terrain.waterLevelAsl);
  return selected.map(({ slot, id }) => {
    const object = objects.find(o => o.id === id);
    assert.ok(object && !object.invalid.some(f => f.type === 'Strecha'));
    return { ...object, slot };
  });
}

// Obálka všech vydaných dávek listu 57-1 včetně pilotu. D4 leží východně od Kampy.
const boxes = [BUILDING_BOUNDS, ...PRAHA1_BUILDING_BATCHES.map(batch => batch.bounds)];
const bounds = [
  Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])),
  Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3])),
];
const issuedOnly = process.argv.includes('--issued-only');
if (issuedOnly) assert.ok(arg('raw') && !requireSide, '--issued-only vyžaduje --raw a nelze ho spojit s --require.');
const issued = arg('raw') && await source('57-1', bounds, Object.values(catalog).flat());
const packed = issued && encodeTiles(issued);
for (const [file, rows] of Object.entries(catalog)) {
  const bytes = read('ipr-3d/' + file);
  assert.equal(sha(bytes), manifest.tiles.find(t => t.file === file).sha256);
  if (packed) assert.equal(sha(packed.find(t => t.file === file).bytes), sha(bytes), file);
  measure(file, rows, bytes, issued);
}
console.log('Vydané střechy:', Object.values(catalog).flat().length);
if (!arg('raw')) console.log('Bez --raw ověřeny pouze vydané IPR3, nikoli sondy a plná přesnost.');
else if (issuedOnly) console.log('Ověřen převod vydaných střech bez nevydaných sond.');
else for (const probe of probes) {
  const { tx, tz } = decodeTile(buffer(read('world/' + probe.file)));
  assert.equal(sha(read('world/' + probe.file)), probe.world);
  const bounds = [tx, tz, tx + 1, tz + 1].map(x => x * TILE_SIZE);
  const objects = await source(probe.sheet, bounds, [probe]);
  const tiles = encodeTiles(objects);
  assert.equal(tiles.length, 1);
  assert.equal(sha(tiles[0].bytes), probe.digest);
  measure(probe.file, [probe], tiles[0].bytes, objects);
}
if (before) assert.deepEqual(Object.keys(report).sort(), Object.keys(before).sort());
if (arg('save')) writeFileSync(arg('save'), JSON.stringify(report, null, 2), { flag: 'wx' });
