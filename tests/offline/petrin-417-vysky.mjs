// Část #550. Vstupy mimo git a význam řezů: docs/IPR-PETRIN-417-VYSKY.md.
// Datový podklad © IPR Praha, © ČÚZK (CC BY 4.0), © přispěvatelé OpenStreetMap (ODbL).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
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

const root = process.env.PETRIN_417;
assert.ok(root, 'PETRIN_417 musí ukazovat na připravené vstupy mimo git.');
const osm = 30029078, ipr = 87856;
const box = [-744419, -1043492, -744391, -1043464];
const [west, south, east, north] = box;
const round = x => Math.round(x * 1000) / 1000;
const span = xs => [Math.min(...xs), Math.max(...xs)];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function checked(path, hash) {
  const bytes = readFileSync(path);
  assert.equal(digest(bytes), hash, 'Nesouhlasí SHA-256: ' + path);
  return bytes;
}
function csv(file, hash, rows, cols) {
  const lines = checked(join(root, file), hash).toString().trimEnd().split('\n');
  assert.equal(lines.length, rows);
  return lines.map(line => {
    const values = line.split(',').map(Number);
    assert.ok(values.length === cols && values.every(Number.isFinite));
    return values;
  });
}

// S-JTSK E,N v metrech. U DSM řádek 0 na severu, nikoli u jižní hrany.
const dsm = csv('dsm.csv', 'e179f28ede7ee2822f98ba522749ede9bef73eee19ffd871a3cd4f5b59e338fa', 28, 28);
const laserHash = '2fe4a7484d8c7fb12d581ab618d6977c4d2f6c5c1a0459dbd1c90c9a89b35ca1';
const laser = csv('PRAH71.laz.csv', laserHash, 183, 5);
const identify = csv('identify.csv', 'ea19b09a6323bda96626094877575626c02f20ab1cafebe67c418c92279beb5d', 8, 5);
const ok = csv('ok/PRAH71.laz.csv', 'c57a9ae12d77137460707c8b8e64b02e51d28b31844d4cfccf964e5c30c28893', 19600, 9);
function cell(e, n) {
  assert.ok(e >= west && e < east && n <= north && n > south, 'Mimo výřez EPSG:5514.');
  const i = Math.floor(north - n), j = Math.floor(e - west);
  const h = dsm[i][j];
  assert.ok(h > 270 && h < 320, 'Chybějící nebo neplatná výška DSM.');
  return [west + j + 0.5, north - i - 0.5, h];
}
for (const [points, time] of [[laser, -29425600], [ok, 434532730]]) {
  for (const [e, n, h, , gps] of points) {
    cell(e, n);
    assert.ok(h > 270 && h < 320 && gps === time);
  }
}

// Nezávislá půdorysná kontrola. Žádné Z z RÚIAN.
const ruian = JSON.parse(checked(join(root, 'house.json'), '94d74a0a81a2d0993d32d09ee917fe2c81af13c57c2287ecb2ce58aea05f5ce7'));
assert.equal(ruian.spatialReference.latestWkid, 5514);
assert.equal(ruian.features.length, 1);
const [house] = ruian.features;
assert.deepEqual(house.attributes, { kod: 21665095, cisladomovni: '417' });
assert.equal(house.geometry.rings.length, 1);
const [footprint] = house.geometry.rings;

