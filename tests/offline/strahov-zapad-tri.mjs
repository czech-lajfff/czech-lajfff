// npx vite-node tests/offline/strahov-zapad-tri.mjs --raw=/…/data-raw --district=/…/praha1.geojson
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { Ray, Vector3 } from 'three';
import polygon from 'polygon-clipping';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildingGrid, buildLodGeometry, buildTileGeometry, markArcades, markFreeEdges, markGableEdges, markShopEdges } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { matchBuildingWindow, readBuildingSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import { batch, excluded, section } from '../../tools/ipr-3d/candidates/strahov-zapad-tri.mjs';
import { inspectSurface } from '../../tools/ipr-3d/fragment-seams.mjs';
import { asPolygon, cross, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects } from '../../tools/ipr-3d/pilot.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { inspect } from '../../tools/ipr-3d/zlata-ulicka-lod.mjs';
import { toLocal, toLatLon } from '../../tools/lib/proj.mjs';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = rawDirectory(arg('raw'));
const sha = data => createHash('sha256').update(data).digest('hex');
const read = file => readFileSync('public/data/' + file);
const world = 'public/data/world';
const file = tileFile(...batch.tile);
const { tx, tz, buildings, roads, pois } = decodeTile(read('world/' + file));
// Pro kontrolu sousedů i obrysy z okolních souborů (nad rámec soutěže v lemu).
const vicinity = JSON.parse(read('world/index.json')).list
  .filter(([x, z]) => Math.abs(x - tx) <= 1 && Math.abs(z - tz) <= 1)
  .flatMap(([x, z]) => x === tx && z === tz ? buildings : decodeTile(read('world/' + tileFile(x, z))).buildings);
const lod = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => !isHiddenBuilding(b));
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const height = (x, z) => sampleHeight(terrain, x, z);
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const shape = rec => [[rec.p, ...(rec.holes ?? [])].map(p => asPolygon(points(p))[0][0])];
const common = (a, b) => multiArea(polygon.intersection(a, b));
const targets = excluded.map(({ id }) => buildings.find(b => b.id === id));
const boundary = readFileSync(arg('district'));
assert.equal(sha(boundary), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const district = JSON.parse(boundary).features.find(f => f.properties.kod_mc === 500054)
  .geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
for (const rec of targets) {
  assert.ok(!isHiddenBuilding(rec) && !isChurchBuilding(rec));
  assert.ok(Math.abs(multiArea(shape(rec)) - common(shape(rec), district)) < 1e-6);
  assert.equal(lod.filter(b => b.id === rec.id).length, 1);
}

// Pouze místní klíče pro kodek, bez předvolby IPR ID i bez zápisu do registru.
const links = targets.map(({ id }, i) => ({ id, slot: i + 1 }));
async function convert(sheets) {
  const { objects, sources } = await readBuildingSheets(dir, { ...batch, sheets }, datum);
  assert.deepEqual(batch.sheets.map(sheet => objects.filter(o => o.sheet === sheet).length), [91, 131]);
  const { rows, outlineCount } = matchBuildingWindow(world, batch, objects, links);
  assert.equal(outlineCount, 188);
  const picked = acceptedObjects(rows, objects);
  assert.deepEqual(picked.map(o => o.id), excluded.map(r => r.iprId));
  for (const o of picked) {
    assert.equal(o.sheet, '58-1');
    assert.deepEqual(o.dates, ['200908']);
  }
  const files = encodeTiles(picked);
  assert.deepEqual(files.map(f => f.file), [file]);
  return { sources, rows, picked, ...files[0] };
}
const result = await convert(batch.sheets);
assert.deepEqual(await convert([...batch.sheets].reverse()), result);
const { bytes, picked } = result;
// Dva společné úseky na rozhraní každé dvojice: okap–hřeben–okap.
// Porovnat skutečné hrany zdrojových trojúhelníků ve 3D, ne jen průmět.
function sharedEdgeCount(a, b) {
  const edges = object => object.faces.filter(f => f.kind === 1).flatMap(({ points }) =>
    points.map((p, i) => [p.join(), points[(i + 1) % 3].join()].sort().join('/')));
  const right = new Set(edges(b));
  return new Set(edges(a).filter(e => right.has(e))).size;
}
const sharedEdges = picked.slice(1).map((obj, i) => sharedEdgeCount(picked[i], obj));
assert.deepEqual(sharedEdges, [2, 2]);
assert.equal(sha(bytes), '2b36ea65fac99320f81c9a11ba0a39cebfe0753efc63148c8e9ac00d6ff76b16');
const decode = data => decodeIprTile(Uint8Array.from(data).buffer, tx, tz);
const decoded = decode(bytes);
const approved = new Map(links.map(l => [l.slot, l.id]));
const selected = bindIprBuildingTile(decoded, approved, links);
assert.equal(selected.size, 3);
assert.throws(() => decode(bytes.subarray(0, -1)));

// Stejné výšky a příznaky jako ve workeru, včetně okolí. Žádné otvory u trojice.
function levels(rec) {
  const h = points(rec.p).map(p => height(...p));
  return { base: Math.min(...h), max: Math.max(...h) };
}
const placed = buildings.map(rec => {
  const { base, max } = levels(rec);
  return { rec, base, top: max + rec.h, streetHeight: height };
});
const grid = buildingGrid(placed);
markShopEdges(placed, pois);
markGableEdges(placed, roads, grid);
markFreeEdges(placed, grid);
markArcades(placed, roads);
const passages = passagePlanner(decodeBase(read('world/base.bin')).passages.filter(isBuildingPassage), height);
const near = rec => placed.find(p => p.rec === rec);
for (const rec of targets) assert.ok(!near(rec).arcades && !passages([rec.p]));

const others = vicinity.filter(b => !targets.includes(b));
const walls = targets.flatMap((a, i) => [...others, ...targets.slice(i + 1)]
  .flatMap(b => partyWalls([{ rec: a }, { rec: b }])));
assert.deepEqual(walls.map(w => w.pair.map(p => p.id)), [
  [34686721, 34686720], [34686721, 34686722], [34686722, 34686723], [34686723, 6268801],
]);
const ids = new Set(walls.flatMap(w => w.pair.map(p => p.id)));
const neighbours = collectIprLodNeighbours(buildings, targets);
const triangle = ({ position, index }, i) => [0, 1, 2].map(j => {
  const k = index[3 * i + j] * 3;
  return [position[k], position[k + 1], position[k + 2]];
});
const surface = mesh => Array.from({ length: mesh.index.length / 3 }, (_, i) => triangle(mesh, i))
  .filter(t => cross(t)[1] > 0);

function build(active) {
  const roofs = new Map();
  for (const [id, faces] of active) {
    const info = near(targets.find(r => r.id === id));
    const iprRoof = fitIprRoof(info.rec, faces, info.base);
    assert.ok(iprRoof && !iprRoof.details.length, String(id));
    roofs.set(id, { ...info, iprRoof });
  }
  // Rozdělení po budovách je přípustné jen bez obnovy společných tětiv.
  const full = new Map([...roofs].map(([id, r]) => [id, r.rec]));
  assert.equal(restoreIprLodSeams(lod, neighbours, full).size, 0);
  const meshes = new Map();
  for (const id of ids) {
    const rec = buildings.find(b => b.id === id);
    const block = lod.find(b => b.id === id);
    const { base, max } = levels(block);
    const b = { ...block, h: block.h + (max - base) };
    const info = roofs.get(id) ?? near(rec);
    const pair = [buildTileGeometry([info], isHiddenBuilding),
      buildLodGeometry([{ b, base, tx, tz }], height, true, roofs, neighbours)];
    assert.ok(pair.every(m => m.position instanceof Float32Array));
    meshes.set(id, { ...info, pair, surfaces: pair.map(surface) });
  }
  return meshes;
}

// Nezaměnit malý půdorysný přesah s výškou otevřené spáry.
// partyWalls měří souvislý profil pouze u skutečně společné hrany.
const combinations = ['00', '01', '10', '11'];
function contact(meshes, wall) {
  const [a, b] = wall.pair.map(p => meshes.get(p.id));
  const modes = {};
  for (const mode of combinations) {
    const [i, j] = mode;
    const left = a.surfaces[i], right = b.surfaces[j];
    const cuts = [.25, .5, .75].map(t => section(left, right, wall, t));
    assert.ok(cuts.every(Boolean));
    const { union, outside } = coverage(left, coverage(right).shape);
    const measurement = { cuts, overlap: Math.max(0, union - outside) };
    modes[mode] = measurement;
    if (!wall.exact) continue;
    const [profile] = partyWalls([{ rec: a.rec, lod0: a.pair[i] }, { rec: b.rec, lod0: b.pair[j] }], datum);
    measurement.states = [...new Set(profile.lod0.map(p => p.state))];
    measurement.peak = profile.lod0.flatMap(p => [p.from, p.to])
      .filter(p => p.step !== undefined).sort((p, q) => q.step - p.step)[0];
  }
  return { pair: [a.rec.id, b.rec.id], length: wall.length, offset: wall.offset, modes };
}

// Nejen normály: porovnat obsah obou polovin výplní podle výšek
// a ověřit líc na skutečném indexu. Samotné uzavření není důkaz věrnosti.
function gables(mesh, { rec, base, iprRoof: roof }, far) {
  const f = Math.fround, eave = f(roof.eave);
  const joins = far ? roof.farJoins : roof.joins;
  const risers = far ? roof.farRisers : roof.risers;
  // Započítat i celé fasády: jeden vnitřní stupeň zasahuje POD okap.
  const ring = points(rec.p);
  let expected = 0, area = 0, walls = 0;
  for (const [i, [x, z]] of ring.entries()) {
    const [u, v] = ring[(i + 1) % ring.length];
    expected += Math.hypot(u - x, v - z) * (eave - f(base - 3));
  }
  const fills = joins.filter(({ a, b }) => Math.max(a[1], b[1]) - roof.eave >= .001);
  for (const { a, b, lowA = eave, lowB = eave } of [...fills, ...risers]) {
    expected += Math.hypot(f(a[0]) - f(b[0]), f(a[2]) - f(b[2])) * (f(a[1]) + f(b[1]) - f(lowA) - f(lowB)) / 2;
  }
  for (let i = 0; i < mesh.index.length / 3; i++) {
    const tri = triangle(mesh, i);
    const n = new Vector3(...cross(tri));
    assert.ok(n.length() > 0 && n.y >= 0);
    if (n.y > 0) continue;
    assert.ok(n.dot(new Vector3().fromArray(mesh.normal, 3 * mesh.index[3 * i])) > 0);
    area += n.length() / 2;
    walls++;
  }
  assert.ok(walls && Math.abs(area - expected) < 1e-5, [walls, area, expected].join());
  return { walls, wallArea: area };
}

const base = build(new Map());
const raw = build(new Map(targets.map(({ id }, i) => [id, picked[i].faces])));
const all = build(selected);
const contacts = walls.map(w => contact(all, w));
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, x + ' ≠ ' + y);
for (const mode of combinations) {
  for (const w of contacts.slice(0, 2)) {
    assert.ok(w.modes[mode].states.every(s => s === 'krytý' || s === 'shoda'));
  }
  close(contacts[1].modes[mode].peak.step, 2.766548);
  close(contacts[2].modes[mode].overlap, .009312);
  close(contacts[3].modes[mode].cuts[1].gap, mode[1] === '0' ? .028518 : -.118925);
}

