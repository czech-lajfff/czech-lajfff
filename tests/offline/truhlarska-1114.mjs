// Podle #706 b3f4f659, jen v oddělené kopii. Výstup jsou překryvy pro pokusné kopie, nikoli vydání.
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
import { floorCount, STREET_FLAG, STYLE_FLAG, wallRuns } from '../../src/world/facade';
import { partyCells, partyEdges, partyTriangles, partyWindowMask } from '../../src/world/partyWindowMask';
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
import { margin, partition, pinSharedEdge, projectedOverlap, roofAt, upper } from '../../tools/ipr-3d/truhlarska-1114.mjs';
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
const trial = candidates.filter(c => c.id === 2390722).map(c => ({ ...c, slot: 65535 }));
assert.deepEqual(trial, [{ id: 2390722, iprId: 76806, slot: 65535 }]);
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
  // Float32: i zlomy podél hran musí ležet na vlastním plášti.
  const joins = far ? iprRoof.farJoins : iprRoof.joins;
  const drift = Math.max(...joins.flatMap(({ a, b, nx, nz }) => [a,b].map(([x,,z]) =>
    Math.abs((Math.fround(x)-x)*nx + (Math.fround(z)-z)*nz))));
  assert.ok(drift < .00004);
  return { blind, gap, outside, overlap, union, drift, peak: Math.max(...roof.flat().map(p => p[1])) + datum };
}

// Veškeré hrany včetně dvora. Každý běžný líc musí skutečně běžet
// od prvního do posledního vrcholu, nejen mít očekávanou normálu.
function perimeter({ rec, mesh }) {
  const edges = partyEdges(rec);
  assert.ok(edges.length);
  return edges.map(edge => {
    const faces = partyTriangles(edge, mesh);
    const spans = faces.map(({ face }) => {
      const s = face.map(p => p[0]);
      return [Math.min(...s), Math.max(...s)];
    }).sort(([a], [b]) => a - b);
    let end = 0;
    for (const [a, b] of spans) {
      assert.ok(a <= end + .0005);
      end = Math.max(end, b);
    }
    assert.ok(Math.abs(end - edge.length) < .0005);
    return [edge.ring, edge.index, edge.x, edge.z, edge.length];
  });
}

// Zkouška nejmenší masky: jen celé buňky proti skutečným protějším
// lícům, zvlášť pro každou mřížku nočního shaderu. Nejde o viditelnost
// z kamery. Vzdálenost 1 mm je pouze pro měření, nikoli výběr styku.
function windows({ rec, mesh }, neighbour, indices, level = null) {
  const edges = partyEdges(rec), roof = upper(neighbour.mesh);
  const walls = partyEdges(neighbour.rec).map(edge => ({
    edge, faces: partyTriangles(edge, neighbour.mesh).map(t => t.face),
  }));
  const { extra, normal, position } = mesh;
  const runs = wallRuns(rec.p);
  return indices.map(index => {
    const edge = edges.find(e => !e.ring && e.index === index);
    assert.equal(runs.start[index], 0);
    assert.ok(Math.abs(runs.len[index] - edge.length) < 1e-6);
    const openings = [];
    let grid;
    for (const { ids, face } of partyTriangles(edge, mesh)) {
      const w = extra[4*ids[0]+2];
      if (level !== null) {
        if (w === 1) continue; // slepá výplň
        // #719: nelze počítat sklo na potlačené řadě. U 1114 čekáme
        // běžnou mřížku na celém plášti; změna vyžaduje novou revizi.
        for (const id of ids) assert.equal(extra[4*id+3], 0);
        grid = { lod: 1, level };
        const vertices = ids.map((id, i) => {
          const k = 3*id, u = position[k]*normal[k+2] - position[k+2]*normal[k];
          return [...face[i], u, position[k+1], 0];
        });
        openings.push(...partyCells(vertices, grid));
      } else {
        if (!w) continue;
        assert.ok(w > 0 && w < 2000, 'Očekáváno běžné průčelí bez obchodu');
        const vertices = ids.map((id, i) => {
          const [u, v, , code] = extra.subarray(4*id, 4*id+4);
          const street = code < 0 ? Math.floor(-code / STREET_FLAG) : 0;
          const height = (code < 0 ? (-code % STREET_FLAG) * .05 : code) % STYLE_FLAG;
          grid = { lod: 0, length: w, height, shop: false, plainTrim: true };
          return [...face[i], u, v, street * .25];
        });
        openings.push(...partyCells(vertices, grid));
      }
    }
    const hidden = [...partyWindowMask([{ edge, openings }], walls)];
    const cells = new Map();
    for (const cell of openings) if (!cell.part) {
      if (!cells.has(cell.key)) cells.set(cell.key, []);
      cells.get(cell.key).push(...cell.faces.flat());
    }
    const ranges = [...cells].map(([key, points]) => {
      const y = points.map(p => p[1]), s = points.map(p => p[0]);
      const mid = (Math.min(...s) + Math.max(...s)) / 2;
      const x = edge.x + edge.dx * mid, z = edge.z + edge.dz * mid;
      const low = roofAt(roof, x + .001 * edge.nx, z + .001 * edge.nz);
      return { key, x, z, low, bottom: Math.min(...y), top: Math.max(...y) };
    });
    return { edge: index, grid, floors: grid?.lod === 0 ? floorCount(grid.height) : undefined, hidden,
      count: cells.size, misses: ranges.filter(r => r.low === null).length,
      above: ranges.filter(r => r.low !== null && r.top > r.low) };
  });
}

