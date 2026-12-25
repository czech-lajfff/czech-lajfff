// npx vite-node tests/offline/jeleni-klin.mjs --raw=/…/data-raw
// Datový podklad © IPR Praha, CC BY 4.0; obrysy © přispěvatelé OpenStreetMap, ODbL 1.0.
// Pouze sondy v paměti. Původ, otisky, zkouška v prohlížeči: docs/IPR-JELENI-KLIN.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { proposeStepWedge } from '../../tools/ipr-3d/step-wedge.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const read = file => readFileSync(new URL('../../' + file, import.meta.url));
const data = file => read('public/data/' + file);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(data('terrain.bin'));
const published = JSON.parse(read('src/data/iprBuildingTiles.json'));
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(data('world/pipeline.json')));
const raw = rawDirectory(process.argv.find(a => a.startsWith('--raw='))?.slice(6));
const { sheets } = JSON.parse(read('tools/ipr-3d/inventory-snapshot.json'));
const archives = new Map();
for (const sheet of ['57-1', '56-1', '56-2']) {
  const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
  const path = join(raw, name + '.zip');
  assert.deepEqual(await fileDigest(path), { bytes, sha256 });
  archives.set(sheet, path);
}

const sub = (p, q) => p.clone().sub(q);
const normal = ([a, b, c]) => sub(b, a).cross(sub(c, a));
const edges = ts => ts.flatMap(t => t.map((a, i) => [a, t[(i + 1) % 3]]));
const here = (a, b) => a.x === b.x && a.z === b.z;
const key = t => t.flatMap(p => p.toArray()).join(',');
const up = ts => ts.filter(t => normal(t).y > 0);

// Přímý odečet indexů. Proti #603 prověřit i orientaci svislých výplní
// nad okapem podle normály uložené vykreslovačem, ne jen pořadí pozic.
function mesh(g, roof, lod) {
  assert.ok(g.position instanceof Float32Array);
  const triangles = [];
  const end = g.index.length - 3 * (lod ? roof.far.length : roof.near.length + roof.details.length);
  for (let i = 0; i < g.index.length; i += 3) {
    const t = [0, 1, 2].map(j => new Vector3().fromArray(g.position, g.index[i + j] * 3));
    const n = new Vector3().fromArray(g.normal, g.index[i] * 3);
    if (i < end && !n.y && t.every(p => p.y >= Math.fround(roof.eave))) assert.ok(normal(t).dot(n) > 0);
    triangles.push(t);
  }
  return triangles;
}

// Ze dvou stran, s vyřazováním rubu i bez něj. Krátký průstřel
// kontroluje celou geometrii domu, ne izolovaný nově přidaný trojúhelník.
function countHits(ts, point, direction) {
  const hits = [];
  for (const cull of [true, false]) for (const sign of [1, -1]) {
    const d = direction.clone().normalize().multiplyScalar(sign);
    const ray = new Ray(point.clone().addScaledVector(d, .002), d.negate());
    hits.push(ts.filter(t => ray.intersectTriangle(...t, cull, new Vector3())?.distanceTo(point) < .001).length);
  }
  return hits;
}
function shoot(ts, point, direction, expected, cover = open) {
  const hits = countHits(ts, point, direction);
  assert.deepEqual(hits, expected.map((n, i) => n + cover[i]), JSON.stringify({ point, direction, hits }));
}
const open = [0, 0, 0, 0], closed = [1, 0, 1, 1];

