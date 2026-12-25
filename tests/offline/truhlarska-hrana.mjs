// vite-node tests/offline/truhlarska-hrana.mjs /…/C > report.json
// C je výhradně jednokusový pokus #706; tento skript nic nezapisuje.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import polygon from 'polygon-clipping';
import { decodeBase, decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import {
  buildingGrid,
  buildingStyle,
  buildLodGeometry,
  buildTileQuadrants,
  markArcades,
  markFreeEdges,
  markGableEdges,
  markShopEdges,
} from '../../src/world/buildingGeometry';
import { isCityWall } from '../../src/world/cityWalls';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { IPR_LOD_RESERVE } from '../../src/world/workerProtocol';
import { asPolygon, cross, ringArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { applyPlan, chainPlan, points } from '../../tools/ipr-3d/truhlarska-hrana.mjs';

const [house, block, west, east, large, other] = [179172304, 179172291, 179172311, 2390722, 35329644, 179172303];
const file = 't_1_-1.bin',
  key = 'world/' + file;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const data = path => readFileSync(new URL('../../public/data/' + path, import.meta.url));
const trial = path => readFileSync(join(process.argv[2], path));
const manifest = JSON.parse(trial('manifest.json'));
assert.equal(sha(data('terrain.bin')), manifest.terrainSha256);
assert.equal(sha(data('world/lod.bin')), 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07');
const selection = JSON.parse(trial('iprBuildingTiles.json'))[file];
assert.deepEqual(selection, [{ id: house, iprId: 77319, slot: 65534 }]);
const bin = trial(file),
  links = JSON.parse(trial('osm-links.json'));
assert.equal(sha(bin), 'e4487ff39775266615d2bb2d1ef20f117d7a4e838004473e1b28417c1d7e9883');
assert.equal(sha(bin), manifest.tiles.find(t => t.file === file).sha256);
assert.equal(sha(data(key)), links.sources[key]);
assert.equal(links.sources[key], '57102919487875b9cd827dbb18458e29279461b9486f1ed3c8705ce1d03999dc');
const bound = bindIprBuildingTile(
  decodeIprTile(Uint8Array.from(bin).buffer, 1, -1),
  new Map(selection.map(s => [s.slot, s.id])),
  links.buildings
);
assert.deepEqual([...bound.keys()], [house]);

const tile = decodeTile(data(key)),
  dem = decodeTerrain(data('terrain.bin'));
const coarse = decodeLod(data('world/lod.bin')).tiles.find(t => t.tx === 1 && t.tz === -1).buildings;
const plan = chainPlan(tile.buildings, coarse, [...bound.keys()]);
assert.equal(plan?.id, block);
const height = (x, z) => sampleHeight(dem, x, z);
function elevation(rec) {
  const values = points(rec.p).map(p => height(...p));
  return { base: Math.min(...values), top: Math.max(...values) + rec.h };
}

// Příprava celé dlaždice podle placeBuildings a lodBuildings, výšky
// a identita před případnou změnou pracovní kopie vzdáleného seznamu.
const { passages } = decodeBase(data('world/base.bin'));
const passagesAt = passagePlanner(passages.filter(isBuildingPassage), height);
const wall = { height, passages: passages.filter(r => !r.arc).map(r => r.p) };
const placed = tile.buildings.map(rec => ({
  rec,
  streetHeight: height,
  ...elevation(rec),
  wall: isCityWall(rec) ? wall : undefined,
}));
markShopEdges(placed, tile.pois);
const grid = buildingGrid(placed);
markGableEdges(placed, tile.roads, grid);
markFreeEdges(placed, grid);
markArcades(placed, tile.roads);
for (const b of placed) {
  const r = b.rec;
  if (!b.wall && !b.arcades && !r.minH && r.h >= 4.2 && !isChurchBuilding(r) && !isHiddenBuilding(r))
    b.passage = passagesAt([r.p, ...(r.holes ?? [])]);
}
const list = coarse
  .filter(b => !isHiddenBuilding(b))
  .map(b => {
    const { base, top } = elevation(b);
    return { tx: 1, tz: -1, ...(isCityWall(b) ? { b, base: 0 } : { base, b: { ...b, h: top - base } }) };
  });
const selected = placed.find(b => b.rec.id === house);
const iprRoof = fitIprRoof(selected.rec, bound.get(house), selected.base);
assert.ok(iprRoof);
const neighbours = collectIprLodNeighbours(tile.buildings, [selected.rec]);
assert.deepEqual([...neighbours.keys()], [block]);
assert.equal(restoreIprLodSeams(coarse, neighbours, new Map([[house, selected.rec]])).size, 0);

const digest = ({ position, index }) => [sha(position), sha(index)];
function surface(rec, mesh) {
  const { index, position } = mesh;
  const tris = [];
  for (let i = 0; i < index.length; i += 3) {
    const tri = Array.from(index.subarray(i, i + 3), j => Array.from(position.subarray(3 * j, 3 * j + 3)));
    if (cross(tri)[1] > 0) tris.push(tri);
  }
  assert.ok(tris.length);
  const vectors = tris.map(t => t.map(p => new Vector3(...p)));
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0)),
    hit = new Vector3();
  function at(x, z) {
    ray.origin.set(x, 100, z);
    let y = null;
    for (const t of vectors) if (ray.intersectTriangle(...t, true, hit) && (y === null || y < hit.y)) y = hit.y;
    return y;
  }
  const rings = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(points(p))[0][0]);
  const { union, gap, outside, overlap } = coverage(tris, [rings]);
  return {
    mesh,
    rec,
    tris,
    at,
    rings,
    info: { vertices: position.length / 3, indices: index.length, digest: digest(mesh), union, gap, outside, overlap },
  };
}

