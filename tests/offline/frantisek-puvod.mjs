// npx vite-node tests/offline/frantisek-puvod.mjs --raw=/…/data-raw
// Datový podklad © IPR Praha, CC BY 4.0. OSM © přispěvatelé OpenStreetMap,
// ODbL 1.0; DMR 5G © ČÚZK, CC BY 4.0. Pouze čtení, žádný zápis dlaždic.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { alternateFan, compareLayers, project, section, unfold } from '../../tools/ipr-3d/frantisek-origin.mjs';
import { clipTriangle, cross, triangulateFace } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles, QUANTIZATION } from '../../tools/ipr-3d/tiles.mjs';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = value => sha(JSON.stringify(value));
const inputs = {};
function read(file) {
  const bytes = readFileSync(new URL('../../public/data/' + file, import.meta.url));
  inputs[file] = sha(bytes);
  return bytes;
}
const pipeline = worldPipelineHash().pipelineHash;
assert.equal(pipeline, 'dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612');
assert.equal(pipeline, JSON.parse(read('world/pipeline.json')).pipelineHash);
const { file, bytes, sha256 } = SOURCES.buildings;
assert.equal(sha256, '27d3a01358d346523d7884b7d11063a923ab10f6445baf9ce5dae1c27a7c682f');
const archive = join(rawDirectory(process.argv.find(s => s.startsWith('--raw='))?.slice(6)), file);
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
const terrain = decodeTerrain(read('terrain.bin')), datum = terrain.waterLevelAsl;
const lod = decodeLod(read('world/lod.bin')).tiles;
const ringsOf = b => [b.p, ...(b.holes ?? [])];
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
function building(tx, tz, id) {
  const tile = tileFile(tx, tz);
  const local = list => {
    const matches = list.filter(b => b.id === id);
    assert.equal(matches.length, 1);
    return matches[0];
  };
  const rec = local(decodeTile(read('world/' + tile)).buildings);
  const b = local(lod.find(t => t.tx === tx && t.tz === tz).buildings);
  const heights = p => pairs(p).map(([x, z]) => sampleHeight(terrain, x, z));
  const levels = heights(rec.p), far = heights(b.p);
  return { rec, tile, tx, tz, b: { ...b, h: b.h + Math.max(...far) - Math.min(...far) },
    base: Math.min(...levels), top: Math.max(...levels) + rec.h, farBase: Math.min(...far) };
}
function place(house, faces) {
  const { rec, tile, tx, tz, b, base, top, farBase } = house;
  const iprRoof = fitIprRoof(rec, faces, base);
  assert.ok(iprRoof);
  const info = { rec, base, top, iprRoof };
  const lod0 = buildTileGeometry([info], () => false);
  const lod1 = buildLodGeometry([{ b, base: farBase, tx, tz }], undefined, true, new Map([[rec.id, info]]));
  return { rec, tile, iprRoof, lod0, lod1 };
}
const south = building(-1, -2, 6837895), north = building(0, -2, 6837895);
const outlines = () => [south, north].map(h => hash(ringsOf(h.rec)));
const original = outlines();
assert.deepEqual(original, ['dd5be743dbb26f95fe2bbc3f53fba2fa6d4238ad2be579a839e2d293b4aaa792',
  'bef1399b7181e070b5a5ab064fce92bee9d67959f1a1bab95834010b8a416cb4']);
const outline = ringsOf(south.rec).map(pairs);
const records = readShapeArchive(archive, 'BD3_Prah71', krovakBounds([-600, -1100, 100, -400]))
  .filter(f => f.id === 71290);
