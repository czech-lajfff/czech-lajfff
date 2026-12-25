// npx vite-node tests/offline/samcova-hreben.mjs --archiv=/…/BD3_Prah_6-1_shp.zip
// Datový podklad © IPR Praha, CC BY 4.0; vazby © přispěvatelé OpenStreetMap, ODbL 1.0.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import polygon from 'polygon-clipping';
import { decodeIprTile, bindIprBuildingTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile, decodeTerrain, decodeLod, tileFile } from '../../src/data/worldCodec.mjs';
import { buildTileGeometry, buildLodGeometry } from '../../src/world/buildingGeometry';
import { bayCount, floorCount, FLOOR_H, snapFacade, wallRuns } from '../../src/world/facade';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import registry from '../../src/data/iprBuildingTiles.json';
import { probes, batch, sheet } from '../../tools/ipr-3d/candidates/p1-sever-1.mjs';
import { asPolygon, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { prepareObjects, matchBuildings, acceptedObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { proposeRidge } from '../../tools/ipr-3d/samcova-ridge.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const arg = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const read = f => readFileSync(new URL('../../public/data/' + f, import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
const terrain = decodeTerrain(read('terrain.bin')), datum = terrain.waterLevelAsl;
const height = (x, z) => sampleHeight(terrain, x, z);
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
const levels = rec => points(rec.p).map(([x, z]) => height(x, z));
const lod = decodeLod(read('world/lod.bin')).tiles;
const file = tileFile(...batch.tile);
const records = decodeTile(read('world/' + file)).buildings;
const manifest = JSON.parse(read('ipr-3d/manifest.json'));
assert.equal(sha(read('terrain.bin')), manifest.terrainSha256);
for (const t of manifest.tiles) assert.equal(sha(read('ipr-3d/' + t.file)), t.sha256);
const report = { pipeline: worldPipelineHash(), published: manifest.tiles.length };
const archive = arg('archiv');
const { bytes, sha256 } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)))
  .sheets.find(s => s.sheet === sheet);
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah61', krovakBounds(batch.bounds)), datum);
const links = probes.map((p, i) => ({ slot: 101 + i, ...p }));
const matches = matchBuildings(records, objects, links);
const selected = acceptedObjects(matches, objects);
assert.deepEqual(selected.map(o => o.id), links.map(l => l.iprId));
const tiles = encodeTiles(selected);
assert.deepEqual(tiles.map(t => t.file), [file]);
const tile = tiles[0].bytes;
report.trial = sha(tile);
assert.equal(report.trial, '9895b99468db0fa0a43de9e431dec6076f63d5bdbb6f345169e2f879d21ef491');

function inputs(tx, tz, selection, bytes) {
  const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
  const bound = bindIprBuildingTile(decoded, new Map(selection.map(p => [p.slot, p.id])), selection);
  const all = decodeTile(read('world/' + tileFile(tx, tz))).buildings;
  return selection.map(({ id }) => {
    const rec = all.find(r => r.id === id);
    return { rec, base: Math.min(...levels(rec)), faces: bound.get(id) };
  });
}
const pair = inputs(1, -2, links, tile);
const control = inputs(-1, 0, registry['t_-1_0.bin'], read('ipr-3d/t_-1_0.bin'));
const trial = entries => proposeRidge(entries, fitIprRoof);
const patch = trial(pair);
assert.ok(patch && patch.rec === pair[0].rec);
assert.deepEqual(trial([...pair].reverse()), patch);
assert.equal(trial(control), null);
assert.equal(trial([...control].reverse()), null);
const fit = e => fitIprRoof(e.rec, e.faces, e.base);
const roofs = pair.map(fit);
report.strip = patch.area;
report.steps = patch.iprRoof.risers;
assert.equal(report.steps.length, 2);
for (const k of ['near', 'far']) {
  const tris = patch.iprRoof[k], outline = asPolygon(points(patch.rec.p));
  const surfaces = tris.map(t => asPolygon(t.map(([x, , z]) => [x, z])));
  assert.ok(multiArea(polygon.xor(polygon.union(...surfaces), outline)) < .001);
  assert.ok(Math.abs(surfaces.reduce((s, m) => s + multiArea(m), 0) - multiArea(outline)) < .001);
}

