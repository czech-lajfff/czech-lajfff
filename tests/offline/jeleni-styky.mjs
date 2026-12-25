// Nezávislá diagnostika, nikoli registr. Spuštění a původ dat: docs/IPR-JELENI-STYKY.md.
// Datový podklad © IPR Praha, CC BY 4.0; vazby © přispěvatelé OpenStreetMap, ODbL 1.0.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { buildLodGeometry, buildTileQuadrants, markArcades, markFreeEdges, markGableEdges,
  markShopEdges } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isCityWall } from '../../src/world/cityWalls';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { asPolygon, clipTriangle, cross, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.split('=')[1];
const strict = process.argv.includes('--strict');
const faults = new Set();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = p => readFileSync(new URL('../../public/data/' + p, import.meta.url));
const json = bytes => JSON.parse(bytes.toString());
const tx = -5, tz = -2, file = tileFile(tx, tz);
const tile = decodeTile(read('world/' + file)), terrain = decodeTerrain(read('terrain.bin'));
const far = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz);
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, json(read('world/pipeline.json')));
const inputs = {};
for (const name of ['world/' + file, 'world/lod.bin', 'world/base.bin', 'terrain.bin']) inputs[name] = sha(read(name));
const archive = join(rawDirectory(arg('raw')), SOURCES.buildings.file);
const { bytes, sha256 } = SOURCES.buildings;
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
const records = readShapeArchive(archive, 'BD3_Prah71', krovakBounds([-2240, -660, -2010, -495]));
const objects = prepareObjects(records, terrain.waterLevelAsl);
const ids = [42747846, 42747854, 42747855, 42747847, 42747856];
const selection = [65360, 65359, 65356].map((iprId, i) => ({ id: ids[i + 1], iprId, slot: 30 + i }));
const matches = matchBuildings(tile.buildings, objects, selection);
const source = acceptedObjects(matches, objects);
assert.equal(source.length, 3);
const report = { pipeline, inputs, sha256, houses: {}, batches: {}, rows: {} };

const xz = ([x, , z]) => [x, z];
const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]);
const footprint = p => asPolygon(ring(p));
const dist = ([x, z], [u, v]) => Math.hypot(u - x, v - z);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const edges = triangles => triangles.flatMap(t => t.map((a, i) => [a, t[(i + 1) % 3], t[(i + 2) % 3]]));
const roofs = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const positive = ts => ts.filter(t => cross(t)[1] > 1e-9);
const vertical = ts => ts.filter(t => Math.abs(cross(t)[1]) < 1e-9);

// Ani úzké desky nevyřazovat podle produkčního prahu. Sjednocení samo skryje dvojí krytinu.
function areas(triangles, reference, inspect = false) {
  const parts = triangles.filter(t => cross(t)[1]).map(t => asPolygon(t.map(xz)));
  const sum = parts.reduce((s, p) => s + multiArea(p), 0);
  const shape = polygon.union(...parts);
  const union = multiArea(shape);
  const holes = polygon.difference(reference, shape);
  const stats = { sum, union, overlap: Math.max(0, sum - union), gap: multiArea(holes),
    outside: multiArea(polygon.difference(shape, reference)) };
  if (inspect) {
    stats.holesXZ = holes;
    stats.multiple = [];
    // Průnik dvou trojúhelníků je konvexní: průměr vrcholů leží uvnitř.
    if (stats.overlap > 1e-8) for (const [i, p] of parts.entries()) for (const q of parts.slice(i + 1)) {
      const both = polygon.intersection(p, q);
      if (multiArea(both) < 1e-8) continue;
      const vertices = both[0][0].slice(0, -1);
      const mid = [0, 1].map(k => vertices.reduce((s, v) => s + v[k], 0) / vertices.length);
      const a = point(mid, 110), b = point(mid, 86);
      stats.multiple.push({ vertices, mid, area: multiArea(both),
        down: shoot(triangles, a, b, true).map(p => p[1]), up: shoot(triangles, b, a, false).map(p => p[1]) });
    }
  }
  return stats;
}

