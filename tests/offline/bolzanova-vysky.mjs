// Datový podklad © IPR Praha, terén, povrchy a RÚIAN © ČÚZK (CC BY 4.0).
// Obrysy a vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
// Jen místní, otiskem ověřené vstupy. Příprava: docs/IPR-BOLZANOVA-VYSKY.md
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync as read } from 'node:fs';
import { join } from 'node:path';
import { fromArrayBuffer } from 'geotiff';
import polygon from 'polygon-clipping';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { overlapProfile, profileHeight, sharedEdges, slope, steepStrips } from '../../tools/ipr-3d/bolzanova-profile.mjs';
import { source } from '../../tools/ipr-3d/candidates/p1-vychod-2.mjs';
import { asPolygon, cross, multiArea, overlap, projectedFootprint } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds, krovakToWgs } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { toLatLon, toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = arg('cuzk');
assert.ok(dir && arg('raw'), 'Zadejte --raw=… --cuzk=… podle docs/IPR-BOLZANOVA-VYSKY.md');
const archive = join(rawDirectory(arg('raw')), source.file);
assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
const inputs = { [source.file]: source.sha256 };
async function checked(root, name, hash) {
  const file = join(root, name);
  assert.equal((await fileDigest(file)).sha256, hash, name);
  inputs[name] = hash;
  return read(file);
}

// Pixel obsahující sondu. Export už je bilineárně převzorkovaný.
async function raster(name, hash) {
  const tif = await fromArrayBuffer(Uint8Array.from(await checked(dir, name, hash)).buffer);
  const image = await tif.getImage();
  assert.equal(image.getGeoKeys().ProjectedCSTypeGeoKey, 5514);
  assert.deepEqual(image.getBoundingBox(), [-741870, -1043360, -741730, -1043220]);
  assert.deepEqual([image.getWidth(), image.getHeight()], [280, 280]);
  const [values] = await image.readRasters();
  return ([e, n]) => {
    const i = Math.floor((e + 741870) * 2), j = Math.floor((-1043220 - n) * 2);
    assert.ok(i >= 0 && i < 280 && j >= 0 && j < 280, name);
    const y = values[j * 280 + i];
    assert.ok(y > 150 && y < 300, name);
    return y;
  };
}
const laser = await raster('dmp1g.tif', '96f13029fc765b25f92adcf5e1e00952185d673598c6fb6e0592e8c8ba54307c');
const stereo = await raster('dmp.tif', 'c8a8877e82f6a270d6b7184758055b67cdb3b94ec9871cd911bc1d49a53e3d95');
const ground = await raster('dmr5g.tif', '893123772ed00fbd8b5be8c4951fc58d2f77bb7a6f66045564ca7fc2d599db1c');
const ruian = JSON.parse(await checked(dir, 'objekty.json', '6b3f5a68e71c5d9be2cebf0867b51e6cc7345f47aa846c0b5f3b533205dad03d'));
assert.equal(ruian.spatialReference.latestWkid, 5514);
const data = 'public/data';
const terrain = decodeTerrain(await checked(data, 'terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const world = join(data, 'world'), datum = terrain.waterLevelAsl;
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(read(join(world, 'pipeline.json'))));
const tiles = [
  decodeTile(await checked(world, 't_1_0.bin', '9703016abf6222e157c8733f83d40e243a204be35ad0307b64a350268a01007d')),
  decodeTile(await checked(world, 't_2_0.bin', '34ce2d0a9ebbb9d17f21e9b4939bfbfa27c7116717fae1a4b7a7c1f7447b570c')),
];
const lod = decodeLod(await checked(world, 'lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07')).tiles;
const raw = readShapeArchive(archive, source.stem, krovakBounds([900, 0, 1200, 300]));
const objects = prepareObjects(raw, datum);
const ids = [274732141, 30761519, 30761520, 30761536, 30761537];
const expected = [84013, 84400, 84471, 85037];
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const levels = b => pairs(b.p).map(p => sampleHeight(terrain, ...p));
const houses = ids.map(id => {
  const records = tiles.flatMap(({ tx, tz, buildings }) => buildings.filter(b => b.id === id).map(rec => ({ rec, tx, tz })));
  assert.equal(records.length, 1);
  const [{ rec, tx, tz }] = records;
  assert.ok(!rec.holes?.length);
  const h = levels(rec);
  const b = lod.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === id);
  const far = levels(b), base = Math.min(...far);
  return { rec, tile: tileFile(tx, tz), footprint: asPolygon(pairs(rec.p)),
    info: { rec, base: Math.min(...h), top: Math.max(...h) + rec.h },
    block: { b: { ...b, h: b.h + (Math.max(...far) - base) }, base, tx, tz } };
});
const records = houses.map(h => h.rec);
const matches = matchBuildings(records, objects, records);
const slabs = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const bpv = surface => surface.map(t => t.map(([x, y, z]) => [x, y + datum, z]));
const models = expected.map(id => objects.find(o => o.id === id));
const original = models.map(o => bpv(slabs(o.faces)));
const identity = houses.map(({ rec, footprint, info, block }, i) => {
  const { status, candidates: [best] } = matches[i];
  const addresses = ruian.features.map(({ attributes, geometry }) => {
    const rings = geometry.rings.map(r => r.map(p => toLocal(...krovakToWgs(...p))));
    return { ...attributes, iou: overlap(footprint, [rings]).iou };
  }).sort((a, b) => b.iou - a.iou);
  const summary = { osm: rec.id, status, best, ruian: addresses[0], h: rec.h, top: info.top + datum,
    farTop: block.base + block.b.h + datum, farVertices: block.b.p.length / 2 };
  if (i === 4) {
    assert.equal(status, 'rejected');
    return summary;
  }
  const { id, invalid, dates } = models[i];
  assert.equal(status, 'accepted');
  assert.equal(best.id, id);
  assert.deepEqual(invalid, []);
  const walls = raw.filter(f => f.id === id && f.type === 'Stena');
  const foot = walls.flatMap(f => f.rings.flat()).sort((a, b) => a[2] - b[2])[0];
  return { ...summary, dates, foot, dmr: ground(foot), game: sampleHeight(terrain, ...toLocal(...krovakToWgs(...foot))) + datum,
    records: raw.filter(f => f.id === id && f.type === 'Strecha').map(f => f.record),
    maxSlope: Math.max(...original[i].map(slope)) };
});

// Nikdy neskládat oba úlomky souseda. Číslo 1 jen v paměti po jednom domě.
const west = encodeTiles([{ ...models[0], slot: 1 }]);
assert.deepEqual(west.map(t => t.file), ['t_1_0.bin', 't_2_0.bin']);
for (const { tx, tz, bytes } of west) {
  const part = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz).get(1);
  assert.equal(fitIprRoof(records[0], part, houses[0].info.base), null);
}

