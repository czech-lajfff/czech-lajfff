// Jen v oddělené kopii: IPR_SHEETS=…/ipr-3d npx vite-node tests/offline/altan-hranice.mjs
// Měření, nikoliv další cesta k vydání dat. Podklady viz docs/IPR-ALTAN-HRANICE.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { isSelectedIprBuilding } from '../../src/data/ipr3d';
import { decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { IprTileCache } from '../../src/world/iprTileCache';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { areas, splitSurface, inspectSurface, inspectSeam } from '../../tools/ipr-3d/fragment-seams.mjs';
import { asPolygon, multiArea, inRing } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles, QUANTIZATION } from '../../tools/ipr-3d/tiles.mjs';

const log = (label, value) => console.log(label, JSON.stringify(value));
const digest = data => createHash('sha256').update(data).digest('hex');
const read = f => readFileSync(new URL('../../public/data/' + f, import.meta.url));
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const lod = decodeLod(read('world/lod.bin'));
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const id = 1270978284, iprId = 94591, slot = 18; // pouze v paměti, jako sonda #630
const tx = -2, tz = 2, z = tz * TILE_SIZE;
const records = [tz - 1, tz].map(row => {
  const file = tileFile(tx, row);
  const bytes = read('world/' + file);
  const local = decodeTile(bytes).buildings.filter(b => b.id === id);
  const far = lod.tiles.find(t => t.tx === tx && t.tz === row).buildings.filter(b => b.id === id);
  log(file, { sha256: digest(bytes), local: local.length, far: far.length, selected: isSelectedIprBuilding(file, id) });
  return { file, local, far };
});
assert.deepEqual(records.map(r => [r.local.length, r.far.length]), [[0, 0], [1, 1]]);
const [rec] = records[1].local, [far] = records[1].far;
const footprint = asPolygon(pairs(rec.p));
function levels(b) {
  const y = pairs(b.p).map(([x, v]) => sampleHeight(terrain, x, v));
  return { base: Math.min(...y), top: Math.max(...y) + b.h };
}
const { base, top } = levels(rec), distant = levels(far);
log('Obrys', { identical: rec.p.join() === far.p.join(), vertices: rec.p.length / 2,
  area: multiArea(footprint), datum, near: levels(rec), far: distant });

const source = SOURCES.buildings;
assert.ok(process.env.IPR_SHEETS, 'Zadejte adresář IPR_SHEETS s připnutým listem 57‑1.');
const zip = join(process.env.IPR_SHEETS, source.file);
assert.deepEqual(await fileDigest(zip), { bytes: source.bytes, sha256: source.sha256 });
const raw = readShapeArchive(zip, 'BD3_Prah71', krovakBounds([-1200, 800, -300, 1700]));
const objects = prepareObjects(raw, datum);
const rows = matchBuildings([rec], objects, [{ slot, id, iprId }]);
const [object] = acceptedObjects(rows, objects);
assert.equal(object?.id, iprId);
assert.ok(object.faces.every(f => f.kind === 1));
log('Sonda vazby, nikoli nová inventura', rows);
const sourceFaces = raw.filter(o => o.id === iprId && o.type === 'Strecha');
assert.equal(sourceFaces.length, object.faces.length);
const split = object.faces.map(f => splitSurface([f.points], z));
log('Zdrojové desky', sourceFaces.map((f, i) => [f.record, ...split[i].map(side => side.length)]));
const cut = [0, 1].flatMap(i => split.flatMap(pair => pair[i].map(points => ({ kind: 1, points }))));
const tiles = encodeTiles([object]);
assert.deepEqual(tiles.map(t => t.file), records.map(r => r.file));
const parts = tiles.map((t, i) => {
  const decoded = decodeIprTile(Uint8Array.from(t.bytes).buffer, t.tx, t.tz);
  // Samotný kodek neověřuje, že dům ve světě skutečně existuje.
  const link = [{ slot, id }];
  const faces = bindIprBuildingTile(decoded, new Map([[slot, id]]), link)?.get(id);
  assert.equal(faces?.length, t.triangles);
  const local = new Map(records[i].local.map(b => [slot, b.id]));
  const border = [...new Map(faces.flatMap(f => f.points).filter(p => p[2] === z)
    .map(([x, y]) => [x, y + datum]))].sort(([x], [u]) => x - u);
  log(t.file, { sha256: digest(t.bytes), localLink: !!bindIprBuildingTile(decoded, local, link), border,
    ...areas(faces.map(f => f.points), footprint) });
  return faces;
});
const both = parts.flat();
const upward = ({ points: t }) => roofNormal(t)[1] > 0 ? t : [t[0], t[2], t[1]];
assert.deepEqual(quantize(cut, [0, 1, 2]), both);
const sourceCut = inspectSeam(...parts.map(p => p.map(upward)), footprint, z, datum);
log('Řez IPR3 před osazením', sourceCut);

function quantize(faces, axes) {
  return faces.map(({ kind, points }) => ({ kind, points: points.map(p => p.map((v, i) =>
    axes.includes(i) ? Math.round(v * QUANTIZATION) / QUANTIZATION : v)) }));
}