function batch(name, indices) {
  const links = indices.map((k, i) => ({ id: selection[k].id, slot: 30 + i }));
  const items = indices.map((k, i) => ({ ...source[k], slot: links[i].slot }));
  const files = encodeTiles(items);
  assert.deepEqual(files.map(f => f.file), [file]);
  const data = files[0].bytes;
  const digest = sha(data);
  const approved = new Map(links.map(l => [l.slot, l.id]));
  let actualLinks = links;
  if (arg(name)) {
    const load = p => readFileSync(join(arg(name), p));
    const meta = json(load('manifest.json')).tiles.find(t => t.file === file);
    assert.equal(meta.sha256, digest);
    assert.ok(data.equals(load(file)));
    const osm = json(load('osm-links.json'));
    assert.equal(osm.sources['world/' + file], inputs['world/' + file]);
    actualLinks = osm.buildings;
  }
  const decoded = decodeIprTile(Uint8Array.from(data).buffer, tx, tz);
  assert.equal(bindIprBuildingTile(decoded, approved, []), null);
  const bound = bindIprBuildingTile(decoded, approved, actualLinks);
  assert.equal(bound?.size, items.length);
  report.batches[name] = { sha256: digest, bytes: data.length, links };
  return bound;
}
const B = batch('B', [1]), C = batch('C', [0, 1, 2]);
assert.deepEqual(B.get(ids[2]), C.get(ids[2]));

const ground = (x, z) => sampleHeight(terrain, x, z);
const roads = decodeBase(read('world/base.bin')).passages;
const passages = passagePlanner(roads.filter(isBuildingPassage), ground);
const wall = { height: ground, passages: roads.filter(r => !r.arc).map(r => r.p) };
function place(rec) {
  const heights = ring(rec.p).map(p => ground(...p));
  return { rec, base: Math.min(...heights), top: Math.max(...heights) + rec.h, streetHeight: ground };
}
const placed = tile.buildings.map(place);
for (const b of placed) if (isCityWall(b.rec)) b.wall = wall;
markShopEdges(placed, tile.pois);
markGableEdges(placed, tile.roads);
markFreeEdges(placed);
markArcades(placed, tile.roads);
for (const b of placed) {
  const { rec } = b;
  if (!b.wall && !b.arcades && !rec.minH && rec.h >= 4.2 && !isChurchBuilding(rec) && !isHiddenBuilding(rec)) {
    b.passage = passages([rec.p, ...(rec.holes ?? [])]);
  }
}
function one(list, id) {
  const hits = list.filter(b => (b.rec ?? b.b ?? b).id === id);
  assert.equal(hits.length, 1, 'Nejednoznačná vazba ' + id);
  return hits[0];
}

// Stopa IPR, ořez na dlaždici, ořez na OSM před/po skutečném IPR3 a kontrolní
// osazení bez kvantování. Svislá Stena není vstupem encodeTiles.
for (const [i, { id, iprId }] of selection.entries()) {
  const { rec, base } = one(placed, id);
  const raw = roofs(source[i].faces), packed = roofs(C.get(id));
  const clipped = raw.flatMap(t => clipTriangle(t, [-2500, -1000, -2000, -500]));
  assert.deepEqual(clipped, raw);
  const ref = footprint(rec.p);
  const crop = ts => ts.map(t => polygon.intersection(asPolygon(t.map(xz)), ref));
  const cropped = ts => {
    const pieces = crop(ts);
    const union = multiArea(polygon.union(...pieces));
    return { union, overlap: Math.max(0, pieces.reduce((n, p) => n + multiArea(p), 0) - union) };
  };
  assert.equal(packed.length, raw.length, 'Změna počtu desek vyžaduje nové přiřazení.');
  const flips = raw.flatMap((t, j) => {
    const from = cross(t)[1] / 2, to = cross(packed[j])[1] / 2;
    return from * to < 0 ? [{ j, from, to, retained: multiArea(crop([packed[j]])[0]) }] : [];
  });
  const control = fitIprRoof(rec, source[i].faces, base);
  assert.ok(control);
  const walls = records.filter(r => r.id === iprId && r.type === 'Stena');
  report.houses[193 + i] = {
    id, iprId, dates: source[i].dates, iou: matches[i].candidates[0].iou,
    walls: walls.length, triangles: raw.length, source: areas(raw, ref), clipped: cropped(clipped),
    packed: areas(packed, ref), cropped: cropped(packed), flips,
    unroundedSteps: [control.risers.length, control.farRisers.length],
  };
  if (!i) {
    const corner = raw.flat().filter(p => dist(xz(p), [-2160.5, -566.2]) < .05);
    const side = walls.find(w => {
      const points = w.rings.flat().map(p => iprToLocal(p, terrain.waterLevelAsl));
      return corner.every(q => points.some(p => dist(xz(p), xz(q)) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6));
    });
    assert.ok(side && new Set(corner.map(p => p[1])).size === 2);
    report.corner = { record: side.record, xz: xz(corner[0]), levels: [...new Set(corner.map(p => p[1]))] };
  }
}