function place({ rec, tile, info, block }, iprRoof) {
  const building = { ...info, iprRoof };
  const lod0 = buildTileGeometry([building], isHiddenBuilding);
  const lod1 = buildLodGeometry([block], undefined, true, iprRoof ? new Map([[rec.id, building]]) : undefined);
  assert.ok(lod0 && lod1);
  return { rec, tile, lod0, lod1, iprRoof };
}

function trial(i, faces) {
  const h = houses[i], roof = fitIprRoof(h.rec, faces, h.info.base);
  assert.ok(roof);
  const surface = slabs(faces), coverage = projectedFootprint(surface);
  const building = place(h, roof);
  const meshes = [upper(building.lod0), upper(building.lod1)];
  const levels = [roof.near, roof.far].map((t, i) => ({
    triangles: t.length, peak: Math.max(...t.flat().map(p => p[1])) + datum,
    strips: steepStrips(bpv(t), coverage).map(strip => {
      // Prokázat, že jde o skutečně emitované trojúhelníky, i po Float32.
      const points = strip.points.map(([x, y, z]) => [Math.fround(x), Math.fround(y - datum) + datum, Math.fround(z)]);
      assert.ok(meshes[i].some(tri => points.every((p, j) => p.every((v, k) => v === tri[j][k]))));
      return { ...strip, floatAngle: slope(points) };
    }),
  }));
  return { building, report: { maxSlope: Math.max(...surface.map(slope)),
    eave: roof.eave + datum, width: roof.seamWidth, levels } };
}
const full = [1, 2].map(i => trial(i, models[i].faces));
// Stejné pokusné sloty a bajty jako #670, bez zápisu registru.
const files = encodeTiles([{ ...models[2], slot: 30 }, { ...models[1], slot: 31 }]);
assert.deepEqual(files.map(f => f.file), ['t_2_0.bin']);
const pairHash = createHash('sha256').update(files[0].bytes).digest('hex');
assert.equal(pairHash, '102ff45d3a0ea8786d8a59650e3228b40beb7852767b51f3664739cb9c232016');
const decoded = decodeIprTile(Uint8Array.from(files[0].bytes).buffer, 2, 0);
const quantized = [trial(1, decoded.get(31)), trial(2, decoded.get(30))];
const baseline = houses.map(h => place(h));
const replace = pair => [baseline[0], ...pair.map(t => t.building), ...baseline.slice(3)];
const experiment = replace(quantized);

