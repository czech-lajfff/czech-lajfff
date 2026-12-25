// Diagnostika, nikoli registr ani test vyžadující přítomnost mezery. Viz docs/IPR-BOLZANOVA-STYK.md.
import assert from 'node:assert/strict';
import { readFileSync as read } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { bayCount, FLOOR_H, floorCount, snapFacade } from '../../src/world/facade';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { source } from '../../tools/ipr-3d/candidates/p1-vychod.mjs';
import { asPolygon, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const arg = key => process.argv.find(a => a.startsWith('--' + key + '='))?.slice(key.length + 3);
const archive = join(rawDirectory(arg('raw')), source.file);
assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
const data = file => read('public/data/' + file);
const terrain = decodeTerrain(data('terrain.bin')), datum = terrain.waterLevelAsl;
const lod = decodeLod(data('world/lod.bin')).tiles;
const tiles = [1, 2].map(tx => decodeTile(data('world/' + tileFile(tx, 0))));
const target = tileFile(2, 0);
const objects = prepareObjects(readShapeArchive(archive, source.stem, krovakBounds([900, -100, 1600, 600])), datum);
const west = 274732141, three = 30761519, five = 30761520, east = [30761536, 30761537];
const block = [west, three, five, ...east, 30761513, 30761515, 30761521];
const records = tiles.flatMap(t => t.buildings).filter(b => block.includes(b.id));
assert.equal(records.length, block.length);
assert.equal(new Set(records.map(b => b.id)).size, block.length);
const matches = matchBuildings(records, objects, records);
const accepted = acceptedObjects(matches, objects);
function object(id, expected, slot) {
  const match = matches.find(m => m.osmIds[0] === id);
  assert.equal(match.status, 'accepted');
  assert.equal(match.candidates[0].id, expected);
  return { ...accepted.find(o => o.id === expected), slot };
}
// Místní čísla pouze pro porovnání bajtů obou experimentů.
const a = object(five, 84471, 30), b = object(three, 84400, 31);
const links = [{ id: five, slot: a.slot }, { id: three, slot: b.slot }];
function trial(items, out) {
  const files = encodeTiles(items);
  assert.deepEqual(files.map(f => f.file), [target]);
  const [{ bytes }] = files;
  assert.deepEqual(encodeTiles(items)[0].bytes, bytes);
  const rows = links.slice(0, items.length);
  const catalog = out ? JSON.parse(read(join(out, 'osm-links.json'))).buildings : rows;
  if (out) {
    assert.deepEqual(read(join(out, target)), bytes);
    const manifest = JSON.parse(read(join(out, 'manifest.json')));
    assert.ok(Object.values(manifest.inputs).some(s => s.sha256 === source.sha256));
    for (const { slot, id } of items) assert.equal(manifest.objects.find(o => o.slot === slot)?.id, id);
  }
  const faces = decodeIprTile(Uint8Array.from(bytes).buffer, 2, 0);
  const result = bindIprBuildingTile(faces, new Map(rows.map(r => [r.slot, r.id])), catalog);
  assert.equal(result?.size, items.length);
  return result;
}
const solo = trial([a], arg('solo')), both = trial([a, b], arg('pair'));
assert.deepEqual(solo.get(five), both.get(five));

const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const footprint = rec => [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(points(p))[0][0]);
const heights = rec => points(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
function place(id, faces) {
  const { tx, tz, buildings } = tiles.find(t => t.buildings.some(r => r.id === id));
  const rec = buildings.find(r => r.id === id), h = heights(rec), base = Math.min(...h);
  const iprRoof = faces && fitIprRoof(rec, faces, base);
  if (faces) assert.ok(iprRoof, String(id));
  const info = { rec, base, top: Math.max(...h) + rec.h, iprRoof };
  const far = lod.find(t => t.tx === tx && t.tz === tz).buildings.find(r => r.id === id);
  const levels = heights(far), min = Math.min(...levels);
  const list = [{ b: { ...far, h: far.h + (Math.max(...levels) - min) }, base: min, tx, tz }];
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = buildLodGeometry(list, undefined, true, iprRoof ? new Map([[id, info]]) : undefined);
  assert.ok(lod0 && lod1, String(id));
  return { ...info, tile: tileFile(tx, tz), lod0, lod1, far: iprRoof ? rec : far };
}

function triangles({ position, index }) {
  return Array.from({ length: index.length / 3 }, (_, i) =>
    [0, 1, 2].map(j => new Vector3().fromArray(position, 3 * index[3 * i + j])));
}

// Soudržnost v prostoru, ne jen v půdorysu. V plášti od okapu výš hledáme
// protisměrné hrany se stejnými konci po Float32. Nespárovaná hrana může být i T-spoj.
function shell(mesh, roof) {
  const all = triangles(mesh), eave = Math.fround(roof.eave);
  const edges = new Map();
  let walls = 0;
  for (const [index, tri] of all.entries()) {
    if (tri.some(p => p.y < eave)) continue;
    for (const [i, p] of tri.entries()) {
      const q = tri[(i + 1) % 3];
      if (p.y === eave && p.y === q.y) continue;
      const key = [p.toArray().join(), q.toArray().join()].sort().join('/');
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key).push([p, q]);
    }
    const [u, v, w] = tri;
    const n = v.clone().sub(u).cross(w.clone().sub(u));
    assert.ok(n.lengthSq() > 0);
    assert.ok(n.y >= 0);
    if (n.y !== 0) continue;
    walls++;
    const center = u.clone().add(v).add(w).divideScalar(3);
    const normal = new Vector3().fromArray(mesh.normal, 3 * mesh.index[3 * index]);
    for (const sign of [1, -1]) {
      const ray = new Ray(center.clone().addScaledVector(normal, sign * .002), normal.clone().multiplyScalar(-sign));
      assert.equal(!!ray.intersectTriangle(...tri, true, new Vector3()), sign === 1);
      const down = new Ray(ray.origin.clone().setY(100), new Vector3(0, -1, 0));
      const above = all.some(t => down.intersectTriangle(...t, true, new Vector3())?.y > center.y);
      assert.equal(above, sign === -1, `Směr stěny v bodě ${center.toArray()}`);
    }
  }
  assert.ok(walls);
  const unmatched = [...edges.values()].filter(e => e.length !== 2 || !e[0][0].equals(e[1][1]));
  // Odlišit skutečně rozdílné výšky nad stejným bodem x/z od dělení hran.
  const ends = unmatched.flat(2);
  let split = 0;
  for (const p of ends) for (const q of ends) {
    if (p.x === q.x && p.z === q.z && Math.min(p.y, q.y) > eave) {
      split = Math.max(split, Math.abs(p.y - q.y));
    }
  }
  return { walls, unmatched, split };
}

function coverage(surface, rec) {
  const patches = surface.map(t => asPolygon(t.map(([x, , z]) => [x, z]))[0]);
  const union = polygon.union(...patches), plan = footprint(rec);
  const missing = multiArea(polygon.difference(plan, union)), excess = multiArea(polygon.difference(union, plan));
  const overlap = multiArea(patches) - multiArea(union);
  return { count: surface.length, missing, excess, overlap, parts: union.length };
}

function audit(building, faces) {
  const { rec, iprRoof: roof, lod0, lod1 } = building;
  const levels = [roof.near, roof.far].map((surface, i) => {
    const area = coverage(surface, rec);
    assert.ok(area.missing < .01 && area.excess < .01 && area.overlap < .01 && area.parts === 1);
    // Téměř svislá krytina ve snímku nemusí být prázdný štít.
    const steep = surface.flatMap(t => {
      const [x, y, z] = roofNormal(t);
      const slope = Math.atan2(Math.hypot(x, z), y) * 180 / Math.PI;
      return slope > 80 ? [{ slope, points: t }] : [];
    });
    const peak = Math.max(...surface.flat().map(p => p[1])) + datum;
    return { ...area, peak, steep, ...shell(i ? lod1 : lod0, roof) };
  });
  const corner = p => Math.hypot(p[0] - 1009.2, p[2] - 138.2);
  return {
    id: rec.id, eave: roof.eave + datum, seamWidth: roof.seamWidth, levels,
    input: coverage(faces.filter(f => f.kind === 1).map(f => f.points), rec),
    endFaces: faces.filter(f => f.points.some(p => corner(p) < 1)),
    endJoins: roof.joins.filter(j => j.nx < 0 && corner(j.b) < 1),
  };
}

// Pro obě dlouhé přesné hrany je celý běh jedinou stěnou. Počítáme
// okna pater v ose nad sousedním profilem, ne pixely ani skutečné otvory.
function exposed(building, seam, segments, side) {
  const { base, lod0: { extra, position } } = building;
  const len = snapFacade(seam.length);
  const ends = [];
  for (let i = 0; i < extra.length / 4; i++) {
    if (Math.abs(extra[4 * i + 2] - len) > .001 || extra[4 * i + 1] <= 0) continue;
    if ([seam.from, seam.to].some(([x, z]) => Math.hypot(position[3 * i] - x, position[3 * i + 2] - z) < .001)) {
      ends.push({ h: extra[4 * i + 1], u: extra[4 * i], x: position[3 * i], z: position[3 * i + 2] });
    }
  }
  assert.equal(ends.length, 2, String(building.rec.id));
  const start = ends.find(p => p.u === 0);
  assert.ok(start);
  const reverse = Math.hypot(start.x - seam.from[0], start.z - seam.from[1]) > .001;
  const H = snapFacade(start.h), rows = floorCount(H), bays = bayCount(len), fh = (H - FLOOR_H) / rows;
  const visible = [];
  for (let i = 0; i < bays; i++) {
    const u = len * (i + .5) / bays;
    const s = reverse ? seam.length - u : u;
    const { from, to } = segments.find(seg => seg.from.s <= s && s <= seg.to.s);
    if (from.y[1 - side] === null) continue;
    const y = from.y[1 - side] + (to.y[1 - side] - from.y[1 - side]) * (s - from.s) / (to.s - from.s);
    for (let j = 0; j < rows; j++) {
      const windowY = h => base + datum + FLOOR_H + j * fh + h * Math.min(fh, 3.9) / FLOOR_H;
      if (windowY(2.75) > y) visible.push({ s, floor: j + 1, bottom: windowY(.85), top: windowY(2.75), y });
    }
  }
  return { rows, bays, visible };
}

// Krátká úsečka napříč oběma sítěmi. Záměrně i uvnitř posledního půlmilimetru:
// delší paprsek by mohl trefit navazující, téměř kolmou stěnu. Líc určí indexy.
function probe(pair, seam, s, asl, d = .00012) {
  const [dx, dz] = seam.towardB, n = new Vector3(dx, 0, dz);
  const at = i => seam.from[i] + (seam.to[i] - seam.from[i]) * s / seam.length;
  const center = new Vector3(at(0), asl - datum, at(1));
  const hits = [1, -1].map(sign => {
    const ray = new Ray(center.clone().addScaledVector(n, -sign * d), n.clone().multiplyScalar(sign));
    return pair.map(mesh => triangles(mesh).some(tri => {
      const hit = ray.intersectTriangle(...tri, true, new Vector3());
      return hit && hit.distanceTo(center) <= d;
    }));
  });
  return { center, hits };
}

function section(left, right, i, j) {
  const pair = [left['lod' + i], right['lod' + j]];
  // Stejná referenční osa OSM jako v #604 i při změně LOD souseda.
  const all = partyWalls([{ rec: left.rec, lod0: pair[0] }, { rec: right.rec, lod0: pair[1] }], datum);
  const seams = left.rec.id === 30761515 ? all.filter(s => s.from[0] < 1000 && s.to[0] > 1000) : all;
  assert.equal(seams.length, 1);
  const [seam] = seams;
  assert.ok(seam.lod0.length);
  const { from, to, length, offset, exact, lod0: segments } = seam;
  const plan = [i ? left.far : left.rec, j ? right.far : right.rec].map(footprint);
  const overlap = multiArea(polygon.intersection(...plan));
  const known = segments.flatMap(seg => [seg.from, seg.to]).filter(p => p.step !== undefined);
  const max = known.sort((p, q) => q.step - p.step)[0];
  const states = {};
  for (const seg of segments) states[seg.state] = (states[seg.state] ?? 0) + seg.length;
  const result = { from, to, length, offset, exact, overlap, states, max };
  if (!exact) {
    // Měříme dvě různé hrany. Rozdíl profilů tu nelze vydávat za přesný schod.
    result.profiles = [0, 1].map(side => {
      const y = segments.flatMap(seg => [seg.from.y[side], seg.to.y[side]]).filter(Number.isFinite);
      return y.length ? [Math.min(...y), Math.max(...y)] : null;
    });
    result.across = [201, 216].map(asl => probe(pair, seam, length / 2, asl, .12));
  }
  if ([three, five, 30761521].includes(right.rec.id)) {
    assert.ok(exact && max && !states['neznámý']);
    if (left.rec.id !== west || !right.iprRoof) {
      assert.ok(segments.every(seg => ['krytý', 'shoda'].includes(seg.state)));
    }
  }
  if (exact && max) {
    result.atStep = probe(pair, seam, max.s, (max.y[0] + max.y[1]) / 2);
    if (right.rec.id === three || right.rec.id === five) {
      result.windows = [i ? null : exposed(left, seam, segments, 0), j ? null : exposed(right, seam, segments, 1)];
    }
    result.open = segments.filter(seg => seg.state === 'otevřený' || seg.state === 'odvrácený');
    if (left.rec.id === west) {
      result.end = [.00018, .001, .01].map(d => probe(pair, seam, length - d, 220));
    }
  }
  return result;
}

const fallback = new Map(block.map(id => [id, place(id)]));
const pairs = [[west, three], [three, five], ...east.map(id => [five, id]), [west, 30761513], [30761515, 30761521]];
function survey(replacements) {
  const get = id => replacements.get(id) ?? fallback.get(id);
  return Object.fromEntries(pairs.map(([l, r]) => {
    const result = {};
    for (const i of [0, 1]) for (const j of [0, 1]) result['' + i + j] = section(get(l), get(r), i, j);
    return [l + '/' + r, result];
  }));
}

// Západní soused je ve světě přítomen. Další náhrada IPR by musela přežít
// dělení mezi dlaždice. Fragment vpravo do obrysu v 1/0 nepřimícháváme.
const neighbor = object(west, 84013, 32);
const fragments = encodeTiles([neighbor]).map(({ file, bytes, tx, tz }) => {
  const faces = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(neighbor.slot);
  const { rec, base } = fallback.get(west);
  return { file, fits: !!fitIprRoof(rec, faces, base) };
});
const report = { matches, fragments, original: survey(new Map()) };
for (const [phase, faces] of [['source', new Map([[five, a.faces], [three, b.faces]])], ['decoded', both]]) {
  const buildings = new Map([...faces].map(([id, f]) => [id, place(id, f)]));
  const plans = [...faces.values()].map(group => polygon.union(...group.filter(f => f.kind === 1)
    .map(f => asPolygon(f.points.map(([x, , z]) => [x, z])))));
  report[phase] = {
    inputOverlap: multiArea(polygon.intersection(...plans)),
    roofs: [...buildings].map(([id, building]) => audit(building, faces.get(id))),
    solo: survey(new Map([[five, buildings.get(five)]])),
    pair: survey(buildings),
  };
}
console.log(JSON.stringify(report, null, 2));
