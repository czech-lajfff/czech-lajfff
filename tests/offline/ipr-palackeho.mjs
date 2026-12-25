// Po dvou převodech v oddělené kopii, viz docs/IPR-REVIZE-PALACKEHO.md.
// Datový podklad © IPR Praha (CC BY 4.0), © přispěvatelé OpenStreetMap (ODbL), © ČÚZK (CC BY 4.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import polygon from 'polygon-clipping';
import { Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { candidates, rejected } from '../../tools/ipr-3d/candidates/p1-vaclavske.mjs';
import { heights, hits, inspectRoof, triangles } from '../../tools/ipr-3d/check-palackeho.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const { IPR_DIR, IPR_MC, IPR_SHEETS } = process.env;
assert.ok(IPR_DIR && IPR_MC && IPR_SHEETS, 'Zadejte IPR_DIR, IPR_MC a IPR_SHEETS.');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => readFileSync(join('public/data', file));
const trial = file => readFileSync(join(IPR_DIR, file));
const file = 't_0_1.bin';
assert.equal(worldPipelineHash().pipelineHash, 'dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612');
const issued = readdirSync('public/data/ipr-3d');
assert.ok(!issued.includes(file), 'Spouštějte nad původní hrou.');
for (const name of issued.filter(n => n.endsWith('.bin'))) assert.ok(read('ipr-3d/' + name).equals(trial(name)), name);
const size = (names, load) => names.reduce((s, n) => s + gzipSync(load(n), { level: 9 }).length, 0);
const bytes = size(readdirSync(IPR_DIR), trial);
assert.ok(bytes <= 48 * 1024 && size([file], trial) <= 16 * 1024);
console.log('gzip', size(issued, n => read('ipr-3d/' + n)), bytes);
const manifest = JSON.parse(trial('manifest.json'));
const links = JSON.parse(trial('osm-links.json'));
assert.equal(sha(read('terrain.bin')), manifest.terrainSha256);
assert.equal(sha(read('world/' + file)), links.sources['world/' + file]);
assert.equal(sha(trial(file)), manifest.tiles.find(t => t.file === file).sha256);
const [{ id, iprId }] = candidates;
const court = 378788355;
const slots = manifest.objects.filter(o => o.id === iprId);
assert.equal(slots.length, 1);
const decoded = decodeIprTile(Uint8Array.from(trial(file)).buffer, 0, 1);
const bindings = bindIprBuildingTile(decoded, new Map([[slots[0].slot, id]]), links.buildings);
assert.deepEqual([...bindings.keys()], [id]);
assert.deepEqual([...decoded.keys()], [slots[0].slot]);

const terrain = decodeTerrain(read('terrain.bin'));
const tile = decodeTile(read('world/' + file));
const lod = decodeLod(read('world/lod.bin')).tiles.find(t => !t.tx && t.tz === 1);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]);
const outline = b => [[b.p, ...(b.holes ?? [])].map(p => asPolygon(pairs(p))[0][0])];
const height = (x, z) => sampleHeight(terrain, x, z);
function levels(rec) {
  const values = pairs(rec.p).map(([x, z]) => height(x, z));
  return { rec, base: Math.min(...values), top: Math.max(...values) + rec.h };
}
const rec = tile.buildings.find(b => b.id === id);
const yard = tile.buildings.find(b => b.id === court);
assert.equal((await fileDigest(IPR_MC)).sha256, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const feature = JSON.parse(readFileSync(IPR_MC)).features.find(f => f.properties.kod_mc === 500054);
const mc = feature.geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const catalog = JSON.parse(readFileSync('tools/ipr-3d/inventory-snapshot.json'));
const source = [];
for (const sheet of ['57-1', '56-1', '57-2', '56-2']) {
  const { name, bytes, sha256 } = catalog.sheets.find(s => s.sheet === sheet);
  const archive = join(IPR_SHEETS, name + '.zip');
  assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
  source.push(...readShapeArchive(archive, 'BD3_Prah' + sheet[1] + sheet[3], krovakBounds([-200, 300, 700, 1200])));
}
// Není v témže zdrojovém objektu ještě deska nad dvorem, kterou osazení ořízne?
const parts = source.filter(o => o.id === iprId);
for (const [type, count] of [['Strecha', 4], ['Stena', 29], ['Zakladova deska', 3]]) {
  const subset = parts.filter(o => o.type === type);
  assert.equal(subset.length, count);
  if (type === 'Stena') continue;
  for (const { rings } of subset) {
    const shape = rings.map(r => r.map(p => {
      const [x, , z] = iprToLocal(p, terrain.waterLevelAsl);
      return [x, z];
    }));
    assert.equal(multiArea(polygon.intersection(shape, outline(yard))), 0);
  }
}
const objects = prepareObjects(source, terrain.waterLevelAsl);
// Stejný lem jako v p1-vaclavske, index záznamu místo potenciálně nejednoznačného OSM ID.
const local = [], targets = [];
for (const name of readdirSync('public/data/world').filter(n => /^t_.*\.bin$/.test(n)).sort()) {
  for (const b of decodeTile(read('world/' + name)).buildings) {
    const points = pairs(b.p);
    if ([[-100, 600], [400, 1100]].some(([lo, hi], axis) =>
      points.every(p => p[axis] < lo) || points.every(p => p[axis] > hi))) continue;
    if (name === file) {
      const center = [0, 1].map(axis => {
        const c = points.map(p => p[axis]);
        return (Math.min(...c) + Math.max(...c)) / 2;
      });
      if (inRing(center, mc[0]) && !mc.slice(1).some(r => inRing(center, r))) targets.push(local.length);
    }
    local.push(b);
  }
}
const records = local.map((b, i) => ({ ...b, id: i + 1, slot: i + 1 }));
const rows = matchBuildings(records, objects, records);
const accepted = new Map(acceptedObjects(rows, objects).map(o => [o.slot, o]));
assert.equal(targets.length, 281);
assert.equal(targets.filter(i => rows[i].status === 'accepted').length, 183);
assert.equal(targets.filter(i => isHiddenBuilding(local[i])).length, 0);
const select = osm => {
  const matches = rows.filter(r => local[r.slot - 1].id === osm);
  assert.equal(matches.length, 1);
  return matches[0];
};
assert.equal(select(court).status, 'rejected');
console.log('dvorní', select(court).candidates[0], 'lem', local.length, objects.length);
const passages = decodeBase(read('world/base.bin')).passages.filter(isBuildingPassage);
const planner = passagePlanner(passages, height);
const passage = b => planner([b.p, ...(b.holes ?? [])]);
assert.ok(!passage(rec) && !passage(yard));
assert.ok([72340772, 73532132].every(id => passages.some(p => p.id === id)));
for (const osm of [27909228, 29376002, 73532129]) {
  const b = tile.buildings.find(b => b.id === osm);
  assert.ok(passage(b)?.walls.length && !isHiddenBuilding(b), 'Chybí průchod ' + osm);
}
for (const osm of [id, court, 27909619, 27909621, ...rejected.map(b => b.id)]) {
  for (const t of [tile, lod]) {
    const b = t.buildings.find(b => b.id === osm);
    assert.ok(b && !isHiddenBuilding(b), 'Skrytá nebo chybějící část ' + osm);
    assert.equal(multiArea(polygon.difference(outline(b), mc)), 0);
  }
}
function build(b, iprRoof) {
  const info = { ...levels(b), iprRoof };
  const block = lod.buildings.find(r => r.id === b.id);
  const { base, top } = levels(block);
  const far = { b: { ...block, h: top - base }, base, tx: 0, tz: 1 };
  return [buildTileGeometry([info], isHiddenBuilding),
    buildLodGeometry([far], height, true, iprRoof && new Map([[b.id, info]]))];
}

const probes = new Map();
for (const candidate of [...candidates, ...rejected]) {
  const row = select(candidate.id);
  const object = accepted.get(row.slot);
  assert.equal(object.id, candidate.iprId);
  assert.equal(multiArea(polygon.difference(object.footprint, mc)), 0);
  const b = local[row.slot - 1], { base, top } = levels(b);
  const rawRoof = fitIprRoof(b, object.faces, base);
  assert.ok(rawRoof);
  const tiles = encodeTiles([object]);
  assert.deepEqual(tiles.map(t => t.file), [file]);
  const faces = decodeIprTile(Uint8Array.from(tiles[0].bytes).buffer, 0, 1).get(row.slot);
  const roof = fitIprRoof(b, faces, base);
  assert.ok(roof);
  const meshes = build(b, roof);
  probes.set(b.id, meshes);
  if (b.id === id) {
    assert.deepEqual(faces, bindings.get(id));
    assert.deepEqual(object.invalid, []);
    assert.equal(faces.length, 28);
    assert.ok(faces.every(f => f.kind === 1));
    console.log('Průmět IPR a průnik s OSM', multiArea(object.footprint),
      multiArea(polygon.intersection(object.footprint, outline(b))));
    assert.ok(roof.seamWidth < 1 && Math.abs(roof.eave - top) < 1);
    assert.equal(roof.details.length, 0);
    for (const steps of [roof.risers, roof.farRisers]) {
      assert.equal(steps.length, 13);
      assert.equal(steps.filter(s => s.a[1] === s.lowA && s.b[1] > s.lowB).length, 2);
    }
    const raw = triangles(build(b, rawRoof)[0]);
    const measured = meshes.map(triangles);
    for (const [e, n] of [[-742739.05, -1043743.24], [-742745.12, -1043740.85], [-742746.14, -1043747.19]]) {
      const [x, , z] = iprToLocal([e, n, 200], terrain.waterLevelAsl);
      console.log('Bpv', e, n, [raw, ...measured].map(f => heights(f, x, z).map(y => y + terrain.waterLevelAsl)));
    }
    for (let x = 159; x <= 163; x += .5) {
      const profile = [raw, ...measured].map(f => heights(f, x, 718).map(y => y + terrain.waterLevelAsl));
      for (const levels of profile) {
        assert.equal(levels.length, 1);
        assert.ok(Math.abs(levels[0] - (x <= 161 ? 218.7 : 222.2)) < .02);
      }
      console.log('z=718', x, profile);
    }
  }
  console.log(b.id, row.candidates[0].iou, roof.eave - top, roof.seamWidth);
  for (const [level, mesh] of meshes.entries()) {
    const result = inspectRoof(mesh, outline(b), roof.eave, level);
    console.log(level, JSON.stringify(result));
    // Zachytit právě známý neúspěch sondy, nikoli povolit obecnou výjimku pro celý dům.
    assert.deepEqual(result.anomalies.map(({ center, sign }) => [...center.map(v => +v.toFixed(4)), sign]),
      b.id === 27909145 ? [[115.0012, 20.7, 615.3911, -1]] : []);
    if (b.id === id) {
      assert.equal(result.walls, 59);
      assert.equal(result.top, level ? 43 : 49);
    }
  }
}

// Výběr nesmí spustit úpravu cizího LOD1 podle zdánlivé společné hrany.
assert.equal(collectIprLodNeighbours(tile.buildings, [rec]).size, 0);
const street = probes.get(id), rear = build(yard).map(triangles);
for (const [i, mesh] of street.entries()) {
  const front = triangles(mesh);
  console.log('LOD', i, 'pozice', sha(mesh.position), 'indexy', sha(mesh.index));
  for (const [j, other] of rear.entries()) {
    const faces = [...front, ...other];
    // Pět podélných řezů rozložených po šířce mezery. Tři výšky nad zemí.
    const widths = [];
    for (const offset of [-4, -2, 0, 2, 4]) for (const y of [14, 23, 28]) {
      const p = new Vector3(170.5 + .87 * offset, y, 704.5 + .49 * offset);
      assert.deepEqual(heights(faces, p.x, p.z), [], 'Zastřešení dvora');
      const ranges = [-1, 1].map(s => {
        const d = new Vector3(-.49 * s, 0, .87 * s).normalize();
        const face = s === 1 ? front : other;
        return Math.min(...hits(face, p, d).map(q => q.distanceTo(p)));
      });
      assert.ok(ranges.every(r => r > 2.4 && r < 3), 'Chybí průčelí nebo je sevřený dvůr: ' + ranges);
      widths.push(ranges[0] + ranges[1]);
    }
    console.log('Řezy', i, j, Math.min(...widths), Math.max(...widths));
  }
}
for (const osm of [27909619, 27909621, court]) {
  for (const t of [tile, lod]) {
    const neighbour = t.buildings.find(b => b.id === osm);
    const overlap = multiArea(polygon.intersection(outline(rec), outline(neighbour)));
    console.log('Styk', osm, Number(t === lod), overlap, levels(neighbour).top);
    if (osm === court) assert.equal(overlap, 0);
  }
}

// Nezávislé výdeje ČÚZK, ne interpolace identify. Uvnitř střech jen třída 6,
// bez výběru podle požadované výšky. Ve dvoře všechny třídy.
function summary(values) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  return [values.length, ...[0, .1, .5, .9, 1].map(q => +values[Math.floor(q * (values.length - 1))].toFixed(3))];
}