// Kontrolujeme skutečně indexované trojúhelníky Float32, včetně směru vinutí.
// Po rozdělení podle domů ověřit včetně násobností proti celé dlaždici.
function indexed(g) {
  const point = k => Array.from(g.position.subarray(3 * k, 3 * k + 3));
  return Array.from({ length: (g.detail?.start ?? g.index.length) / 3 },
    (_, i) => [0, 1, 2].map(j => point(g.index[3 * i + j])));
}
function build(name, faces) {
  const near = ids.map(id => {
    const b = { ...one(placed, id) };
    assert.ok(!b.arcades && !b.rec.holes && !b.passage);
    if (faces.has(id)) {
      b.iprRoof = fitIprRoof(b.rec, faces.get(id), b.base);
      assert.ok(b.iprRoof);
    }
    return b;
  });
  const replacements = new Map(near.filter(b => b.iprRoof).map(b => [b.rec.id, b]));
  const farList = far.buildings.filter(b => !isHiddenBuilding(b)).map(b => {
    if (isCityWall(b)) return { b, base: 0, tx, tz };
    const { base, top } = place(b);
    return { b: { ...b, h: top - base }, base, tx, tz };
  });
  const close = list => buildTileQuadrants(list, isHiddenBuilding, -2250, -750).filter(Boolean);
  const distant = list => buildLodGeometry(list, ground, true, replacements);
  const quads = close(placed.map(b => replacements.get(b.rec.id) ?? b));
  const blocks = distant(farList);
  const shape = { near: quads.map(g => [sha(g.position), sha(g.index)]),
    far: sha(blocks.position), farIndices: sha(Uint32Array.from(blocks.index)) };
  report.batches[name] = { ...report.batches[name], shape };
  if (arg('browser')) {
    const path = join(arg('browser'), name, name === 'A' ? 'main.json' : 'davka.json');
    assert.deepEqual(shape, json(readFileSync(path)).shape, 'Neshoda s prohlížečem: ' + name);
  }
  const whole = [quads.flatMap(indexed), indexed(blocks)];
  const selected = [near, ids.map(id => one(farList, id))];
  return selected.map((list, lod) => {
    const single = item => lod ? indexed(distant([item])) : close([item]).flatMap(indexed);
    const houses = list.map((item, i) => ({
      p: lod && !replacements.has(ids[i]) ? item.b.p : near[i].rec.p,
      roof: near[i].iprRoof, mesh: single(item),
    }));
    const key = t => t.flat().join();
    const counts = new Map();
    for (const t of whole[lod]) counts.set(key(t), (counts.get(key(t)) ?? 0) + 1);
    for (const h of houses) for (const t of h.mesh) {
      assert.ok(counts.get(key(t)) > 0, 'V dávce chybí trojúhelník.');
      counts.set(key(t), counts.get(key(t)) - 1);
    }
    return houses;
  });
}
const variants = { A: build('A', new Map()), B: build('B', B), C: build('C', C) };
for (const lod of [0, 1]) for (const [i, id] of ids.entries()) {
  const { A, B, C } = variants;
  if (i !== 2) assert.deepEqual(B[lod][i].mesh, A[lod][i].mesh);
  if (i === 0 || i === 2 || i === 4) assert.deepEqual(C[lod][i].mesh, B[lod][i].mesh);
  if (i >= 1 && i <= 3) assert.notDeepEqual(C[lod][i].mesh, A[lod][i].mesh, String(id));
}