// Indexy základních ploch mohou být kvůli střechám přeskupené.
// U každého domu najdeme stejný souvislý úsek vrcholů v kvadrantu
// a ověříme i trojice místních indexů, včetně vinutí a násobnosti.
function extract(mesh, quad) {
  const count = mesh.detail?.start ?? mesh.index.length;
  const vertices = Math.max(...mesh.index.subarray(0, count)) + 1;
  const pos = mesh.position.subarray(0, 3 * vertices);
  const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const start = bytes(quad.position).indexOf(bytes(pos)) / 12;
  assert.ok(Number.isInteger(start) && start >= 0);
  const local = quad.index
    .subarray(0, quad.detail?.start)
    .filter(i => i >= start && i < start + vertices)
    .map(i => i - start);
  const triples = a => Array.from({ length: a.length / 3 }, (_, i) => a.subarray(3 * i, 3 * i + 3).join(',')).sort();
  assert.equal(local.length, count);
  assert.deepEqual(triples(local), triples(mesh.index.subarray(0, count)));
  return { position: quad.position.slice(3 * start, 3 * (start + vertices)), index: local };
}

function build(name) {
  const full = placed.map(b => (b === selected && name !== 'A' ? { ...b, iprRoof } : b));
  const roofs = new Map(full.filter(b => b.iprRoof).map(b => [b.rec.id, b]));
  const rows = name === 'B' ? applyPlan(list, roofs, plan) : list;
  const near = entries => buildTileQuadrants(entries, isHiddenBuilding, 750, -250);
  const far = entries => buildLodGeometry(entries, height, true, roofs, neighbours);
  const lod = far(rows);
  const quads = near(full);
  const shape = {
    near: quads.map(digest),
    far: digest({ ...lod, index: Uint32Array.from(lod.index) }),
    vertices: lod.position.length / 3,
    indices: lod.index.length,
  };
  // Oddělit rozsahy všech domů pomocí značek v extra.x, pak odstranit
  // globální posun indexu. Značky nesmějí ovlivnit jediný bit geometrie.
  const tagged = far(rows.map((entry, tx) => ({ ...entry, tx })));
  assert.deepEqual(digest(tagged), digest(lod));
  const parts = rows.map(() => ({ start: Infinity, end: 0, ids: [] }));
  for (let i = 0; i < shape.vertices; i++) {
    const p = parts[tagged.extra[4 * i]];
    p.start = Math.min(p.start, i);
    p.end = i + 1;
  }
  for (let i = 0; i < lod.index.length; i++) {
    const owner = tagged.extra[4 * lod.index[i]];
    assert.equal(owner, tagged.extra[4 * lod.index[i - (i % 3)]]);
    parts[owner].ids.push(lod.index[i]);
  }
  assert.equal(
    parts.reduce((sum, p) => sum + (p.end ? p.end - p.start : 0), 0),
    shape.vertices
  );
  const farMeshes = parts.map(({ start, end, ids }) => ({
    position: lod.position.slice(3 * start, 3 * end),
    index: Uint32Array.from(ids, j => j - start),
  }));
  const houses = {};
  for (const id of [house, block, west, east, large, other]) {
    const entry = full.find(b => b.rec.id === id);
    const single = near([entry]),
      quadrant = single.findIndex(Boolean);
    const i = rows.findIndex(({ b }) => b.id === id);
    houses[id] = [
      surface(entry.rec, extract(single[quadrant], quads[quadrant])),
      surface(entry.iprRoof ? entry.rec : rows[i].b, farMeshes[i]),
    ];
  }
  const { area, ...style } = buildingStyle(rows.find(({ b }) => b.id === block).b);
  return { houses, style, shape, farHashes: farMeshes.map(digest) };
}

