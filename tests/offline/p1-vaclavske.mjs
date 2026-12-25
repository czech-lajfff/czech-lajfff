// Po zkušebním převodu v oddělené kopii: IPR_DIR=… npx vite-node tests/offline/p1-vaclavske.mjs
// Palackého 718: datový podklad © IPR Praha (CC BY 4.0), © přispěvatelé OpenStreetMap (ODbL).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import polygon from 'polygon-clipping';
import { batch, candidates, rejected } from '../../tools/ipr-3d/candidates/p1-vaclavske.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { matchBuildings, acceptedObjects, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { fileDigest } from '../../tools/ipr-3d/sources.mjs';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';

// Rozdíl 973603b5 → c23c7e04 (#621) pro obě LOD. A je špička na obrysu,
// B horní konec stupně, dolní leží v úrovni A. Pořadí A → dolní B → horní B.
const wedges = [
  { a: [159.8102993465, 33.6, 713.5647834677], b: [160.2, 37.1, 712.9] },
  { a: [171.0997116492, 33.8, 708.0205478665], b: [170.9, 37.1, 708.4] },
];

// Cyklický posun indexů líc nemění, záměna dvou vrcholů ano.
function faceKey([a, b, c]) {
  return [[a, b, c], [b, c, a], [c, a, b]].map(t => JSON.stringify(t)).sort()[0];
}

function checkRisers(risers) {
  assert.equal(risers.length, 11 + wedges.length);
  const tips = risers.filter(s => s.a[1] === s.lowA);
  assert.equal(tips.length, wedges.length, 'Chybný počet nulových konců A.');
  const close = (u, v) => Math.abs(u - v) < 1e-6;
  for (const { a, b } of wedges) {
    const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
    const matches = tips.filter(s => a.every((v, i) => close(v, s.a[i])) && b.every((v, i) => close(v, s.b[i])) &&
      s.b[1] > s.lowB && close(s.lowB, a[1]) && close(s.nx, -dz / length) && close(s.nz, dx / length));
    assert.equal(matches.length, 1, `Chybný styk u špičky ${a}.`);
  }
  return tips;
}

// Směr normály v atributu nestačí: při nulové výšce jednoho konce štítu
// může mít druhý trojúhelník čtyřúhelníku opačné pořadí indexů.
function checkSides(mesh, surface, eave) {
  const planes = surface.map(t => t.map(p => new Vector3(...p)));
  const sides = [];
  for (let i = 0; i < mesh.index.length; i += 3) {
    const n = new Vector3().fromArray(mesh.normal, 3 * mesh.index[i]);
    if (Math.abs(n.y) > 0.001) continue;
    const tri = Array.from(mesh.index.subarray(i, i + 3), j => new Vector3().fromArray(mesh.position, j * 3));
    if (tri.some(p => p.y < eave - 1e-4)) continue;
    const [a, b, c] = tri;
    assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).length() >= 1e-6, 'Nulový svislý líc.');
    const mid = a.clone().add(b).add(c).divideScalar(3);
    for (const sign of [1, -1]) {
      const origin = mid.clone().addScaledVector(n, sign * 0.002);
      const ray = new Ray(origin, n.clone().multiplyScalar(-sign));
      assert.equal(!!ray.intersectTriangle(a, b, c, true, new Vector3()), sign === 1,
        `Obrácený líc v bodě ${mid.toArray()}`);
      // Za lícem musí být vyšší deska, před ním nižší deska nebo volno.
      const down = new Ray(origin.clone().setY(100), new Vector3(0, -1, 0));
      const high = planes.some(t => down.intersectTriangle(...t, true, new Vector3())?.y > mid.y);
      assert.equal(high, sign === -1, `Chybná strana styku v bodě ${mid.toArray()}`);
    }
    sides.push({ offset: i, key: faceKey(tri.map(p => p.toArray())) });
  }
  const added = wedges.map(({ a, b }) => {
    const key = faceKey([a, [b[0], a[1], b[2]], b].map(p => p.map(Math.fround)));
    const matches = sides.filter(s => s.key === key);
    assert.equal(matches.length, 1, `Očekáván právě jeden líc klínu u ${a}.`);
    return matches[0];
  });
  const original = sides.filter(s => !added.includes(s));
  assert.equal(original.length, 57, 'Počet původních líců před #621.');
  // Otisk všech 57 orientovaných trojic Float32 v 973603b5, nezávislý na pořadí líců.
  const hash = createHash('sha256').update(original.map(s => s.key).sort().join('\n')).digest('hex');
  assert.equal(hash, 'e80d60acf1e2231bf86c9f12a92add1e7d120613626e9ce7e0ce0506dfa130fa',
    'Změna původních líců před #621.');
  return { added, original };
}