// Použít skutečné náhrady z lod.bin, včetně rozhodnutí o obnově tětiv #651
// nad celou dlaždicí před izolovaným řezem.
function building(tx, tz, id, iprRoof, active = []) {
  const tile = tileFile(tx, tz), all = decodeTile(read('world/' + tile)).buildings;
  const rec = all.find(b => b.id === id);
  const info = { rec, streetHeight: height, base: Math.min(...levels(rec)), top: Math.max(...levels(rec)) + rec.h, iprRoof };
  const full = lod.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => !isHiddenBuilding(b));
  const neighbours = collectIprLodNeighbours(all, active);
  const seams = restoreIprLodSeams(full, neighbours, new Map(active.map(r => [r.id, r])));
  assert.equal(seams.has(id), false, 'Přeměřit souseda po obnově tětivy.');
  const coarse = full.find(b => b.id === id), ground = levels(coarse), base = Math.min(...ground);
  const b = { ...coarse, h: coarse.h + Math.max(...ground) - base };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  const lod1 = buildLodGeometry([{ b, base, tx, tz }], height, true, iprRoof ? new Map([[id, info]]) : undefined);
  assert.ok(lod0 && lod1);
  return { rec, tile, lod0, lod1, info };
}

function cuts(a, b) {
  const sections = [];
  for (const i of [0, 1]) for (const j of [0, 1]) {
    const sides = [{ rec: a.rec, lod0: a['lod' + i] }, { rec: b.rec, lod0: b['lod' + j] }];
    const reverse = partyWalls([...sides].reverse(), datum);
    for (const w of partyWalls(sides, datum)) {
      const match = reverse.find(r => Math.hypot(r.from[0]-w.from[0], r.from[1]-w.from[1]) < .0005 &&
        Math.abs(r.length - w.length) < .0005);
      if (!w.exact) {
        assert.ok(w.lod0.every(t => t.state === 'neznámý'));
        continue;
      }
      assert.ok(match?.exact);
      const measured = [w, match].map(({ lod0: spans, length }) => {
        assert.ok(Math.abs(spans.reduce((s, t) => s + t.length, 0) - length) < .00001);
        const states = [...new Set(spans.map(s => s.state))].sort();
        assert.ok(states.every(k => ['krytý', 'shoda', 'neznámý'].includes(k)));
        const max = states.includes('neznámý') ? null : Math.max(...spans.flatMap(s => [s.from.step, s.to.step]));
        return { states, max };
      });
      assert.deepEqual(measured[0].states, measured[1].states);
      assert.ok(Math.abs(measured[0].max - measured[1].max) < .001);
      sections.push({ lod: '' + i + j, length: w.length, ...measured[0] });
    }
  }
  assert.ok(sections.length >= 4);
  return sections;
}

const d4 = control.map(e => building(-1, 0, e.rec.id, fit(e)));
report.rytirska = cuts(...d4);
for (const s of report.rytirska) {
  assert.ok(Math.abs(s.max - 6.381) < .001);
}
const active = pair.map(e => e.rec);
const before = pair.map((e, i) => building(1, -2, e.rec.id, roofs[i], active));
const after = [building(1, -2, patch.rec.id, patch.iprRoof, active), before[1]];
report.before = cuts(...before);
report.after = cuts(...after);
for (const s of report.before) {
  assert.ok(Math.abs(s.max - 2.943) < .001);
}
for (const s of report.after) {
  assert.deepEqual(s.states, ['shoda']);
  assert.ok(s.max < .001);
}

