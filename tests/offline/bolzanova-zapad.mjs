// Jen offline, bez zápisu do dat. Datový podklad © IPR Praha, terén © ČÚZK
// (CC BY 4.0), obrysy a vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync as read } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { decodeIprTile, isSelectedIprBuilding } from '../../src/data/ipr3d';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { IprTileCache } from '../../src/world/iprTileCache';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { heights, seamSections, sourceSections, wallHits } from '../../tools/ipr-3d/bolzanova-west.mjs';
import { source } from '../../tools/ipr-3d/candidates/p1-vychod-2.mjs';
import { asPolygon, clipTriangle, cross, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = arg('raw');
assert.ok(dir, 'Zadejte --raw=… podle docs/IPR-BOLZANOVA-ZAPAD.md');
const archive = join(rawDirectory(dir), source.file);
assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
const inputs = { [source.file]: source.sha256 };
function checked(file, hash) {
  const bytes = read(join('public/data', file));
  assert.equal(sha(bytes), hash, file);
  inputs[file] = hash;
  return bytes;
}
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(read('public/data/world/pipeline.json')));
const terrain = decodeTerrain(checked('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const datum = terrain.waterLevelAsl;
const tiles = [
  decodeTile(checked('world/t_1_0.bin', '9703016abf6222e157c8733f83d40e243a204be35ad0307b64a350268a01007d')),
  decodeTile(checked('world/t_2_0.bin', '34ce2d0a9ebbb9d17f21e9b4939bfbfa27c7116717fae1a4b7a7c1f7447b570c')),
];
const lod = decodeLod(checked('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07')).tiles;
const raw = readShapeArchive(archive, source.stem, krovakBounds([900, 0, 1200, 300]));
const objects = prepareObjects(raw, datum);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const levels = b => pairs(b.p).map(p => sampleHeight(terrain, ...p));
const slabs = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const bpv = surface => surface.map(t => t.map(([x, y, z]) => [x, y + datum, z]));
const ids = [274732141, 30761519, 30761513, 30761515, 274732140];
const records = tiles.flatMap(t => t.buildings);
const matches = matchBuildings(records, objects, ids.map(id => ({ id })));
function house(id, i) {
  const counts = tiles.map(({ tx, tz, buildings }) => {
    const far = lod.find(t => t.tx === tx && t.tz === tz);
    assert.ok(!isSelectedIprBuilding(tileFile(tx, tz), id));
    return [buildings, far.buildings].map(bs => bs.filter(b => b.id === id).length);
  });
  const tile = counts.findIndex(([n]) => n);
  assert.ok(tile >= 0);
  // Drobný dvorní obrys nemá blok v lod.bin. Nedopočítávat LOD1.
  const hasBlock = id !== 274732140;
  assert.deepEqual(counts, tiles.map((_, j) => j === tile ? [1, Number(hasBlock)] : [0, 0]));
  const { tx, tz, buildings } = tiles[tile];
  const rec = buildings.find(b => b.id === id);
  const far = lod.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === id);
  assert.ok(!rec.holes?.length);
  const ground = levels(rec), distant = far && levels(far), base = far && Math.min(...distant);
  const info = { rec, base: Math.min(...ground), top: Math.max(...ground) + rec.h };
  const block = far && { b: { ...far, h: far.h + (Math.max(...distant) - base) }, base, tx, tz };
  const { status, candidates: [best] } = matches[i];
  const model = status === 'accepted' ? objects.find(o => o.id === best.id) : null;
  if (model) assert.deepEqual(model.invalid, []);
  const footprint = asPolygon(pairs(rec.p));
  const identity = { id, counts, vertices: [rec, far].map(b => b ? b.p.length / 2 : null), area: multiArea(footprint),
    base: info.base + datum, top: info.top + datum, farTop: block ? base + block.b.h + datum : null, status, best, dates: model?.dates };
  return { rec, info, block, model, footprint, identity };
}
const houses = ids.map(house);
const [west, east, yard, north] = houses;
assert.deepEqual([west, east, yard, north].map(h => h.model.id), [84013, 84400, 84196, 83772]);
const local = raw.filter(f => [84013, 84400, 84196, 83772].includes(f.id))
  .map(f => ({ ...f, rings: f.rings.map(r => r.map(p => iprToLocal(p, 0))) }));
const shared = sourceSections(local, [84013, 84400]);
const courtyard = sourceSections(local, [84013, 84196]);
assert.equal(shared.length, 3);
assert.equal(courtyard.length, 2);
assert.deepEqual(sourceSections(local, [84013, 83772]), []);
assert.deepEqual(shared.slice(1).map(s => s.ends[0]), shared.slice(0, -1).map(s => s.ends[1]));

// Krytina bez Detail. Součet ploch mínus sjednocení neodečítáme od mezer.
function areas(surface) {
  const { sum, union, overlap, gap, outside, degenerate } = coverage(surface, west.footprint);
  return { triangles: surface.length, inside: union - outside, sum, union, overlap, gap, outside, degenerate };
}
const fit = (h, faces) => fitIprRoof(h.rec, faces, h.info.base);
const plates = faces => slabs(faces).filter(t => Math.abs(cross(t)[1]) >= .02);
function measure(faces) {
  const roof = fit(west, faces);
  return { raw: areas(slabs(faces)), filtered: areas(plates(faces)), fits: !!roof,
    eave: roof ? roof.eave + datum : null, width: roof?.seamWidth };
}
// Jeden objekt v každém samostatném pokusu s kodekem, bez nároku na slot.
function encode(h) {
  return encodeTiles([{ ...h.model, slot: 1 }]).map(({ tx, tz, bytes, file, vertices, triangles }) => {
    const faces = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(1);
    assert.equal(faces.length, triangles);
    return { tx, bytes, faces, stats: { file, vertices, triangles, bytes: bytes.length, sha256: sha(bytes) } };
  });
}
const parts = encode(west), right = encode(east);
assert.deepEqual(parts.map(p => p.tx), [1, 2]);
assert.deepEqual(right.map(p => p.tx), [2]);
const both = parts.flatMap(p => p.faces);
const decoded = parts.map(p => ({ ...p.stats, ...measure(p.faces) }));
assert.ok(decoded.every(p => !p.fits));
const input = { original: measure(west.model.faces), decoded, both: measure(both), east: right[0].stats };

// Stejný obrys jako ve workeru, v LOD1 při náhradě skutečný blok lod.bin.
function place(h, faces) {
  const iprRoof = faces && fit(h, faces);
  if (faces) assert.ok(iprRoof);
  const info = { ...h.info, iprRoof };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = h.block && buildLodGeometry([h.block], undefined, true, iprRoof ? new Map([[h.rec.id, info]]) : undefined);
  assert.ok(lod0 && (!h.block || lod1));
  const surfaces = [lod0, lod1].filter(Boolean).map(({ index, position }, i) => {
    const triangles = [];
    for (let j = 0; j < index.length; j += 3) {
      const t = [0, 1, 2].map(k => Array.from(position.subarray(3 * index[j + k], 3 * index[j + k] + 3)));
      triangles.push(t);
    }
    if (!iprRoof) return bpv(triangles.filter(t => cross(t)[1] > 0));
    // Odlišit desky v indexech od detailů a říms. Směr po Float32 měříme zvlášť.
    const surface = (i ? iprRoof.far : iprRoof.near).map(t => t.map(p => p.map(Math.fround)));
    const keys = new Set(triangles.map(t => t.join()));
    assert.ok(surface.every(t => keys.has(t.join())));
    return bpv(surface);
  });
  return { rec: h.rec, lod0, lod1, surfaces };
}
const baseline = houses.map(h => place(h));
const whole = place(west, both), neighbor = place(east, right[0].faces);
const full = place(west, west.model.faces), fullEast = place(east, east.model.faces);
const reverse = place(west, [...parts[1].faces, ...parts[0].faces]);
const combinations = ['00', '01', '10', '11'];
function contacts(a, b) {
  return combinations.map(lod => {
    const walls = partyWalls([a, b].map((h, i) => ({ rec: h.rec, lod0: h['lod' + lod[i]] })), datum);
    assert.equal(walls.length, 1);
    const [{ exact, length, from, to, towardB, lod0: sections }] = walls;
    assert.ok(exact && sections.length && sections.every(p => p.state !== 'neznámý'));
    const sum = state => sections.reduce((n, p) => n + (p.state === state ? p.length : 0), 0);
    const points = sections.flatMap(p => [p.from, p.to]);
    const max = points.sort((p, q) => q.step - p.step)[0];
    const rays = [[max.s, (max.y[0] + max.y[1]) / 2], [length - .00018, 220],
      [length - .00018, 221.2], [length - .001, 220]].map(([s, y]) => {
      const [x, z] = from.map((v, k) => v + s / length * (to[k] - v));
      const meshes = [a, b].map((h, i) => h['lod' + lod[i]]);
      return { s, y, hits: wallHits(meshes, [x, y - datum, z], towardB) };
    });
    return { lod, length, max, rays, open: sum('otevřený'), back: sum('odvrácený'), sections };
  });
}
const trials = {
  baseline: contacts(baseline[0], baseline[1]), eastOnly: contacts(baseline[0], neighbor),
  westOnly: contacts(whole, baseline[1]), both: contacts(whole, neighbor),
  original: contacts(full, fullEast), reverse: contacts(reverse, neighbor),
};

// Nezávislé srovnání s triangulací a dvojicí 1678/1679 z #672.
// Jen v pokusné kombinaci, nikoli závislost hlavní větve na jiném PR.
if (arg('reference')) {
  const bytes = read(arg('reference'));
  inputs.reference = sha(bytes);
  assert.equal(inputs.reference, 'db870a93eb067aef3a46364c2c9d7f29494fb10165eca11a3545759e1fa43dac');
  const [ref] = JSON.parse(bytes).contacts;
  assert.deepEqual(shared.map(({ ends, walls }) => ({ ends, walls })),
    ref.source.sort((a, b) => a.ends[0].xz[0] - b.ends[0].xz[0]));
  const summary = rows => rows.map(({ lod, max, open }) => ({ lod, max, open }));
  assert.deepEqual(summary(trials.baseline), ref.baseline);
  assert.deepEqual(summary(trials.eastOnly), ref.quantized);
  for (const row of trials.both) {
    assert.equal(row.open + row.back, 0);
    assert.deepEqual(row.rays[2].hits, [{ front: 1, all: 1 }, { front: 0, all: 1 }]);
  }
}

// Šev x = 1000 uvnitř domu. Rozsah odvodit z OSM, ne z přítomných dílů.
const x = 1000, ring = pairs(west.rec.p);
const range = ring.flatMap(([u, v], i) => {
  const [a, b] = ring[(i + 1) % ring.length];
  return (a - x) * (u - x) < 0 ? [v + (b - v) * (x - u) / (a - u)] : [];
}).sort((a, b) => a - b);
assert.equal(range.length, 2);
const split = (surface, side) => surface.flatMap(t => clipTriangle(t,
  side ? [x, -Infinity, Infinity, Infinity] : [-Infinity, -Infinity, x, Infinity]));
function interior({ surfaces }) {
  const levels = surfaces.map(surface => ({
    ...areas(surface), up: areas(surface.filter(t => cross(t)[1] > 0)),
    halves: [0, 1].map(side => areas(split(surface, side))),
  }));
  const seam = combinations.map(lod => {
    const [a, b] = [...lod].map(i => surfaces[i]);
    return { lod, cuts: seamSections(a, b, x, range), combined: areas([...split(a, 0), ...split(b, 1)]) };
  });
  return { levels, seam };
}
const [leftPart, rightPart] = parts.map(p => bpv(plates(p.faces)));
const boundary = {
  x, range, before: seamSections(leftPart, rightPart, x, range),
  leftOnly: seamSections(leftPart, [], x, range), rightOnly: seamSections([], rightPart, x, range),
  fallback: combinations.map(lod => ({
    lod, cuts: seamSections(...[...lod].map(i => baseline[0].surfaces[i]), x, range),
  })),
  original: interior(full), both: interior(whole), reverse: interior(reverse),
};

assert.ok(boundary.before.length && boundary.before.every(c => c.max === 0));
for (const cuts of [boundary.leftOnly, boundary.rightOnly]) {
  assert.ok(cuts.every(c => c.max === null));
}

// Vícenásobné pokrytí: najít konkrétní dvojice desek a kóty uvnitř průniku.
function duplicates(surface) {
  const triangles = surface.map(t => cross(t)[1] ? asPolygon(t.map(([x, , z]) => [x, z])) : null);
  return triangles.flatMap((a, i) => triangles.slice(0, i).flatMap((b, j) => {
    if (!a || !b) return [];
    const intersection = polygon.intersection(a, b), area = multiArea(intersection);
    if (area < 1e-10) return [];
    const points = intersection[0][0].slice(0, -1);
    const xz = [0, 1].map(k => points.reduce((s, p) => s + p[k], 0) / points.length);
    return [{ i, j, area, xz, y: heights(surface, xz) }];
  }));
}
const overlaps = {
  source: duplicates(bpv(plates(west.model.faces))), decoded: duplicates(bpv(plates(both))),
  fitted: whole.surfaces.map(duplicates),
};

// Z každého domu bereme výhradně jeho vlastní desky. Prázdný seznam
// není kóta souseda. V nule obě strany zvlášť, nikoli výška celé zdi.
function probe(i, xz) {
  const here = h => h.surfaces.map(t => heights(t, xz));
  return { id: ids[i], xz, source: houses[i].model ? heights(bpv(slabs(houses[i].model.faces)), xz) : null,
    baseline: here(baseline[i]), fitted: i < 2 ? here(i ? neighbor : whole) : undefined };
}
const [axis] = partyWalls([whole, neighbor], datum);
function sectionAt(point) {
  const { from, to, length, towardB } = axis;
  const dir = to.map((v, k) => (v - from[k]) / length);
  const s = dir.reduce((sum, d, k) => sum + (point[k] - from[k]) * d, 0);
  const origin = from.map((v, k) => v + s * dir[k]);
  return { s, origin, sides: [0, 1].map(i => [0, .002, .05, .1, .5, 1, 3].map(d => ({
    d, ...probe(i, origin.map((v, k) => v + (i ? d : -d) * towardB[k])),
  }))) };
}
const cuts = [trials.both[0].max.xz, trials.eastOnly[0].max.xz, shared[1].ends[1].xz].map(sectionAt);

// Další obrysy u 1615. partyWalls není detektor všech krátkých přesahů.
// Prověřit i kladné plošné průniky a společné rohy v obou dlaždicích.
const vicinity = records.filter(r => r.id !== west.rec.id).flatMap(r => {
  const p = pairs(r.p);
  if (p.every(([x]) => x < 960) || p.every(([x]) => x > 1020) ||
      p.every(([, z]) => z < 105) || p.every(([, z]) => z > 165)) return [];
  const footprint = [[asPolygon(p)[0][0], ...(r.holes ?? []).map(h => asPolygon(pairs(h))[0][0])]];
  const area = multiArea(polygon.intersection(west.footprint, footprint));
  const common = p.filter(([x, z]) => ring.some(([u, v]) => x === u && z === v));
  const walls = partyWalls([{ rec: west.rec }, { rec: r }]);
  return area || common.length || walls.length ? [{ id: r.id, area, common, walls: walls.length }] : [];
});
const [offset] = partyWalls([whole, baseline[2]], datum);
assert.ok(!offset.exact && [...offset.lod0, ...offset.lod1].every(s => s.state === 'neznámý'));
// Dvorní vzorky na obou stranách od vlastních hran, ne na fiktivní společné ose.
// Začátek i konec jsou skutečné vrcholy obou obrysů (v opačném směru).
function sideCuts(i, start, end, otherStart, otherEnd) {
  const [a, b] = [ring[start], ring[end]], p = pairs(houses[i].rec.p);
  const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
  const along = ([u, v]) => ((u - a[0]) * dx + (v - a[1]) * dz) / length;
  const normal = [dz / length, -dx / length];
  const c = p[otherStart], d = p[otherEnd];
  const lo = Math.max(0, along(c)), hi = Math.min(length, along(d));
  assert.ok(hi > lo);
  return [0, .1, .5, .9, 1].map(t => {
    const s = lo + (hi - lo) * t;
    const u = a.map((v, k) => v + (b[k] - v) * s / length);
    const v = c.map((w, k) => w + (d[k] - w) * (s - along(c)) / (along(d) - along(c)));
    const gap = normal.reduce((n, q, k) => n + q * (v[k] - u[k]), 0);
    const samples = [.002, .5, 2].map(distance => ({
      distance, sides: [u, v].map((point, j) => probe(j ? i : 0, point.map((w, k) => w + (j ? 1 : -1) * distance * normal[k]))),
    }));
    return { s, u, v, gap, samples };
  });
}
const yardCuts = [sideCuts(2, 30, 31, 3, 0), sideCuts(3, 28, 29, 2, 1), sideCuts(4, 30, 31, 2, 1)];

// Výpadek dílu vs. ztráta celé dlaždice: při ztrátě 2/0 není ani 1679.
// Pouze simulace vstupu cache. Dům v pokusu smí dostat jen úplný pár.
async function outage(missing, corrupt) {
  const cache = new IprTileCache(async tx => {
    const part = parts[tx - 1];
    if (tx === missing && !corrupt) return null;
    const bytes = Uint8Array.from(part.bytes);
    if (tx === missing) bytes[bytes.length - 1] ^= 1;
    if (sha(bytes) !== part.stats.sha256) return null;
    return decodeIprTile(bytes.buffer, tx, 0).get(1);
  }, () => {}, () => {});
  await Promise.all(parts.map(p => cache.request(p.tx, 0)));
  const received = parts.map(p => cache.get(p.tx, 0));
  const states = cache.inspect();
  for (const { tx } of parts) assert.equal(states[tx + ',0'].state, tx === missing ? 'fallback' : 'ready');
  const present = received.filter(Boolean);
  assert.equal(present.length, missing ? 1 : 2);
  if (missing) assert.equal(fit(west, present.flat()), null);
  const placed = place(west, present.length === 2 ? present.flat() : undefined);
  const expected = missing ? baseline[0] : whole;
  for (const key of ['lod0', 'lod1']) assert.deepEqual(placed[key], expected[key]);
  const check = (other, variant) => {
    const rows = contacts(placed, other);
    assert.deepEqual(rows, trials[variant]);
    return { variant, max: rows.map(r => r.max.step) };
  };
  return { missing, corrupt, states, withEast: check(neighbor, missing ? 'eastOnly' : 'both'),
    withoutEast: check(baseline[1], missing ? 'baseline' : 'westOnly') };
}
const outages = [await outage(null, false)];
for (const tx of [1, 2]) for (const corrupt of [false, true]) outages.push(await outage(tx, corrupt));
console.log(JSON.stringify({ inputs, pipeline, datum, identity: houses.map(h => h.identity), shared, courtyard,
  input, boundary, overlaps, trials, cuts, vicinity, offset, yardCuts, outages }, null, 2));
