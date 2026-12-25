// Část #550. Čte zkušební výstup převodníku; registr ani data hry nemění.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { batch, candidates, excluded, probe } from '../../tools/ipr-3d/candidates/p1-jih-1.mjs';
import { inRing } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { checkIprBuildingBatch } from '../dev/lib/ipr-building-batch.mjs';

const arg = key => process.argv.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const read = name => readFileSync(new URL('../../public/data/' + name, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const before621 = process.argv.includes('--before-621');
if (arg('raw')) await inventory(arg('raw'), arg('boundary'));
else if (arg('ipr')) await inspect(arg('ipr'));
else {
  assert.ok(process.argv.some(arg => arg.startsWith('--mode=')), 'Zadejte --ipr=… nebo --mode=…');
  const views = [
    ['ulice', [562, null, 1146], [583, 55, 1136]],
    ['sever', [585, 73, 1104], [586, 61, 1132]],
    ['jih', [602, 74, 1162], [586, 61, 1132]],
    ['hranice', [495, 82, 1141], [589, 55, 1133]],
  ];
  await checkIprBuildingBatch({
    label: 'p1-jih-1', tile: batch.tile, previous: [],
    // Při 404 navštíví společný test jen první kameru. Stejná trasa i pro referenci indexů.
    views: process.argv.includes('--reference-404') ? views.slice(0, 1) : views,
    ridges: [[583.7, 64, 1135.5]],
    routes: [
      [[493, 1146.5], [500, 1147], [507, 1147.5]],
      [[569.5, 1119], [568, 1134], [567, 1149]],
    ],
    entrances: [{ osm: 6204992532, type: 'pub' }, { osm: 1806477412, type: 'restaurant' }],
  });
}

async function inspect(dir) {
  // Importy TS jen při měření přes vite-node. Prohlížečový režim běží přímo v Node.
  const { buildLodGeometry, buildTileGeometry } = await import('../../src/world/buildingGeometry');
  const { fitIprRoof } = await import('../../src/world/iprRoof');
  const { sampleHeight } = await import('../../src/world/heightfield');
  const { isHiddenBuilding } = await import('../../src/world/landmarkRules');
  const { objects, tiles, terrainSha256 } = JSON.parse(readFileSync(join(dir, 'manifest.json')));
  const links = JSON.parse(readFileSync(join(dir, 'osm-links.json')));
  const tile = tileFile(...batch.tile), file = tiles.find(t => t.file === tile);
  const bytes = Uint8Array.from(readFileSync(join(dir, tile)));
  assert.equal(sha(bytes), file.sha256);
  assert.equal(sha(read('world/' + tile)), links.sources['world/' + tile]);
  const matches = objects.filter(o => o.id === probe.iprId && file.slots.includes(o.slot));
  assert.equal(matches.length, 1);
  const selection = new Map([[matches[0].slot, probe.id]]);
  const roofs = bindIprBuildingTile(decodeIprTile(bytes.buffer, ...batch.tile), selection, links.buildings);
  assert.equal(roofs?.size, 1);
  const terrainBytes = read('terrain.bin');
  assert.equal(sha(terrainBytes), terrainSha256);
  const terrain = decodeTerrain(terrainBytes);
  const lod = decodeLod(read('world/lod.bin'));
  const height = (x, z) => sampleHeight(terrain, x, z);
  function levels({ p }) {
    const ys = Array.from({ length: p.length / 2 }, (_, i) => height(p[2 * i], p[2 * i + 1]));
    return { base: Math.min(...ys), max: Math.max(...ys) };
  }

  // Pro sousedy se obrys i kóta v lod.bin mohou lišit. Jen IPR používá v obou LOD plný obrys.
  const buildings = [];
  for (const [tx, tz, ids] of [
    [...batch.tile, [probe.id, 31518919, 31518928, 31541434, 31543003, 31543014]],
    [0, 2, [585682844, 31542988]],
    [1, 1, [31543006, 31543011]],
  ]) {
    const tile = tileFile(tx, tz);
    const near = decodeTile(read('world/' + tile)).buildings;
    const far = lod.tiles.find(t => t.tx === tx && t.tz === tz).buildings;
    for (const id of ids) {
      const rec = near.find(b => b.id === id), block = far.find(b => b.id === id);
      assert.ok(rec && block && !isHiddenBuilding(rec) && !isHiddenBuilding(block));
      const { base, max } = levels(rec);
      const iprRoof = roofs.has(id) ? fitIprRoof(rec, roofs.get(id), base) : undefined;
      const info = { rec, base, top: max + rec.h, iprRoof };
      const lod0 = buildTileGeometry([info], isHiddenBuilding);
      const l = levels(block);
      const b = { ...block, h: block.h + (l.max - l.base) };
      const lod1 = buildLodGeometry([{ b, base: l.base, tx, tz }], height, true, iprRoof ? new Map([[id, info]]) : undefined);
      assert.ok(lod0 && lod1);
      buildings.push({ rec, tile, lod0, lod1, farRec: iprRoof ? rec : block });
      if (roofs.has(id)) {
        assert.ok(iprRoof && iprRoof.seamWidth < .033);
        assert.deepEqual([iprRoof.near.length, iprRoof.far.length, iprRoof.details.length], [27, 27, 0]);
        assert.equal(inspectWalls(lod0, iprRoof.eave), before621 ? 50 : 51);
        assert.equal(inspectWalls(lod1, iprRoof.eave), before621 ? 48 : 51);
      }
    }
  }

  for (const key of ['lod0', 'lod1']) {
    const rows = partyWalls(buildings.map(b => ({ tile: b.tile, rec: key === 'lod0' ? b.rec : b.farRec, [key]: b[key] })),
      terrain.waterLevelAsl);
    const contact = rows.filter(r => r.pair.some(p => p.id === probe.id));
    assert.equal(contact.length, 1);
    assert.ok(contact[0].pair.some(p => p.id === 31518928));
    assert.ok(!contact[0].exact && Math.abs(contact[0].length - 13.744) < .001);
    // Po #659 má východní řez stejný výškový rozsah v obou LOD.
    // Mezera mezi obrysy zůstává, takže řez nedokládá uzavřenou stěnu.
    if (!before621) {
      const wall = contact[0], side = wall.pair.findIndex(p => p.id === probe.id);
      const ys = wall[key].flatMap(p => [p.from.y[side], p.to.y[side]]).filter(y => y !== null);
      assert.ok(wall[key].every(p => p.state === 'neznámý'));
      assert.ok(Math.abs(Math.min(...ys) - 245.125) < .001);
      assert.ok(Math.abs(Math.max(...ys) - 249.001) < .001);
    }
    const exact = rows.filter(r => r.exact);
    assert.equal(exact.length, key === 'lod0' ? 4 : 0);
    for (const r of exact) {
      assert.notEqual(r.pair[0].tile, r.pair[1].tile);
      assert.ok(r[key].length && r[key].every(p => p.state === 'krytý'));
    }
    for (const r of rows) {
      const parts = r[key];
      console.log(key, r.pair.map(b => b.id), r.length, r.offset, [...new Set(parts.map(p => p.state))],
        [0, 1].map(i => {
          const y = parts.flatMap(p => [p.from.y[i], p.to.y[i]]).filter(v => v !== null);
          return y.length ? [Math.min(...y), Math.max(...y)] : null;
        }));
    }
  }
}

function inspectWalls({ position, normal, index }, eave) {
  const top = [], walls = [], triangles = [];
  for (let i = 0; i < index.length; i += 3) {
    const tri = Array.from(index.subarray(i, i + 3), j => new Vector3().fromArray(position, 3 * j));
    triangles.push(tri);
    if (tri.some(p => p.y < eave - .0001)) continue;
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (n.y > 0) top.push(tri);
    else walls.push({ n, tri });
  }
  // Kontrola směru nezávislá na normále: těsně za lícem musí být vyšší střešní deska.
  function surface(p) {
    const ray = new Ray(new Vector3(p.x, 100, p.z), new Vector3(0, -1, 0));
    return Math.max(...top.map(t => ray.intersectTriangle(...t, true, new Vector3())?.y ?? -Infinity));
  }
  for (const { n, tri } of walls) {
    assert.equal(n.y, 0);
    const center = tri[0].clone().add(tri[1]).add(tri[2]).divideScalar(3);
    const side = sign => center.clone().addScaledVector(n, sign * .0001);
    const hit = sign => new Ray(side(sign), n.clone().multiplyScalar(-sign)).intersectTriangle(...tri, true, new Vector3());
    assert.ok(hit(1) && !hit(-1), 'Obrácený líc.');
    assert.ok(surface(side(1)) < center.y && surface(side(-1)) > center.y, 'Líc nemíří ven nebo k nižší desce.');
  }
  assert.equal(top.length, 27);
  // Samotný počet líců neodhalí chybějící bok. Kontrolní řez kolmo na společnou
  // hranu dvou desek u dvora, v těžišti očekávaného svislého trojúhelníku.
  const a = new Vector3(591.8, 60, 1126.5), b = new Vector3(592.299787, 60, 1121.702041);
  const c = new Vector3(a.x, 60.5, a.z);
  const mid = a.clone().add(b).add(c).divideScalar(3);
  const axis = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  const side = sign => mid.clone().addScaledVector(axis, sign * .002);
  assert.ok(surface(side(-1)) < mid.y && surface(side(1)) > mid.y);
  for (const sign of [-1, 1]) {
    const ray = new Ray(side(sign), axis.clone().multiplyScalar(-sign));
    // Na nižší straně (−1) je líc. Bez ořezu musí oba paprsky najít tutéž plochu právě jednou.
    const hits = cull => triangles.filter(tri => {
      const hit = ray.intersectTriangle(...tri, cull, new Vector3());
      return hit && hit.distanceTo(mid) < .001;
    });
    const both = hits(false);
    assert.equal(both.length, before621 ? 0 : 1, 'Počet ploch v řezu u dvora');
    assert.equal(hits(true).length, !before621 && sign === -1 ? 1 : 0, 'Orientace boku u dvora');
    if (!before621) {
      const [u, v, w] = both[0];
      const area = v.clone().sub(u).cross(w.clone().sub(u)).length() / 2;
      assert.ok(Math.abs(area - 1.206) < .001, 'Plocha uzávěru po kvantování');
    }
  }
  assert.ok(!candidates.some(b => b.id === probe.id), 'Sonda nesmí do výběru bez revize sousedů.');
  console.log(before621 ? 'Chybí bok u dvora:' : 'Uzavřený bok u dvora:', mid.toArray(), 'ověřených svislých líců:', walls.length);
  return walls.length;
}

// Širší výřez než batch: konkurenční nároky ze sousedních dlaždic a všech čtyř listů.
async function inventory(raw, boundary) {
  const { isHiddenBuilding } = await import('../../src/world/landmarkRules');
  const polygon = readFileSync(boundary);
  assert.equal(sha(polygon), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const { geometry } = JSON.parse(polygon).features.find(f => f.properties.kod_mc === 500054);
  assert.equal(geometry.type, 'Polygon');
  assert.equal(geometry.coordinates.length, 1);
  const district = geometry.coordinates[0].map(([lon, lat]) => toLocal(lat, lon));
  const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
  const bounds = krovakBounds([300, 800, 1200, 1700]);
  const faces = [];
  for (const [sheet, stem] of [
    [batch.sheet, batch.stem], ['57-2', 'BD3_Prah72'], ['56-1', 'BD3_Prah61'], ['57-1', 'BD3_Prah71'],
  ]) {
    const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
    const path = join(rawDirectory(raw), name + '.zip');
    assert.deepEqual(await fileDigest(path), { bytes, sha256 });
    faces.push(...readShapeArchive(path, stem, bounds));
  }
  const objects = prepareObjects(faces, decodeTerrain(read('terrain.bin')).waterLevelAsl);
  const records = [], ids = [], inDistrict = [];
  const target = tileFile(...batch.tile);
  for (const file of readdirSync(new URL('../../public/data/world/', import.meta.url)).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f))) {
    for (const rec of decodeTile(read('world/' + file)).buildings) {
      ids.push(rec.id);
      const xs = rec.p.filter((_, i) => !(i % 2)), zs = rec.p.filter((_, i) => i % 2);
      const a = Math.min(...xs), b = Math.min(...zs), c = Math.max(...xs), d = Math.max(...zs);
      if (c < 400 || d < 900 || a > 1100 || b > 1600) continue;
      if (file === target && inRing([(a + c) / 2, (b + d) / 2], district)) inDistrict.push(records.length);
      records.push(rec);
    }
  }
  // Rozliší i opakované ID. Jde jen o klíč měření, ne o slot registru.
  const input = records.map((rec, id) => ({ ...rec, id }));
  const matches = matchBuildings(input, objects, input);
  acceptedObjects(matches, objects);
  assert.equal(inDistrict.length, 35);
  assert.equal(inDistrict.filter(i => !matches[i].candidates.length).length, 5);
  assert.ok(inDistrict.every(i => matches[i].status !== 'ambiguous'));
  assert.equal(inDistrict.filter(i => matches[i].status === 'accepted').length, 16);
  assert.deepEqual(inDistrict.filter(i => isHiddenBuilding(records[i])).map(i => records[i].id), [483435052]);
  for (const { id, iprId } of excluded) {
    const i = inDistrict.find(i => records[i].id === id);
    assert.ok(i !== undefined);
    const match = matches[i];
    if (iprId) assert.equal(match.candidates[0]?.id, iprId);
    if (id === probe.id) {
      assert.equal(ids.filter(n => n === id).length, 1);
      assert.equal(match.status, 'accepted');
      assert.deepEqual([...new Set(faces.filter(f => f.id === iprId).map(f => f.sheet))], ['Prah62']);
    }
  }
  console.log('Obrysy OSM:', records.length, 'Objekty IPR:', objects.length);
  console.table(inDistrict.map(i => ({ osm: records[i].id, stav: matches[i].status,
    ipr: matches[i].candidates[0]?.id, iou: matches[i].candidates[0]?.iou })));
}