// Neúplný soubor vůči plnému registru se nesmí částečně přijmout.
// Zvlášť vyzkoušet všechny vlastní podmnožiny po úspěšném bindu
// (jako při selhání fitIprRoof jen na některých záznamech).
const subsets = [];
for (let mask = 1; mask < 7; mask++) {
  const included = (_, i) => mask & (1 << i);
  const partial = links.filter(included);
  const [file] = encodeTiles(picked.filter(included));
  const faces = decode(file.bytes);
  assert.equal(bindIprBuildingTile(faces, approved, links), null);
  assert.equal(bindIprBuildingTile(decoded, approved, partial), null);
  const active = new Map(partial.map(({ id, slot }) => {
    assert.deepEqual(faces.get(slot), selected.get(id));
    return [id, selected.get(id)];
  }));
  const mixed = build(active);
  for (const [id, row] of mixed) {
    const ref = (active.has(id) ? all : base).get(id);
    for (const i of [0, 1]) {
      assert.deepEqual(row.pair[i].position, ref.pair[i].position);
      assert.deepEqual(row.pair[i].index, ref.pair[i].index);
    }
  }
  subsets.push({ mask, contacts: walls.map(w => {
    const { modes } = contact(mixed, w);
    return combinations.map(k => ({ peak: modes[k].peak?.step, middle: modes[k].cuts[1] }));
  }) });
}