const sectionAt = [607.35, -308.5];
const dm = p => p.map(n => Math.round(n * 10) / 10);
const f32 = p => p.map(Math.fround);

function pinTrial([house, neighbour]) {
  const [a, c, b, d] = [...house, ...neighbour].map(({ rec }) => points(rec.p));
  const pin = pinSharedEdge(a, c, b);
  assert.ok(pin, 'Chybí jednoznačná hrana.');
  assert.equal(pin.edge, 4);
  assert.deepEqual(pin.pinned, [0,2,3,4,5,6,7,8,11]);
  assert.equal(pinSharedEdge(a, c, d), null);
  const own = list.find(e => e.b.id === house[0].rec.id);
  const p = Float32Array.from(pin.ring.flat());
  const rec = { ...own.b, p };
  assert.ok(partyEdges(rec).length);
  const mesh = buildLodGeometry([{ ...own, b: rec }], height, true);
  perimeter({ rec, mesh });
  const point = f32(sectionAt);
  const precision = [[dm, sectionAt], [f32, sectionAt], [f32, point]].map(([convert, s]) => {
    const [full, coarse, near, far] = [a,c,b,d].map(ring => ring.map(convert));
    return {
      point: s, distances: [[coarse,2], [full,3], [near,1], [far,0]].map(([r,i]) => margin(r[i], r[i+1], s)),
      areas: [near,far].map(other => partition(coarse, full, other)),
    };
  });
  const overlaps = neighbour.map(other => projectedOverlap(mesh, other.mesh));
  const y = roofAt(upper(mesh), ...point);
  assert.ok(y !== null && Math.abs(y - 19.433) < .000001);
  for (const { distances, areas } of precision) {
    assert.deepEqual(distances.map(Math.sign), [-1,1,-1,1]);
    for (const [i, part] of areas.entries()) {
      assert.ok(Math.abs(overlaps[i] - part.after) < .001);
      assert.ok(part.loss.reduce((sum, p) => sum + p.area, 0) < 1e-10);
      assert.equal(part.gain.length, i+1);
    }
  }
  const [near, far] = precision[1].areas;
  assert.ok(Math.abs(near.gain[0].area - .290330836) < 1e-9);
  assert.ok(Math.abs(far.after - near.after - .595238841) < 1e-9);
  // Ani ztráta celé povolené plochy vlastního domu pouze v místě
  // překryvu nemůže vrátit stav A. Soused se nemění.
  assert.ok(far.after - LIMIT > far.before);
  return { pin, precision, overlaps, y };
}