// Jediná měněná veličina v každé kontrole. Žádné předepsané počty vad.
function measure(label, faces) {
  const roof = fitIprRoof(rec, faces, base);
  const plates = faces.filter(f => Math.abs(roofNormal(f.points)[1]) >= 0.02);
  log(label, { input: faces.length, used: plates.length, seam: roof?.seamWidth,
    measured: areas(plates.map(f => f.points), footprint) });
  if (!roof) return null;
  assert.equal(roof.details.length + roof.risers.length + roof.farRisers.length, 0,
    'Pro střechu se stupni nestačí řez samotnou krytinou.');
  for (const [i, surface] of [roof.near, roof.far].entries()) {
    const { edges, defects, openArea } = inspectSurface(surface, datum);
    log(label + ' LOD' + i, { triangles: surface.length, edges: edges.length, defects, openArea,
      eave: roof.eave + datum, peak: Math.max(...surface.flat().map(p => p[1])) + datum,
      ...areas(surface, footprint) });
  }
  return roof;
}
const original = measure('Bez řezu', object.faces);
assert.ok(original);
measure('Pouze řez', cut);
measure('Bez řezu, dm', quantize(object.faces, [0, 1, 2]));
measure('Řez, dm XZ', quantize(cut, [0, 2]));
measure('Řez, dm Y', quantize(cut, [1]));
// Izolace zdrojové desky, ze které po řezu vznikají dva severní
// a jeden jižní trojúhelník. Ostatní zdrojové desky necháme nedělené.
const middle = sourceFaces.findIndex(f => f.record === 21249);
assert.ok(middle >= 0);
const isolated = object.faces.flatMap(({ points }, i) => i === middle ? split[i].flat() : [points]);
measure('Rozdělená jen 21249, dm', quantize(isolated.map(points => ({ kind: 1, points })), [0, 1, 2]));
measure('Obrácené pořadí dílů', [...parts[1], ...parts[0]]);
measure('Jen sever', parts[0]);
measure('Jen jih', parts[1]);
const roof = measure('IPR3 sever + jih', both);
assert.ok(roof, 'Celou střechu nelze ani diagnosticky osadit.');

// Skutečné indexované sítě. LOD1 vybírá podle vzdáleného záznamu,
// ale náhrada nese úplný blízký obrys (jako ve worldWorker).
const info = { rec, base, top, iprRoof: roof };
const list = [{ b: { ...far, h: distant.top - distant.base }, base: distant.base, tx, tz }];
const meshes = [buildTileGeometry([info], isHiddenBuilding), buildLodGeometry(list, undefined, true, new Map([[id, info]]))];
const halves = meshes.map((mesh, i) => {
  let sides = 0;
  const surface = [];
  for (let j = 0; j < mesh.index.length; j += 3) {
    const tri = Array.from(mesh.index.subarray(j, j + 3), k => new Vector3().fromArray(mesh.position, k * 3));
    if (tri.some(p => p.y < roof.eave - 1e-4)) continue;
    const n = new Vector3().fromArray(mesh.normal, 3 * mesh.index[j]);
    if (n.y > 0.001) {
      surface.push(tri.map(p => p.toArray()));
      continue;
    }
    const mid = tri[0].clone().add(tri[1]).add(tri[2]).divideScalar(3);
    for (const sign of [-1, 1]) {
      const start = mid.clone().addScaledVector(n, sign * 0.002);
      assert.equal(inRing([start.x, start.z], footprint[0][0]), sign === -1);
      const ray = new Ray(start, n.clone().multiplyScalar(-sign));
      assert.equal(!!ray.intersectTriangle(...tri, true, new Vector3()), sign === 1);
    }
    sides++;
  }
  assert.ok(sides);
  assert.deepEqual(surface, (i ? roof.far : roof.near).map(t => t.map(p => p.map(Math.fround))));
  log('Síť LOD' + i, { sides, ...areas(surface, footprint) });
  return splitSurface(surface, z);
});

// Kontrolní varianta: řez až po společném osazení v plné přesnosti.
// Jen geometrická reference, nikoli dělení ani formát výstupu převodníku.
const reference = [original.near, original.far].map(t => splitSurface(t, z));
for (const [name, pair] of [['Reference', reference], ['IPR3', halves]]) {
  for (const [i, [north]] of pair.entries()) for (const [j, [, south]] of pair.entries()) {
    const { boundary, ...report } = inspectSeam(north, south, footprint, z, datum);
    log(name + ' sever/jih ' + i + '/' + j, { ...report, length: boundary.reduce((s, b) => s + b.length, 0),
      profile: boundary.map(b => [b.state, b.from.xz[0], b.from.y, b.to.xz[0], b.to.y]) });
  }
}

// Model nezávislého výpadku vstupu v opravdové cache (ne HTTP ani běh hry).
// Odnačtení výstupní sítě je jiný případ než ztráta zdrojových desek.
for (const [lost, tile] of tiles.entries()) {
  const cache = new IprTileCache(async (_, row) => row === tile.tz ? null : parts[row - tz + 1],
    () => {}, () => {});
  for (const t of tiles) await cache.request(tx, t.tz);
  assert.equal(cache.get(tx, tile.tz), undefined);
  assert.deepEqual(cache.get(tx, tiles[1 - lost].tz), parts[1 - lost]);
  log('Výpadek ' + tile.file, cache.inspect());
  for (const [i, [north, south]] of halves.entries()) {
    log('Odnačtení ' + tile.file + ' LOD' + i, inspectSeam(lost ? north : [], lost ? [] : south, footprint, z, datum));
  }
}
