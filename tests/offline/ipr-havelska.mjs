// Pouze čtení. Dva izolované převody (viz docs/IPR-REVIZE-HAVELSKA.md).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { isCityWall } from '../../src/world/cityWalls';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { matchBuildingWindow, readBuildingSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-centrum.mjs';
import { checkFaces, checkHip } from '../../tools/ipr-3d/check-havelska.mjs';
import { asPolygon, multiArea, overlap } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal } from '../../tools/ipr-3d/projection.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dirs = [arg('first'), arg('second')];
assert.ok(dirs.every(Boolean) && dirs[0] !== dirs[1], 'Zadej --first a --second');
const read = file => readFileSync('public/data/' + file);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = (bytes, tx) => decodeIprTile(Uint8Array.from(bytes).buffer, tx, 0);
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl, height = (x, z) => sampleHeight(terrain, x, z);
const far = decodeLod(read('world/lod.bin')).tiles;
const target = tileFile(...batch.tile);
const [{ id: corner, iprId }] = candidates;
assert.deepEqual(candidates, [{ id: 30279227, iprId: 84423 }]);
const neighbour = 30279228, house526 = 30279219;
const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const levels = p => ring(p).map(([x, z]) => height(x, z));
const digest = mesh => ({ position: sha(mesh.position), index: sha(Uint32Array.from(mesh.index)),
  vertices: mesh.position.length / 3, indices: mesh.index.length });
const worlds = [0, -1].map(tx => decodeTile(read('world/' + tileFile(tx, 0))));
function place(id, faces) {
  const world = worlds.find(t => t.buildings.some(b => b.id === id));
  const rec = world.buildings.find(b => b.id === id);
  assert.ok(!isHiddenBuilding(rec));
  const ground = levels(rec.p), base = Math.min(...ground);
  const iprRoof = faces && fitIprRoof(rec, faces, base);
  if (faces) assert.ok(iprRoof && iprRoof.seamWidth <= 5, String(id));
  return { rec, base, top: Math.max(...ground) + rec.h, iprRoof };
}

// Kontrolní vrstvy do převodu nevstupují. Měřit celý obrys, ne jen střed obálky.
const boundary = readFileSync(arg('district')), ruian = readFileSync(arg('ruian'));
assert.equal(sha(boundary), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
assert.equal(sha(ruian), '6a5b5271b53c8d953af0dd4d8f0f4917b017df950ae00dac62dc918d89eab7e7');
const district = JSON.parse(boundary).features.find(f => f.properties.kod_mc === 500054).geometry;
assert.equal(district.type, 'Polygon');
const mc = district.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const identity = [[corner, 21646007], [house526, 21646091]].map(([id, code]) => {
  const shape = asPolygon(ring(place(id).rec.p));
  assert.equal(multiArea(polygon.difference(shape, mc)), 0);
  const { rings } = JSON.parse(ruian).features.find(f => f.attributes.kod === code).geometry;
  const model = rings.map(r => r.map(([x, y]) => {
    const [east, , south] = iprToLocal([x, y, datum], datum);
    return [east, south];
  }));
  const score = overlap(shape, [model]);
  assert.ok(score.iou > .98);
  return { id, code, ...score };
});

// Celý LOD1 včetně opravy sousedovy tětivy. Pro řezy izolovat skutečné
// rozsahy za sebou přidávaných budov, ne stavět souseda bez kontextu.
function build(world, selected) {
  const { tx, tz, buildings } = world;
  const list = far.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => !isHiddenBuilding(b)).map(b => {
    if (isCityWall(b)) return { b, base: 0, tx, tz };
    const h = levels(b.p), base = Math.min(...h);
    return { b: { ...b, h: b.h + (Math.max(...h) - base) }, base, tx, tz };
  });
  const roofs = new Map(selected.map(b => [b.rec.id, b]));
  const adjacent = collectIprLodNeighbours(buildings, selected.map(b => b.rec));
  const mesh = buildLodGeometry(list, height, true, roofs, adjacent);
  const records = [];
  for (const { id } of buildings) {
    if (!(id >= 30279205 && id <= 30279220 || id >= 30279225 && id <= 30279228)) continue;
    const info = roofs.get(id) ?? place(id);
    const lod0 = buildTileGeometry([info], isHiddenBuilding);
    // Obnova tětivy vyžaduje současnou přítomnost aktivních střech.
    // Přesnou shodu úseku s celou dlaždicí kontrolujeme níže.
    const row = list.find(r => r.b.id === id);
    let lod1 = buildLodGeometry([row], height, true, roofs);
    if (adjacent.has(id) && !roofs.has(id)) {
      const pair = buildLodGeometry([...list.filter(r => roofs.has(r.b.id)), row], height, true, roofs, adjacent);
      const prefix = buildLodGeometry(list.filter(r => roofs.has(r.b.id)), height, true, roofs);
      lod1 = { ...pair, index: pair.index.subarray(prefix.index.length) };
    }
    // Porovnat všechny indexované pozice a pořadí trojúhelníků, ne jen obálku.
    const same = (i, start) => {
      const a = 3 * mesh.index[start + i], b = 3 * lod1.index[i];
      return mesh.position[a] === lod1.position[b] && mesh.position[a + 1] === lod1.position[b + 1]
        && mesh.position[a + 2] === lod1.position[b + 2];
    };
    const start = mesh.index.findIndex((_, k) => k % 3 === 0 && same(0, k) && lod1.index.every((_, i) => same(i, k)));
    assert.ok(start >= 0, 'Chybí úsek LOD1 ' + id);
    records.push({ rec: info.rec, tile: tileFile(tx, tz), lod0, lod1 });
  }
  return { records, mesh, shape: digest(mesh) };
}