function frame([x, z], [u, v]) {
  const len = Math.hypot(u - x, v - z);
  const a = (u - x) / len, b = (v - z) / len;
  return { len, n: [b, -a], at: s => [x + a * s, z + b * s],
    along: ([i, j]) => a * (i - x) + b * (j - z), across: ([i, j]) => b * (i - x) - a * (j - z) };
}
const point = ([x, z], y) => [x, y, z];
const shift = (p, n, s) => p.map((v, i) => v + s * n[i]);
const vector = p => new Vector3(...p);
function shoot(ts, start, end, cull) {
  const dir = vector(end).sub(vector(start));
  const len = dir.length(), ray = new Ray(vector(start), dir.normalize());
  const hits = [];
  for (const t of ts) {
    const p = ray.intersectTriangle(...t.map(vector), cull, new Vector3());
    if (p && p.distanceTo(ray.origin) <= len) hits.push(p.toArray());
  }
  return hits.sort((p, q) => vector(p).distanceTo(ray.origin) - vector(q).distanceTo(ray.origin));
}

// Od líce k rubu a zpět, se zahazováním rubu i bez něj. Mimo lokální
// úsek se nic nepočítá: vzdálená fasáda za otvorem není jeho výplň.
function probe(ts, centre, n, y, radius = .002) {
  const a = point(shift(centre, n, radius), y), b = point(shift(centre, n, -radius), y);
  return [[a, b], [b, a]].map(([p, q]) => ({
    front: shoot(ts, p, q, true).length, both: shoot(ts, p, q, false).length,
  }));
}
const good = ([out, back]) => out.front && out.both && back.both && !back.front;
const inside = (a, b) => a * b < 0 ? [a / (a - b)] : [];
const sorted = ns => [...new Set(ns)].sort((a, b) => a - b);
function spans(cuts) {
  const values = sorted(cuts);
  return values.slice(1).map((b, i) => [values[i], b]).filter(([a, b]) => b - a > 1e-8);
}
const value = (a, b, t) => a + t * (b - a);

// Plocha nepodepřená správně orientovanými svislými trojúhelníky.
// Osa s může být společná i pro dvě nekolineární fasády.
function support(ts, side, axis, n, band) {
  const panels = vertical(ts).filter(t => t.every(p => Math.abs(side.across(xz(p))) < .00025));
  const front = panels.filter(t => {
    const [x, , z] = cross(t);
    return x * n[0] + z * n[1] > 0;
  });
  const shapes = front.map(t => asPolygon(t.map(p => [axis.along(xz(p)), p[1]])));
  const missing = shapes.length ? polygon.difference(band, ...shapes) : band;
  return { area: multiArea(missing), missing };
}