// Na všech hranách plných obrysů vzorkovat obě strany 1 mm od hrany,
// včetně obou pokračování za společným řetězcem. Propad vlastního domu
// se nesmí ztratit ani pod překrývající se střechou dalšího souseda.
function scan(ring, a, b) {
  const side = Math.sign(ringArea(ring));
  return ring.map(([x, z], i) => {
    const [u, v] = ring[(i + 1) % ring.length],
      dx = u - x,
      dz = v - z,
      len = Math.hypot(dx, dz);
    const n = Math.ceil(len / 0.01),
      f = (0.001 * side) / len;
    let missing = 0,
      voids = 0,
      double = 0,
      spill = 0,
      seamMiss = 0,
      drop = 0;
    let min = Infinity,
      max = -Infinity,
      worst = null;
    // Plošná kontrola nezávislá na pravidle zásahu přesně na hraně.
    // Pouze vnitřní milimetr zdrojového obrysu (včetně ostrých rohů).
    const band = polygon.intersection(
      asPolygon(ring),
      asPolygon([
        [x, z],
        [u, v],
        [u - f * dz, v + f * dx],
        [x - f * dz, z + f * dx],
      ])
    );
    const ownGap = coverage(a.tris, band).gap;
    const gap = coverage([...a.tris, ...b.tris], band).gap;
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n,
        px = x + t * dx,
        pz = z + t * dz;
      const own = a.at(px - f * dz, pz + f * dx),
        neighbour = b.at(px - f * dz, pz + f * dx);
      const line = [a.at(px, pz), b.at(px, pz)].filter(y => y !== null);
      if (!line.length) seamMiss++;
      if (own !== null) {
        min = Math.min(min, own);
        max = Math.max(max, own);
        if (line.length && own - Math.max(...line) > drop) {
          drop = own - Math.max(...line);
          worst = { px, pz, own, line };
        }
      }
      if (own === null) {
        missing++;
        if (neighbour === null) voids++;
      } else if (neighbour !== null) double++;
      if (a.at(px + f * dz, pz - f * dx) !== null) spill++;
    }
    return { i, n, missing, voids, double, spill, seamMiss, drop, min, max, worst, ownGap, gap };
  });
}

function compare(houses, i, j, levels) {
  const [a, b] = [houses[i][levels[0]], houses[j][levels[1]]];
  const cuts = partyWalls([a, b].map(({ rec, mesh }) => ({ rec, lod0: mesh })));
  const { union, gap, outside } = coverage([...a.tris, ...b.tris], [houses[i][0].rings, houses[j][0].rings]);
  const overlap = Math.max(0, a.info.union + b.info.union - union);
  return {
    ids: [i, j],
    levels,
    overlap,
    union,
    gap,
    outside,
    cuts,
    rays: [
      [568.05, -267.2],
      [570, -255],
      [607.35, -308.5],
      [574.892, -257.794],
    ].map(p => [a.at(...p), b.at(...p)]),
    edges: j === block ? [scan(points(houses[i][0].rec.p), a, b), scan(points(houses[j][0].rec.p), b, a)] : undefined,
  };
}

const [p, q, r] = plan.chain,
  [s] = plan.free;
const distance = (a, b, c) => (2 * Math.abs(ringArea([a, b, c]))) / Math.hypot(a[0] - c[0], a[1] - c[1]);
const report = {
  plan,
  simplification: {
    bendShort: distance(p, q, r),
    bendLong: distance(p, q, s),
    endLong: distance(p, r, s),
    wedge: Math.abs(ringArea([p, q, r])),
    tail: Math.abs(ringArea([p, r, s])),
  },
  variants: {},
};
const pairs = [
  [house, block],
  [house, west],
  [house, large],
  [block, large],
  [block, east],
  [east, large],
  [east, other],
];
const levels = ['00', '01', '10', '11'];
const A = build('A'),
  C = build('C'),
  B = build('B');