const wide = { ...batch, bounds: [-100, -100, 600, 600], sheets: ['57-1', '56-1'] };
const { objects } = await readBuildingSheets(rawDirectory(arg('raw')), wide, datum);
const ids = [27, 28, 26, 5, 6, 7, 8, 9, 10, 11].map(n => 30279200 + n);
// Klíče pro pokus v paměti, nikoli produkční sloty.
const selection = ids.map((id, i) => ({ id, slot: 101 + i }));
const { rows, outlineCount } = matchBuildingWindow('public/data/world', wide, objects, selection);
const accepted = acceptedObjects(rows, objects);
assert.equal(accepted.length, ids.length);
assert.equal(accepted[0].id, iprId);
const block = [], experiments = [];
for (const [i, object] of accepted.entries()) {
  const id = ids[i], files = encodeTiles([object]);
  const report = { id, ipr: object.id, score: rows[i].candidates[0], fragments: files.map(f => [f.file, f.triangles]) };
  block.push(report);
  if (files.length !== 1 || files[0].file !== target) continue;
  const info = place(id, decode(files[0].bytes, 0).get(object.slot));
  const roof = info.iprRoof;
  report.details = roof.details.length;
  const trial = build(worlds[0], [info]).records.find(b => b.rec.id === id);
  experiments.push(info);
  report.levels = [trial.lod0, trial.lod1].map((mesh, lod) => {
    const { front, back, down, triangles } = checkFaces(mesh, roof.eave, lod);
    assert.ok(front && !back, String(id));
    const outline = ring(info.rec.p);
    const { gap, outside, overlap } = coverage(triangles, asPolygon(outline));
    const main = coverage(lod ? roof.far : roof.near, asPolygon(outline));
    return { front, back, down, gap, outside, overlap, mainOverlap: main.overlap, count: triangles.length,
      ...(id === corner && { hip: checkHip(triangles, outline) }) };
  });
  if (id === corner) {
    assert.deepEqual(report.levels.map(l => l.front), [26, 26]);
    assert.ok(report.levels.every(l => l.down === 0));
    assert.deepEqual(report.levels.map(l => l.count), [33, 33]);
    assert.ok(!roof.risers.length && !roof.farRisers.length && !roof.details.length);
    const raw = place(id, object.faces).iprRoof;
    report.high = [raw.near, roof.near, roof.far].map(t => Math.max(...t.flat().map(p => p[1])) + datum);
    report.rawEave = raw.eave + datum;
    report.second = rows[i].candidates[1];
    report.eave = roof.eave + datum;
    report.seam = roof.seamWidth;
  }
}
assert.equal(experiments.length, 7);
const trials = build(worlds[0], experiments).records.filter(b => experiments.some(e => e.rec.id === b.rec.id));

