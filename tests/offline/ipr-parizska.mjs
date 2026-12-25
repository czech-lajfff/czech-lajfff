// Jen čtení v A. PARIZSKA obsahuje výřezy a výstup odděleného převodu B (viz dokument).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildingGrid, buildLodGeometry, buildTileGeometry, markArcades, markFreeEdges, markGableEdges,
  markShopEdges, SHOP_FLAG } from '../../src/world/buildingGeometry';
import { floorCount } from '../../src/world/facade';
import { COVER } from '../../src/world/roofDetails';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-josefov.mjs';
import { heights, naturalHeight } from '../../tools/ipr-3d/check-parizska.mjs';
import { asPolygon, cross } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const dir = process.env.PARIZSKA;
assert.ok(dir, 'Zadej PARIZSKA podle docs/IPR-REVIZE-PARIZSKA.md.');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function checked(file, hash) {
  const data = readFileSync(file);
  assert.equal(sha(data), hash, file);
  return data;
}
const csv = (name, hash) => checked(join(dir, name + '.csv'), hash).toString().trim().split('\n')
  .map(line => line.split(',').map(Number));
const laser = csv('body', '4d529813d56b0a46cf8d5a9b7c40a13fd2130918ce8fb83a1615381c7ec71d1a');
const ok = csv('ok/body', '2d101128f793e76fa929cc71863d42204a8a87cb087bb97cb84866bc9a7b4078');
assert.ok(laser.every(p => p[4] === -29425600) && ok.every(p => p[4] === 434532754 && p[5] === 36640));
const queries = csv('dmp1g', '2a0070da4ebf6e38a0d53c04d2279f34bf97b58295e761965d396de83c45f9b7');
const fine = csv('dmp', 'ed9a45f4d6827208f48d4f1c3d720325bc0ed7598d1c6c81a32cd34caf4165cb');

function grid(rows, left, top, size) {
  return (e, n) => {
    const i = Math.floor((e - left) / size), j = Math.floor((top - n) / size);
    const center = [left + (i + .5) * size, top - (j + .5) * size];
    const d = 2 / size;
    const steps = [-2, -1, 0, 1, 2].map(k => k * d);
    return { center, east: steps.map(k => rows[j][i+k]), south: steps.map(k => rows[j+k][i]) };
  };
}
const one = grid(csv('1g', '9eb1142f30562dd3acfbdad05b89b324bd92d60ca7768d1d2e416a52a17672e7'),
  -742916.31, -1042754.02, 2);
const half = grid(csv('ok', '1d1a8c66a70d9058a739f9b7bb95894b10059542fd4d81a5e082d1790ab69cd0'),
  -742916.14526356757, -1042754.1189173013, .5);
const spring = grid(csv('DSM_1m_voda', 'f15f8b7326e176daa76ceeffc3f804f23e4a88b5c59677ebb240351873aff68a'),
  -742916, -1042754, 1);

const errors = new Map();
const profiles = queries.map(([e, n, h], i) => {
  const g = one(e, n), f = half(e, n), dsm = spring(e, n);
  assert.deepEqual(fine[i].slice(0, 2), [e, n]);
  assert.ok(Math.abs(g.east[2] - h) <= .00051 && Math.abs(f.east[2] - fine[i][2]) <= .00051);
  const center = naturalHeight(laser, ...g.center);
  for (let k = -2; k <= 2; k++) {
    for (const [x, y, value] of [[2*k, 0, g.east[k+2]], [0, -2*k, g.south[k+2]]]) {
      const px = g.center[0] + x, py = g.center[1] + y;
      const error = Math.abs(naturalHeight(laser, px, py).height - value);
      assert.ok(error < .00002);
      errors.set([px,py].join(), error);
    }
  }
  const nearest = (high, east = e, north = n) => laser.filter(p => p[3] === 6 && (p[2] >= 200) === high)
    .map(([x, y, z]) => [Math.hypot(x - east, y - north), x, y, z]).sort((a, b) => a[0] - b[0])[0];
  const foot = nearest(false);
  const nearby = ok.filter(([x, y]) => Math.hypot(x-e, y-n) <= .4).map(p => p[2]);
  assert.ok(nearby.length);
  return { en: [e, n], g, f, dsm, center, point: naturalHeight(laser, e, n),
    foot, nextToFoot: nearest(true, foot[1], foot[2]), roof: nearest(true), ok: [nearby.length, Math.min(...nearby), Math.max(...nearby)] };
});

