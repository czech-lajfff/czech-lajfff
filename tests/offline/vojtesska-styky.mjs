// Izolovaná zkouška bez zápisu katalogu. Datový podklad © IPR Praha, CC BY 4.0.
// Obrysy © přispěvatelé OpenStreetMap, ODbL 1.0. Postup: docs/IPR-VOJTESSKA-STYKY.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { pointInRing } from '../../src/core/util';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildingGrid, buildLodGeometry, buildTileGeometry, markArcades, markFreeEdges, markGableEdges, markShopEdges } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { passagePlanner } from '../../src/world/passagePlan';
import { batch, candidates, excluded } from '../../tools/ipr-3d/candidates/p1-jih-zapad.mjs';
import { asPolygon, multiArea, ringArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const dir = rawDirectory(process.argv.find(a => a.startsWith('--raw='))?.slice(6));
const source = SOURCES.buildings, zip = join(dir, source.file);
assert.deepEqual(await fileDigest(zip), { bytes: source.bytes, sha256: source.sha256 });
const terrain = decodeTerrain(read('terrain.bin')), datum = terrain.waterLevelAsl;
const height = (x, z) => sampleHeight(terrain, x, z);
const north = tileFile(-1, 1), south = tileFile(...batch.tile);
const tile = decodeTile(read('world/' + south));
const other = decodeTile(read('world/' + north));
const lod = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === -1 && t.tz === 2);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
const levels = p => {
  const values = pairs(p).map(([x, z]) => height(x, z));
  return { base: Math.min(...values), max: Math.max(...values) };
};
const placed = tile.buildings.map(rec => {
  const { base, max } = levels(rec.p);
  return { rec, base, top: max + rec.h, streetHeight: height };
});
const grid = buildingGrid(placed);
markShopEdges(placed, tile.pois);
markGableEdges(placed, tile.roads, grid);
markFreeEdges(placed, grid);
markArcades(placed, tile.roads);
const passage = passagePlanner(decodeBase(read('world/base.bin')).passages.filter(isBuildingPassage), height);