// Vnitřní styk: překrýt úseky dvou protisměrných hran, i když se liší
// jejich dělení. Výšku odečíst na OBOU koncích, nikoli novým hledáním
// nejbližší desky. Otočení pořadí výšek uvnitř úseku je další řez.
function seams(ts) {
  const all = edges(positive(ts)), result = [];
  for (const [i, [a, b]] of all.entries()) {
    const axis = frame(xz(a), xz(b));
    for (const [p, q] of all.slice(i + 1)) {
      if ([p, q].some(u => Math.abs(axis.across(xz(u))) > 1e-7)) continue;
      const s = axis.along(xz(p)), e = axis.along(xz(q));
      const l = Math.max(0, e), r = Math.min(axis.len, s);
      if (r - l < 1e-7) continue;
      const first = d => value(a[1], b[1], d / axis.len);
      const second = d => value(q[1], p[1], (d - e) / (s - e));
      const dy = d => first(d) - second(d);
      for (const [u, v] of spans([l, r, ...inside(dy(l), dy(r)).map(t => value(l, r, t))])) {
        if (Math.max(Math.abs(dy(u)), Math.abs(dy(v))) < .001) continue;
        const m = (u + v) / 2;
        const n = axis.n.map(x => dy(m) > 0 ? -x : x);
        const band = asPolygon([[u, first(u)], [v, first(v)], [v, second(v)], [u, second(u)]]);
        const { area, missing } = support(ts, axis, axis, n, band);
        const y = (first(m) + second(m)) / 2;
        const hits = probe(ts, axis.at(m), n, y);
        const wallHits = probe(vertical(ts), axis.at(m), n, y);
        result.push({ ends: [u, v].map(d => [...axis.at(d), first(d), second(d)]),
          length: v - u, n, centre: point(axis.at(m), y), hits, wallHits, area, missing });
      }
    }
  }
  return result;
}

// Kontrolní kladný případ i odstraněný a obrácený líc; T-spoj na spodní straně.
const a = [0, 3, 0], b = [4, 1, 0], c = [0, 1, 0], m = [2, 1, 0], d = [0, 1, 1];
const fixture = [[a, b, [1, 1, -1]], [b, m, d], [m, c, d]];
for (const [wall, missing] of [[[[a, c, b]], false], [[], true], [[[a, b, c]], true]]) {
  const checks = seams([...fixture, ...wall]);
  assert.equal(checks.length, 2);
  assert.equal(checks.reduce((s, t) => s + t.area, 0), missing ? 4 : 0);
  assert.ok(checks.every(t => !!good(t.wallHits) === !missing));
}

// Stejné místo na obou deskách, ale vzdálenost okrajů se kvantováním změní.
// Najdeme dva zdrojové paprsky na společném x/z s největším schodem.
function wedge(triangles, ref) {
  const starts = edges(triangles).flatMap(([a, b]) => [[a, b], [b, a]]);
  const candidates = starts.filter(([p]) => dist(xz(p), [-2160.5, -566.2]) < .05);
  const corners = ring(ref);
  function trimmed(a, b) {
    const axis = frame(xz(a), xz(b));
    let end = axis.len;
    for (const [j, p] of corners.entries()) {
      const q = corners[(j + 1) % corners.length];
      for (const t of inside(axis.across(p), axis.across(q))) {
        const s = axis.along(mix(p, q, t));
        if (s > 0) end = Math.min(end, s);
      }
    }
    return mix(a, b, end / axis.len);
  }
  const lines = candidates.filter(([a, b]) => b[0] - a[0] > 4)
    .map(([a, b]) => [a, trimmed(a, b)]).sort(([a], [b]) => a[1] - b[1]);
  assert.equal(lines.length, 2);
  const [[low, end], [high, upper]] = lines;
  const axis = frame(xz(high), xz(upper));
  const width = Math.abs(axis.across(xz(end)));
  const lower = frame(xz(low), xz(end));
  const probes = [axis, lower].map(line => {
    const mid = line.at(line.len / 2);
    return [-.015, .015].map(delta => {
      const p = shift(mid, line.n, delta);
      return shoot(triangles, point(p, 110), point(p, 86), false).map(q => q[1]);
    });
  });
  return { low, high, end, upper, probes, width, midWidth: width / 2,
    fillerMid: (high[1] + end[1]) / 2, deckMid: (low[1] + end[1]) / 2 };
}
const rec193 = one(placed, ids[1]).rec;
report.wedge = [source[0].faces, C.get(ids[1])].map(fs => wedge(roofs(fs), rec193.p));
for (const [name, levels] of Object.entries(variants)) {
  report.rows[name] = { houses: levels.map((list, lod) => list.slice(1, 4).map(({ mesh, roof, p }, i) => {
    const surface = positive(mesh), internal = seams(mesh);
    const final = areas(surface, footprint(p), true);
    const label = name + '/' + (193 + i) + '/LOD' + lod;
    if (final.gap + final.outside + final.overlap >= .01) faults.add(label + ': pokrytí');
    if (internal.some(s => s.area > 1e-8 || !good(s.wallHits))) faults.add(label + ': svislá spára');
    const before = roof && areas(lod ? roof.far : roof.near, footprint(p));
    if (before && before.gap + before.outside + before.overlap >= .01) faults.add(label + ': před Float32');
    return { before, final, internal, ridge: Math.max(...surface.flat().map(p => p[1])),
      steps: roof && (lod ? roof.farRisers : roof.risers).length };
  })) };
}