function checkRegressions(mesh, surface, eave, risers) {
  const [first, second] = checkRisers(risers);
  const swapped = risers.map(s => s === first ? { ...s, b: second.b } : s === second ? { ...s, b: first.b } : s);
  assert.throws(() => checkRisers(swapped), /Chybný styk/);
  assert.throws(() => checkRisers(risers.map(s => s === first ? { ...s, lowA: s.lowA - 0.01 } : s)),
    /nulových konců/);

  const { added, original } = checkSides(mesh, surface, eave);
  // Měníme jen kopii skutečných indexů. Náhrada jiným platným lícem zachová
  // počet i průniky paprsků, ale nesmí obejít kontrolu totožnosti.
  function replace({ offset }, replacement) {
    const index = mesh.index.slice();
    index.set(replacement, offset);
    checkSides({ ...mesh, index }, surface, eave);
  }
  const indices = ({ offset }) => mesh.index.slice(offset, offset + 3);
  for (const [i, side] of added.entries()) {
    const index = mesh.index.filter((_, j) => j < side.offset || j >= side.offset + 3);
    assert.throws(() => checkSides({ ...mesh, index }, surface, eave), /jeden líc klínu/);
    const [a, b, c] = indices(side);
    assert.throws(() => replace(side, [a, c, b]), /Obrácený líc/);
    assert.throws(() => replace(side, indices(added[1 - i])), /jeden líc klínu/);
  }
  assert.throws(() => replace(original[0], indices(original[1])), /Změna původních líců/);
}

const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const levels = rec => {
  const heights = pairs(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  return { base: Math.min(...heights), top: Math.max(...heights) + rec.h };
};
const areaError = (surface, area) => Math.abs(surface.reduce((sum, t) => sum + roofNormal(t)[1] / 2, 0) - area);

const dir = process.env.IPR_DIR;
assert.ok(dir, 'IPR_DIR musí ukazovat na výsledek zkušebního převodu.');
const data = new URL('../../public/data/', import.meta.url);
const read = file => readFileSync(new URL(file, data));
const [tx, tz] = batch.tile;
const file = tileFile(tx, tz);
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
const links = JSON.parse(readFileSync(join(dir, 'osm-links.json')));
const path = join(dir, file);
assert.equal((await fileDigest(path)).sha256, manifest.tiles.find(t => t.file === file)?.sha256);
assert.equal((await fileDigest(new URL('world/' + file, data))).sha256, links.sources['world/' + file]);
assert.equal((await fileDigest(new URL('terrain.bin', data))).sha256, manifest.terrainSha256);
const decoded = decodeIprTile(Uint8Array.from(readFileSync(path)).buffer, tx, tz);
const expected = new Map(candidates.map(({ id, iprId }) => {
  const objects = manifest.objects.filter(o => o.id === iprId);
  assert.equal(objects.length, 1, `Nejednoznačné ID IPR ${iprId}`);
  return [objects[0].slot, id];
}));
const faces = bindIprBuildingTile(decoded, expected, links.buildings);
assert.ok(faces && faces.size === candidates.length, 'Neplatné vazby zkušební dávky.');
const terrain = decodeTerrain(read('terrain.bin'));
const tile = decodeTile(read('world/' + file));
const lod = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === tx && t.tz === tz);
for (const [id, triangles] of faces) {
  const rec = tile.buildings.find(b => b.id === id);
  const b = lod.buildings.find(b => b.id === id);
  assert.ok(rec && b, `Chybí OSM ${id} v LOD0 nebo LOD1.`);
  const { base, top } = levels(rec);
  const iprRoof = fitIprRoof(rec, triangles, base);
  assert.ok(iprRoof, `Střechu OSM ${id} nelze osadit.`);
  assert.ok(iprRoof.seamWidth < 1 && Math.abs(iprRoof.eave - top) < 1);
  const info = { rec, base, top, iprRoof };
  const near = buildTileGeometry([info], () => false);
  const far = buildLodGeometry([{ b, base, tx, tz }], undefined, true, new Map([[id, info]]));
  assert.ok(near && far);
  assert.ok(!rec.holes?.length, 'Uliční část čp. 718 nemá dvůr uvnitř obrysu.');
  const footprint = asPolygon(pairs(rec.p));
  for (const [level, mesh, surface, risers] of [
    [0, near, iprRoof.near, iprRoof.risers], [1, far, iprRoof.far, iprRoof.farRisers],
  ]) {
    const projected = surface.map(t => asPolygon(t.map(([x, , z]) => [x, z])));
    const union = polygon.union(...projected);
    assert.ok(multiArea(polygon.xor(footprint, union)) < 0.01, 'Střecha nekryje obrys.');
    assert.ok(areaError(surface, multiArea(footprint)) < 0.01, 'Překryv střešních ploch.');
    assert.equal(Math.max(...surface.flat().map(p => p[1])), 39.6);
    checkRegressions(mesh, surface, iprRoof.eave, risers);
    console.error(`OSM ${id} LOD${level}: ${surface.length} trojúhelníků krytiny, 57 původních líců a 2 klíny v pořádku.`);
  }
}