// Klíče jsou lokální pořadí v pokusu, nikoli rezervace v katalogu.
const links = [28787688, 28787690, 28787686].map((id, i) => {
  const { iprId } = [...candidates, ...excluded].find(c => c.id === id);
  assert.equal(other.buildings.filter(b => b.id === id).length, 0);
  assert.equal(placed.filter(b => b.rec.id === id).length, 1);
  return { id, iprId, slot: 101 + i };
});
const owner = links[2];
const shapes = prepareObjects(readShapeArchive(zip, 'BD3_Prah71', krovakBounds(batch.bounds)), datum);
const matches = matchBuildings(tile.buildings, shapes, links);
const objects = acceptedObjects(matches, shapes);
assert.deepEqual(objects.map(o => o.id), [95100, 95427, 94720]);
const files = encodeTiles(objects);
assert.deepEqual(files, encodeTiles(objects.slice().reverse()));
assert.deepEqual(files.map(f => f.file), [north, south]);
const byId = new Map(links.map(l => [l.id, placed.find(b => b.rec.id === l.id)]));
// Produkční vazba je lokální: i pouhý zlomek projde kontrolou slotu.
// Nezaměnit ji za ověření úplnosti pro jediný obrys na jihu.
const fragments = new Map();
for (const { tx, tz, file, bytes, slots } of files) {
  const selection = file === north ? [owner] : links;
  assert.deepEqual(slots, selection.map(l => l.slot));
  const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
  const approved = new Map(selection.map(l => [l.slot, l.id]));
  const bound = bindIprBuildingTile(decoded, approved, links);
  assert.ok(bound);
  assert.deepEqual([...bound.keys()], selection.map(l => l.id));
  const wrong = new Map(approved);
  wrong.set(owner.slot, links[0].id);
  assert.equal(bindIprBuildingTile(decoded, wrong, links), null);
  assert.equal(bindIprBuildingTile(decoded, approved, links.slice(0, -1)), null);
  assert.equal(bindIprBuildingTile(decoded, approved, [...links, owner]), null);
  fragments.set(file, bound);
}
const fit = (id, faces) => {
  const { rec, base } = byId.get(id);
  assert.ok(!isHiddenBuilding(rec) && !isChurchBuilding(rec) && !rec.holes?.length);
  assert.ok(!byId.get(id).arcades && !passage([rec.p]));
  return fitIprRoof(rec, faces, base);
};
const parts = [...fragments.values()].map(m => m.get(owner.id));
const seam = faces => [...new Set(faces.flatMap(f => f.points).filter(p => p[2] === 1000).map(p => p.join(',')))].sort();
assert.equal(seam(parts[0]).length, 15);
assert.deepEqual(seam(parts[0]), seam(parts[1]));
const fitted = new Map();
for (const { id } of links) {
  const faces = id === owner.id ? parts.flat() : fragments.get(south).get(id);
  const roof = fit(id, faces);
  assert.ok(roof);
  fitted.set(id, roof);
}
assert.deepEqual(parts.map(p => p.length), [48, 45]);
for (const part of parts) assert.equal(fit(owner.id, part), null);
// Pořadí odpovědí nesmí vybrat první rovinu pro sloučení v LOD1.
// Zkouška podmínky vydání v paměti, nikoli nová funkce workeru.
for (const order of [[north, south], [south, north]]) {
  const arrived = new Map();
  const complete = () => arrived.has(north) && arrived.has(south)
    ? fit(owner.id, [north, south].flatMap(k => arrived.get(k))) : null;
  for (const k of order) {
    arrived.set(k, fragments.get(k).get(owner.id));
    assert.deepEqual(complete(), arrived.size === 1 ? null : fitted.get(owner.id));
  }
  arrived.delete(order[0]);
  assert.equal(complete(), null);
}
const pipeline = worldPipelineHash();
assert.equal(pipeline.pipelineHash, 'dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612');

const triangles = g => Array.from({ length: g.index.length / 3 }, (_, i) =>
  [0, 1, 2].map(j => new Vector3().fromArray(g.position, g.index[i*3+j]*3)));
const project = tri => tri.map(({ x, z }) => [x, z]);
const normal = ([a, b, c]) => b.clone().sub(a).cross(c.clone().sub(a));
const down = new Vector3(0, -1, 0);
function vertical(surface, x, z) {
  const ray = new Ray(new Vector3(x, 100, z), down);
  return surface.flatMap(t => {
    const hit = ray.intersectTriangle(...t, true, new Vector3());
    return hit ? [hit.y] : [];
  });
}

// Obsah společného průmětu není sám o sobě průnik desek. Rozdíl výšek
// dvou rovin je lineární, jeho extrémy leží ve vrcholech průniku.
function intersections(surface) {
  const sheets = surface.map(tri => {
    const n = normal(tri), a = tri[0];
    const xs = tri.map(p => p.x), zs = tri.map(p => p.z);
    return {
      lo: Math.min(...xs), hi: Math.max(...xs), top: Math.min(...zs), bottom: Math.max(...zs),
      shape: asPolygon(project(tri)),
      y: ([x, z]) => a.y - (n.x*(x-a.x) + n.z*(z-a.z))/n.y,
    };
  });
  const result = [];
  for (const [i, a] of sheets.entries()) for (let j = 0; j < i; j++) {
    const b = sheets[j];
    if (a.hi <= b.lo || a.lo >= b.hi || a.bottom <= b.top || a.top >= b.bottom) continue;
    const common = polygon.intersection(a.shape, b.shape);
    const area = multiArea(common);
    if (!area) continue;
    const delta = common.flat(2).map(p => a.y(p)-b.y(p));
    result.push({ i, j, area, min: Math.min(...delta), max: Math.max(...delta), point: common[0][0][0] });
  }
  return result;
}

