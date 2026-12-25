// Část #550. npx vite-node tests/offline/jizdarna-overlap.mjs --raw=/…/data-raw
// Jen v paměti. Dvě sondy mimo registr (#629 a #626); původ vstupů viz docs/IPR-JIZDARNA-PREKRYV.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { asPolygon, clipTriangle, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects, BUILDING_BOUNDS, BUILDING_TILE,
  PRAHA1_BUILDING_BATCHES } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { coverage, LIMIT, proposeRoof } from '../../tools/ipr-3d/roof-overlap.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const raw = rawDirectory(process.argv.find(a => a.startsWith('--raw='))?.slice(6));
const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(read('terrain.bin'));
const lod = decodeLod(read('world/lod.bin'));
const registry = JSON.parse(readFileSync(new URL('../../src/data/iprBuildingTiles.json', import.meta.url)));
const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
assert.deepEqual(worldPipelineHash(), JSON.parse(read('world/pipeline.json')));
const files = new Map();
for (const sheet of ['57-1', '56-2']) {
  const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
  const zip = join(raw, name + '.zip');
  assert.deepEqual(await fileDigest(zip), { bytes, sha256 });
  files.set(sheet, zip);
}

function source({ tile, bounds, sheet = '57-1', stem = 'BD3_Prah71' }, selection) {
  const candidates = prepareObjects(readShapeArchive(files.get(sheet), stem, krovakBounds(bounds)), terrain.waterLevelAsl);
  const { buildings } = decodeTile(read('world/' + tileFile(...tile)));
  const objects = acceptedObjects(matchBuildings(buildings, candidates, selection), candidates);
  assert.equal(objects.length, selection.length);
  return objects;
}

function pack(objects, tile) {
  const files = encodeTiles(objects);
  assert.deepEqual(files.map(f => f.file), [tileFile(...tile)]);
  const { bytes } = files[0];
  const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, ...tile);
  assert.equal(decoded.size, objects.length);
  return { bytes, decoded };
}

// Po převodu na Float32 musí mít souvislá krytina bez dvora jedinou
// uzavřenou hranici. Vnitřní hrany párujeme přesně, bez přichytávání.
function singleBoundary(triangles) {
  const key = p => [p.x, p.z].join(',');
  const edges = triangles.flatMap(t => t.map((a, i) => [key(a), key(t[(i + 1) % 3])]));
  const rim = edges.filter(([a, b]) => !edges.some(([p, q]) => a === q && b === p));
  const next = new Map(rim);
  if (!rim.length || next.size !== rim.length) return false;
  const start = rim[0][0];
  let p = start;
  while (next.has(p)) {
    const q = next.get(p);
    next.delete(p);
    p = q;
  }
  return p === start && !next.size;
}

// Stejný průchod jako v #629: orientace podle indexů, nikoli jen normál pro osvětlení.
// Navíc počítáme všechny průsečíky sousedních líců v témže místě a paprsky nad krytinou.
const vector = p => new Vector3(...p);
const down = new Vector3(0, -1, 0);
function rays({ index, position, normal }, eave, surface, courtyard) {
  const planes = surface.map(t => t.map(vector));
  const vertical = p => new Ray(p.clone().setY(1000), down);
  const hit = (ray, t, cull = true) => ray.intersectTriangle(...t, cull, new Vector3());
  const center = ([a, b, c]) => a.clone().add(b).add(c).divideScalar(3);
  const stats = { top: 0, multiple: 0, walls: 0, front: 0, back: 0, buried: 0, open: 0, duplicate: 0 };
  for (const t of planes) {
    const ray = vertical(center(t));
    const hits = planes.filter(f => hit(ray, f));
    if (hits.includes(t)) stats.top++;
    if (hits.length > 1) stats.multiple++;
  }
  const walls = [], rendered = [];
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    const t = Array.from(index.subarray(i, i + 3), k => new Vector3().fromArray(position, 3 * k));
    if (n.y > 0) rendered.push(t);
    if (n.y === 0 && t.every(p => p.y >= eave - .0001)) walls.push({ n, t });
  }
  stats.walls = walls.length;
  stats.rendered = rendered.length;
  stats.singleBoundary = singleBoundary(rendered);
  stats.badTop = rendered.filter(t => {
    const ray = vertical(center(t));
    return !hit(ray, t) || rendered.some(f => f !== t && hit(ray, f));
  }).length;
  stats.badSide = 0;
  stats.float32 = coverage(rendered.map(t => t.map(p => p.toArray())));
  // Řez u dvora z #626: právě jeden líc, nesmí zmizet ani být zdvojený.
  if (courtyard) {
    const [a, b, c] = courtyard.map(vector);
    const mid = center([a, b, c]);
    const axis = b.sub(a).cross(c.sub(a)).normalize();
    for (const sign of [-1, 1]) {
      const ray = new Ray(mid.clone().addScaledVector(axis, sign * .002), axis.clone().multiplyScalar(-sign));
      const matches = walls.filter(w => hit(ray, w.t, false)?.distanceTo(mid) < .001);
      assert.equal(matches.length, 1);
      const [u, v, w] = matches[0].t;
      assert.equal(!!hit(ray, matches[0].t), sign === -1);
      assert.ok(Math.abs(v.clone().sub(u).cross(w.clone().sub(u)).length() / 2 - 1.206) < .001);
    }
  }
  for (const { n, t } of walls) {
    const p = center(t);
    for (const sign of [1, -1]) {
      const side = d => p.clone().addScaledVector(n, sign * d);
      const ray = new Ray(side(.01), n.clone().multiplyScalar(-sign));
      if (hit(ray, t)) stats[sign > 0 ? 'front' : 'back']++;
      const close = new Ray(side(.002), ray.direction);
      if (!!hit(close, t) !== (sign > 0)) stats.badSide++;
      const count = walls.filter(w => hit(close, w.t, false)?.distanceTo(p) < .001).length;
      if (count !== 1) stats.duplicate++;
      const probe = vertical(side(.002));
      const above = planes.some(f => hit(probe, f)?.y > p.y);
      if (rendered.some(f => hit(probe, f)?.y > p.y) !== (sign < 0)) stats.badSide++;
      if (sign > 0 && above) stats.buried++;
      if (sign < 0 && !above) stats.open++;
    }
  }
  return stats;
}