assert.equal(report.after.length, 4);
assert.equal(report.before.length, 4);
assert.equal(report.rytirska.length, 4);
const west = building(1, -2, 179173601, null, active);
const south = building(1, -1, 179173606);
report.west = cuts(after[1], west);
report.courtyard = partyWalls(after).filter(w => !w.exact).map(w => ({ length: w.length, offset: w.offset }));
report.south = cuts(west, south);
assert.equal(report.south.length, 8);
assert.equal(report.west.length, 4);
assert.ok(report.west.every(s => s.lod.endsWith('1') ? s.max === null : Math.abs(s.max - 8.478) < .001));
assert.deepEqual(west, building(1, -2, west.rec.id, null));
assert.equal(report.courtyard.length, 1);
report.availability = {};
for (const order of [[0, 1], [1, 0]]) {
  for (const mask of [0, 1 << order[0], 3, 1 << order[1], 0]) {
    const present = order.filter(i => mask & (1 << i)).map(i => pair[i]);
    const change = trial(present);
    assert.equal(!!change, mask === 3);
    const loaded = pair.map(e => building(1, -2, e.rec.id,
      change?.rec === e.rec ? change.iprRoof : present.includes(e) ? fit(e) : null, present.map(e => e.rec)));
    for (const [i, b] of loaded.entries()) {
      if (mask === 3) assert.deepEqual(b, after[i]);
      else if (mask & (1 << i)) assert.deepEqual(b, before[i]);
      else assert.deepEqual(b, building(1, -2, b.rec.id, null));
    }
    const result = cuts(...loaded);
    if (report.availability[mask]) assert.deepEqual(result, report.availability[mask]);
    report.availability[mask] = result;
  }
}

// Horní okna běžné fasády podle shaderu Buildings.ts. Průnik krytiny
// s otevřeným intervalem okna na ose je důkazem přerušeného okna;
// záporný výsledek na ose sám o sobě neověří boky ani jiné fasády.
function windows(owner, neighbour) {
  const { rec, info } = owner;
  const wall = partyWalls([owner, neighbour], datum).find(w => w.exact);
  const runs = wallRuns(rec.p), ring = points(rec.p);
  const near = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1]) < .0005;
  const edge = ring.findIndex((a, i) => {
    const b = ring[(i+1) % ring.length];
    return near(a, wall.from) && near(b, wall.to) || near(b, wall.from) && near(a, wall.to);
  });
  assert.ok(edge >= 0);
  const len = snapFacade(runs.len[edge]), bays = bayCount(len);
  const h = snapFacade(info.iprRoof.eave - info.base), n = floorCount(h), fh = (h - FLOOR_H) / n;
  const hits = [];
  for (let i = 0; i < bays; i++) {
    const along = (i + .5) * len / bays - runs.start[edge];
    const s = near(ring[edge], wall.from) ? along : wall.length - along;
    if (s < 0 || s > wall.length) continue;
    const { from, to } = wall.lod0.find(t => t.from.s <= s && s <= t.to.s);
    const y = from.y[1] + (to.y[1] - from.y[1]) * (s - from.s) / (to.s - from.s);
    for (let j = 0; j < n; j++) {
      const floor = datum + info.base + FLOOR_H + j*fh;
      const [bottom, top] = [.85, 2.75].map(c => floor + c * Math.min(fh, 3.9) / FLOOR_H);
      if (bottom < y && y < top) hits.push({ s, bottom, y, top });
    }
  }
  return hits;
}
report.windows = { east: windows(after[0], after[1]), middle: windows(after[1], after[0]), west: windows(after[1], west) };
assert.deepEqual(report.windows.east, windows(before[0], before[1]));
assert.deepEqual(report.windows.middle, windows(before[1], before[0]));
assert.equal(report.windows.west.length, 3);
assert.deepEqual([report.windows.east, report.windows.middle], [[], []]);

const triangles = ({ index, position }) => Array.from({ length: index.length / 3 }, (_, i) =>
  [0, 1, 2].map(j => new Vector3().fromArray(position, 3 * index[3*i+j])));
function sample(tris, x, z) {
  const ray = new Ray(new Vector3(x, 60, z), new Vector3(0, -1, 0));
  const hits = tris.map(t => ray.intersectTriangle(...t, false, new Vector3())).filter(Boolean);
  return hits.length ? Math.max(...hits.map(h => h.y)) + datum : null;
}
const source = selected.map(o => o.faces.filter(f => f.kind === 1).map(f => f.points.map(p => new Vector3(...p))));
const mesh = buildings => ['lod0', 'lod1'].map(k => buildings.flatMap(b => triangles(b[k])));
const oldMeshes = mesh(before), newMeshes = mesh(after);
report.section = [-1, -.5, -.01, .01, .5, 1].map(d => {
  const at = tris => sample(tris, 839.412819 - .979178*d, -527.032283 + .203002*d);
  const raw = at(source.flat()), proposal = newMeshes.map(at);
  assert.ok(raw && proposal.every(y => Math.abs(y - raw) < .06));
  return { d, raw, original: oldMeshes.map(at), proposal };
});