const overlap = a => vicinity.map(b => [b.id, common(a, shape(b))]).filter(r => r[1] > 1e-6);
function stats(faces) {
  const t = faces.filter(f => f.kind === 1).map(f => f.points);
  const y = t.flat().map(p => p[1] + datum);
  return { count: t.length, overlap: coverage(t).overlap, range: [Math.min(...y), Math.max(...y)] };
}
const rows = targets.map((rec, i) => {
  const { id } = rec;
  const { base, top, iprRoof, pair } = all.get(id);
  const meshes = pair.map((m, j) => {
    const check = inspect(m, rec);
    assert.ok(check.missing < .01 && check.outside < .01 && !check.unknown);
    if (i < 2) assert.ok(check.overlap < 1e-6 && !check.openings.length);
    else {
      // inspect rozliší zásah do svislé výplně, inspectSurface přidá délku řezu.
      const cuts = inspectSurface(all.get(id).surfaces[j]).defects.filter(d => d.state === 'otevřený');
      assert.equal(cuts.length, check.openings.length);
      check.openings.forEach((g, index) => {
        const { length, from, to } = cuts[index];
        g.length = length;
        g.middle = (from.open + to.open) / 2;
      });
      close(check.overlap, .059298);
      assert.ok(check.openings.some(g => g.height > 1.29 && !g.blocked));
    }
    return { ...check, ...gables(m, all.get(id), j) };
  });
  return { id, candidates: result.rows[i].candidates, osm: overlap(shape(rec)), ipr: overlap(picked[i].footprint),
    raw: stats(picked[i].faces), decoded: stats(selected.get(id)), base: base + datum, top: top + datum,
    eave: iprRoof.eave + datum, strip: iprRoof.seamWidth, meshes };
});
const report = { sharedEdges, sha256: sha(bytes), bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length, rows,
  baseline: walls.map(w => contact(base, w)), beforeEncoding: contact(raw, walls[1]), contacts, subsets };