// Dvojice v pořadí podle ID. Zahrnout i oba smíšené stavy a řezy přes x = 0.
function sections(records) {
  const sorted = records.slice().sort((a, b) => a.rec.id - b.rec.id);
  const summary = [];
  for (const [i, b] of sorted.entries()) for (const a of sorted.slice(0, i)) {
    const levels = [];
    for (const swapped of [false, true]) {
      const other = swapped ? { ...b, lod0: b.lod1, lod1: b.lod0 } : b;
      const walls = partyWalls([a, other], datum);
      if (!walls.length) continue;
      for (const [i, lod] of ['lod0', 'lod1'].entries()) {
        const parts = walls.flatMap(w => w[lod]);
        const points = parts.flatMap(p => [p.from, p.to]);
        const worst = points.reduce((p, q) => (q.open ?? 0) > (p?.open ?? 0) ? q : p, null);
        const max = k => Math.max(0, ...points.map(p => p[k] ?? 0));
        const length = state => parts.filter(p => p.state === state).reduce((s, p) => s + p.length, 0);
        levels.push({ lod: [i, swapped ? 1 - i : i].join(''), unknown: length('neznámý'), openLength: length('otevřený'),
          ...(worst?.open > .001 && { worst }), open: max('open'), back: max('back'), step: max('step') });
      }
      if (!swapped) summary.push({ pair: [a.rec.id, b.rec.id], lengths: walls.map(w => w.length), exact: walls.every(w => w.exact), levels });
    }
  }
  return summary;
}
// Nezávisle určit první líc v pixelech noční sondy. Stejná perspektiva
// jako ve hře, souřadnice pixelu od levého horního rohu, vzorkování uprostřed.
function windowHits(mesh) {
  const camera = new PerspectiveCamera(62, 1280 / 720, .3, 5000);
  camera.position.set(6, 33, 292);
  camera.lookAt(14, 20, 286);
  camera.updateMatrixWorld();
  const ray = new Raycaster();
  return [[530, 400], [698, 290]].map(([x, y]) => {
    ray.setFromCamera({ x: (x + .5) / 640 - 1, y: 1 - (y + .5) / 360 }, camera);
    const hits = [];
    for (let i = 0; i < mesh.index.length; i += 3) {
      const ids = Array.from(mesh.index.subarray(i, i + 3));
      const points = ids.map(j => new Vector3().fromArray(mesh.position, j * 3));
      const hit = ray.ray.intersectTriangle(...points, true, new Vector3());
      if (!hit) continue;
      hits.push({ pixel: [x, y], triangle: i / 3, ids, point: hit.toArray(), distance: hit.distanceTo(camera.position),
        normal: Array.from(mesh.normal.subarray(3 * ids[0], 3 * ids[0] + 3)), flags: ids.map(j => mesh.extra[4 * j + 2]) });
    }
    return hits.sort((a, b) => a.distance - b.distance)[0];
  });
}
const oldFiles = readdirSync('public/data/ipr-3d').filter(f => f.endsWith('.bin'));
assert.equal(oldFiles.length, 7);
const before = build(worlds[0], []);
const withoutD4 = build(worlds[1], []);
function audit(dir) {
  const get = file => readFileSync(join(dir, file));
  for (const file of oldFiles) assert.deepEqual(get(file), read('ipr-3d/' + file));
  const manifest = JSON.parse(get('manifest.json')), links = JSON.parse(get('osm-links.json'));
  assert.equal(sha(read('terrain.bin')), manifest.terrainSha256);
  const current = worlds.map(world => {
    const file = tileFile(world.tx, 0);
    assert.equal(sha(read('world/' + file)), links.sources['world/' + file]);
    const bytes = get(file);
    assert.equal(sha(bytes), manifest.tiles.find(t => t.file === file).sha256);
    if (file === target) assert.deepEqual(bytes, encodeTiles([accepted[0]])[0].bytes);
    const approved = new Map(file === target ? [[101, corner]] : [[18, 30279218], [19, 30279217]]);
    const bound = bindIprBuildingTile(decode(bytes, world.tx), approved, links.buildings);
    assert.equal(bound.size, approved.size);
    return build(world, Array.from(bound, ([id, faces]) => place(id, faces)));
  });
  const [east, west] = current;
  const control = west.records.find(b => b.rec.id === house526);
  const controlShape = [control.lod0, control.lod1].map(digest);
  const untouched = withoutD4.records.find(b => b.rec.id === house526);
  assert.deepEqual(controlShape, [untouched.lod0, untouched.lod1].map(digest));
  for (const k of ['vertices', 'indices']) assert.ok(east.shape[k] - before.shape[k] <= IPR_LOD_RESERVE[k]);
  const records = current.flatMap(t => t.records);
  const candidate = records.find(r => r.rec.id === corner);
  // Při samostatném výpadku D4 zůstanou oba styky přes x = 0 stejné.
  const cross = houses => sections([...east.records, ...houses]).filter(w =>
    [30279209, 30279225].includes(w.pair[0]));
  assert.deepEqual(cross(withoutD4.records), cross(west.records));
  const pixels = windowHits(candidate.lod1);
  const scene = windowHits(east.mesh);
  const source = decode(get(target), 0).get(101).filter(f => f.kind === 1).map(f => f.points);
  const original = coverage(source).shape;
  for (const [i, hit] of pixels.entries()) {
    assert.deepEqual(hit.point, scene[i].point);
    hit.tileTriangle = scene[i].triangle;
    // Rozlišit strmou krytinu od svislé výplně a od fasády pod okapem.
    const tri = hit.ids.map(j => Array.from(candidate.lod1.position.subarray(j * 3, j * 3 + 3)));
    const fitted = experiments.find(b => b.rec.id === corner).iprRoof.far;
    assert.ok(fitted.some(t => t.flat().every((v, k) => Math.fround(v) === tri.flat()[k])));
    const { union, outside } = coverage([tri], original);
    hit.outsideRatio = outside / union;
    assert.ok(hit.normal[1] > 0 && hit.normal[1] < .3);
    assert.deepEqual(hit.flags, [0, 0, 0], 'Reprodukce neoznačeného svahu před opravou');
  }
  return { controlShape, pixels, hash: sha(get(target)), candidate: [candidate.lod0, candidate.lod1].map(digest),
    lod1: [before.shape, east.shape, west.shape], base: sections([...before.records, ...west.records]), trial: sections(records) };
}
const [first, second] = dirs.map(audit);
assert.deepEqual(second, first);
const shared = first.trial.find(w => w.pair.includes(corner));
assert.deepEqual(shared.pair, [corner, neighbour]);
assert.ok(shared.exact && shared.lengths.length === 3);
for (const wall of first.trial) {
  if (wall !== shared) assert.deepEqual(wall, first.base.find(w => w.pair.join() === wall.pair.join()));
}
for (const pair of [[27, 28], [9, 12], [25, 26], [17, 18]]) {
  const section = first.trial.find(w => w.pair.every((id, i) => id === 30279200 + pair[i]));
  assert.ok(section?.exact && section.levels.length === 4);
  for (const { unknown, open, back } of section.levels) assert.ok(!unknown && open <= .001 && back <= .001);
}
assert.deepEqual(first.candidate[0], first.candidate[1]);
assert.equal(first.trial.length, first.base.length);
console.log(JSON.stringify({ identity, outlineCount, block, experimental: sections(trials), ...first }, null, 2));
