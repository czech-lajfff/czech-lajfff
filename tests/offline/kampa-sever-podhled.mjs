// #550 · vite-node, bez serveru a sítě. Vstupy viz docs/IPR-KAMPA-SEVER-PODHLED.md.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import poly from 'polygon-clipping';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { routes } from '../../tools/ipr-3d/kampa.mjs';
import { asPolygon, multiArea, overlap, projectedFootprint } from '../../tools/ipr-3d/geometry.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { iprToLocal, krovakToWgs } from '../../tools/ipr-3d/projection.mjs';
import { ATTRIBUTION, fileDigest, LICENSE, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { bankAt, bankMargin, courses, ends, frame, inspect, probe, reject, sweep } from '../../tools/ipr-3d/kampa-sever-podhled.mjs';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { RiverMask } from '../../src/world/river.ts';
import { Bridges } from '../../src/world/Bridges.ts';
import { Vehicle } from '../../src/vehicles/Vehicles.ts';
import { boatBob } from '../../src/city/wind.ts';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = file => readFileSync('public/data/' + file);
const gameHashes = {};
for (const name of ['world/base.bin', 'world/t_-2_0.bin', 'terrain.bin', 'river.json', 'river-levels.json'])
  gameHashes[name] = (await fileDigest('public/data/' + name)).sha256;
const world = decodeBase(data('world/base.bin'));
const dem = decodeTerrain(data('terrain.bin'));
const water = new RiverMask(world.water, readRiver(), world.bbox);
const terrain = {
  data: dem, waterLevelAsl: dem.waterLevelAsl,
  heightAt: (x, z) => sampleHeight(dem, x, z),
  bankAt: (x, z) => sampleHeight(dem, x, z),
  waterLevelAt: (x, z) => water.levelAt(x, z),
  isWater: (x, z) => water.isWater(x, z),
};
const br = new Bridges(world, terrain);
const boat = new Vehicle('boat', 0, 0, 0, '#1f4e79');
const raw = process.argv.find(a => a.startsWith('--raw='))?.slice(6);
assert.ok(raw, 'Zadejte --raw=adresář s archivy Mosty a DTM');
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(data('world/pipeline.json')), 'Nesouhlasí otisk #509');
const route = routes().find(r => r.id === 28702005);
const { local, world: toWorld, mid } = frame(route);
const sample = probe(route, terrain, br, boat, boatBob(0));
const { level, datum, triangles, hull, rays } = sample;
const waterBpv = level + datum;
const rounded = value => JSON.stringify(value, (_, v) => typeof v === 'number' ? +v.toFixed(6) : v, 2);
for (const arg of process.argv.filter(a => a.startsWith('--check='))) {
  const result = JSON.parse(readFileSync(arg.slice(8)));
  assert.deepEqual(result.sample, JSON.parse(rounded(sample)), 'Odlišná hra');
  assert.deepEqual(result.trips.map(({ course, sign }) => [course, sign]),
    courses.flatMap(c => [[c, 1], [c, -1]]));
  assert.ok(result.trips.every(t => t.crossed && t.distance >= 17.1));
}
assert.equal(triangles.length, 2);
assert.equal(rays.length, 93);
const minimum705 = rays.reduce((a, b) => a.gap < b.gap ? a : b);
assert.deepEqual([level, datum, minimum705.gap, rays[46].gap, hull.required705, hull.radius]
  .map(v => +v.toFixed(3)), [0, 185.1, 1.17, 1.19, 3.03, 1.8]);