// Sondy ±1 mm. Výšky promítáme zpět na z=1000 ve stejné rovině;
// samotný sklon tedy nevytvoří falešný schod. Otevření zkouší paprsek
// středem schodu proti VŠEM indexovaným trojúhelníkům, i rubem.
function crossing(halves, x) {
  const y = sign => {
    const ray = new Ray(new Vector3(x, 100, 1000+sign*.001), down);
    const hit = halves[Number(sign > 0)].surface.filter(t => ray.intersectTriangle(...t, true, new Vector3()));
    assert.ok(hit.length);
    return Math.max(...hit.map(t => {
      const n = normal(t), a = t[0];
      return a.y - ((x-a.x)*n.x + (1000-a.z)*n.z)/n.y + datum;
    }));
  };
  const ys = [y(-1), y(1)];
  const delta = Math.abs(ys[1]-ys[0]);
  const open = delta > .001 && [-1, 1].every(s => {
    const ray = new Ray(new Vector3(x, (ys[0]+ys[1])/2-datum, 1000+s*.001), new Vector3(0,0,-s));
    return !halves.some(({ tris }, i) => tris.some(t => {
      const hit = ray.intersectTriangle(...t, false, new Vector3());
      return hit && Math.abs(hit.z-1000) <= .001 && (i ? hit.z >= 1000 : hit.z <= 1000);
    }));
  });
  return { x, ys, delta, open };
}

function indexed(g, roof, far) {
  const tris = triangles(g);
  const end = tris.length - (far ? 0 : roof.details.length);
  const start = end - (far ? roof.far : roof.near).length;
  return { tris, start, surface: tris.slice(start, end) };
}

function audit(g, { rec, iprRoof: roof }, far) {
  const { tris, start, surface } = indexed(g, roof, far);
  const areas = surface.map(t => ringArea(project(t)));
  const footprint = asPolygon(pairs(rec.p));
  const union = polygon.union(...surface.map(t => asPolygon(project(t))));
  const missing = multiArea(polygon.difference(footprint, union));
  const extra = multiArea(polygon.difference(union, footprint));
  const overlap = areas.reduce((s, a) => s + Math.abs(a), 0) - multiArea(union);
  // Svislé výplně nad okapem, bez svislých detailů. U vnitřních stupňů
  // určí správnou stranu skutečná výška sousedních desek, ne deklarovaná normála.
  let fills = 0, reversed = 0, wrongSide = 0, area = 0;
  const joins = far ? roof.farJoins : roof.joins;
  const risers = far ? roof.farRisers : roof.risers;
  const expected = [...joins.filter(p => Math.max(p.a[1], p.b[1])-roof.eave >= .001), ...risers]
    .reduce((sum, { a, b, lowA = roof.eave, lowB = roof.eave }) => {
      const f = Math.fround;
      return sum + Math.hypot(f(a[0])-f(b[0]), f(a[2])-f(b[2])) * (f(a[1])-f(lowA)+f(b[1])-f(lowB))/2;
    }, 0);
  for (const [i, tri] of tris.slice(0, start).entries()) {
    if (tri.some(v => v.y < Math.fround(roof.eave))) continue;
    const n = new Vector3().fromArray(g.normal, 3*g.index[3*i]);
    assert.equal(n.y, 0);
    const mid = tri[0].clone().add(tri[1]).add(tri[2]).divideScalar(3);
    const [front, back] = [1, -1].map(s => mid.clone().addScaledVector(n, .00025*s));
    const hits = (p, s) => !!new Ray(p, n.clone().multiplyScalar(s)).intersectTriangle(...tri, true, new Vector3());
    if (!hits(front, -1) || hits(back, 1)) reversed++;
    const inside = p => pointInRing(p.x, p.z, rec.p);
    if (!inside(back) || (inside(front) &&
        !(Math.max(...vertical(surface, back.x, back.z)) > Math.max(...vertical(surface, front.x, front.z))))) wrongSide++;
    if (!far) for (const v of g.index.subarray(3*i, 3*i+3)) assert.equal(g.extra[4*v+1], -1);
    area += normal(tri).length()/2;
    fills++;
  }
  assert.ok(Math.abs(area-expected) < .000005, String(rec.id));
  const samples = rec.id === 28787690 ? [[-743406.31,-1043978.80],[-743403.92,-1043973.37]]
    : rec.id === 28787688 ? [[-743410.48,-1043956.05],[-743402.38,-1043956.33]] : [];
  const heights = samples.map(([e, n]) => {
    const [x, , z] = iprToLocal([e, n, datum], datum);
    const hits = vertical(surface, x, z);
    assert.equal(hits.length, 1);
    return { e, n, x, z, bpv: hits[0]+datum };
  });
  return { heights, count: surface.length, missing, extra, overlap, inverted: surface.filter(t => normal(t).y <= 0).length,
    fills, area, reversed, wrongSide, intersections: intersections(surface) };
}