// Nezávisle na návrhu: na A vyhledej v indexech dvě protisměrné hrany
// se společnou špičkou a s různou výškou v druhém konci.
function checkPair(before, after) {
  const boundary = edges(up(before));
  const gaps = [];
  for (const [a, b] of boundary) for (const [c, d] of boundary) {
    if (!here(a, d) || !here(b, c)) continue;
    if (a.equals(d) && (b.y - c.y) / 2 >= .16) gaps.push([b, a, c]);
    if (b.equals(c) && (a.y - d.y) / 2 >= .16) gaps.push([b, a, d]);
  }
  assert.equal(gaps.length, 2);
  const areas = gaps.map(t => normal(t).length() / 2).sort((a, b) => a - b);
  assert.deepEqual(areas.map(x => x.toFixed(6)), ['10.721848', '17.547274']);
  const extra = after.filter(t => !before.some(u => key(t) === key(u)));
  assert.equal(extra.length, 2);
  assert.deepEqual(after.filter(t => !extra.includes(t)), before);
  const all = edges(after);
  let probes = 0, nearSlope = 0, cornerProbes = 0;
  const bisector = normal(gaps[0]).normalize().add(normal(gaps[1]).normalize()).normalize();
  const walls = ts => ts.filter(t => normal(t).y === 0);
  const oldWalls = walls(before), newWalls = walls(after);
  for (const t of gaps) {
    const [a, b, low] = t;
    const [high, tip] = here(a, low) ? [a, b] : [b, a];
    const n = normal(t).normalize(), along = sub(tip, high).setY(0).normalize();
    assert.equal(high.y - low.y, 5);
    assert.ok(extra.some(u => u.every(p => t.some(q => q.equals(p))) && normal(u).dot(n) > 0));
    // Na každé ze tří hran po Float32 přesně jeden protějšek včetně
    // společné svislice. Nikde nesmí zbýt šev, rub ani druhý líc.
    for (const [p, q] of edges([t])) {
      assert.equal(all.filter(([u, v]) => u.equals(p) && v.equals(q)).length, 1);
      assert.equal(all.filter(([u, v]) => u.equals(q) && v.equals(p)).length, 1);
    }
    // Těsně po obou stranách svislice. Ne do společného vrcholu,
    // ve kterém by průsečík mohly vrátit oba sousední trojúhelníky.
    for (const fraction of [.1, .5, .9]) {
      const centre = low.clone().lerp(high, fraction).addScaledVector(along, .00025);
      for (const dy of [-.4, .4]) {
        const d = bisector.clone().setY(dy);
        shoot(before, centre, d, open);
        shoot(after, centre, d, closed);
        cornerProbes++;
      }
    }
    for (const s of [.05, .25, .5, .75, .95]) {
      const bottom = low.clone().lerp(tip, s), top = high.clone().lerp(tip, s);
      for (const fraction of [.1, .5, .9]) {
        const point = bottom.clone().lerp(top, fraction);
        for (const tilt of [-1, 0, 1]) {
          const d = n.clone().addScaledVector(along, tilt * .7).setY(tilt * .4);
          // U špičky je v okruhu 1 mm někdy také prudký svah PR.
          // Zkontrolovat ho samostatně, nesmí se vydávat za stěnu.
          const cover = countHits(up(before), point, d);
          if (cover.some(Boolean)) {
            assert.deepEqual(cover, [0, 1, 1, 1]);
            nearSlope++;
          }
          shoot(oldWalls, point, d, open);
          shoot(newWalls, point, d, closed);
          shoot(before, point, d, open, cover);
          shoot(after, point, d, closed, cover);
          probes++;
        }
      }
      // Líc míří do nižší plochy: svislé paprsky vedle skutečného pásu.
      for (const side of [-1, 1]) {
        const ray = new Ray(top.clone().addScaledVector(n, side * .00025).setY(120), new Vector3(0, -1, 0));
        const hits = up(after).map(u => ray.intersectTriangle(...u, true, new Vector3())).filter(Boolean);
        assert.equal(hits.length, 1);
        assert.equal(hits[0].y > (top.y + bottom.y) / 2, side < 0);
      }
    }
  }
  assert.equal(nearSlope, 9);
  return { areas, probes, cornerProbes, nearSlope, before: open, after: closed };
}