// Přesně daná serializace JVF 1.5.0.2. Zpracovávat po záznamech, do výstupu
// jen geometrické a kvalitativní údaje výběru, nikdy celý obsah atributů.
const layers = {
  DI: ['d175c825932993ecde46edc779b932cd7449ab3450eb63b1342681c290a9b4e5', [100037227127]],
  ZPS_OPL: ['919a9e7128f98ed92dcc9f928737755bd531dfc9d2409da026b6405e49f38c3f',
    [1000210181296, 1000210180951, 1000210180952]],
  ZPS_KR: ['ea81e0309972c40cc835c5d9e531267ef94fb3b3e21449fce4db994a23f7e776',
    [1000108423270, 1000104872924, 1000104877768, 1000104877725, 1000104951411]],
  ZPS_PB: ['3f8a60b2c113e11b317139abc4c382c5399bad50590e7938dadf410bfb48a38d',
    [100032878388, 100032878389, 100032878383, 100035766778]],
};
const records = {};
const fromJtsk = p => {
  const [x, , z] = iprToLocal(p, datum);
  return [...local([x, z]), p[2]];
};
let interiorPoints = 0;
async function readLayer(layer, [hash, ids]) {
  const file = join(raw, 'VS_CZ010_MOMC_500054_20261130_' + layer + '.jvf.zip');
  assert.equal((await fileDigest(file)).sha256, hash, 'Jiný výdej ' + layer);
  const child = spawn('unzip', ['-p', file]);
  const done = once(child, 'close');
  let tail = '', type;
  for await (const chunk of child.stdout.setEncoding('utf8')) {
    const rows = (tail + chunk).split(/<\/\w+:ZaznamObjektuRefV>/);
    tail = rows.pop();
    for (const row of rows) {
      type = row.match(/:ObjektovyTypNazev [^>]+>([^<]+)/)?.[1] ?? type;
      // Rychlý předvýběr PB: celý kontrolní obdélník leží v E = −7437xx.
      if (layer === 'ZPS_PB' && !row.includes('-7437')) continue;
      const id = Number(row.match(/<atr:ID>(\d+)/)?.[1]);
      if (!ids.includes(id) && layer !== 'ZPS_PB') continue;
      const match = row.match(/<gml:(Point|LineString|Polygon) srsName="EPSG:5514" srsDimension="3"[^>]*>([\s\S]*?)<\/gml:\1>/);
      assert.ok(match, 'Chybí geometrie 3D: ' + id);
      const lists = [...match[2].matchAll(/<gml:pos(?:List)?>([^<]+)/g)];
      assert.equal(lists.length, 1);
      const values = lists[0][1].trim().split(/\s+/).map(Number);
      assert.equal(values.length % 3, 0);
      const points = [];
      for (let i = 0; i < values.length; i += 3) {
        const p = values.slice(i, i + 3);
        if (layer === 'DI') {
          assert.equal(p[2], 0);
          // Nulová kóta DI není výška, převod jen XY.
          points.push([...local(toLocal(...krovakToWgs(p[0], p[1]))), null]);
        } else {
          const q = fromJtsk(p);
          if (layer === 'ZPS_PB' && q[0] > 2.2 && q[0] < 11.4 && Math.abs(q[1]) <= 5) interiorPoints++;
          points.push(q);
        }
      }
      if (!ids.includes(id)) continue;
      assert.ok(type && !records[id]);
      const tag = name => row.match(new RegExp('<atr:' + name + '>([^<]+)'))?.[1];
      records[id] = { layer, type, points, date: tag('DatumZmeny').slice(0, 10),
        grade: tag('TridaPresnostiVyska'), placement: tag('UrovenUmisteniObjektu(?:DI|ZPS)'),
        number: tag('EvidencniCisloObjektu'), incomplete: tag('NeuplnaData') };
    }
  }
  assert.equal((await done)[0], 0);
  for (const id of ids) assert.ok(records[id], 'Chybí ' + id);
}
for (const [layer, spec] of Object.entries(layers)) await readLayer(layer, spec);
const points = id => records[id].points;
const ring = id => points(id).map(([s, n]) => [s, n]);
assert.equal(records[100037227127].number, 'V019');
assert.equal(records[100037227127].incomplete, 'true');
assert.equal(interiorPoints, 0);
const deck = ring(1000210181296);
const banks = [ring(1000108423270).slice(0, 2).reverse(), ring(1000104872924)];
const upper = [ring(1000104877768), ring(1000104877725).slice(1)];
assert.deepEqual([...points(1000104877768), ...points(1000104877725).slice(1)],
  [100032878388, 100032878389, 100032878383, 100035766778].map(id => points(id)[0]));