function build(id, active) {
  const info = { ...byId.get(id), iprRoof: active ? fitted.get(id) : undefined };
  const b = lod.buildings.find(b => b.id === id);
  const { base, max } = levels(b.p);
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = buildLodGeometry([{ b: { ...b, h: b.h + (max-base) }, base, tx: -1, tz: 2 }],
    height, true, active ? new Map([[id, info]]) : undefined);
  const checks = active ? [audit(lod0, info, false), audit(lod1, info, true)] : undefined;
  return { rec: info.rec, tile: south, lod0, lod1, checks, farRing: active ? info.rec.p : b.p };
}
const ids = [28787686, 28787688, 28787690];
const variants = ids.map(id => [build(id, false), build(id, true)]);

// Nezávislé svislé paprsky uprostřed souběhu. Pro nepřesné obrysy
// neinterpolujeme mezi zdmi; i úzkou mezeru lze minout osou šikmé kamery.
function clearance(edge, meshes) {
  const x = (edge.from[0]+edge.to[0])/2, z = (edge.from[1]+edge.to[1])/2;
  const width = (edge.offset[0]+edge.offset[1])/2;
  const point = [x + edge.towardB[0]*width/2, z + edge.towardB[1]*width/2];
  const hits = meshes.map(g => vertical(triangles(g), ...point).map(y => y + datum));
  return { point, width, hits };
}

function sections([v, w], i, a, b) {
  const meshes = [v['lod'+a], w['lod'+b]];
  const edges = partyWalls([{ ...v, lod0: meshes[0] }, { ...w, lod0: meshes[1] }], datum);
  assert.equal(edges.length, 1);
  const [edge] = edges;
  const { lod0: slices, exact, length, offset } = edge;
  assert.ok(slices.length && Math.abs(slices.reduce((s, p) => s+p.length, 0)-length) < 1e-6);
  const states = [...new Set(slices.map(s => s.state))];
  const points = slices.flatMap(s => [s.from, s.to]);
  assert.ok(points.every(p => p.y.every(Number.isFinite)));
  const step = points.map(p => Math.abs(p.y[0]-p.y[1]));
  const outline = (v, far) => asPolygon(pairs(far ? v.farRing : v.rec.p));
  const footprintOverlap = multiArea(polygon.intersection(outline(v, a), outline(w, b)));
  return { i, a, b, exact, length, offset, states, footprintOverlap, step: [Math.min(...step), Math.max(...step)],
    gap: exact ? undefined : clearance(edge, meshes) };
}