function contact(list, i, j) {
  const walls = partyWalls([list[i], list[j]], datum);
  assert.equal(walls.length, 1);
  return walls[0];
}
function steps(list, i) {
  return ['lod0', 'lod1'].flatMap(a => ['lod0', 'lod1'].map(b => {
    const left = list[i], right = list[i + 1];
    const w = contact([{ ...left, lod0: left[a] }, { ...right, lod0: right[b] }], 0, 1);
    assert.ok(w.exact);
    const intervals = w.lod0;
    assert.ok(intervals.length && intervals.every(p => p.state !== 'neznámý'));
    const max = intervals.flatMap(p => [p.from, p.to]).sort((a, b) => b.step - a.step)[0];
    const open = intervals.filter(p => p.state === 'otevřený').reduce((s, p) => s + p.length, 0);
    return { lod: a.at(-1) + b.at(-1), max, open };
  }));
}
// Navíc vyžadujeme odpovídající horní hranu ve Stena obou domů,
// nikoliv jen stejnou úhlopříčku z triangulace.
function sourceContact(i) {
  const edges = sharedEdges(original[i], original[i + 1]);
  assert.equal(edges.length, i === 0 ? 3 : 2);
  return edges.map(ends => {
    const walls = [0, 1].map(j => {
      const match = raw.filter(f => f.id === expected[i + j] && f.type === 'Stena' && f.rings.some(ring => {
        const points = ring.map(p => iprToLocal(p, 0));
        return points.some((p, k) => ends.every(({ xz, y }) => [p, points[(k + 1) % points.length]].some(
          ([x, h, z]) => x === xz[0] && z === xz[1] && Math.abs(h - y[j]) < 1e-8)));
      }));
      assert.equal(match.length, 1);
      return match[0].record;
    });
    return { ends, walls };
  });
}
const contacts = [0, 1].map(i => ({
  source: sourceContact(i),
  baseline: steps(baseline, i), full: steps(replace(full), i), quantized: steps(experiment, i),
}));
const east = [3, 4].map(i => {
  const w = contact(experiment, 2, i);
  assert.ok(!w.exact && [...w.lod0, ...w.lod1].every(s => s.state === 'neznámý'));
  const { near, far } = experiment[2].iprRoof;
  const shared = polygon.intersection(houses[2].footprint, houses[i].footprint);
  return { osm: ids[i], length: w.length, offset: w.offset,
    area: multiArea(shared), originalArea: multiArea(polygon.intersection(shared, models[2].footprint)),
    decodedArea: multiArea(polygon.intersection(shared, projectedFootprint(slabs(decoded.get(30))))),
    source: overlapProfile(w, original[2]), change: [near, far].map(t => overlapProfile(w, t)) };
});