function section(n) {
  const [a, b] = banks.map(line => bankAt(line, n));
  return { n, a, b, width: b - a, center: (a + b) / 2, world: [a, b].map(s => toWorld([s, n])),
    higher: upper.map(line => bankAt(line, n)) };
}
const sections = [-5, -3, 0, 3, 5].map(section);

// Plášť IPR – párujeme vrcholy přes boční stěny, ne podle pořadí normál.
const source = SOURCES.bridges;
const file = join(raw, source.file);
assert.equal((await fileDigest(file)).sha256, source.sha256);
const faces = readShapeArchive(file, 'mosty', [-743770, -1042950, -743710, -1042900])
  .filter(f => f.id === 1000480);
assert.deepEqual(faces.map(f => f.record), [12840, 12841, 12842, 12843, 12844, 12845, 12846, 12847]);
const mesh = faces.map(f => {
  assert.equal(f.date, '200908');
  assert.equal(f.rings.length, 1);
  return f.rings[0].map(p => {
    const [s, n, h] = fromJtsk(p);
    return [s, h, n];
  });
});
const top = mesh.slice(0, 2), closure = mesh.slice(-2);
const pairs = [...new Set(top.flat().map(String))].map(key => {
  const a = top.flat().find(p => String(p) === key);
  const sides = mesh.slice(2, 6).filter(side => side.some(p => String(p) === key));
  assert.equal(sides.length, 2);
  const [b] = sides[0].filter(p => p[1] < a[1] && sides[1].some(q => String(p) === String(q)));
  assert.ok(closure.flat().some(p => String(p) === String(b)));
  return { dh: a[1] - b[1], horizontal: Math.hypot(a[0] - b[0], a[2] - b[2]) };
});
assert.equal(pairs.length, 4);
const di = asPolygon(ring(100037227127));
function axisBpv(pair, s) {
  const ray = new Ray(new Vector3(s, 0, 0), new Vector3(0, 1, 0));
  for (const tri of pair) {
    const hit = ray.intersectTriangle(...tri.map(p => new Vector3(...p)), false, new Vector3());
    if (hit) return hit.y;
  }
  return null;
}
const axis = [mid, route.length].map(s => ({ s, top: axisBpv(top, s), closure: axisBpv(closure, s) }));
assert.ok(Math.abs(axis[0].closure - 188.359) < 0.001 && axis[1].closure === null);
const ipr = { source, attribution: ATTRIBUTION, license: LICENSE, id: faces[0].id, date: faces[0].date,
  pairs, top, closure, axis, iouUpperDI: overlap(projectedFootprint(top), di).iou,
  iouDIandZPS: overlap(di, asPolygon(deck)).iou };

// Přesný průnik obálky s buňkami herní masky mimo tento vodní úsek.
function outsidePool(strip, caps = []) {
  const pool = water.pool(...toWorld([mid, 0]));
  const { cell, bbox } = water;
  const ring = strip.map(toWorld);
  const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
  const r = caps.length ? hull.radius : 0;
  const start = (a, base) => base + cell * Math.floor((Math.min(...a) - r - base) / cell);
  let area = 0, capHit = false;
  const cells = [];
  for (let x = start(xs, bbox.minX); x <= Math.max(...xs) + r; x += cell) {
    for (let z = start(zs, bbox.minZ); z <= Math.max(...zs) + r; z += cell) {
      if (water.pool(x + cell / 2, z + cell / 2) === pool) continue;
      for (const [a, b] of caps) {
        const dx = Math.max(0, x - a, a - x - cell), dz = Math.max(0, z - b, b - z - cell);
        if (Math.hypot(dx, dz) <= r) capHit = true;
      }
      const square = [[x, z], [x + cell, z], [x + cell, z + cell], [x, z + cell]];
      const part = multiArea(poly.intersection(asPolygon(square), asPolygon(ring)));
      if (part > 0) cells.push({ x, z, part });
      area += part;
    }
  }
  return { area, capHit, cells };
}