// Na zvýšeném sedle mají být proti sobě celé protisměrné hrany.
// Měříme i svislou neshodu, která v ploše průmětu není vidět.
function seams(surface, steps) {
  const edges = surface.flatMap(t => t.map((a, i) => [a, t[(i + 1) % 3]]));
  const same = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]) < 1e-6;
  const gaps = [];
  let closed = 0;
  for (const [a, b] of edges) for (const [d, c] of edges) {
    if (!same(a, c) || !same(b, d)) continue;
    const delta = Math.max(a[1] - c[1], b[1] - d[1]);
    if (delta < 1e-6) continue;
    const fits = (p, q, lowP, lowQ) => same(a, p) && same(b, q) &&
      Math.max(Math.abs(a[1] - p[1]), Math.abs(b[1] - q[1]), Math.abs(c[1] - lowP), Math.abs(d[1] - lowQ)) < 1e-6;
    if (steps.some(s => fits(s.a, s.b, s.lowA, s.lowB) || fits(s.b, s.a, s.lowB, s.lowA))) closed++;
    else gaps.push({ a, b, delta });
  }
  return { closed, gaps };
}

const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const levels = b => points(b.p).map(([x, z]) => sampleHeight(terrain, x, z));
function measure({ tile: [tx, tz], id, sections }, faces, courtyard) {
  const rec = decodeTile(read('world/' + tileFile(tx, tz))).buildings.find(b => b.id === id);
  const far = lod.tiles.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === id);
  const base = Math.min(...levels(rec));
  const roof = fitIprRoof(rec, faces, base);
  assert.ok(roof);
  const info = { rec, base, top: Math.max(...levels(rec)) + rec.h, iprRoof: roof };
  const low = Math.min(...levels(far));
  const b = { ...far, h: far.h + (Math.max(...levels(far)) - low) };
  const meshes = [buildTileGeometry([info], isHiddenBuilding),
    buildLodGeometry([{ b, base: low, tx, tz }], undefined, true, new Map([[id, info]]))];
  const outline = [[rec.p, ...(rec.holes ?? [])].map(p => asPolygon(points(p))[0][0])];
  const raw = coverage(faces.filter(f => f.kind === 1).map(f => f.points));
  const results = [roof.near, roof.far].map((surface, i) => {
    const stats = rays(meshes[i], roof.eave, surface, courtyard);
    const steps = i ? roof.farRisers : roof.risers;
    const parts = sections?.map(rect => coverage(surface.flatMap(t => clipTriangle(t, rect))).overlap);
    return { ...coverage(surface, outline), parts, ...stats, ...seams(surface, steps), steps: steps.length, count: surface.length,
      peak: Math.max(...surface.flat().map(p => p[1])), triangles: meshes[i].index.length / 3 };
  });
  return { raw, lod: results, area: multiArea(outline), eave: roof.eave, seam: roof.seamWidth };
}