const [tx, tz] = batch.tile, file = tileFile(tx, tz);
const trial = name => join(dir, 'out1', name);
const supplement = checked(trial(file), 'ef17afc51c698f6e5b66d390333130ed3d95747f483ffcf5c1cf094943bd3a5a');
const links = JSON.parse(checked(trial('osm-links.json'), '2ff072ead7b1248cd487426397aab586c456f86697465a03d5b0364d7c4f800d'));
const selected = new Map(links.buildings.filter(b => candidates.some(c => c.id === b.id)).map(b => [b.slot, b.id]));
const faces = bindIprBuildingTile(decodeIprTile(Uint8Array.from(supplement).buffer, tx, tz), selected, links.buildings);
assert.equal(faces?.size, 3);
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
const active = new Map(candidates.map(({ id }) => {
  const info = all.find(b => b.rec.id === id);
  const iprRoof = fitIprRoof(info.rec, faces.get(id), info.base);
  assert.ok(iprRoof && iprRoof.seamWidth < 1);
  return [id, { ...info, iprRoof }];
}));
const selectedRecords = [...active.values()].map(b => b.rec);
const neighbours = collectIprLodNeighbours(world.buildings, selectedRecords);
const seams = restoreIprLodSeams(lod, neighbours, new Map(selectedRecords.map(r => [r.id, r])));
const contacts = selectedRecords.flatMap(rec => all.flatMap(other =>
  rec.id === other.rec.id ? [] : partyWalls([{ rec }, other])));
const ids = new Set(contacts.flatMap(s => s.pair.map(p => p.id)));