const ceiling = triangles.map(t => t.map(([x, y, z]) => {
  const [s, n] = local([x, z]);
  return [s, y, n];
}));
const { length: L } = route;
const [[gameOutline]] = projectedFootprint(ceiling);
assert.equal(gameOutline.length, 5);
// Celá přepážka uvnitř desky, nezávislá na vzorkování kurzů i na tvaru trasy.
const barrier = [[0, -0.1], [L, -0.1], [L, 0.1], [0, 0.1]];
const proof = inspect(barrier, barrier, ceiling, level, hull.required, true);
const upperBound = Math.max(...ceiling.flat().map(p => p[1])) - level;
assert.equal(proof.unknown, 0);
assert.ok(upperBound < hull.required705);
// Vehicles.drive navíc testuje střed a dvě posunuté kružnice proti navigationWalls.
// Stopy se překrývají: sjednocením je obdélník s kruhy na koncích.
const nav = { halfWidth: hull.radius, fore: 3.3, aft: 3.35, height: 3.4 };
const trials = courses.flatMap(course => [1, -1].map(sign => {
  const path = ends(mid, course, sign);
  const strip = sweep(path, hull);
  const game = inspect(strip, gameOutline, ceiling, level, hull.required, true);
  const iprOnly = inspect(strip, deck, closure, waterBpv, hull.required, false);
  assert.ok(game.unknown < 1e-7 && game.critical.margin < 0);
  assert.ok(iprOnly.reasons.includes('nedoložený podhled'));
  const side = bankMargin(banks, mid, course, Math.max(hull.radius, hull.halfWidth));
  const dry = outsidePool(strip).area;
  const navStrip = sweep(path, nav);
  const caps = [0, 1].map(i => toWorld(navStrip[i].map((p, j) => (p + navStrip[3 - i][j]) / 2)));
  const navDry = outsidePool(navStrip, caps);
  const reasons = reject(game, side, dry);
  assert.deepEqual(reasons, ['nedostatečná výška']);
  if (navDry.capHit || navDry.area > 0) reasons.push('navigační kruh mimo masku vody');
  const { s, n, gap } = game.critical;
  const [x, z] = toWorld([s, n]);
  return { course, sign, path, strip, outsidePoolArea: dry, navDry, bankMargin: side, reasons,
    game, criticalWorld: [x, level + gap, z], criticalBpv: waterBpv + gap, iprOnly };
}));
assert.deepEqual(trials.filter(t => t.navDry.area > 0).map(t => t.course.offset), [1, 1]);
const slope = (sections[4].center - sections[0].center) / 10;
// Kontroly na skutečných podkladech. Samotný střed uzávěru IPR by klamal.
const outside = sweep(ends(mid, { offset: L, slope: 0 }, 1), hull);
const edge = { offset: banks[0][0][0] + hull.radius - mid, slope: 0 };
const controls = {
  outside: inspect(outside, gameOutline, ceiling, level, hull.required, true),
  edgeMargin: bankMargin(banks, mid, edge, hull.radius),
  naiveCenterMargin: axis[0].closure - waterBpv - hull.required705,
};
assert.deepEqual(controls.outside.reasons, ['mimo pás']);
assert.ok(Math.abs(controls.edgeMargin) < 1e-10);
assert.ok(controls.naiveCenterMargin > 0 && trials[0].iprOnly.unknown > 1);
const report = { pipeline, gameHashes, route: { id: route.id, length: L, mid }, sample, minimum705, waterBpv, requiredBpv: waterBpv + hull.required,
  ipr, dtm: { layers, records, interiorPoints, sections, slope }, poolCell: water.cell,
  proof, upperBound, nav, trials, controls };
console.log(rounded(report));
