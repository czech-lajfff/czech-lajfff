// Jen v oddělené kopii. Výstup jsou překryvy pro pokusné kopie, nikoli vydání.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildingGrid, buildLodGeometry, buildTileQuadrants, markArcades,
  markFreeEdges, markGableEdges, markShopEdges } from '../../src/world/buildingGeometry';
import { STREET_FLAG, STYLE_FLAG } from '../../src/world/facade';
import { partyCells, partyEdges, partyTriangles } from '../../src/world/partyWindowMask';
import { isCityWall } from '../../src/world/cityWalls';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { matchBuildingWindow, readBuildingSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import { batch, candidates, source } from '../../tools/ipr-3d/candidates/p1-vychod-sever.mjs';
import { projectedOverlap, roofAt, upper } from '../../tools/ipr-3d/check-truhlarska.mjs';
import { asPolygon, cross } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects } from '../../tools/ipr-3d/pilot.mjs';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { json, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { checkPublished } from './ipr-rebuild.mjs';

const opt = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const root = fileURLToPath(new URL('../..', import.meta.url));
assert.ok(!existsSync(join(root, '.git')), 'Spusťte v samostatné kopii z git archive.');
assert.ok(opt('out'), 'Chybí --out=…');
const out = resolve(opt('out'));
assert.ok(!out.startsWith(root), 'Výstup musí být nový adresář mimo kopii.');
const data = join(root, 'public/data'), world = join(data, 'world'), ipr = join(data, 'ipr-3d');
const read = (...path) => readFileSync(join(...path));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const gzip = bytes => gzipSync(bytes, { level: 9 }).length;
const [tx, tz] = batch.tile, file = tileFile(tx, tz);
checkPublished();
const bytes = read(world, file), tile = decodeTile(bytes);
assert.equal(sha(bytes), '57102919487875b9cd827dbb18458e29279461b9486f1ed3c8705ce1d03999dc');
const terrain = decodeTerrain(read(data, 'terrain.bin')), datum = terrain.waterLevelAsl;
const { objects, sources } = await readBuildingSheets(rawDirectory(opt('raw')), { ...batch, sheets: ['56-1'] }, datum);
const trial = candidates.map((c, i) => ({ ...c, slot: 65534 + i }));
const { rows, outlineCount } = matchBuildingWindow(world, batch, objects, trial);
const accepted = acceptedObjects(rows, objects);
assert.equal(objects.length, 591);
assert.equal(outlineCount, 520);
for (const object of accepted) assert.deepEqual(object.invalid, []);
assert.deepEqual(accepted.map(o => o.id), trial.map(c => c.iprId));
const registry = JSON.parse(read(root, 'src/data/iprBuildingTiles.json'));
assert.ok(!registry[file]);
mkdirSync(out);

function overlay(name, selection) {
  const links = JSON.parse(read(ipr, 'osm-links.json')), manifest = JSON.parse(read(ipr, 'manifest.json'));
  const oldSize = manifest.tiles.reduce((n, t) => n + gzip(read(ipr, t.file)), 0);
  const items = accepted.filter(o => selection.some(c => c.slot === o.slot));
  const files = encodeTiles(items);
  assert.deepEqual(files.map(f => f.file), [file]);
  const { slots, vertices, triangles, bytes: bin } = files[0];
  assert.deepEqual(slots, selection.map(c => c.slot));
  for (const { slot, id, dates } of items) {
    assert.ok(!manifest.objects.some(o => o.slot === slot || o.id === id));
    manifest.objects.push({ slot, id, dates });
  }
  manifest.inputs.buildings61 = source;
  manifest.trial = 'Truhlářská – pouze test, converter se vztahuje na původní dávky';
  const info = { file, slots, vertices, triangles, bytes: bin.length, sha256: sha(bin) };
  manifest.tiles.push(info);
  links.sources['world/' + file] = sha(bytes);
  links.buildings.push(...selection.map(({ slot, id }) => ({ slot, id })));
  const dir = join(out, name);
  mkdirSync(dir);
  writeFileSync(join(dir, file), bin);
  writeFileSync(join(dir, 'manifest.json'), json(manifest));
  writeFileSync(join(dir, 'osm-links.json'), json(links));
  writeFileSync(join(dir, 'iprBuildingTiles.json'), json({ ...registry, [file]: selection }));
  const gzipTile = gzip(bin), gzipTotal = oldSize + gzipTile + gzip(json(manifest)) + gzip(json(links));
  assert.ok(gzipTile <= 16 * 1024 && gzipTotal <= 48 * 1024);
  const decoded = decodeIprTile(Uint8Array.from(read(dir, file)).buffer, tx, tz);
  const bound = bindIprBuildingTile(decoded, new Map(selection.map(c => [c.slot, c.id])), links.buildings);
  assert.equal(bound?.size, items.length);
  return { bound, size: { ...info, gzipTile, gzipTotal } };
}

// Stejná výšková základna, průchody a značení jako při placeBuildings ve workeru.
const height = (x, z) => sampleHeight(terrain, x, z);
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
function levels(rec) {
  const ground = points(rec.p).map(([x, z]) => height(x, z));
  return { base: Math.min(...ground), top: Math.max(...ground) + rec.h };
}
const { passages } = decodeBase(read(world, 'base.bin'));
const wall = { height, passages: passages.filter(r => !r.arc).map(r => r.p) };
const passagesAt = passagePlanner(passages.filter(isBuildingPassage), height);
const placed = tile.buildings.map(rec => ({ rec, ...levels(rec), streetHeight: height, wall: isCityWall(rec) ? wall : undefined }));
markShopEdges(placed, tile.pois);
const grid = buildingGrid(placed);
markGableEdges(placed, tile.roads, grid);
markFreeEdges(placed, grid);
markArcades(placed, tile.roads);
for (const b of placed) {
  if (b.wall || b.arcades || b.rec.minH || b.rec.h < 4.2 || isChurchBuilding(b.rec) || isHiddenBuilding(b.rec)) continue;
  b.passage = passagesAt([b.rec.p, ...(b.rec.holes ?? [])]);
}
const coarse = decodeLod(read(world, 'lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz);
const list = coarse.buildings.filter(b => !isHiddenBuilding(b)).map(b => {
  const { base, top } = levels(b);
  return isCityWall(b) ? { b, base: 0, tx, tz } : { b: { ...b, h: top - base }, base, tx, tz };
});

// Svislé výplně nad okapem musí mít líc ve směru normály a nulová okna.
// Krytinu promítáme až po zaokrouhlení ve Float32 a sestavení indexu.
function inspect({ position, index, extra, normal }, far, { rec, iprRoof }) {
  const roof = [];
  let blind = 0;
  for (let i = 0; i < index.length; i += 3) {
    const ids = Array.from(index.slice(i, i + 3));
    const tri = ids.map(j => Array.from(position.slice(3*j, 3*j+3)));
    const n = cross(tri);
    if (n[1] > 0) roof.push(tri);
    if (normal[3*ids[0]+1] !== 0 || !tri.some(p => p[1] > Math.fround(iprRoof.eave))) continue;
    for (const j of ids) {
      assert.ok(n[0] * normal[3*j] + n[2] * normal[3*j+2] > 0);
      assert.equal(extra[4*j+2], far ? 1 : 0);
    }
    blind++;
  }
  assert.ok(blind > 0);
  const rings = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(points(p))[0][0]);
  const { gap, outside, overlap, union } = coverage(roof, [rings]);
  assert.ok(Math.max(gap, outside, overlap) < LIMIT, String(rec.id));
  return { blind, gap, outside, overlap, union, peak: Math.max(...roof.flat().map(p => p[1])) + datum };
}

// Maska běžného pláště pod okapem, ne slepé výplně nad ním (#676).
// Střed každé části okna porovnat s plochou souseda 1 mm vně stěny.
// Nejde o viditelnost z kamery ani důkaz, že je zde skutečné okno.
function windows({ rec, mesh }, neighbour, indices) {
  const edges = partyEdges(rec), roof = upper(neighbour.mesh);
  const { extra } = mesh;
  return indices.map(index => {
    const edge = edges.find(e => !e.ring && e.index === index);
    const cells = new Map();
    for (const { ids, face } of partyTriangles(edge, mesh)) {
      const w = extra[4*ids[0]+2];
      if (!w) continue;
      assert.ok(w > 0 && w < 2000, 'Očekáváno běžné průčelí bez obchodu');
      let height;
      const vertices = ids.map((id, i) => {
        const [u, v, , code] = extra.subarray(4*id, 4*id+4);
        const street = code < 0 ? Math.floor(-code / STREET_FLAG) : 0;
        height = (code < 0 ? (-code % STREET_FLAG) * .05 : code) % STYLE_FLAG;
        return [...face[i], u, v, street * .25];
      });
      for (const cell of partyCells(vertices, { lod: 0, length: w, height, shop: false })) {
        if (!cells.has(cell.key)) cells.set(cell.key, []);
        cells.get(cell.key).push(...cell.faces.flat());
      }
    }
    const ranges = [...cells.values()].map(points => {
      const y = points.map(p => p[1]), s = points.map(p => p[0]);
      const mid = (Math.min(...s) + Math.max(...s)) / 2;
      const x = edge.x + edge.dx * mid, z = edge.z + edge.dz * mid;
      const low = roofAt(roof, x + .001 * edge.nx, z + .001 * edge.nz);
      return { x, z, low, bottom: Math.min(...y), top: Math.max(...y) };
    });
    return { edge: index, count: cells.size, above: ranges.filter(r => r.low !== null && r.top > r.low) };
  });
}

// Vzdálenost disjunktních vnějších obrysů 1113 a 1114 včetně pat kolmic.
function separation(a, b) {
  const distance = (p, q) => Math.min(...points(p.p).flatMap(([x, z]) => partyEdges(q).map(e => {
    const s = Math.min(e.length, Math.max(0, (x - e.x) * e.dx + (z - e.z) * e.dz));
    return Math.hypot(x - e.x - s * e.dx, z - e.z - s * e.dz);
  })));
  return Math.min(distance(a, b), distance(b, a));
}

const row = [179172311, 179172304, 179172291, 2390722, 179172303, 35329644];
const reference = [77319, 77074, 76806, 77400].map(id => {
  const object = objects.find(o => o.id === id);
  const y = object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1] + datum));
  return { id, dates: object.dates, min: Math.min(...y), max: Math.max(...y) };
});
const report = { sources, rows, datum, outlineCount, reference, variants: {} };
for (const [name, selection] of Object.entries({ A: [], B: trial, C: [trial[0]], D: [trial[1]] })) {
  const { bound, size } = selection.length ? overlay(name, selection) : { bound: new Map() };
  const full = placed.map(b => {
    const faces = bound.get(b.rec.id);
    if (!faces) return b;
    const iprRoof = fitIprRoof(b.rec, faces, b.base);
    assert.ok(iprRoof);
    return { ...b, iprRoof };
  });
  const roofs = new Map(full.filter(b => b.iprRoof).map(b => [b.rec.id, b]));
  assert.equal(roofs.size, selection.length);
  const neighbours = collectIprLodNeighbours(tile.buildings, [...roofs.values()].map(b => b.rec));
  const build = entries => buildLodGeometry(entries, height, true, roofs, neighbours);
  const lod = build(list);
  const near = buildTileQuadrants(full, isHiddenBuilding, 750, -250);
  const shape = {
    near: near.map(g => [sha(g.position), sha(g.index)]),
    far: [sha(lod.position), sha(Uint32Array.from(lod.index))],
    vertices: lod.position.length / 3, indices: lod.index.length,
    blind: lod.extra.filter((v, i) => i % 4 === 2 && v === 1).length,
  };
  if (selection.length) for (const k of ['vertices', 'indices']) {
    assert.ok(shape[k] - report.variants.A.shape[k] <= IPR_LOD_RESERVE[k]);
  }
  // Ve druhém sestavení použijeme souřadnici dlaždice v extra.x jako
  // značku vlastníka. Řezy berou jen indexy daného domu z celé dávky.
  const tagged = build(list.map((entry, i) => ({ ...entry, tx: i })));
  assert.deepEqual(tagged.position, lod.position);
  assert.deepEqual(tagged.index, lod.index);
  const restored = restoreIprLodSeams(list.map(o => o.b), neighbours,
    new Map([...roofs].map(([id, b]) => [id, b.rec])));
  const checks = {};
  const buildings = row.map(id => {
    const b = full.find(b => b.rec.id === id);
    const lod0 = buildTileQuadrants([b], isHiddenBuilding, 750, -250).find(Boolean);
    lod0.index = lod0.index.subarray(0, lod0.detail?.start);
    const owner = list.findIndex(o => o.b.id === id);
    assert.ok(owner >= 0);
    const index = lod.index.filter((_, i) => tagged.extra[4*lod.index[i - i % 3]] === owner);
    assert.ok(index.every(j => tagged.extra[4*j] === owner));
    assert.ok(index.length && index.length % 3 === 0);
    const lod1 = { ...lod, index };
    if (b.iprRoof) {
      const levels = [inspect(lod0, false, b), inspect(lod1, true, b)];
      assert.ok(Math.abs(levels[0].peak - levels[1].peak) < .1);
      checks[id] = { eave: b.iprRoof.eave + datum, levels };
    }
    const coarse = list[owner].b;
    const far = b.iprRoof ? b.rec : { id, p: restored.get(id) ?? coarse.p };
    return [{ rec: b.rec, mesh: lod0 }, { rec: far, mesh: lod1 }];
  });
  const contacts = [];
  const samples = buildings.map((pair, i) => ({
    id: row[i],
    levels: pair.map(({ mesh }) => {
      const triangles = upper(mesh);
      return [[568.05, -267.2], [607.35, -308.5], [580, -255], [604, -291], [570, -255], [617, -286]]
        .map(([x, z]) => ({ x, z, y: roofAt(triangles, x, z) }));
    }),
  }));
  for (const [i, j] of [[1, 0], [1, 2], [2, 3], [3, 4], [3, 5], [1, 5]]) {
    for (const levels of ['00', '01', '10', '11']) {
      const pair = [buildings[i][levels[0]], buildings[j][levels[1]]];
      const cuts = partyWalls(pair.map(({ rec, mesh }) => ({ rec, lod0: mesh })), datum)
        .map(({ from, to, length, offset, exact, lod0 }) => ({ from, to, length, offset, exact, sections: lod0 }));
      const overlap = projectedOverlap(pair[0].mesh, pair[1].mesh);
      const distance = i === 2 ? separation(pair[0].rec, pair[1].rec) : undefined;
      if (i === 2) assert.ok(overlap < 1e-8 && distance > 0);
      contacts.push({ distance, ids: [row[i], row[j]], levels, overlap, cuts });
    }
  }
  const middle = contacts.find(c => c.ids[1] === row[2] && c.levels === '00');
  assert.equal(middle.cuts.length, 2);
  for (const { cuts } of contacts) for (const cut of cuts) {
    if (cut.exact) assert.ok(cut.sections.length && cut.sections.every(s => ['krytý', 'shoda'].includes(s.state)));
  }
  const panes = {
    west: windows(buildings[1][0], buildings[2][0], [3, 4]),
    east: windows(buildings[3][0], buildings[4][0], [3, 4, 5]),
  };
  report.variants[name] = { size, shape, panes, checks, samples, restored: [...restored.keys()], contacts };
}
writeFileSync(join(out, 'report.json'), json(report));

// Žádné započítání neznámého profilu jako shody; konkrétní reprodukce
// nových průniků v LOD1 po přidání samotného domu i obou najednou.
const { A, B, C, D } = report.variants;
assert.deepEqual(B.panes.west, C.panes.west);
assert.deepEqual(B.panes.east, D.panes.east);
assert.deepEqual(A.panes.west, D.panes.west);
assert.deepEqual(A.panes.east, C.panes.east);
for (const [i, j, single] of [[1, 2, C], [3, 4, D]]) {
  const overlap = v => v.contacts.find(c => c.ids[0] === row[i] && c.ids[1] === row[j] && c.levels === '11').overlap;
  assert.ok(overlap(single) > overlap(A) + LIMIT, 'Znovu posoudit styk ' + row[i]);
  assert.equal(overlap(B), overlap(single));
  assert.deepEqual(B.checks[row[i]], single.checks[row[i]]);
}