// Volitelná nezávislá kontrola v EPSG:5514, nikoli vstup osazení.
// XYZ jsou lokální výřezy LAZ bez filtru tříd (postup viz dokumentace).
function controls(dir) {
  function checked(name, hash) {
    const data = readFileSync(join(dir, name));
    assert.equal(sha(data), hash, name);
    return data.toString();
  }
  const en = (x, z) => wgsToKrovak(...toLatLon(x, z));
  const outlines = targets.map(r => asPolygon(points(r.p).map(p => en(...p))));
  const { features } = JSON.parse(checked('ruian.json', '6f6508858ca788f24520e6b70bc772479437a963d1c1a76805d590ab59bb919b'));
  const cadastral = features.map(({ attributes, geometry }) => {
    assert.equal(attributes.momc, 500054);
    const plan = [geometry.rings];
    return { id: attributes.kod, area: multiArea(plan), shared: outlines.map(o => common(o, plan)) };
  });
  const primary = outlines.map((_, i) => cadastral.reduce((a, b) => a.shared[i] > b.shared[i] ? a : b).id);
  assert.deepEqual(primary, [21667713, 21667713, 21667730]);

  function compare(name, hash) {
    const samples = checked(name, hash).trim().split('\n').map(line => line.split(' ').map(Number));
    return outlines.map(([[ring]], i) => {
      const triangles = all.get(targets[i].id).surfaces[0].map(t => t.map(([x, y, z]) => {
        const [e, n] = en(x, z);
        return new Vector3(e, y + datum, n);
      }));
      const errors = [], core = [];
      for (const [e, n, h] of samples) {
        if (!inRing([e, n], ring)) continue;
        const ray = new Ray(new Vector3(e, 500, n), new Vector3(0, -1, 0));
        const top = Math.max(...triangles.map(t => ray.intersectTriangle(...t, false, new Vector3())?.y ?? -Infinity));
        assert.ok(Number.isFinite(top));
        const error = Math.abs(top - h);
        errors.push(error);
        const inside = ring.slice(1).every(([x, y], j) => {
          const [a, b] = ring[j], dx = x - a, dy = y - b;
          const t = Math.max(0, Math.min(1, ((e - a) * dx + (n - b) * dy) / (dx * dx + dy * dy)));
          return Math.hypot(e - a - t * dx, n - b - t * dy) >= 1.5;
        });
        if (inside) core.push(error);
      }
      core.sort((a, b) => a - b);
      assert.ok(core.length);
      const median = (core[Math.floor(core.length / 2)] + core[Math.floor((core.length - 1) / 2)]) / 2;
      return { samples: errors.length, max: Math.max(...errors), core: core.length, median, coreMax: core.at(-1) };
    });
  }
  return { cadastral,
    dmp1g: compare('DMP1G.xyz', '9dffa21ce6f1c1857ad92dc4219b68b52410a04934394b935b9aa6af688dd4b6'),
    dmpOk: compare('DMPOK-LAZ.xyz', 'ad918c7f965edcbf4d33b211dc81ed5200c06d19cf0f4267628777c123d27c49') };
}
if (arg('checks')) report.controls = controls(arg('checks'));
console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(7) : v, 2));