// Záporná kontrola. Ponechat tětivu A pouze proti místu styku,
// všechny ostatní body B včetně dvora. Žádné posouvání k sousedovi.
// I kdyby fit prošel, výsledek měřit proti PŮVODNÍMU plnému obrysu.
function chordControl(entry, faces, neighbour) {
  const { rec, base } = entry;
  const full = points(rec.p);
  const p = Float32Array.from(full.filter((_, i) => i !== 4 && i !== 5).flat());
  const chord = { ...rec, p };
  assert.ok(partyEdges(chord).length);
  const iprRoof = fitIprRoof(chord, faces, base);
  assert.ok(iprRoof);
  const negative = { ...entry, rec: chord, iprRoof };
  const mesh = buildLodGeometry([{ b: chord, base, tx, tz }], height, true, new Map([[rec.id, negative]]));
  const footprint = [[full, ...rec.holes.map(points)].map(ring => asPolygon(ring)[0][0])];
  const { gap, outside } = coverage(upper(mesh), footprint);
  const y = roofAt(upper(mesh), ...sectionAt);
  const overlaps = neighbour.map(other => projectedOverlap(mesh, other.mesh));
  const missing = partyEdges(rec).filter(e => !partyTriangles(e, mesh).length).map(e => e.index);
  assert.deepEqual(missing, [3,4,5]);
  assert.ok(gap > LIMIT && gap > 1.83);
  assert.equal(y, null);
  return { gap, outside, y, overlaps, missing };
}

// Je svislice na vlastní měřené desce, nebo až ve výplni fitIprRoof?
function sectionSource(faces) {
  const triangles = faces.filter(f => f.kind === 1 && Math.abs(cross(f.points)[1]) >= .02)
    .map(({ points }) => cross(points)[1] > 0 ? points : points.slice().reverse());
  return roofAt(triangles, ...sectionAt);
}

// Bez závislosti na posunu indexů v dávce: porovnat každý odkaz na vrchol
// včetně vinutí, barvy, normál a příznaků fasády.
function fingerprint(mesh) {
  const hash = createHash('sha256');
  for (const id of mesh.index) {
    for (const [array, width] of [[mesh.position,3], [mesh.normal,3], [mesh.color,3], [mesh.extra,4]]) {
      hash.update(array.subarray(width*id, width*(id+1)));
    }
  }
  return hash.digest('hex');
}

const row = [2390722, 179172303];
const object = accepted[0];
const heights = object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1] + datum));
const reference = { id: object.id, dates: object.dates, min: Math.min(...heights), max: Math.max(...heights) };
const report = { sources, rows, datum, outlineCount, reference, variants: {} };
for (const [name, selection] of Object.entries({ A: [], B: trial })) {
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
      const { eave, near, far, seamWidth } = b.iprRoof;
      const fitted = [near, far].map(tris => roofAt(tris, ...sectionAt));
      const sourceY = sectionSource(accepted[0].faces), decodedY = sectionSource(bound.get(id));
      checks[id] = { eave: eave + datum, seamWidth, sourceY, decodedY, fitted, levels };
    }
    const coarse = list[owner].b;
    const far = b.iprRoof ? b.rec : { id, p: restored.get(id) ?? coarse.p };
    return [{ rec: b.rec, mesh: lod0 }, { rec: far, mesh: lod1 }];
  });

  assert.equal(restored.size, 0);
  const rims = buildings.map(pair => pair.map(perimeter));
  if (name === 'A') report.control = pinTrial(buildings);
  else report.chord = chordControl(roofs.get(row[0]), bound.get(row[0]), buildings[1]);
  const contacts = ['00', '01', '10', '11'].map(levels => {
    const pair = buildings.map((b, i) => b[levels[i]]);
    const cuts = partyWalls(pair.map(({ rec, mesh }) => ({ rec, lod0: mesh })), datum);
    const overlap = projectedOverlap(pair[0].mesh, pair[1].mesh);
    const section = pair.map(({ mesh }) => roofAt(upper(mesh), 607.35, -308.5));
    const rounded = pair.map(({ mesh }) => roofAt(upper(mesh), ...f32(sectionAt)));
    const windowsAt = levels[0] === '0' ? [windows(...pair, [3,4,5])]
      : [0,1,2].map(level => windows(...pair, name === 'A' ? [2] : [3,4,5], level));
    return { levels, cuts, overlap, section, rounded, windowsAt };
  });
  const unchanged = buildings[1].map(({ mesh }) => fingerprint(mesh));
  const court = buildings[0].map(({ mesh }) => roofAt(upper(mesh), 604, -291));
  report.variants[name] = { size, shape, rims, checks, unchanged, court, contacts };
}
const { A, B } = report.variants;
assert.equal(B.size.sha256, '09297dbc076319a550c44b2957e7a127ffdd6a24666e70382f911848be624565');
assert.deepEqual(A.unchanged, B.unchanged);
assert.deepEqual(A.rims[1], B.rims[1]);
assert.deepEqual(A.rims[0][0], B.rims[0][0]);
assert.deepEqual(B.rims[0][0], B.rims[0][1]);
assert.equal(A.court[0], null);
assert.ok(A.court[1] > 19);
assert.deepEqual(B.court, [null, null]);