function pointChecks(dir) {
  const shape = readFileSync(join(dir, 'ruian.json'));
  assert.equal(sha(shape), '7d12187bd3c9acb6ed435acf25dd87bf212cf0658669edbe0abef45e210642fb');
  const ruian = JSON.parse(shape).features[0].geometry.coordinates.map(r => r.map(([e, n]) => {
    const [x, , z] = iprToLocal([e, n, 200], terrain.waterLevelAsl);
    return [x, z];
  }));
  for (const b of [rec, yard]) {
    const area = outline(b);
    console.log('RÚIAN', b.id, multiArea(polygon.intersection(area, ruian)), multiArea(area));
  }
  const sources = [
    ['PRAH71.laz.csv', '6d7fed717e1494be391a28df66ccd399d070933196f8fa6eb5ce7cbbc1326b04'],
    ['ok/PRAH71.laz.csv', 'e736965e2a4ec4c5a181d8e85d04eaa2aa027de6ddedbdfa272761bcfcc8cb3a'],
  ];
  const surfaces = street.map(triangles), yardRing = pairs(yard.p);
  const garden = rejected.map(({ id }) => {
    const ring = pairs(tile.buildings.find(b => b.id === id).p);
    const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
    return { id, faces: triangles(probes.get(id)[0]),
      box: krovakBounds([Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]) };
  });
  const [e0, n0, e1, n1] = krovakBounds([154, 689, 182, 728]);
  for (const [file, hash] of sources) {
    const data = readFileSync(join(dir, file));
    assert.equal(sha(data), hash);
    const west = [], top = [], all = [], gap = [], courtHeights = [], band = [], deviations = [];
    const others = garden.map(() => []);
    for (const line of data.toString().trim().split('\n')) {
      const [e, n, h, kind] = line.split(',').map(Number);
      if (kind === 6) for (const [i, { faces, box: [a, b, c, d] }] of garden.entries()) {
        if (e < a || e > c || n < b || n > d) continue;
        const [x, y, z] = iprToLocal([e, n, h], terrain.waterLevelAsl);
        const surface = heights(faces, x, z)[0];
        if (surface !== undefined) others[i].push(y - surface);
      }
      if (e < e0 || e > e1 || n < n0 || n > n1) continue;
      const [x, y, z] = iprToLocal([e, n, h], terrain.waterLevelAsl);
      const u = (x - 170.5) * .87 + (z - 704.5) * .49;
      const v = (z - 704.5) * .87 - (x - 170.5) * .49;
      if (Math.abs(u) < 4 && Math.abs(v) < 2) gap.push(h);
      if (kind !== 6) continue;
      if (inRing([x, z], yardRing)) {
        courtHeights.push(h);
        const level = heights(rear[0], x, z)[0];
        assert.ok(Number.isFinite(level));
        deviations.push(y - level);
      }
      const front = heights(surfaces[0], x, z)[0];
      if (front === undefined) continue;
      const far = heights(surfaces[1], x, z)[0];
      assert.ok(Math.abs(far - front) < .001);
      all.push(y - front);
      if (Math.abs(front - 37.1) < .001) top.push(y - front);
      if (x < 162.6 && z >= 713 && z <= 721 && Math.abs(front - 33.6) < .001) {
        west.push(y - front);
        if (x >= 159 && Math.abs(z - 718) <= .5) band.push(y - front);
      }
    }
    assert.ok(band.length && courtHeights.length && gap.length);
    // Reprodukce konkrétního rozporu, nikoli tolerance pro přijetí střechy.
    if (file.startsWith('ok/')) {
      assert.equal(band.length, 49);
      assert.ok(band.every(d => d > 3.4 && d < 3.61));
    }
    console.log(file, { all: summary(all), top: summary(top), west: summary(west), band: summary(band),
      courtBpv: summary(courtHeights), courtDelta: summary(deviations), gapBpv: summary(gap),
      garden: Object.fromEntries(garden.map((g, i) => [g.id, summary(others[i])])) });
  }
}
if (process.env.IPR_LAZ) pointChecks(process.env.IPR_LAZ);