// Uliční vrcholy jsou společné i tam, kde se křídla dále rozcházejí.
// V každém LOD hledáme skutečnou hranu do dvora, nikoli dohodnutou délku
// nebo přichycení bližší než nějaký práh.
const anchors = [[-2162.7, -579.2], [-2152.7, -580.6], [-2144.4, -581.8], [-2134.4, -583]];
function wing({ p }, start) {
  const vertices = ring(p);
  const i = vertices.findIndex(a => dist(start, a) < .001);
  assert.notEqual(i, -1);
  const ends = [1, vertices.length - 1].map(k => vertices[(i + k) % vertices.length])
    .filter(q => q[1] > start[1] + 5);
  assert.equal(ends.length, 1, 'Neznámé pokračování dvorního křídla.');
  return frame(vertices[i], ends[0]);
}

// Obálka horních hran na každé vlastní fasádě. Vzdálenost s měřena
// v průmětu na západní hranu. Žádné extrapolace přes chybějící úseky.
function profiles(ts, side, axis) {
  return edges(positive(ts)).flatMap(([p, q]) => {
    if ([p, q].some(a => Math.abs(side.across(xz(a))) > .00025)) return [];
    const u = axis.along(xz(p)), v = axis.along(xz(q));
    if (Math.abs(u - v) < 1e-8) return [];
    return [{ start: Math.min(u, v), end: Math.max(u, v), at: s => value(p[1], q[1], (s - u) / (v - u)) }];
  });
}
function partition(lines, length) {
  const cuts = [0, length];
  for (const [i, line] of lines.entries()) {
    cuts.push(line.start, line.end);
    for (const other of lines.slice(i + 1)) {
      const l = Math.max(line.start, other.start), r = Math.min(line.end, other.end);
      if (l >= r) continue;
      for (const t of inside(line.at(l) - other.at(l), line.at(r) - other.at(r))) cuts.push(value(l, r, t));
    }
  }
  return spans(cuts.filter(s => s >= 0 && s <= length));
}

