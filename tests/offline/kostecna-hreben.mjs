// Pouze dvojice v dočasném převodu podle docs/IPR-KOSTECNA-HREBEN.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildingGrid, buildLodGeometry, buildTileGeometry, markArcades, markFreeEdges, markGableEdges,
  markShopEdges, SHOP_FLAG } from '../../src/world/buildingGeometry';
import { COVER } from '../../src/world/roofDetails';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { batch, candidates as proposal } from '../../tools/ipr-3d/candidates/p1-josefov.mjs';
import { asPolygon, cross, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { inspectSurface } from '../../tools/ipr-3d/fragment-seams.mjs';
import { prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import polygon from 'polygon-clipping';
import { jointRidge } from '../../tools/ipr-3d/kostecna-ridge.mjs';

const dir = process.env.KOSTECNA;
assert.ok(dir, 'Zadej KOSTECNA podle docs/IPR-KOSTECNA-HREBEN.md.');
const candidates = proposal.filter(c => [37086981, 37086982].includes(c.id));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function checked(file, hash) {
  const data = readFileSync(file);
  assert.equal(sha(data), hash, file);
  return data;
}
const [tx, tz] = batch.tile, file = tileFile(tx, tz);
const trial = name => join(dir, 'out1', name);
const supplement = checked(trial(file), 'baf21508a344d8f4025a47b7aca400ac6b2584967509591e8be6f7d12d32632d');
const links = JSON.parse(checked(trial('osm-links.json'), '67848552bff1ea4741b888a5358803e7dcf94b676d605f3d223d32bb3fd10e8a'));
const selected = new Map(links.buildings.filter(b => candidates.some(c => c.id === b.id)).map(b => [b.slot, b.id]));
const decoded = decodeIprTile(Uint8Array.from(supplement).buffer, tx, tz);
const faces = bindIprBuildingTile(decoded, selected, links.buildings);
assert.equal(faces?.size, 2);
const read = (file, hash) => checked('public/data/' + file, hash);
const terrain = decodeTerrain(read('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const world = decodeTile(read('world/' + file, links.sources['world/' + file]));
const lod = decodeLod(read('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'))
  .tiles.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => !isHiddenBuilding(b));
const base = decodeBase(read('world/base.bin', 'f29da871923175f3924bd48aec841a95b27e6ff27b6e9f2a7034ce3dd8097fc7'));
const datum = terrain.waterLevelAsl, height = (x, z) => sampleHeight(terrain, x, z);
const { file: zip, bytes, sha256 } = SOURCES.buildings;
const archive = join(rawDirectory(process.env.RAW), zip);
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
const source = prepareObjects(readShapeArchive(archive, 'BD3_Prah71', krovakBounds(batch.bounds)), datum);
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
function levels(rec) {
  const ys = points(rec.p).map(([x, z]) => height(x, z));
  return { base: Math.min(...ys), max: Math.max(...ys) };
}
const all = world.buildings.map(rec => {
  const { base, max } = levels(rec);
  return { rec, base, top: max + rec.h, streetHeight: height };
});
markShopEdges(all, world.pois);
const boxes = buildingGrid(all);
markGableEdges(all, world.roads, boxes);
markFreeEdges(all, boxes);
markArcades(all, world.roads);
const plan = passagePlanner(base.passages.filter(isBuildingPassage), height);
const pair = candidates.map(({ id, iprId }) => {
  const info = all.find(b => b.rec.id === id);
  const object = source.find(o => o.id === iprId);
  assert.deepEqual(object.dates, ['200908']);
  assert.ok(!object.invalid.length && !info.rec.holes?.length);
  return { ...info, original: object.faces, faces: faces.get(id) };
});
const joint = jointRidge(pair, fitIprRoof);
assert.equal(joint?.tile.donor, 0);
const before = pair.map(h => fitIprRoof(h.rec, h.faces, h.base));
assert.deepEqual(before[0], joint.roofs[0]);
assert.deepEqual(before[1].details, joint.roofs[1].details);
assert.equal(before[1].eave, joint.roofs[1].eave);
const pipeline = worldPipelineHash().pipelineHash;
assert.equal(pipeline, 'dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612');

function build(roofs) {
  const active = new Map(pair.flatMap(({ rec, base, top }, i) => roofs[i]
    ? [[rec.id, { rec, base, top, iprRoof: roofs[i] }]] : []));
  const records = [...active.values()].map(b => b.rec);
  const neighbours = collectIprLodNeighbours(world.buildings, records);
  assert.equal(restoreIprLodSeams(lod, neighbours, new Map(records.map(r => [r.id, r]))).size, 0, 'Oprava tětiv mimo rozsah řezu.');
  return pair.map(({ rec, ...info }, i) => {
    assert.ok(!isHiddenBuilding(rec) && !info.arcades && !plan([rec.p]));
    const lod0 = buildTileGeometry([{ ...info, rec, iprRoof: roofs[i] }], isHiddenBuilding);
    const coarse = lod.find(b => b.id === rec.id);
    const { base, max } = levels(coarse);
    const b = { ...coarse, h: coarse.h + (max - base) };
    const lod1 = buildLodGeometry([{ b, base, tx, tz }], height, true, active);
    return { rec, lod0, lod1 };
  });
}
function indices(mesh) {
  const { position, index } = mesh;
  return Array.from({ length: index.length / 3 }, (_, i) => {
    const ids = [...index.slice(3*i, 3*i+3)];
    const t = ids.map(j => [...position.slice(j*3, j*3+3)]);
    return { ids, t };
  });
}

function shopFaces(mesh) {
  return indices(mesh).filter(({ ids }) => ids.every(i => {
    const w = mesh.extra[4*i+2];
    return w >= SHOP_FLAG && w < COVER.tile;
  }));
}

function storefronts(mesh) {
  return shopFaces(mesh).map(({ ids, t }) => ({ xz: t.map(([x, , z]) => [x,z]), width: mesh.extra[4*ids[0]+2] - SHOP_FLAG }));
}

// Párujeme i pořadí všech tří vrcholů. Nulový průmět ≠ nulová plocha ve 3D.
function audit(mesh, expected, rec, far, eaveY) {
  const all = indices(mesh);
  const slabs = expected.map(t => {
    const key = t.flat().map(Math.fround).join(',');
    const found = all.filter(s => s.t.flat().join(',') === key);
    assert.equal(found.length, 1, key);
    return found[0];
  });
  const triangles = slabs.map(s => s.t);
  const { gap, outside, overlap, degenerate } = coverage(triangles, asPolygon(points(rec.p)));
  assert.ok(Math.max(gap, outside, overlap) < LIMIT);
  const anomalies = slabs.flatMap(({ ids, t }) => {
    const normal = cross(t);
    if (normal[1] > 0) return [];
    return [{ ids, t, normal }];
  });
  let blind = null;
  assert.deepEqual(anomalies, []);
  const shops = far ? null : storefronts(mesh);
  if (far) {
    // Mimo fasádu pod okapem musí všechny svislé výplně nést příznak #676.
    const eave = Math.fround(eaveY);
    const cover = new Set(slabs);
    // Od #710 sdílí strmá krytina příznak s výplněmi. Do počtu patří jen výplně.
    const maskedRoof = slabs.some(({ ids }) => ids.some(i => mesh.extra[4*i+2] === 1));
    blind = 0;
    for (const face of all) {
      const { ids, t } = face;
      const vertical = ids.every(i => mesh.normal[3*i+1] === 0) && t.some(p => p[1] > eave);
      if (vertical) blind++;
      const steep = cover.has(face) && Math.abs(mesh.normal[3*ids[0]+1]) < .3;
      const flag = Number(vertical || (maskedRoof && steep));
      assert.ok(ids.every(i => mesh.extra[4*i+2] === flag), 'Chybná maska LOD1 u ' + rec.id);
    }
    assert.ok(blind > 0);
  }
  return { triangles, stats: { position: sha(mesh.position), index: sha(mesh.index), vertices: mesh.position.length/3,
    indices: mesh.index.length, roof: slabs.length, peak: Math.max(...triangles.flat().map(p => p[1])) + datum,
    gap, outside, overlap, degenerate, anomalies, blind, shops } };
}

const xz = ([x,,z]) => [x,z];
const projection = t => asPolygon(t.map(xz));
function plane(t, [x, z]) {
  const [nx, ny, nz] = cross(t), [u, y, v] = t[0];
  return y - ((x-u)*nx + (z-v)*nz)/ny;
}
const raw = key => pair.flatMap(h => h[key].filter(f => f.kind === 1).map(f => f.points));
const reference = raw('faces'), original = raw('original');

// Nejen půdorysná plocha: na průniku dvou trojúhelníků je rozdíl výšek
// lineární. Extrém je na vrcholu. Počítat zvlášť skutečně přenesený
// pruh 121 uvnitř 122, ne okolní výplně na vnějším obrysu.
function transfer(triangles) {
  const donor = pair[0].faces.filter(f => f.kind === 1).map(f => f.points);
  let area = 0, drop = 0, rise = 0;
  for (const t of triangles) for (const d of donor) {
    const cut = polygon.intersection(projection(t), projection(d));
    area += multiArea(cut);
    for (const p of cut.flat(2)) {
      const delta = plane(d, p) - plane(t, p);
      drop = Math.max(drop, delta);
      rise = Math.max(rise, -delta);
    }
  }
  assert.ok(Math.abs(area - joint.tile.area) < LIMIT);
  return { area, drop, rise };
}

const footprint = polygon.union(...pair.map(h => asPolygon(points(h.rec.p))));
const osm = build([]);
const reports = {};
const models = {};
function section(rows, levels, flatten = -1) {
  const data = rows.map(({ rec, ...meshes }, i) => {
    const mesh = meshes['lod' + levels[i]];
    // Kontrolní řez lícem jediného domu: soused nemůže zakrýt chybějící
    // stěnu. Jeho profil snížíme pod okap, svislé plochy tím zaniknou.
    return { rec, lod0: i !== flatten ? mesh : { ...mesh,
      position: mesh.position.map((v, k) => k % 3 === 1 ? 10 : v) } };
  });
  const walls = partyWalls(data, datum);
  assert.equal(walls.length, 1);
  const [{ exact, length, lod0: cuts, from, to, towardB }] = walls;
  assert.ok(exact && Math.abs(length - 15.075) < .0005);
  const extent = state => cuts.filter(c => c.state === state).reduce((s,c) => s+c.length, 0);
  const ends = cuts.flatMap(c => [c.from,c.to]);
  const max = k => Math.max(...ends.map(p => p[k]));
  assert.ok(cuts.every(c => c.state !== 'neznámý') && max('back') === 0);
  assert.ok(Math.abs(cuts.reduce((s,c) => s+c.length, 0) - length) < 1e-6);
  return { from, to, towardB, length, openLength: extent('otevřený'), match: extent('shoda'), covered: extent('krytý'),
    step: max('step'), open: max('open'), back: max('back'), cuts };
}

function measure(name, rows, roofs) {
  const sections = {}, sides = [], combined = {};
  const modelsHere = rows.map(({ rec, lod0, lod1 }, i) => {
    const r = roofs[i];
    if (!r) return;
    assert.ok(r.seamWidth < 1);
    const near = audit(lod0, r.near, rec, false, r.eave);
    const far = audit(lod1, r.far, rec, true, r.eave);
    assert.deepEqual(near.stats.shops, storefronts(osm[i].lod0));
    for (const level of ['00','11']) {
      const { cuts, ...side } = section(rows, level, 1-i);
      assert.equal(side.open, 0);
      sides.push({ id: rec.id, level, ...side });
    }
    return { near, far, width: r.seamWidth, eave: r.eave + datum };
  });
  for (const level of ['00','01','10','11']) {
    const cut = sections[level] = section(rows, level);
    if (!roofs.length) {
      // Referenční vady vydané geometrie z #699, nikoliv tolerance pro nové střechy.
      assert.equal(cut.open, ({ '10': 3.945941925048828, '11': .06492996215820312 })[level] ?? 0);
      continue;
    }
    assert.equal(cut.open, 0);
    const [a,b] = modelsHere.map((m,i) => m[level[i] === '0' ? 'near' : 'far'].triangles);
    const { gap, outside, overlap } = coverage([...a,...b], footprint);
    assert.ok(Math.max(gap, outside, overlap) < LIMIT);
    const loss = transfer(b);
    // I vnitřní hrany výplně. Zde bez svislých líců: v A zvlášť
    // každý plášť, v B navíc všechny hrany přes hranici obou domů.
    for (const surface of name === 'A' ? [a, b] : [a, b, [...a, ...b]]) {
      const { edges, defects, openArea } = inspectSurface(surface, datum);
      assert.ok(edges.length > 0);
      assert.deepEqual(defects, []);
      assert.equal(openArea, 0);
    }
    combined[level] = { gap, outside, overlap, ...loss };
    if (name === 'A') assert.ok(Math.abs(cut.step - 3.960076) < .00001 && loss.drop > 3.95);
    if (name === 'B') assert.ok(cut.step <= .001 && Math.max(loss.drop, loss.rise) <= .001);
  }
  models[name] = modelsHere;
  reports[name] = { sections, sides, combined, houses: modelsHere.map(m => m && ({
    near: m.near.stats, far: m.far.stats, width: m.width, eave: m.eave })) };
}

measure('osm', osm, []);
measure('A', build(before), before);
measure('B', build(joint.roofs), joint.roofs);
for (const [slot, id] of selected) {
  const partial = new Map(decoded);
  partial.delete(slot);
  const bound = bindIprBuildingTile(partial, selected, links.buildings);
  assert.equal(bound, null);
  const attempt = jointRidge(pair.map(h => h.rec.id === id ? { ...h, faces: undefined } : h), fitIprRoof);
  assert.equal(attempt, null);
  const rows = build(attempt?.roofs ?? []);
  assert.deepEqual(rows, osm);
  measure('bez-' + id, rows, []);
  // Co kdyby se proti pravidlu celé dvojice ponechal druhý samostatný
  // ořez? Jen negativní kontrola, nikdy ne součást výstupu pro prohlížeč.
  const single = build(pair.map((h,i) => h.rec.id === id ? undefined : before[i]));
  const sections = {};
  for (const level of ['00','01','10','11']) sections[level] = section(single, level);
  reports['samostatne-bez-' + id] = { sections };
}

const contact = reports.A.sections['00'];
const worst = contact.cuts.flatMap(c => [c.from,c.to]).sort((a,b) => b.step-a.step)[0];
function hits(triangles, p) {
  return triangles.filter(t => t.every((a, i) => {
    const b = t[(i+1)%3];
    return ((b[0]-a[0])*(p[1]-a[2]) - (b[2]-a[2])*(p[0]-a[0])) / cross(t)[1] <= 1e-9;
  })).map(t => plane(t,p) + datum);
}
const crest = [-.3,-.1,-.001,.001,.1,.2,.3,.5].map(offset => {
  const p = worst.xz.map((v,i) => v + offset*contact.towardB[i]);
  const layers = ['A','B'].flatMap(name => ['near','far'].map(key =>
    models[name].flatMap(h => h[key].triangles)));
  const [source, ipr3, ...meshes] = [original,reference,...layers].map(t => hits(t,p));
  assert.ok([source, ipr3, ...meshes].every(h => h.length === 1));
  assert.ok(meshes.slice(2).every(h => Math.abs(h[0]-ipr3[0]) < .001));
  return { offset, p, source, ipr3, meshes };
});
console.log(JSON.stringify({ pipeline, source: joint.source, tile: joint.tile, worst, crest, reports }, null, 2));
// Výhradně lokální vstup pro porovnání v prohlížeči mimo repozitář.
const sample = pair.map(({ rec, faces }, i) =>
  [rec.id, { footprint: [...rec.p], faces, after: joint.roofs[i] }]);
writeFileSync(join(dir, 'roofs.json'), JSON.stringify(sample));
