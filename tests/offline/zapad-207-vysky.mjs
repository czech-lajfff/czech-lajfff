// Část #550. Vstupy mimo git a význam vzorků: docs/IPR-ZAPAD-207-VYSKY.md.
// Datový podklad © IPR Praha, © ČÚZK (CC BY 4.0), © přispěvatelé OpenStreetMap (ODbL).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { terrainSurface } from '../../src/roads/roadGeometry';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { clipTriangle, inRing } from '../../tools/ipr-3d/geometry.mjs';
import { prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

const root = process.env.ZAPAD_207;
assert.ok(root, 'ZAPAD_207 musí ukazovat na připravené vstupy mimo git.');
const osm = 24450071, ipr = 83821;
const box = [-744914, -1043296, -744854, -1043236];
const [west, south, east, north] = box;
const round = x => Math.round(x * 1000) / 1000;
const span = xs => [Math.min(...xs), Math.max(...xs)];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function checked(path, hash) {
  const bytes = readFileSync(path);
  assert.equal(digest(bytes), hash, 'Nesouhlasí SHA-256: ' + path);
  return bytes;
}

// Nezávislá půdorysná kontrola. Žádné Z z RÚIAN.
const ruian = JSON.parse(checked(join(root, 'house.json'), 'c340349031b444fef84bf3e15a16ac69d9f87d7a9ea0939e9476c14fb2ae4a28'));
assert.equal(ruian.spatialReference.latestWkid, 5514);
assert.equal(ruian.features.length, 1);
const [house] = ruian.features;
assert.deepEqual(house.attributes, { kod: 21668434, cisladomovni: '207' });
assert.equal(house.geometry.rings.length, 1);
const [footprint] = house.geometry.rings;

// Izolovaný průchod převodníkem, slot 30 jen kvůli porovnání bajtů s #636 (B).
const sheet = join(root, 'BD3_Prah_7-1_shp.zip');
checked(sheet, '27d3a01358d346523d7884b7d11063a923ab10f6445baf9ce5dae1c27a7c682f');
const data = (file, hash) => checked(new URL('../../public/data/' + file, import.meta.url), hash);
const terrain = decodeTerrain(data('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const datum = terrain.waterLevelAsl;
assert.ok(Math.abs(datum - 185.1) < 0.0001);
const parts = readShapeArchive(sheet, 'BD3_Prah71', box).filter(f => f.id === ipr);
const [object] = prepareObjects(parts, datum);
assert.deepEqual(object.dates, ['200908']);
assert.deepEqual(object.invalid, []);
const tiles = encodeTiles([{ ...object, slot: 30 }]);
assert.deepEqual(tiles.map(t => t.file), ['t_-5_1.bin']);
const [{ bytes }] = tiles;
assert.equal(digest(bytes), 'a65ea8f42403c7773eb6f4de78570c02653cd98ed66f643a659bb6983709d99c');
const tile = decodeTile(data('world/t_-5_1.bin', 'a17a6e07453ffa08284913e28cd6d83b7e7a324dcfdee274cc4e09d8a13fca4e'));
const lod = decodeLod(data('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'));
const { tx, tz } = tile;
const select = ({ buildings }) => {
  const found = buildings.filter(b => b.id === osm);
  assert.equal(found.length, 1);
  return found[0];
};
const rec = select(tile), b = select(lod.tiles.find(t => t.tx === tx && t.tz === tz));
const height = (x, z) => sampleHeight(terrain, x, z);
const groundRange = ({ p }) => span(Array.from({ length: p.length / 2 }, (_, i) => height(p[2 * i], p[2 * i + 1])));
const [base, high] = groundRange(rec), [bottom, top] = groundRange(b);
const buffer = Uint8Array.from(bytes).buffer;
const iprRoof = fitIprRoof(rec, decodeIprTile(buffer, tx, tz).get(30), base);
assert.ok(iprRoof && !rec.holes?.length);
const info = { rec, base, top: high + rec.h, iprRoof };
const block = { tx, tz, base: bottom, b: { ...b, h: b.h + top - bottom } };

// Všechny průniky v [E, H Bpv, N]. Vybíráme krytinu ze skutečných indexů obou LOD.
function project([x, y, z]) {
  const [e, n] = wgsToKrovak(...toLatLon(x, z));
  return new Vector3(e, y + datum, n);
}
function surface({ position, normal, index }) {
  const faces = [];
  for (let i = 0; i < index.length; i += 3) {
    if (normal[index[i] * 3 + 1] < 0.001) continue;
    const tri = Array.from(index.subarray(i, i + 3), k => project(position.subarray(3 * k, 3 * k + 3)));
    if (tri.every(p => p.y >= datum + iprRoof.eave - 0.001)) faces.push(tri);
  }
  return faces;
}
const source = object.faces.map(f => f.points.map(project));
const closeMesh = buildTileGeometry([info], isHiddenBuilding);
const near = surface(closeMesh);
const distantMesh = buildLodGeometry([block], height, true, new Map([[osm, info]]));
const far = surface(distantMesh);
const models = [source, near, far];
const limits = models.map(m => span(m.flat().map(p => p.y)));
const eave = datum + iprRoof.eave;
function at(model, e, n) {
  const ray = new Ray(new Vector3(e, 500, n), new Vector3(0, -1, 0));
  const hits = model.map(t => ray.intersectTriangle(...t, false, new Vector3())?.y).filter(Number.isFinite);
  return hits.length ? Math.max(...hits) : null;
}

assert.deepEqual(models.map(m => m.length), [47, 93, 92]);
assert.deepEqual(limits.map(a => a.map(round)), [[332.668, 338.053], [332.7, 338.1], [332.7, 338.1]]);
const wallBottom = [closeMesh, distantMesh].map(({ index, position }) =>
  Math.min(...Array.from(index, i => position[i * 3 + 1])) + datum);
assert.deepEqual(wallBottom.map(round), [325.186, 325.186]);
const sourceFoot = parts.filter(f => f.type === 'Stena').flatMap(f => f.rings.flat())
  .sort((a, b) => a[2] - b[2])[0];

function csv(name, hash, rows, cols) {
  const values = checked(join(root, name + '.csv'), hash).toString().trimEnd().split('\n')
    .map(line => line.split(',').map(Number));
  assert.equal(values.length, rows);
  assert.ok(values.every(row => row.length === cols && row.every(Number.isFinite)));
  return values;
}
const spring = csv('spring', 'ddc284d47c956d8858299bc2bda174c6efae5b73cc2b217033f080347e888a25', 60, 60);
const bare = csv('terrain', '4f3ad09a5e6a1ff2bb5d1be1a01a1bafe0031a4e5cd2bf2889199e6247f45dd6', 60, 60);
const laser = csv('laser', '007bd35d6e7afcb1b8d7dd0f55ba492f9ea2ee7d4d4c00c3bebe3528ad227c5e', 1672, 5);
const ok = csv('ok', '8bf99e4b98bdad4399af4fbda0556ff2aaecf96ef8d4d8a6de3add1dd8232a58', 90000, 7);
const relief = csv('dmr', '30502f42755b22132eb7083cb519ba24832dfcd91151fdb71f31fb994ec46771', 426, 5);
const identify = csv('identify', '04457d8d319109be4a9c8beb0240b692e60586fbc316e9bdedd8a561f2d16d09', 29, 5);

function area(e, n) {
  assert.ok(e > west && e < east && n > south && n < north, 'Mimo oblast čp. 207.');
}
function checkPoint([e, n, h, , gps], date) {
  area(e, n);
  assert.ok(h > 320 && h < 360);
  // Adjusted Standard GPS Time. Pro kontrolu dne (žádný vzorek poblíž půlnoci v UTC).
  const day = new Date(Date.UTC(1980, 0, 6) + (gps + 1e9) * 1000).toISOString().slice(0, 10);
  assert.equal(day, date, 'Chybné datum měření.');
}
function checkRaster([e, n, xy, z, h]) {
  area(e, n);
  assert.equal(xy, 5514, 'Nesouhlasí S-JTSK.');
  assert.equal(z, 8357, 'Nesouhlasí Bpv.');
  assert.ok(h > 320 && h < 360);
}
laser.forEach(p => checkPoint(p, '2010-10-08'));
relief.forEach(p => checkPoint(p, '2010-10-08'));
ok.forEach(p => checkPoint(p, '2025-06-21'));
identify.forEach(checkRaster);
assert.throws(() => area(-744405, -1043478), /Mimo oblast/);
assert.throws(() => checkPoint(laser[0], '2025-06-21'), /datum měření/);
assert.throws(() => checkRaster([west + 1, south + 1, 5514, 5705, 335]), /Bpv/);
assert.throws(() => checked(join(root, 'house.json'), digest(bytes)), /SHA-256/);

const dist = (e, n, [x, z]) => Math.hypot(e - x, n - z);
const osmRing = Array.from({ length: rec.p.length / 2 }, (_, i) =>
  wgsToKrovak(...toLatLon(rec.p[2 * i], rec.p[2 * i + 1])));
// Kolmá vzdálenost k nejbližší úsečce, kladně dovnitř. Rozdílné obrysy nezaměňovat.
function offset(e, n, ring) {
  const distances = ring.map(([x, z], i) => {
    const [a, b] = ring[(i + 1) % ring.length], dx = a - x, dz = b - z;
    const t = ((e - x) * dx + (n - z) * dz) / (dx * dx + dz * dz || 1);
    const u = Math.max(0, Math.min(1, t));
    return Math.hypot(e - x - u * dx, n - z - u * dz);
  });
  return Math.min(...distances) * (inRing([e, n], ring) ? 1 : -1);
}
function position(e, n) {
  area(e, n);
  const [x, , z] = iprToLocal([e, n, datum], datum);
  assert.ok(dist(e, n, wgsToKrovak(...toLatLon(x, z))) < 0.001);
  return { e, n, x, z, ruian: offset(e, n, footprint), osm: offset(e, n, osmRing) };
}
function cell(grid, e, n) {
  // DTM nemá stejný počátek jako DSM. Žádné převzorkování na společnou síť.
  const left = grid === spring ? west : -757500.7777777761 + 12587;
  const top = grid === spring ? north : -1033999.8888888881 - 9236;
  const i = Math.floor(top - n), j = Math.floor(e - left);
  const h = grid[i]?.[j];
  assert.ok(h > 320 && h < 360, 'Mimo platný rastr IPR.');
  return { ...position(left + j + 0.5, top - i - 0.5), h };
}
const heights = (e, n) => models.map(m => at(m, e, n));
function springCell(e, n) {
  const p = cell(spring, e, n);
  const box = [p.e - 0.5, p.n - 0.5, p.e + 0.5, p.n + 0.5];
  const ranges = models.map(m => {
    const pieces = m.flatMap(t => clipTriangle(t.map(v => v.toArray()), box));
    return pieces.length ? span(pieces.flat().map(v => v[1])) : null;
  });
  return { ...p, center: heights(p.e, p.n), ranges };
}
// V #636 jsou souřadnice na cm. U vrcholů bereme i všechny skutečné hodnoty Y
// v okruhu 8 mm (půl úhlopříčky zaokrouhlení), nesléváme různé kóty do průměru.
function vertices(m, e, n) {
  return [...new Set(m.flat().filter(p => Math.hypot(p.x - e, p.z - n) < 0.008)
    .map(p => round(p.y)))].sort((a, b) => a - b);
}
const initial = [338.10, 338, 338, 337.91, 334.44, 336.35, 334.95, 332.70, 334.88, 332.70];
const controls = identify.slice(0, 10).map(([e, n, , , dmpOK], i) => {
  const [a, b, , , dmp1g] = identify[i + 10];
  assert.deepEqual([a, b], [e, n]);
  const around = ok.filter(p => dist(e, n, p) <= 0.4);
  const correlation = {
    count: around.length, classes: [...new Set(around.map(p => p[3]))],
    h: span(around.map(p => p[2])),
    contrast: span(around.map(([, , , , , r, nir]) => (nir - r) / (nir + r))),
  };
  const atXY = heights(e, n);
  assert.ok(atXY.every(Number.isFinite));
  assert.ok(Math.abs(atXY[1] - initial[i]) < 0.01, 'Neshoda s první sondou #636.');
  const corners = models.map(m => vertices(m, e, n));
  return { ...position(e, n), initial: initial[i], atXY, corners,
    delta: atXY.map(y => y - initial[i]), dmpOK, dmp1g, correlation, spring: springCell(e, n) };
});

const edge = controls[4];
function compare([e, n, h, kind]) {
  const model = heights(e, n);
  return { ...position(e, n), h, kind, distance: dist(edge.e, edge.n, [e, n]),
    model, delta: model.map(y => y === null ? null : h - y) };
}
const northCloud = laser.filter(p => dist(edge.e, edge.n, p) <= 2).map(compare)
  .sort((a, b) => a.distance - b.distance);
// Řez ve směru E v přesné poloze vrcholu z #636: zdrojová hrana před ořezem.
const tip = near.flat().find(p => Math.hypot(p.x - edge.e, p.z - edge.n) < 0.008);
function section(model, axis, value) {
  const cuts = [];
  for (const tri of model) for (let i = 0; i < 3; i++) {
    const a = tri[i], b = tri[(i + 1) % 3];
    if ((a[axis] > value) === (b[axis] > value)) continue;
    cuts.push(a.clone().lerp(b, (value - a[axis]) / (b[axis] - a[axis])));
  }
  return cuts;
}
const lip = section(source, 'z', tip.z).sort((a, b) => b.x - a.x)[0];
const rim = { original: { ...position(lip.x, lip.z), h: lip.y }, fitted: position(tip.x, tip.z),
  shift: tip.x - lip.x };
assert.deepEqual(edge.corners.slice(1), [[334.442], [334.442, 334.504]]);
assert.ok(edge.correlation.contrast[0] > 0.3 && edge.correlation.h[0] > 339);
assert.ok(edge.spring.ranges.every(([, max]) => max < edge.spring.h));

// Pouze kandidáti zlomové linie 1G: dvojice třídy 6 v odstupu cca 10 cm,
// dolní bod v pásmu místního terénu. Výška horního bodu se nevybírá podle modelu.
const pairs = [];
for (const lower of northCloud.filter(p => p.kind === 6 && p.h < 330)) {
  for (const upper of northCloud.filter(p => p.kind === 6 && p.h > 330)) {
    const gap = Math.hypot(lower.e - upper.e, lower.n - upper.n);
    if (gap >= 0.09 && gap <= 0.11) pairs.push({ lower: lower.h, upper: upper.h, gap, e: upper.e, n: upper.n });
  }
}
assert.equal(pairs.length, 4);
assert.ok(northCloud.filter(p => p.kind === 5).every(p => p.osm < 0 && p.ruian < 0));

const nearest = (points, e, n) => points.reduce((a, b) => dist(e, n, a) < dist(e, n, b) ? a : b);
function ground(e, n) {
  const p = position(e, n);
  const game = height(p.x, p.z) + datum, rendered = terrainSurface(terrain, p.x, p.z) + datum;
  return { ...p, game, rendered, difference: rendered - game };
}
const foot = identify.slice(20).map(([e, n, , , dmr]) => {
  const p = ground(e, n);
  const [x, z, h] = nearest(relief, e, n);
  const dtm = cell(bare, e, n);
  return { ...p, dmr, gameMinusDmr: p.game - dmr, renderedMinusDmr: p.rendered - dmr,
    dtm, nearest: { ...ground(x, z), h, distance: dist(e, n, [x, z]) },
    vertices: models.map(m => vertices(m, e, n)), atXY: heights(e, n) };
});

assert.ok(dist(foot[3].e, foot[3].n, sourceFoot) < 0.008);
assert.ok(foot.slice(0, 3).every(p => Math.abs(p.osm) < 0.005 && p.renderedMinusDmr > 0.6));
assert.ok(foot.slice(6).every(p => p.nearest.distance === 0 && p.ruian < 0 && p.osm < 0));

// Centimetrové zaokrouhlení dotazů DMR padne těsně mimo obrys. V rozích
// tedy čteme přesné vrcholy, uprostřed jižní průsečík, nikoli výšku mimo síť.
const front = [near, far].map(m => foot.slice(0, 3).map(({ e, n }, i) => {
  const p = i === 1 ? section(m, 'x', e).sort((a, b) => a.z - b.z)[0]
    : m.flat().find(v => Math.hypot(v.x - e, v.z - n) < 0.008);
  assert.ok(p && Math.hypot(p.x - e, p.z - n) < 0.008);
  const local = ground(p.x, p.z);
  return { ...local, h: p.y, exposed: p.y - local.rendered };
}));

// Bez výběru podle shody výšek: body DMR v pruhu u jižního čela a na svahu.
const transect = [];
for (const [e, n, h, kind] of relief) {
  if (e < -744888 || e > -744877 || n < -1043294 || n > -1043285) continue;
  const p = ground(e, n);
  if (p.osm >= 0 || p.ruian >= 0) continue;
  assert.equal(kind, 8);
  const dtm = cell(bare, e, n);
  transect.push({ ...p, h, dtm, dtmMinusPoint: dtm.h - h, renderedMinusPoint: p.rendered - h });
}
assert.equal(transect.length, 33);
const report = { limits, eave, wallBottom, sourceFoot, controls, rim, northCloud, pairs, foot, front, transect };
console.log(JSON.stringify(report, (_, v) => {
  if (typeof v !== 'number') return v;
  assert.ok(Number.isFinite(v));
  return round(v);
}, 2));