// #651 je na novějším main. Ověřit skutečnou volbu tětiv přes celou dlaždici.
const seamsFile = new URL('../../src/world/iprLodSeams.ts', import.meta.url).pathname;
const seams = existsSync(seamsFile) ? await import(/* @vite-ignore */ seamsFile) : null;
// Krajní domy zůstávají výchozí. Kontrola musí rozlišit kladnou
// mezeru 241/242 od záporného odstupu (průniku) na straně Hlaholu.
const ends = [28787685, 28787691].map(id => {
  byId.set(id, placed.find(p => p.rec.id === id));
  return build(id, false);
});
const runs = {};
for (const [name, on] of Object.entries({ A: [0,0,0], B: [0,1,0], C: [0,1,1], D: [1,1,1] })) {
  if (seams) {
    const active = new Map(ids.flatMap((id, i) => on[i] ? [[id, byId.get(id).rec]] : []));
    const neighbours = seams.collectIprLodNeighbours(tile.buildings, [...active.values()]);
    const coarse = lod.buildings.filter(b => !isHiddenBuilding(b));
    assert.equal(seams.restoreIprLodSeams(coarse, neighbours, active).size, 0, name);
  }
  const row = [ends[0], ...variants.map((v, i) => v[on[i]]), ends[1]];
  runs[name] = [-1, 0, 1, 2].flatMap(i => [0, 1].flatMap(a => [0, 1].map(b => sections(row.slice(i+1, i+3), i, a, b))));
}
const checks = variants.map(v => v[1].checks);
const defects = [];
// I hypotetické rozdělení čp. 240 po osazení: na každé straně z=1000
// počítáme jen zásahy příslušného LOD. Bez druhého kvantování.
const house = variants[0][1], roof = fitted.get(owner.id);
const levels240 = [indexed(house.lod0, roof, false), indexed(house.lod1, roof, true)];
const crossings = {};
for (const [a, north] of levels240.entries()) for (const [b, south] of levels240.entries()) {
  const label = 'LOD' + a + b;
  const samples = [];
  crossings[label] = samples;
  for (let x = -478; x <= -462; x += .25) samples.push(crossing([north, south], x));
  if (samples.some(p => p.open)) defects.push('240 ' + label + ': otevřený řez z = 1000');
}
for (const [i, levels] of checks.entries()) for (const [lod, test] of levels.entries()) {
  const label = (240+i) + ' LOD' + lod;
  assert.ok(test.fills && !test.reversed && !test.wrongSide && !test.inverted, label);
  assert.ok(test.missing < .01 && test.extra < .01, label);
  if (test.intersections.some(p => p.min < 0 && p.max > 0)) defects.push(label + ': průnik ploch');
  if (test.intersections.some(p => p.min === 0 && p.max === 0)) defects.push(label + ': souhlasné plochy');
}
for (const [name, run] of Object.entries(runs)) for (const { i, a, b, exact, states, gap, footprintOverlap } of run) {
  if (!exact || states.some(s => s !== 'shoda' && s !== 'krytý')) {
    const pair = ['239/240', '240/241', '241/242', '242/248'][i+1];
    defects.push(name + ' ' + pair + ' LOD' + a + b + ': ' + states.join(', '));
  }
  if (i <= 0) {
    assert.ok(exact && states.every(s => ['krytý', 'shoda'].includes(s)));
    assert.equal(footprintOverlap, 0);
  } else if (i === 1) {
    assert.ok(!exact && gap.width > 0);
    assert.equal(footprintOverlap, 0);
    assert.deepEqual(gap.hits, [[], []]);
  } else {
    assert.ok(!exact && gap.width < 0 && footprintOverlap > 0);
    assert.ok(gap.hits.every(hits => hits.length));
  }
}
const report = { pipeline, matches, files: files.map(({ file, bytes }) => ({ file, bytes: bytes.length, sha: sha(bytes) })),
  seam: seam(parts[0]), crossings, checks, runs, defects };
console.log(JSON.stringify(report, null, 2));
if (process.argv.includes('--strict')) {
  assert.deepEqual(defects, [], 'Řada není způsobilá k vydání.');
} else {
  // Běžný běh je reprodukce nálezu, nikoli souhlas s nasazením.
  assert.deepEqual(Object.keys(crossings), ['LOD00', 'LOD01', 'LOD10', 'LOD11']);
  for (const [label, row] of Object.entries(crossings)) {
    assert.equal(row.length, 65, label);
    assert.ok(row.every(p => !p.open && p.delta < .001), label);
  }
  assert.ok(checks[2][0].intersections.some(p => p.area > .24 && !p.min && !p.max));
  assert.equal(defects.length, 33);
}