// Volitelná inventura celé dlaždice. Na stdout jen odvozená skóre a rozhodnutí,
// ne geometrie ani obsah archivů. Jednotlivé části téhož OSM ID nesmějí splynout.
if (process.env.IPR_SHEETS || process.env.IPR_MC) {
  const { IPR_SHEETS, IPR_MC } = process.env;
  assert.ok(IPR_SHEETS && IPR_MC, 'K inventuře jsou třeba čtyři listy i hranice MČ.');
  assert.equal((await fileDigest(IPR_MC)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const feature = JSON.parse(readFileSync(IPR_MC)).features.find(f => f.properties.kod_mc === 500054);
  const [outer, ...holes] = feature.geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));

  const catalog = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
  const source = [], sheets = new Map();
  for (const sheet of ['57-1', '56-1', '57-2', '56-2']) {
    const { name, bytes, sha256 } = catalog.sheets.find(s => s.sheet === sheet);
    const archive = join(IPR_SHEETS, name + '.zip');
    assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
    const stem = 'BD3_Prah' + sheet[1] + sheet[3];
    for (const f of readShapeArchive(archive, stem, krovakBounds([-200, 300, 700, 1200]))) {
      if (sheets.has(f.id)) assert.equal(sheets.get(f.id), sheet);
      sheets.set(f.id, sheet);
      source.push(f);
    }
  }
  const objects = prepareObjects(source, terrain.waterLevelAsl);
  const local = [], occurrences = new Map();
  const world = new URL('world/', data);
  for (const name of readdirSync(world).filter(n => /^t_-?\d+_-?\d+\.bin$/.test(n)).sort()) {
    for (const rec of decodeTile(read('world/' + name)).buildings) {
      occurrences.set(rec.id, (occurrences.get(rec.id) ?? 0) + 1);
      const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
      const [x, z, u, v] = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
      if (x > 600 || z > 1100 || u < -100 || v < 400) continue;
      const c = [(x + u) / 2, (z + v) / 2];
      local.push({ rec, target: name === file && inRing(c, outer) && !holes.some(r => inRing(c, r)) });
    }
  }
  const records = local.map(({ rec }, i) => ({ ...rec, id: i + 1, slot: i + 1 }));
  const rows = matchBuildings(records, objects, records);
  const accepted = new Map(acceptedObjects(rows, objects).map(o => [o.slot, o]));
  function screen(rec, object) {
    const tiles = encodeTiles([object]);
    if (tiles.length !== 1 || tiles[0].file !== file) return 'Přesah dlaždice';
    const { base } = levels(rec);
    if (!fitIprRoof(rec, object.faces, base)) return 'Osazení před kvantováním';
    const decodedTile = decodeIprTile(Uint8Array.from(tiles[0].bytes).buffer, tx, tz);
    const roof = fitIprRoof(rec, decodedTile.get(object.slot), base);
    if (!roof) return 'Osazení po kvantování';
    const rings = [rec.p, ...(rec.holes ?? [])].map(p => asPolygon(pairs(p))[0][0]);
    const area = multiArea([rings]);
    if ([roof.near, roof.far].some(t => areaError(t, area) >= 0.01)) return 'Plocha';
    const exclusion = rejected.find(r => r.id === rec.id);
    if (exclusion) {
      assert.equal(object.id, exclusion.iprId);
      return exclusion.reason;
    }
    if (!faces.has(rec.id)) return 'Bez ruční kontroly';
    assert.equal(object.id, candidates.find(r => r.id === rec.id).iprId);
    assert.equal(occurrences.get(rec.id), 1);
    // Úzký výřez převodníku musí dát úplně stejné plochy jako čtyři listy.
    assert.deepEqual(decodedTile.get(object.slot), faces.get(rec.id));
    return 'K revizi';
  }
  const inventory = local.flatMap(({ rec, target }, i) => {
    if (!target) return [];
    const { status, reason, candidates: scores } = rows[i];
    const object = accepted.get(i + 1);
    return [{ id: rec.id, hidden: isHiddenBuilding(rec), sheet: sheets.get(scores[0]?.id), status, scores,
      decision: object ? screen(rec, object) : reason }];
  });
  assert.equal(inventory.length, 281);
  for (const { id, reason } of rejected) assert.equal(inventory.find(r => r.id === id)?.decision, reason);
  assert.equal(inventory.filter(r => r.status === 'accepted').length, 183);
  assert.deepEqual(inventory.filter(r => r.decision === 'K revizi').map(r => r.id), candidates.map(r => r.id));
  console.log(JSON.stringify(inventory, null, 2));
}