function contact(left, right, start) {
  const houses = [left, right], sides = houses.map(h => wing(h, start));
  const [axis, other] = sides;
  const projected = axis.along(other.at(other.len));
  const length = Math.min(axis.len, projected);
  assert.ok(length > 0 && dist(axis.at(0), other.at(0)) < 1e-7);
  const at = [axis.at, s => other.at(s * other.len / projected)];
  const width = axis.across(at[1](length));
  const outlines = houses.map(h => footprint(h.p));
  const overlap = multiArea(polygon.intersection(...outlines));
  const strip = asPolygon([axis.at(0), axis.at(length), at[1](length)]);
  const opening = width > 1e-7 ? polygon.difference(strip, ...outlines) : [];
  const cover = houses.map(h => {
    const parts = positive(h.mesh).map(t => asPolygon(t.map(xz)));
    return parts.length ? polygon.union(...parts) : [];
  });
  const through = width > 1e-7 ? polygon.difference(strip, ...cover) : [];
  const double = polygon.intersection(...cover);
  const profilesBySide = houses.map((h, i) => profiles(h.mesh, sides[i], axis));
  const result = { length, width, overlap, strip: width * length / 2,
    opening: multiArea(opening), through: multiArea(through), double: multiArea(double),
    throughXZ: through, doubleXZ: double, maxStep: 0,
    unsupported: [0, 0], unknown: 0, sections: [] };
  for (const [u, v] of partition(profilesBySide.flat(), length)) {
    const s = (u + v) / 2;
    const top = profilesBySide.map(lines => lines.filter(line => line.start <= s && line.end >= s)
      .sort((a, b) => b.at(s) - a.at(s))[0]);
    if (top.some(line => !line)) {
      result.unknown += v - u;
      result.sections.push({ u, v, unknown: true });
      continue;
    }
    const heights = [u, v].map(x => top.map(line => line.at(x)));
    result.maxStep = Math.max(result.maxStep, ...heights.map(([a, b]) => Math.abs(a - b)));
    const [west, east] = at.map(f => f(s)), mid = mix(west, east, .5);
    const y = top.map(line => line.at(s));
    const section = { u, v, heights, west, east, y,
      // Uvnitř průniku testovat skutečnou výšku obou krytin též nad
      // protější stěnou. Paprsek proti nebi odhalí i odvrácený líc.
      opposite: houses.map((h, i) => {
        const p = i ? west : east;
        const a = point(p, 110), b = point(p, 86);
        return [shoot(h.mesh, a, b, true), shoot(h.mesh, b, a, false)]
          .map(hits => hits.map(q => q[1]));
      }),
      // Zásah shora na ose pásu: dvě krytiny, jedna, nebo skutečný průhled.
      down: houses.map(h => shoot(positive(h.mesh), point(mid, 110), point(mid, 80), true).map(p => p[1])),
      walls: houses.map(({ mesh }, i) => {
        const n = sides[i].n.map(x => i ? -x : x);
        const band = asPolygon([[u, 86], [v, 86], [v, heights[1][i]], [u, heights[0][i]]]);
        const cover = support(mesh, sides[i], axis, n, band);
        result.unsupported[i] += cover.area;
        const testY = (y[i] + Math.max(86, Math.min(...y) - .002)) / 2;
        const hits = probe(mesh, at[i](s), n, testY);
        return { testY, hits, ...cover };
      }),
    };
    result.sections.push(section);
  }
  // Kontaktní řez napříč oběma stěnami, i v přesahu. Zaznamenat
  // skutečný dům a souřadnice zásahu, ne jen logickou hodnotu „něco“.
  const west = at[0](length / 2), east = at[1](length / 2);
  const centre = mix(west, east, .5);
  result.crossing = [1, -1].map(dir => {
    const a = point(shift(centre, axis.n, dir * (Math.abs(width) + .01)), 86.5);
    const b = point(shift(centre, axis.n, -dir * (Math.abs(width) + .01)), 86.5);
    return houses.map(h => shoot(h.mesh, a, b, true));
  });
  // Paprsek podél pásu mezi křídly ve výšce pod oběma okapy.
  // Konce vynechávají společný vrchol a nároží na straně dvora.
  const path = [.01, .99].map(t => point(mix(at[0](length * t), at[1](length * t), .5), 86.5));
  result.along = [path, path.slice().reverse()].map(([a, b]) =>
    houses.map(h => shoot(h.mesh, a, b, false).length));
  result.relation = result.unknown ? 'neznámý' : Math.abs(width) <= 1e-7 ? 'společná hrana'
    : width > 0 ? 'mezera' : 'přesah';
  return result;
}