const [object] = prepareObjects(records, datum);
assert.deepEqual(object.invalid, []);
assert.deepEqual(object.dates, ['201007']);
const source = [], native = [], triangles = [];
const [east, northing] = records[0].rings[0][0];
const relative = ([e, n]) => [e - east, n - northing];
const nativeOutline = outline.map(r => r.map(p => relative(wgsToKrovak(...toLatLon(...p)))));
const residuals = [];
for (const { record, type, rings } of records) {
  if (type !== 'Strecha' && type !== 'Detail') continue;
  const local = rings.map(r => r.map(p => iprToLocal(p, datum)));
  const kind = type === 'Strecha' ? 1 : 2;
  if (kind === 1) {
    source.push({ id: String(record), rings: local.map(project) });
    native.push({ id: String(record), rings: rings.map(r => r.map(relative)) });
    // Na přesně souběžných hranách v S-JTSK měřit i chybu zpětného převodu.
    if (record === 32759 || record === 32772) {
      for (const [i, [x, , z]] of local[0].entries()) {
        const [e, n] = wgsToKrovak(...toLatLon(x, z)), [u, v] = rings[0][i];
        residuals.push({ record, i, mm: [(e - u) * 1000, (n - v) * 1000] });
      }
    }
  }
  for (const [i, points] of triangulateFace(local).entries()) triangles.push({ record, id: record + ':' + i, kind, points });
}
assert.deepEqual(triangles.map(({ kind, points }) => ({ kind, points })), object.faces);
const roof = t => t.kind === 1;
const usable = t => roof(t) && Math.abs(cross(t.points)[1]) >= 0.02;
const measure = (a, b) => compareLayers(outline, a, b);
const cut = t => section(outline, t, -500);
const cutX = layers => section(outline.map(r => r.map(([x, z]) => [z, x])),
  layers.map(t => ({ ...t, points: t.points.map(([x, y, z]) => [z, y, x]) })), 0);

// Stejné pořadí a celočíselný klíč jako v packFaces; ověřit každý
// výsledek proti skutečnému dekodéru. Vedle něj držíme původ i ztráty.
const clipped = [], packed = [], trial = [], changes = [], collapsed = [], flips = [], hashes = {};
const tiles = [];
const parts = encodeTiles([{ ...object, slot: 30 }]);
for (const [tile, part] of parts.entries()) {
  const { tx, tz, bytes, file } = part;
  hashes[file] = sha(bytes);
  const ox = tx * TILE_SIZE, oz = tz * TILE_SIZE;
  const rect = [ox, oz, ox + TILE_SIZE, oz + TILE_SIZE];
  const seen = new Set(), decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(30);
  const start = packed.length, first = clipped.length;
  const snap = ([x, y, z]) => [x - ox, y, z - oz].map(v => Math.round(v * QUANTIZATION));
  const local = points => points.map(([x, y, z]) => [ox + x / QUANTIZATION, y / QUANTIZATION, oz + z / QUANTIZATION]);
  for (const t of triangles) {
    const fan = clipTriangle(t.points, rect);
    const rounded = fan.map(f => f.map(snap));
    const alt = roof(t) && alternateFan(rounded);
    if (alt) changes.push({ id: t.id, tile, before: rounded.map(local), after: alt.map(local) });
    for (const [i, piece] of fan.entries()) {
      const id = t.id + ':' + tile + ':' + i, kind = t.kind;
      clipped.push({ id, kind, points: piece });
      const grid = rounded[i], normal = cross(grid);
      const key = kind + ':' + grid.map(p => p.join(',')).sort().join('/');
      if (normal.every(v => !v) || seen.has(key)) {
        collapsed.push({ id, duplicate: seen.has(key) });
        continue;
      }
      seen.add(key);
      const points = local(grid);
      const flipped = roof(t) && cross(piece)[1] * normal[1] < 0;
      if (flipped) flips.push({ id, record: t.record, before: piece, points });
      packed.push({ id, kind, points, record: t.record, tile, flipped });
      if (!alt) trial.push(packed.at(-1));
    }
    if (alt) alt.forEach((f, j) => trial.push({
      id: t.id + ':' + tile + ':A' + j, record: t.record, tile, kind: t.kind, points: local(f),
    }));
  }
  tiles.push({ file, clipped: clipped.slice(first).filter(roof).length, packed: decoded.filter(roof).length,
    plates: decoded.filter(usable).length });
  assert.deepEqual(packed.slice(start).map(({ kind, points }) => ({ kind, points })), decoded);
}
assert.deepEqual(Object.values(hashes), [
  '016db60c37b8ff55820acd7d043a1d03cd7feb5a68f36adff8f8a08911917177',
  'f34a0cd38b3b0ef66a5ff7111c3114f1a2d989d6acce39698fe7743e06fd9b4e',
  '344c50ba5b6c4667516ceeb0936f698be60fa0705959a96e295fd01872b225b2',
  '8c091257d47ea206303d4493bba0839e738ff899cfed86e30b73950528d3a1c9',
]);
const raw = triangles.filter(roof), split = clipped.filter(roof), quantized = packed.filter(roof);
const plates = packed.filter(usable);
// Kontrola bez hranic dlaždic (stejná mřížka; nejde o IPR3).
const unsplit = raw.map(t => ({ ...t, points: t.points.map(p => p.map(v => Math.round(v * QUANTIZATION) / QUANTIZATION)) }));
const stages = { native: compareLayers(nativeOutline, [], native), source: measure([], source),
  triangulated: measure(source, raw), unsplit: measure(raw, unsplit.filter(usable)),
  clipped: measure(raw, split), quantized: measure(split, quantized), filtered: measure(quantized, plates),
  vsSource: measure(source, plates), zBefore: cut(split), zAfter: cut(plates) };