// Neomezit chybu vůči PolygonZ na jediný příčný řez. Síťování po
// 2 cm zasahuje i obě různé polohy stupně (před a po kvantování).
const line = partyWalls(after).find(w => w.exact);
const rawTris = source.flat();
const east = [before[0], after[0]].map(b => [triangles(b.lod0), triangles(b.lod1)]);
const errors = east.flat().map(() => []);
let maxDistance = 0;
function distance(x, z, { a, b }) {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const t = Math.min(1, Math.max(0, ((x - a[0])*dx + (z - a[2])*dz) / (dx*dx + dz*dz)));
  return Math.hypot(x - a[0] - t*dx, z - a[2] - t*dz);
}
for (let s = .01; s < line.length; s += .02) for (let d = .01; d < 1; d += .02) {
  const [x, z] = line.from.map((q, i) => q + (line.to[i] - q)*s/line.length - line.towardB[i]*d);
  const raw = sample(rawTris, x, z);
  const values = east.flat().map(tris => sample(tris, x, z));
  assert.ok(raw && values.every(Number.isFinite));
  values.forEach((y, i) => errors[i].push(Math.abs(y - raw)));
  if (values.slice(2).some(y => Math.abs(y - raw) > .1)) {
    maxDistance = Math.max(maxDistance, Math.min(...report.steps.map(r => distance(x, z, r))));
  }
}
report.grid = errors.map(row => {
  row.sort((a, b) => a - b);
  return { n: row.length, p95: row[Math.floor(row.length*.95)], max: row.at(-1), over10cm: row.filter(e => e > .1).length };
});

report.maxDistance = maxDistance;
assert.ok(maxDistance < .05);
for (const row of report.grid.slice(2)) assert.ok(row.p95 < .05 && row.n === 20950);

// Skutečný stupeň uvnitř čp. 1183: jak vysoký je už v PolygonZ?
// V místě konce vyššího hřebene promítnout bod kolmo na hranu nižší desky.
const apex = source[0].flat().find(p => Math.hypot(p.x - 840.2, p.z + 526.6) < .05);
const edge = source[1].flat();
const u = edge.find(p => Math.hypot(p.x - 840.1, p.z + 527.2) < .06);
const v = edge.find(p => Math.hypot(p.x - 840.9, p.z + 523.7) < .05);
const dx = v.x-u.x, dz = v.z-u.z;
const t = ((apex.x-u.x)*dx + (apex.z-u.z)*dz) / (dx*dx + dz*dz);
assert.ok(t > 0 && t < 1 && source[1].some(tri => tri.some(p => p.equals(u)) && tri.some(p => p.equals(v))));
const foot = u.clone().lerp(v, t);
const offset = Math.hypot(apex.x-foot.x, apex.z-foot.z);
const step = apex.y-foot.y;
const measured = Math.max(...report.steps.flatMap(r => [r.a[1]-r.lowA, r.b[1]-r.lowB]));
report.sourceStep = { offset, step, measured, high: apex.y + datum, low: foot.y + datum };
assert.ok(offset < .001 && Math.abs(measured-step) < .06);
for (const k of ['lod0', 'lod1']) {
  const tris = triangles(after[0][k]);
  for (const { a, b, lowA, lowB, nx, nz } of report.steps) {
    for (const f of [.1, .5, .9]) {
      const p = new Vector3(...a).lerp(new Vector3(...b), f);
      p.y = (p.y + lowA + f * (lowB-lowA)) / 2;
      for (const side of [-1, 1]) {
        const n = new Vector3(nx, 0, nz).multiplyScalar(side);
        const ray = new Ray(p.clone().addScaledVector(n, .01), n.negate());
        const hits = tris.map(t => ray.intersectTriangle(...t, true, new Vector3())).filter(h => h && h.distanceTo(p) < .0005);
        assert.equal(hits.length, side === 1 ? 1 : 0);
      }
    }
  }
}
console.log(JSON.stringify(report, null, 2));
if (arg('tile')) writeFileSync(arg('tile'), tile, { flag: 'wx' });