// Nový návrh se zkouší nad všemi vydanými objekty, ne jen na vybrané sondě.
const trial = o => ({ ...o, faces: proposeRoof(o.faces) ?? o.faces });
const published = [];
for (const batch of [{ tile: BUILDING_TILE, bounds: BUILDING_BOUNDS }, ...PRAHA1_BUILDING_BATCHES]) {
  const file = tileFile(...batch.tile);
  const rows = registry[file];
  const objects = source(batch, rows);
  const { bytes, decoded } = pack(objects.map(trial), batch.tile);
  assert.deepEqual(bytes, read('ipr-3d/' + file));
  for (const { slot, id } of rows) {
    const { lod } = measure({ ...batch, id }, decoded.get(slot));
    published.push({ id, lod });
  }
}
assert.equal(published.length, Object.values(registry).flat().length);

const jizdarna = { tile: [-4, -2], bounds: [-1750, -690, -1540, -465], slot: 101, id: 30027307, iprId: 66351,
  sections: [[-1700, -600, -1600, -588], [-1700, -588, -1600, -550]] };
const zitna = { tile: [1, 2], bounds: [540, 1060, 680, 1180], sheet: '56-2', stem: 'BD3_Prah62',
  slot: 100, id: 31518935, iprId: 99401,
  courtyard: [[591.8, 60, 1126.5], [592.299787, 60, 1121.702041], [591.8, 60.5, 1126.5]] };

function probe(sample) {
  assert.ok(!Object.values(registry).flat().some(row => row.id === sample.id), 'Sonda není schválená vazba.');
  const [object] = source(sample, [sample]);
  const next = trial(object);
  const inspect = o => {
    const { bytes, decoded } = pack([o], sample.tile);
    const faces = decoded.get(o.slot);
    return { sha256: sha(bytes), before: measure(sample, o.faces), after: measure(sample, faces, sample.courtyard), faces };
  };
  return [inspect(object), inspect(next)];
}

const [original, fixed] = probe(jizdarna);
const [control, repeated] = probe(zitna);
assert.deepEqual(control, repeated);
assert.equal(control.sha256, '199790440349744cb76591c5e6eecc71dd6430729af5e2083d4fccf9ec3ebe62');
assert.ok(fixed.faces.length >= original.faces.length);
const vertices = fixed.faces.flatMap(f => f.points);
for (const v of original.faces.flatMap(f => f.points)) assert.ok(vertices.some(p => p.every((x, i) => x === v[i])));

function checkSurface(stage) {
  assert.ok(stage.raw.overlap < LIMIT && !stage.raw.degenerate);
  for (const row of stage.lod) {
    assert.ok(row.overlap < LIMIT && row.gap + row.outside < LIMIT && Math.abs(row.sum - stage.area) < LIMIT);
    assert.ok(row.walls > 0 && row.front === row.walls && row.top === row.count);
    assert.equal(row.rendered, row.count);
    assert.equal(row.badSide, 0);
    assert.equal(row.back + row.multiple + row.open + row.buried + row.duplicate + row.degenerate, 0);
  }
}

// Žitná je kontrola zachování, ne kandidát na vydání. Případné vady
// Float32 vykázat, nikoliv předepsat jejich počet. Shoda celé sondy výše.
checkSurface(control.after);
for (const stage of [fixed.before, fixed.after]) {
  checkSurface(stage);
  assert.equal(stage.seam, 0);
  for (const row of stage.lod) {
    assert.ok(row.gap + row.outside + row.overlap < 1e-8);
    assert.equal(row.badTop + row.float32.degenerate, 0);
    assert.ok(row.singleBoundary && row.float32.overlap < 1e-8);
    assert.equal(row.steps, 6);
    assert.equal(row.closed, row.steps);
  }
}
for (const [i, row] of fixed.after.lod.entries()) {
  const before = original.after.lod[i];
  assert.ok(Math.abs(before.parts[0] + before.parts[1] - before.overlap) < 1e-8);
  assert.equal(row.peak, before.peak);
  for (const gap of row.gaps) {
    const matches = p => Math.hypot(...p.a.map((v, j) => v - gap.a[j]), ...p.b.map((v, j) => v - gap.b[j])) < 1e-6;
    assert.ok(before.gaps.some(p => matches(p) && gap.delta <= p.delta + 1e-8), 'Nová svislá neshoda.');
  }
}
assert.ok(Math.abs(fixed.after.eave - original.before.eave) < .01);
const review = published.filter(o => o.lod.some(l => l.overlap >= LIMIT)).map(o => o.id);
console.log(JSON.stringify({ published, review, original, fixed, zitna: control },
  (key, value) => ['shape', 'faces', 'a', 'b'].includes(key) ? undefined : value, 2));