for (const [name, { houses, shape, style, farHashes }] of Object.entries({ A, C, B })) {
  assert.deepEqual(style, A.style);
  for (const k of ['vertices', 'indices']) assert.ok(shape[k] - A.shape[k] <= IPR_LOD_RESERVE[k]);
  for (const [i, { b }] of list.entries()) {
    if (b.id !== house && b.id !== block) assert.deepEqual(farHashes[i], A.farHashes[i]);
  }
  const stats = {};
  for (const [id, pair] of Object.entries(houses)) {
    stats[id] = pair.map(s => s.info);
    if (+id !== house) assert.deepEqual(pair[0].info, A.houses[id][0].info);
  }
  const contacts = pairs.flatMap(([i, j]) => levels.map(l => compare(houses, i, j, l)));
  report.variants[name] = { shape, stats, contacts };
}
// Plocha ztracená při opravě C → B: zvlášť uvnitř obou přesných
// půdorysů a celkově. Neodečítat od ní nově pokryté místo jinde.
report.loss = levels.map(l => {
  const a = B.houses[house][l[0]],
    before = C.houses[block][l[1]],
    after = B.houses[block][l[1]];
  const ref = [B.houses[house][0].rings, B.houses[block][0].rings];
  const fixed = [...a.tris, ...after.tris];
  const inside = coverage(fixed, ref).gap - coverage([...fixed, ...before.tris], ref).gap;
  const all = coverage(fixed, coverage(before.tris).shape).gap;
  const covered = [0, 1].map(k => coverage([...fixed, ...B.houses[large][k].tris], coverage(before.tris).shape).gap);
  return { levels: l, inside, all, withLarge: covered };
});
console.log(JSON.stringify(report));
assert.deepEqual(C.shape.near, B.shape.near);
assert.deepEqual(C.houses[house][1].info, B.houses[house][1].info);
assert.deepEqual(C.houses[block][1].info, A.houses[block][1].info);
const target = v => report.variants[v].contacts.filter(c => c.ids[0] === house && c.ids[1] === block);
assert.equal(B.shape.vertices - C.shape.vertices, 10);
assert.equal(B.shape.indices - C.shape.indices, 18);
assert.ok(Math.abs(target('C')[3].overlap - target('A')[3].overlap - report.simplification.wedge) < 1e-6);
assert.equal(target('A')[3].overlap.toFixed(3), '0.592');
assert.equal(target('C')[3].overlap.toFixed(3), '6.402');
assert.equal(target('A')[3].rays[0][0], null);
assert.equal(target('C')[3].rays[0][0].toFixed(3), '19.575');
for (const s of [...B.houses[house], ...B.houses[block]]) {
  assert.ok(Math.max(s.info.gap, s.info.outside, s.info.overlap) < LIMIT);
}
for (const c of target('B')) {
  assert.ok(c.overlap < LIMIT);
  assert.equal(c.rays[0][1], null);
  assert.equal(c.rays[0][0].toFixed(3), '19.575');
  assert.equal(c.cuts.length, 2);
  for (const cut of c.cuts) assert.ok(cut.exact && cut.lod0.length && cut.lod0.every(s => ['shoda', 'krytý'].includes(s.state)));
}

// Nejen malý součet ploch: ověřit obě strany i kotvy v indexované
// krytině. Mimo opravený řetězec nesmí přibýt propad proti C.
for (const s of [...B.houses[house], ...B.houses[block]]) {
  for (const [x, z] of plan.chain) assert.ok(s.tris.flat().some(p => p[0] === x && p[2] === z));
}
for (const [k, c] of target('B').entries()) {
  const prior = target('C')[k];
  assert.ok(Math.abs(report.loss[k].inside) < 1e-8);
  assert.equal(report.loss[k].all.toFixed(4), c.levels[1] === '1' ? '0.1882' : '0.0000');
  assert.equal(report.loss[k].withLarge[1], 0);
  for (const [side, edges] of c.edges.entries()) {
    for (const e of edges) {
      const was = prior.edges[side][e.i];
      assert.ok(e.missing <= was.missing && e.voids <= was.voids && e.spill <= was.spill);
      assert.ok(e.gap <= was.gap + 1e-8 && e.ownGap <= was.ownGap + 1e-8);
      assert.ok(e.drop <= was.drop + 1e-8);
      if ((side ? [9, 10] : [3, 4]).includes(e.i)) {
        assert.equal(e.missing + e.double + e.spill + e.seamMiss, 0);
        assert.ok(e.gap < 1e-8);
      }
    }
  }
}
for (const [i, c] of report.variants.B.contacts.entries()) {
  const before = report.variants.C.contacts[i];
  if (!c.ids.includes(block)) assert.deepEqual(c, before);
  else assert.ok(c.overlap <= before.overlap + 1e-8 && c.gap <= before.gap + 1e-8);
  if (!c.ids.includes(block) && !c.ids.includes(house)) assert.deepEqual(c, report.variants.A.contacts[i]);
}