function audit(faces) {
  const mesh = place(south, faces), r = mesh.iprRoof;
  // fitIprRoof připojuje tytéž instance trojúhelníků výplně k oběma sítím.
  const strip = new Set(r.near.filter(t => r.far.includes(t)));
  const input = faces.filter(usable);
  function level(g, surface, details = []) {
    const first = g.index.length - 3 * (surface.length + details.length);
    const vertex = i => Array.from(g.position.subarray(3 * g.index[i], 3 * g.index[i] + 3));
    const indexed = surface.concat(details).map((points, id) => {
      const t = [0, 1, 2].map(j => vertex(first + 3 * id + j));
      assert.deepEqual(t, points.map(p => p.map(Math.fround)));
      return { points: t, id };
    }).slice(0, surface.length);
    const all = surface.map((points, id) => ({ points, id }));
    const measured = all.filter(t => !strip.has(t.points));
    const fitted = measure(input, measured);
    const filled = measure(measured, all);
    assert.ok(fitted.gained + fitted.lost + filled.lost + filled.newMultiple + filled.missing < 1e-8);
    // Uvnitř výškového rozdílu, mimo jeho hrany. Hledat skutečný
    // svislý líc včetně detailů, nikoli jen dvojici horních desek.
    const rayHits = [1, -1].map(sign => {
      const ray = new Ray(new Vector3(-18.7, 22.385, -500 + sign * .01), new Vector3(0, 0, -sign));
      const hits = [];
      for (let i = 0; i < g.index.length; i += 3) {
        const tri = [0, 1, 2].map(k => new Vector3(...vertex(i + k)));
        const p = ray.intersectTriangle(...tri, true, new Vector3());
        if (p && Math.abs(p.z + 500) < 1e-5) hits.push(i / 3);
      }
      return hits;
    });
    return { triangles: all.length, fitted, filled, indexed: measure(all, indexed),
      z: cut(all), zIndexed: cut(indexed), xMax: cutX(all).max, xIndexedMax: cutX(indexed).max, rayHits };
  }
  return { details: r.details.length, eave: r.eave, seamWidth: r.seamWidth, strip: strip.size,
    lod0: level(mesh.lod0, r.near, r.details), lod1: level(mesh.lod1, r.far) };
}