// Příčné řezy hotovými indexy (nikoli normálami uloženými pro shader).
function upper({ position, index }) {
  const triangles = [];
  for (let i = 0; i < index.length; i += 3) {
    const t = [0, 1, 2].map(j => {
      const k = index[i + j] * 3;
      return [position[k], position[k + 1] + datum, position[k + 2]];
    });
    if (cross(t)[1] > 1e-8) triangles.push(t);
  }
  return triangles;
}
const meshes = experiment.map(b => [upper(b.lod0), upper(b.lod1)]);
function probe(i, xz) {
  const en = wgsToKrovak(...toLatLon(...xz));
  return { osm: ids[i], xz, en, source: profileHeight(original[i], xz),
    lod: meshes[i].map(m => profileHeight(m, xz)),
    laser: laser(en), stereo: stereo(en), dmr: ground(en), game: sampleHeight(terrain, ...xz) + datum };
}

// Řezy kolmé na příslušný štít v průmětu hřebene
// a samostatně blíž do dvora. V nule obě strany zvlášť.
function cut(i, ridge, shift) {
  const { from, to, length, towardB } = contact(experiment, i, i + 1);
  const along = to.map((v, k) => (v - from[k]) / length);
  const s = along.reduce((v, d, k) => v + d * (ridge[k] - from[k]), shift);
  assert.ok(s > 0 && s < length);
  const origin = from.map((v, k) => v + s * along[k]);
  return [i, i + 1].flatMap(h => [0, .002, .05, .1, .348, .349, .35, .5, 1, 2, 3].map(d => {
    const distance = h === i ? -d : d;
    return { distance, ...probe(h, origin.map((v, k) => v + distance * towardB[k])) };
  }));
}
// Hřebeny musí být skutečnými vrcholy IPR3, ne jen bodem blízko obrysu.
const ridge = (x, z) => {
  assert.ok(slabs(decoded.get(31)).flat().some(p => p[0] === x && p[2] === z));
  return [x, z];
};
const westRidge = ridge(1005, 146.2), middleRidge = ridge(1026.3, 157.8);
const cuts = {
  west: cut(0, westRidge, 0), westYard: cut(0, westRidge, 5),
  middle: cut(1, middleRidge, 0), middleYard: cut(1, middleRidge, 17),
};
// Od ulice ke dvoru po obou stranách západního i prostředního štítu.
const depth = [0, 1].flatMap(i => {
  const w = contact(experiment, i, i + 1);
  return [-3, 3].map(offset => Array.from({ length: Math.floor(w.length) }, (_, j) => {
    const xz = w.from.map((v, k) => v + (j + .5) / w.length * (w.to[k] - v) + offset * w.towardB[k]);
    return { s: j + .5, ...probe(offset < 0 ? i : i + 1, xz) };
  }));
});

// Porovnání s rastry odděleně od okrajů, které směšují ulici a střechu.
const deviations = depth.map(line => {
  const inside = line.slice(3, -3);
  assert.ok(line.every(p => Number.isFinite(p.source) && p.lod.every(Number.isFinite)));
  const errors = getter => {
    const values = inside.map(p => Math.abs(getter(p) - p.source));
    return { mean: values.reduce((a, b) => a + b) / values.length, max: Math.max(...values) };
  };
  return { n: inside.length, laser: errors(p => p.laser), stereo: errors(p => p.stereo),
    lod: [0, 1].map(j => errors(p => p.lod[j])) };
});

console.log(JSON.stringify({ inputs, pipeline, pairHash, datum, identity, contacts, east, cuts, depth, deviations,
  full: full.map(t => t.report), quantized: quantized.map(t => t.report) }, null, 2));