// Dvě střechy se společným uličním rohem. Správný líc obou fasád
// nesmí změnit skutečné rozevření nebo překrytí v potvrzený styk.
function sampleWing(sign, offset, includeRoof = true) {
  const x = 2 * sign, p = [0, 0, offset, 10, x, 10, x, 0];
  const a = [0, 91, 0], b = [offset, 91, 10], c = [x, 91, 10], d = [x, 91, 0];
  const u = [0, 80, 0], v = [offset, 80, 10];
  const mesh = [[a, u, v], [a, v, b]];
  if (includeRoof) mesh.push([a, b, c], [c, d, a]);
  return { p, mesh: sign > 0 ? mesh : mesh.map(t => t.reverse()) };
}
const west = sampleWing(-1, 0);
for (const offset of [-.2, 0, .2]) {
  const r = contact(west, sampleWing(1, offset), [0, 0]);
  assert.equal(r.unknown, 0);
  assert.equal(r.relation, offset === 0 ? 'společná hrana' : offset > 0 ? 'mezera' : 'přesah');
  assert.deepEqual(r.unsupported, [0, 0]);
  assert.equal(r.double, Math.max(0, -5 * offset));
  assert.equal(r.through, Math.max(0, 5 * offset));
  assert.ok(r.sections.every(s => s.walls.every(w => good(w.hits))));
}
assert.equal(contact(west, sampleWing(1, 0, false), [0, 0]).unknown, 10);

function diagnose(r, key) {
  if (r.unknown || !r.sections.length) faults.add(key + ': neznámý profil');
  if (Math.abs(r.width) > 1e-7 || r.overlap > 1e-8 || r.through + r.double >= .01) {
    faults.add(key + ': nesouhlas obrysů');
  }
  if (!r.crossing[0][0].length || !r.crossing[1][1].length || r.unsupported.some(x => x > 1e-8) ||
      r.sections.some(s => s.walls?.some(w => !good(w.hits)))) faults.add(key + ': nepotvrzený líc');
}
const contacts = ['západ/193', '193/194', '194/195', '195/197'];
for (const [name, levels] of Object.entries(variants)) {
  const pairs = {};
  for (const [i, label] of contacts.entries()) {
    const tests = {};
    for (const a of [0, 1]) for (const b of [0, 1]) {
      const r = contact(levels[a][i], levels[b][i + 1], anchors[i]);
      tests['L' + a + b] = r;
      diagnose(r, name + '/' + label + '/L' + a + b);
    }
    pairs[label] = tests;
  }
  // V jedné řadě musí být použito stejné křídlo prostředního domu
  // na obou stranách. Zahrnout i oba původní krajní sousedy.
  const combinations = Array.from({ length: 32 }, (_, mask) => mask.toString(2).padStart(5, '0'));
  report.rows[name].combinations = combinations.map(lods => ({
    lods, maxStep: Math.max(...contacts.map((k, i) => pairs[k]['L' + lods.slice(i, i + 2)].maxStep)),
  }));
  report.rows[name].pairs = pairs;
}
// Výpadek celé dlaždice je A. Navíc zkusit i jednotlivé náhrady
// (např. fitIprRoof odmítne jediný dům). Žádné nové schválené vazby.
const cache = new Map();
report.fallback = {};
for (let mask = 0; mask < 8; mask++) {
  const ipr = mask.toString(2).padStart(3, '0');
  report.fallback[ipr] = {};
  for (let k = 0; k < 8; k++) {
    const lods = k.toString(2).padStart(3, '0');
    const houses = [...lods].map((lod, i) => variants[ipr[i] === '1' ? 'C' : 'A'][lod][i + 1]);
    report.fallback[ipr][lods] = [0, 1].map(i => {
      const key = i + ':' + ipr.slice(i, i + 2) + ':' + lods.slice(i, i + 2);
      if (!cache.has(key)) {
        const r = contact(houses[i], houses[i + 1], anchors[i + 1]);
        diagnose(r, 'náhrada/' + key);
        cache.set(key, r);
      }
      return key;
    });
  }
}
report.fallbackPairs = Object.fromEntries(cache);
report.faults = [...faults];
console.log(JSON.stringify(report, null, 2));
if (strict) assert.equal(faults.size, 0, 'Nevydávat, podrobnosti v poli faults: ' + report.faults.slice(0, 9).join('; '));