const { result, swaps } = unfold(trial);
const pointSet = faces => new Set(faces.flatMap(t => t.points.map(p => p.join(','))));
assert.deepEqual(pointSet(result), pointSet(packed));
assert.equal(changes.length, 1);
assert.equal(swaps.length, flips.length);
const baseline = audit(packed), experiment = audit(result);
const modified = result.filter(usable);
const byRecord = [...new Set(flips.map(t => t.record))].map(record => {
  const match = t => t.record === record;
  const { multiple, lost, gained, shift } = measure(plates.filter(match), modified.filter(match));
  return { record, multiple, lost, gained, shift };
});
const difference = measure(plates, modified);
assert.ok(difference.gained + difference.lost + difference.newMultiple < 1e-8);
const check = (v, expected) => assert.ok(Number.isFinite(v) && Math.abs(v - expected) < 1e-8, String(v));
check(stages.native.multiple, .000619507);
check(stages.source.multiple, .001527064);
check(stages.zBefore.max, 0);
check(stages.filtered.changedCount, 0);
check(stages.triangulated.changedCount + stages.clipped.changedCount, 0);
check(stages.vsSource.multiple, 1.031202732);
check(stages.zAfter.max, 1000 * .6 * .4 / 8.9);
check(stages.vsSource.newMultiple, 1.030532826);
check(baseline.lod0.z.max, stages.zAfter.max);
check(experiment.lod0.z.max, 0);
check(experiment.lod0.zIndexed.max, 0);
check(experiment.lod0.xMax, 0);
check(difference.multiple, .131982124);
assert.deepEqual(baseline.lod0.rayHits.map(h => h.length), [0, 1]);
assert.deepEqual(baseline.lod1.rayHits, [[], []]);
assert.equal(swaps.length, 8);
assert.deepEqual(swaps.map(s => s.ids[0]).sort(), flips.map(f => f.id).sort());
const fanOnly = { area: measure(plates, trial.filter(usable)), z: cut(trial.filter(usable)) };
check(fanOnly.area.changedCount, 0);
check(fanOnly.z.max, 0);
for (const stage of [baseline, experiment]) {
  const multiple = stage === baseline ? stages.vsSource.multiple : difference.multiple;
  for (const level of [stage.lod0, stage.lod1]) {
    check(level.filled.multiple, multiple);
    check(level.filled.gained, stages.vsSource.missing);
    assert.ok(level.indexed.missing < .003 && level.zIndexed.ambiguous < .000003);
  }
}
// Volitelná přísná kontrola v dočasné kombinaci, žádný import z jiné větve.
if (process.argv.includes('--strict-seams')) {
  check(baseline.lod1.z.max, stages.zAfter.max);
  for (const key of ['lod0', 'lod1']) {
    const level = experiment[key];
    check(level.z.max, 0);
    check(level.zIndexed.max, 0);
    check(level.xMax, 0);
    // Na x = 0 v LOD1 už před pokusem zbývá 4,768 µm po zápisu Float32.
    check(level.xIndexedMax, baseline[key].xIndexedMax);
    check(level.xIndexedMax, key === 'lod0' ? 0 : .004768323);
  }
}
const implementation = sha(readFileSync(new URL('../../src/world/iprRoof.ts', import.meta.url)));

// Skutečný stupeň vydané dvojice na Rytířské: měřit i orientaci štítu.
const d4 = read('ipr-3d/t_-1_0.bin');
assert.equal(sha(d4), '8b28fa7b351f2f635603ad00d8dd8df48fa0374e6c7f48e9e6d21d2bee50afd8');
const pair = decodeIprTile(Uint8Array.from(d4).buffer, -1, 0);
const [wall] = partyWalls([place(building(-1, 0, 30279218), pair.get(18)),
  place(building(-1, 0, 30279217), pair.get(19))], datum);
const step = [wall.lod0, wall.lod1].map(segments => {
  assert.ok(segments.every(s => ['shoda', 'krytý'].includes(s.state)));
  const points = segments.flatMap(s => [s.from, s.to]);
  const peak = points.reduce((a, b) => a.step > b.step ? a : b);
  assert.ok(Math.abs(peak.step - 6.381) < .001);
  return peak;
});
assert.deepEqual(outlines(), original);
const counts = [source, raw, split, quantized, plates].map(list => list.length);
console.log(JSON.stringify({ inputs, pipeline, implementation, sha256, original, hashes, counts, tiles, residuals, fanOnly,
  collapsed, flips, excluded: quantized.filter(t => !usable(t)), changes, swaps, stages,
  difference, byRecord, vsSource: measure(source, modified), baseline, experiment, step }, null, 2));