// Izolovaný průchod převodníkem, slot 18 jen kvůli porovnání bajtů s #634.
const sheet = join(root, 'BD3_Prah_7-1_shp.zip');
checked(sheet, '27d3a01358d346523d7884b7d11063a923ab10f6445baf9ce5dae1c27a7c682f');
const data = (file, hash) => checked(new URL('../../public/data/' + file, import.meta.url), hash);
const terrain = decodeTerrain(data('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const datum = terrain.waterLevelAsl;
assert.ok(Math.abs(datum - 185.1) < 0.0001);
const [object] = prepareObjects(readShapeArchive(sheet, 'BD3_Prah71', box).filter(f => f.id === ipr), datum);
assert.deepEqual(object.dates, ['200908']);
assert.deepEqual(object.invalid, []);
const tiles = encodeTiles([{ ...object, slot: 18 }]);
assert.deepEqual(tiles.map(t => t.file), ['t_-4_1.bin']);
const [{ bytes }] = tiles;
assert.equal(digest(bytes), '1f0e80cef6b203fd6a03539eeb75319dd1cb9cb99bbeee8a9d3896da4f28d017');
const tile = decodeTile(data('world/t_-4_1.bin', '33211cfd5bbee48ecfd694c78c0256a81d04065379d667eca7cc03f1e7df72f9'));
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
const iprRoof = fitIprRoof(rec, decodeIprTile(buffer, tx, tz).get(18), base);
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
  assert.equal(faces.length, 20);
  return faces;
}
const source = object.faces.map(f => f.points.map(project));
const near = surface(buildTileGeometry([info], isHiddenBuilding));
const far = surface(buildLodGeometry([block], height, true, new Map([[osm, info]])));
const models = [source, near, far];
const limits = models.map(m => span(m.flat().map(p => p.y)));
const eave = datum + iprRoof.eave;
assert.deepEqual(limits.map(pair => pair.map(round)), [[288.054, 289.899], [288.1, 289.9], [288.099, 289.9]]);
function at(model, e, n) {
  const ray = new Ray(new Vector3(e, 500, n), new Vector3(0, -1, 0));
  const hits = model.map(t => ray.intersectTriangle(...t, false, new Vector3())?.y).filter(Number.isFinite);
  return hits.length ? Math.max(...hits) : null;
}

// Příčný řez kolmo na hřeben zdroje, kladně k SV. Přesné průsečíky s hranami,
// nikoli pochod pravidelným krokem, který by mohl minout hřeben nebo krátký doplněk.
const ridge = source.flat().filter(p => p.y === limits[0][1]).sort((a, b) => a.x - b.x);
const axis = ridge.at(-1).clone().sub(ridge[0]).normalize();
function section(model, e, n) {
  const along = p => (p.x - e) * axis.x + (p.z - n) * axis.z;
  const cuts = [];
  for (const t of model) for (let i = 0; i < 3; i++) {
    const a = t[i], b = t[(i + 1) % 3], u = along(a), v = along(b);
    if ((u < 0) === (v < 0)) continue;
    const p = a.clone().lerp(b, u / (u - v));
    cuts.push({ d: (p.z - n) * axis.x - (p.x - e) * axis.z, h: p.y, dsm: cell(p.x, p.z) });
  }
  cuts.sort((a, b) => a.d - b.d);
  assert.ok(cuts[0]?.d < 0 && cuts.at(-1).d > 0);
  return [cuts[0], cuts.reduce((a, b) => a.h > b.h ? a : b), cuts.at(-1)];
}
function spring(e, n) {
  const [x, z, h] = cell(e, n);
  const bounds = [x - 0.5, z - 0.5, x + 0.5, z + 0.5];
  const comparisons = models.map(model => {
    const center = at(model, x, z);
    const triangles = model.flatMap(t => clipTriangle(t.map(p => p.toArray()), bounds));
    const range = triangles.length ? span(triangles.flat().map(p => p[1])) : null;
    return { center, range, delta: center === null ? null : h - center };
  });
  return { e: x, n: z, h, offset: Math.hypot(e - x, n - z), models: comparisons };
}

// Třída 6 DMP OK vychází z polygonu. Barevný poměr slouží jen k odhalení
// podezření na vegetaci, nikoliv k výběru podle očekávané výšky.
const contrast = ([, , , , , red, , , nir]) => (nir - red) / (nir + red);
function vicinity(points, e, n, radius) {
  const around = points.filter(([x, z]) => Math.hypot(x - e, z - n) <= radius);
  assert.ok(around.length);
  const result = { count: around.length, classes: [...new Set(around.map(p => p[3]))], h: span(around.map(p => p[2])) };
  if (points === ok) {
    result.contrast = span(around.map(contrast));
    result.residuals = models.map(model => {
      const differences = around.map(([x, z, h]) => {
        const y = at(model, x, z);
        assert.ok(Number.isFinite(y));
        return h - y;
      });
      return { range: span(differences), rms: Math.hypot(...differences) / Math.sqrt(differences.length) };
    });
  }
  return result;
}
const laserInside = laser.filter(([e, n]) => at(source, e, n) !== null);
assert.equal(laserInside.length, 20);
assert.ok(laserInside.every(p => p[3] === 5));

// Dotazy z #634, kontrola polohy a obou referenčních systémů u obou služeb.
function reading([e, n, horizontal, vertical, value], point) {
  assert.deepEqual([horizontal, vertical], [5514, 8357], 'Nesouhlasí CRS.');
  assert.deepEqual([e, n], point, 'Jiný bod identify.');
  return value;
}
const probes = identify.slice(0, 4).map((row, i) => {
  const [e, n] = row;
  const dmp1g = reading(row, [e, n]), dmpOK = reading(identify[i + 4], [e, n]);
  const reference = [288.871, 288.760, 289.300, 289.430][i];
  const [x, , z] = iprToLocal([e, n, reference], datum);
  const back = project([x, reference - datum, z]);
  assert.ok(Math.hypot(e - back.x, n - back.z) < 0.001);
  const levels = models.map(m => at(m, e, n));
  assert.ok(levels.every(Number.isFinite) && Math.abs(levels[1] - reference) < 0.001);
  return {
    id: 'ABCD'[i], e, n, x, z, levels, dmp1g, dmpOK, delta1g: dmp1g - levels[1], deltaOK: dmpOK - levels[1],
    laser: vicinity(laser, e, n, 2), ok: vicinity(ok, e, n, 0.4), spring: spring(e, n),
    sections: models.map(model => section(model, e, n)),
  };
});

// Všech devět buněk včetně okolí hrany, bez výběru podle očekávané výšky.
// U B okno směrem k viditelným taškám na SZ, u D symetricky kolem jeho buňky.
function windowAt(e, n) {
  return [1, 0, -1].flatMap(dn => [-1, 0, 1].map(de => spring(e + de, n + dn)));
}
const windows = { B: windowAt(-744408.5, -1043477.5), D: windowAt(-744404.5, -1043480.5) };

assert.equal(round(eave), 288.099);
assert.deepEqual(probes.map(p => round(p.spring.h)), [289.111, 290.315, 290.287, 289.941]);
for (const p of probes) {
  assert.ok(inRing([p.e, p.n], footprint) && inRing([p.spring.e, p.spring.n], footprint));
  assert.deepEqual(p.ok.classes, [6]);
  assert.deepEqual(p.laser.classes, [5]);
  assert.deepEqual(p.sections.map(s => round(s[1].h)), [289.899, 289.9, 289.9]);
  assert.ok(Math.abs(p.levels[1] - p.levels[2]) < 0.003);
  for (const [j, cut] of p.sections[1].entries()) {
    const farCut = p.sections[2][j];
    assert.ok(Math.abs(cut.d - farCut.d) < 0.001 && Math.abs(cut.h - farCut.h) < 0.005);
  }
  if (p.id === 'B' || p.id === 'D') {
    assert.ok(p.ok.contrast[0] > 0.39 && p.deltaOK > 12);
    assert.ok(p.spring.models.every(m => m.range && p.spring.h > m.range[1]));
  } else {
    assert.ok(p.ok.contrast[1] < 0.21 && Math.abs(p.deltaOK) < 0.14);
  }
}

// Záměna obou stejně pojmenovaných LAZ, elipsoidické výšky, chybné pořadí,
// prohození os, opačná znaménka, chybná dlaždice a dotaz mimo střechu.
assert.throws(() => checked(join(root, 'ok/PRAH71.laz.csv'), laserHash), /SHA-256/);
const { e, n } = probes[0];
assert.throws(() => reading([e, n, 5514, 4979, 330], [e, n]), /CRS/);
assert.throws(() => reading(identify[1], [e, n]), /Jiný bod/);
assert.throws(() => cell(n, e), /EPSG/);
assert.throws(() => cell(-e, -n), /EPSG/);
assert.throws(() => decodeIprTile(buffer, tx + 1, tz), /hlavička/);
assert.equal(at(near, west, north), null);
console.log(JSON.stringify({ osm, ipr, limits, eave, laserInside: laserInside.length, probes, windows },
  (_, v) => {
    if (typeof v !== 'number') return v;
    assert.ok(Number.isFinite(v));
    return round(v);
  }, 2));