function check(rec, tx, tz, faces) {
  const levels = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...levels);
  const roof = fitIprRoof(rec, faces, base);
  assert.ok(roof);
  const sides = proposeStepWedge(roof);
  const next = { ...roof, risers: [...roof.risers, ...sides], farRisers: [...roof.farRisers, ...sides] };
  assert.deepEqual(proposeStepWedge(next), []);
  const build = iprRoof => {
    const b = { rec, base, top: Math.max(...levels) + rec.h, iprRoof };
    return [buildTileGeometry([b], () => false),
      buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[rec.id, b]]))];
  };
  const after = build(next);
  const lods = build(roof).map((g, lod) => {
    const a = mesh(g, roof, lod), b = mesh(after[lod], next, lod);
    if (rec.id === 42747854) return checkPair(a, b);
    assert.deepEqual(sides, []);
    assert.deepEqual(g, after[lod]);
    if (rec.id === 30751771) shoot(b, new Vector3(680.90994, 28.9, 168.44971), new Vector3(.98058, 0, -.19612), closed);
    if (rec.id === 31518935) shoot(b, new Vector3(591.966596, 60 + 1 / 6, 1124.90068),
      new Vector3(-4.797959, 0, -.499787), closed);
    return { triangles: b.length, hash: sha(b.map(key).join(';')) };
  });
  return { id: rec.id, steps: [roof.risers.length, roof.farRisers.length], added: sides.length, lods };
}

function inspect(file, rows, bytes) {
  const { tx, tz, buildings } = decodeTile(data('world/' + file));
  const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
  assert.equal(decoded.size, rows.length);
  const houses = rows.map(({ id, slot }) => check(buildings.find(b => b.id === id), tx, tz, decoded.get(slot)));
  return { file, sha256: sha(bytes), houses };
}

function sample(sheet, bounds, tile, rows) {
  const file = tileFile(...tile);
  const stem = 'BD3_Prah' + sheet.slice(1).replace('-', '');
  const records = readShapeArchive(archives.get(sheet), stem, krovakBounds(bounds));
  const objects = prepareObjects(records, terrain.waterLevelAsl);
  const selection = rows.map(([id, iprId, slot]) => ({ id, iprId, slot }));
  const matches = matchBuildings(decodeTile(data('world/' + file)).buildings, objects, selection);
  const source = acceptedObjects(matches, objects);
  assert.equal(source.length, rows.length);
  const tiles = encodeTiles(source);
  assert.deepEqual(tiles.map(t => t.file), [file]);
  const result = inspect(file, selection, tiles[0].bytes);
  // Západní bok není změřená zeď. Zkontrolovat zvlášť, kam sahají
  // tři zdrojové stěny z rohu P (#650), ještě před IPR3 a ořezem.
  if (selection.some(r => r.iprId === 65360)) {
    const walls = records.filter(r => r.id === 65360 && r.type === 'Stena');
    result.corner = walls.flatMap(w => {
      const points = w.rings.flat().map(p => iprToLocal(p, terrain.waterLevelAsl));
      const corner = points.filter(([x, , z]) => Math.round(x * 10) === -21605 && Math.round(z * 10) === -5662);
      if (!corner.length) return [];
      return [{ record: w.record, atP: Math.max(...corner.map(p => p[1])), top: Math.max(...points.map(p => p[1])) }];
    });
    assert.deepEqual(result.corner.map(w => [w.record, w.atP.toFixed(3), w.top.toFixed(3)]), [
      [44442, '96.266', '96.313'], [44443, '96.266', '96.266'], [97466, '91.316', '91.316'],
    ]);
  }
  return result;
}
const results = [
  sample('57-1', [-2240, -660, -2010, -495], [-5, -2], [[42747854, 65360, 30], [42747855, 65359, 31], [42747847, 65356, 32]]),
  sample('57-1', [-1050, -315, -890, -140], [-2, -1], [[29169060, 74402, 101], [29169061, 74169, 102]]),
  sample('57-1', [-1750, -690, -1540, -465], [-4, -2], [[30027307, 66351, 101]]),
  sample('56-1', [590, 90, 765, 250], [1, 0], [[30751771, 83757, 30]]),
  sample('56-2', [540, 1060, 680, 1180], [1, 2], [[31518935, 99401, 100]]),
];
const released = Object.entries(published).map(([file, rows]) => inspect(file, rows, data('ipr-3d/' + file)));
console.log(JSON.stringify({ pipeline, results, released }, null, 2));