// Připnout i záporný výsledek: zlepšení se má prověřit, ne tiše
// vydávat staré zdůvodnění odmítnutí na změněných datech.
for (const [i, a] of A.contacts.entries()) {
  const b = B.contacts[i], [own, other] = Array.from(a.levels, Number);
  const model = report.control.precision[1].areas[other];
  assert.ok(Math.abs(a.overlap - (own ? model.before : model.after)) < 1e-8);
  assert.ok(Math.abs(report.chord.overlaps[other] - .12725581) < 1e-8);
  assert.ok(Math.abs(b.overlap - model.after) < .00002);
  assert.ok(Math.abs(b.overlap - report.control.overlaps[other]) < .00002);
  for (const [v, c] of [[A, a], [B, b]]) {
    for (const [y, z] of [c.section, c.rounded]) {
      if (other) assert.ok(z !== null && Math.abs(z - 19.232) < .000001);
      else assert.equal(z, null);
      if (v === B) {
        assert.ok(y !== null && Math.abs(y - 25.552) < .0002);
        assert.ok(Math.abs(y - B.checks[row[0]].fitted[own]) < .0001);
      } else if (own) assert.equal(y, null);
      else assert.ok(y !== null && Math.abs(y - 13.933) < .000001);
    }
    const exact = c.cuts.filter(k => k.exact);
    assert.equal(exact.length, !other && (v === B || !own) ? 1 : 0);
    for (const { length, lod0 } of exact) {
      assert.ok(Math.abs(length - Math.sqrt(.05)) < .00005 && lod0.length);
      assert.ok(Math.abs(lod0.reduce((n, r) => n + r.length, 0) - length) < 1e-7);
      for (const r of lod0) {
        assert.equal(r.state, 'krytý');
        assert.equal(r.higher, v === B ? 0 : 1);
        for (const p of [r.from, r.to]) assert.ok(v === B
          ? p.step > 10.31 && p.step < 10.37 : Math.abs(p.step - .879) < .001);
      }
    }
    for (const cut of c.cuts.filter(k => !k.exact)) {
      assert.ok(cut.lod0.every(r => r.state === 'neznámý'));
    }
    for (const w of c.windowsAt.flat()) {
      assert.deepEqual(w.hidden, []);
      if (w.edge === 4) assert.equal(w.count, 0);
    }
  }
}
const { sourceY, decodedY, fitted } = B.checks[row[0]];
assert.ok(Math.abs(sourceY - 25.517072) < .000001);
assert.ok(Math.abs(decodedY - 25.551897) < .000001);
assert.deepEqual(fitted, [decodedY, decodedY]);
const east = v => v.contacts[0].windowsAt[0][2];
assert.deepEqual([east(A).floors, east(B).floors], [2, 4]);
assert.deepEqual(east(A).above, []);
assert.deepEqual(east(B).above.map(w => w.key).sort(), ['0/3','0/4','1/3','1/4','2/3','2/4']);
assert.ok(east(B).above.every(w => w.bottom > w.low && w.top < B.checks[row[0]].eave - datum));
assert.deepEqual(B.contacts[3].windowsAt.map(g => g.map(w => w.above.length)), [[2,0,3],[0,0,0],[1,0,1]]);
writeFileSync(join(out, 'report.json'), json(report));