function build(info, enabled) {
  const { rec } = info;
  assert.ok(!isHiddenBuilding(rec) && !info.arcades && !plan([rec.p, ...(rec.holes ?? [])]));
  const lod0 = buildTileGeometry([enabled ? active.get(rec.id) ?? info : info], isHiddenBuilding);
  const coarse = lod.find(b => b.id === rec.id);
  const { base, max } = levels(coarse);
  const b = { ...coarse, h: coarse.h + (max - base) };
  // Opravu tětiv nelze rozhodovat nad vytrženým domem. Pro souseda ji ověř i v celé dávce.
  const lod1 = buildLodGeometry([{ b, base, tx, tz }], height, true, enabled ? active : undefined);
  return { rec, lod0, lod1, tile: file };
}
const subset = all.filter(b => ids.has(b.rec.id));
const before = subset.map(b => build(b, false)), after = subset.map(b => build(b, true));
assert.equal(seams.size, 0, 'Sonda po domech nepokrývá opravené tětivy.');
assert.equal(ids.size, 6);
const combinations = [[0, 0], [0, 1], [1, 0], [1, 1]];
const sections = {};
for (const [label, rows] of [['A', before], ['B', after]]) {
  for (const [a, b] of combinations) {
    const cuts = [];
    for (const [j, right] of rows.entries()) for (const left of rows.slice(0, j)) {
      if (!active.has(left.rec.id) && !active.has(right.rec.id)) continue;
      const pair = [left, right].map((r, i) => ({ rec: r.rec, lod0: r[i ? 'lod'+b : 'lod'+a] }));
      for (const { pair: owners, from, to, length, offset, exact, lod0 } of partyWalls(pair, datum)) {
        cuts.push({ pair: owners, from, to, length, offset, exact, lod0 });
      }
    }
    assert.equal(cuts.length, 7);
    sections[label+a+b] = cuts;
  }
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
function audit(mesh, expected, rec, far) {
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
    const eave = Math.fround(active.get(rec.id).iprRoof.eave);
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
const results = candidates.map(({ id, iprId }, i) => {
  const { rec, iprRoof: roof } = active.get(id);
  assert.ok(!rec.holes?.length); // reference pro coverage je zde jediný prstenec
  const { lod0, lod1 } = after.find(b => b.rec.id === id);
  const near = audit(lod0, roof.near, rec, false), far = audit(lod1, roof.far, rec, true);
  const old = before.find(b => b.rec.id === id).lod0;
  assert.deepEqual(near.stats.shops, storefronts(old));
  near.stats.rows = [old, lod0].map(mesh => {
    const ys = shopFaces(mesh).flatMap(({ids}) => ids.map(i => mesh.extra[i*4+1]));
    return floorCount(Math.max(...ys));
  });
  const raw = faces.get(id).filter(f => f.kind === 1).map(f => f.points);
  const original = source.find(o => o.id === iprId);
  assert.deepEqual(original.dates, ['200908']);
  const polygonZ = original.faces.filter(f => f.kind === 1).map(f => f.points);
  const surfaces = [polygonZ, raw, near.triangles, far.triangles];
  function section([e, n]) {
    const [x, , z] = iprToLocal([e, n, datum], datum);
    return surfaces.map(t => heights(t, x, z).map(y => y + datum));
  }
  for (const p of profiles.slice(i*3, i*3+3)) {
    p.models = section(p.en);
    p.dsmCenter = section(p.dsm.center);
    p.laserRoof = section(p.roof.slice(1));
    assert.ok(p.models.every(ys => ys.length === 1));
  }
  return { id, eave: roof.eave + datum, width: roof.seamWidth, shopEdges: [...(active.get(id).shopEdges ?? [])],
    near, far, raw, polygonZ };
});

const joint = sections.B00.find(s => s.pair.every((p,i) => p.id === candidates[i+1].id));
const { xz } = joint.lod0.flatMap(l => [l.from, l.to]).sort((a,b) => b.step-a.step)[0];
const [dx, dz] = joint.to.map((v,i) => (v-joint.from[i])/joint.length);
const crest = [-1,-.5,-.2,-.1,-.05,-.01,-.001,.001,.01,.05,.1,.2,.3,.4,.5,.7,1].map(offset => {
  const x = xz[0] + dz * offset, z = xz[1] - dx * offset;
  const en = wgsToKrovak(...toLatLon(x, z));
  return { offset, x, z, en, ok: half(...en).east[2], dsm: spring(...en).east[2], hits: results.slice(1).map(({ polygonZ, raw, near, far }) =>
    [polygonZ, raw, near.triangles, far.triangles].map(t => heights(t, x, z).map(y => y + datum))) };
});
const houses = results.map(({ id, eave, width, shopEdges, near, far }) =>
  ({ id, eave, width, shopEdges, near: near.stats, far: far.stats }));
// Severní a jižní kraj krytiny v řezu při konstantním x. Bereme jen horní
// líce, ne svislé stěny, římsy či půdorys kolize.
function rim(triangles, x, south) {
  const hits = [];
  for (const t of triangles) for (const [i, a] of t.entries()) {
    const b = t[(i+1) % 3];
    if ((a[0] < x) === (b[0] < x)) continue;
    hits.push(a[2] + (b[2] - a[2]) * (x - a[0]) / (b[0] - a[0]));
  }
  assert.ok(hits.length);
  return south ? Math.max(...hits) : Math.min(...hits);
}
const probes = {}, widths = {};
for (const [label, rows] of [['A', before], ['B', after]]) {
  for (const [a, b] of combinations) {
    const roofs = [37086978, 37086980].map((id, i) => {
      const mesh = rows.find(r => r.rec.id === id)['lod'+(i ? b : a)];
      return indices(mesh).map(s => s.t).filter(t => cross(t)[1] > 0);
    });
    const samples = [[-109.35, -194.22], [-108.8, -193.9]];
    probes[label+a+b] = roofs.map(t => samples.map(([x, z]) => heights(t, x, z).map(y => y + datum)));
    widths[label+a+b] = samples.map(([x]) => rim(roofs[1], x, false) - rim(roofs[0], x, true));
  }
}
// Reprodukce dvou vad B. Změna výsledku vyžaduje novou revizi, nikoli změnu tolerance.
for (const k of ['00','01','10','11']) {
  const contact = sections['B'+k].find(s => s.pair.every((p,i) => p.id === candidates[i+1].id));
  assert.ok(contact.exact && contact.lod0.every(l => ['shoda','krytý'].includes(l.state)));
  const max = Math.max(...contact.lod0.flatMap(l => [l.from.step,l.to.step]));
  assert.ok(Math.abs(max - 3.960076) < .00001);
}
for (const level of [2,3]) {
  const cut = crest.find(p => p.offset === .1).hits;
  assert.ok(cut[0][1][0] - cut[1][level][0] > 3.95);
}
const count = p => p[0].map((h,i) => h.length + p[1][i].length);
assert.deepEqual(count(probes.A11), [1,1]);
assert.deepEqual(count(probes.B00), [1,1]);
assert.deepEqual(count(probes.B11), [0,2]);
const neighbour = [-197, -196, -195, -194, -193, -192, -191, -190].map(z => {
  const x = -106, en = wgsToKrovak(...toLatLon(x, z));
  const models = after.filter(r => [37086978, 37086980].includes(r.rec.id)).map(r =>
    [r.lod0, r.lod1].map(m => heights(indices(m).map(s => s.t).filter(t => cross(t)[1] > 0), x, z).map(y => y + datum)));
  return { x, z, en, models, ok: half(...en).east[2], dsm: spring(...en).east[2] };
});
const reconstruction = { pixels: errors.size, maxError: Math.max(...errors.values()) };
assert.equal(reconstruction.pixels, 73);
const pipeline = worldPipelineHash().pipelineHash;
assert.equal(pipeline, 'dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612');
console.log(JSON.stringify({ reconstruction, probes, widths, neighbour, pipeline, profiles, houses, crest, sections }, null, 2));
