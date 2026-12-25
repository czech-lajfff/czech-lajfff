// #550 · jen v dočasné kopii s #666. Reprodukce a zdroje: docs/IPR-ANEZSKY-OBJEM.md.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromArrayBuffer } from 'geotiff';
import { BackSide, Mesh, BufferAttribute, BufferGeometry, Raycaster, Vector3 } from 'three';
import { bboxOf, GridIndex } from '../../src/city/spatial.ts';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { cameraBuildingRay } from '../../src/player/cameraBuildingRay.ts';
import {
  buildingGrid, buildLodGeometry, buildTileQuadrants, markArcades, markFreeEdges, markGableEdges, markShopEdges,
} from '../../src/world/buildingGeometry.ts';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { fitIprRoof } from '../../src/world/iprRoof.ts';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules.ts';
import { passagePlanner } from '../../src/world/passagePlan.ts';
import { isBuildingPassage } from '../../src/world/passageRoad.ts';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import {
  canonical, checkFitted, compileProfile, inputs, readProfile, requireAgreement, sha, sourceShell,
} from '../../tools/ipr-3d/anezsky-volume.mjs';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-sever-0.mjs';
import { cross, inRing, ringArea, triangulateFace } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

const raw = process.argv.find(s => s.startsWith('--raw='))?.slice(6);
const archive = join(rawDirectory(raw), SOURCES.buildings.file);
const evidence = {};
function verify(key, bytes) {
  evidence[key] = sha(bytes);
  assert.equal(evidence[key], inputs[key], key);
  return bytes;
}
function checked(path, expected) {
  const b = readFileSync(path);
  assert.equal(sha(b), expected, path);
  return b;
}
const data = path => readFileSync('public/data/' + path);
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(data('world/pipeline.json')));
assert.equal(pipeline.pipelineHash, 'dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612');
console.log('#509', pipeline);
checked('src/player/cameraBuildingRay.ts', 'c518f200c2ee8be803329d481f4cab09b86439556de5432ee11cc96a9f1dff39');
const terrain = decodeTerrain(verify('terrain', data('terrain.bin')));
const height = (x, z) => sampleHeight(terrain, x, z);
const tile = decodeTile(verify('tile', data('world/t_0_-2.bin')));
const id = 142216485, slot = 101;
const contour = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const only = rows => {
  const found = rows.filter(b => b.id === id);
  assert.equal(found.length, 1);
  return found[0];
};
const rec = only(tile.buildings), ring = contour(rec.p), feet = ring.map(p => height(...p));
const base = Math.min(...feet), top = Math.max(...feet) + rec.h;
const datum = terrain.waterLevelAsl;
const round = v => +v.toFixed(3);
const near = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 0.001, a + ' ≠ ' + b);

// Přímý odečet z připnutých rastrů ČÚZK, nikoli odvození z terrain.bin.
async function raster(key) {
  const bytes = verify(key, readFileSync(join(raw, key + '.tif')));
  const tiff = await fromArrayBuffer(Uint8Array.from(bytes).buffer);
  const image = await tiff.getImage();
  assert.equal(image.getGeoKeys().ProjectedCSTypeGeoKey, 5514);
  assert.deepEqual(image.getBoundingBox(), [-742616, -1042476, -742584, -1042444]);
  assert.deepEqual(image.getResolution(), [0.5, -0.5, 0]);
  const [values] = await image.readRasters();
  return ([e, n]) => {
    const x = Math.floor((e + 742616) * 2), y = Math.floor((-1042444 - n) * 2);
    assert.ok(x >= 0 && y >= 0 && x < 64 && y < 64);
    const v = values[64 * y + x];
    assert.ok(v > 180 && v < 220);
    return v;
  };
}

// Obvod3D, nikoli polygon 2D nebo definiční bod se Z = 0.
// Jen konkrétní otisk a serializace JVF DTM 1.5.0.2.
function buildingZps() {
  const path = join(raw, 'VS_CZ010_MOMC_500054_20261130_ZPS_OPL.jvf.zip');
  verify('zps', readFileSync(path));
  const xml = execFileSync('unzip', ['-p', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const start = xml.indexOf('<atr:ID>1000322602360</atr:ID>');
  assert.ok(start > 0);
  const rec = xml.slice(start, xml.indexOf('</budpol:ZaznamObjektuRefV>', start));
  assert.ok(rec.includes('<atr:TridaPresnostiVyska>9<') && rec.includes('<atr:UrovenUmisteniObjektuZPS>0<'));
  const line = rec.match(/<cmn:Obvod3D>\s*<gml:LineString srsName="EPSG:5514" srsDimension="3"[^>]*>\s*<gml:posList>([^<]+)/);
  const v = line[1].trim().split(/\s+/).map(Number);
  assert.equal(v.length, 48);
  assert.deepEqual(v.slice(0, 3), v.slice(-3));
  return Array.from({ length: 15 }, (_, i) => v.slice(i * 3, i * 3 + 3));
}

async function survey(shell) {
  const way = JSON.parse(checked(join(raw, 'way.json'), '57598eade02775ebeb102ac2b19db75495f5cf917dc260e4f96b1a1df3cb92d9')).elements[0];
  assert.deepEqual([way.id, way.version, way.tags.building, way.tags['roof:shape']], [id, 3, 'yes', 'hipped']);
  assert.ok(!['height', 'building:levels', 'roof:height'].some(k => k in way.tags));
  // Odhad z tools/build-world.mjs pro building=yes nad 80 m².
  let x = id;
  for (let i = 0; i < 2; i++) x = ((x >>> 16) ^ x) * 0x45d9f3b;
  const guess = 15 + 7 * (((x >>> 16) ^ x) >>> 0) / 4294967295;
  assert.ok(Math.abs(ringArea(ring)) > 80);
  near(rec.h, Math.round(guess * 10) / 10);
  near(datum, 185.1);
  const ground = await raster('dmr5g'), surface = await raster('dmp'), laser = await raster('dmp1g');
  const toEN = p => wgsToKrovak(...toLatLon(...p));
  const footprint = shell.base.map(([e, n]) => [e, n]);
  const zps = buildingZps();
  const sign = Math.sign(ringArea(footprint));
  console.log('Bpv: deska / okap / hřeben', [shell.foot, shell.eave, shell.peak].map(round));
  for (const [i, [e, n]] of footprint.entries()) {
    const [u, v] = footprint[(i + 1) % footprint.length], scale = sign / Math.hypot(u - e, v - n);
    const offset = d => [(u + e) / 2 - (v - n) * scale * d, (v + n) / 2 + (u - e) * scale * d];
    assert.ok(inRing(offset(1), footprint) && !inRing(offset(-1), footprint));
    const osm = toEN(ring[i]);
    assert.ok(Math.hypot(osm[0] - e, osm[1] - n) < 1.8);
    const distance = ([x, y]) => Math.hypot(x - osm[0], y - osm[1]);
    const vertex = zps.slice().sort((a, b) => distance(a) - distance(b))[0];
    assert.ok(distance(vertex) < .7 && Math.abs(ground(osm) - vertex[2]) < 1.1);
    console.log('ZPS k OSM', i, round(distance(vertex)), vertex[2]);
    console.log('Hrana', i, [feet[i] + datum, ground(osm), ground([e, n]), ground(offset(-1)),
      ...[-1, 0, 1].map(d => surface(offset(d))), laser(offset(1))].map(round));
  }
  // Středy buněk DMP OK proti původním deskám v S-JTSK před kvantováním.
  // Pás u okapu hodnotit zvlášť, nikoli odhadovat jeho výšku z maxima.
  const bands = [[], []];
  for (const face of shell.roofs) for (const tri of triangulateFace([face])) {
    const [nx, ny, nz] = cross(tri), [[e, n, h]] = tri;
    for (let x = -742615.75; x < -742584; x += .5) for (let y = -1042475.75; y < -1042444; y += .5) {
      if (!inRing([x, y], tri)) continue;
      const model = h - ((x - e) * nx + (y - n) * ny) / nz;
      bands[model < shell.eave + 1 ? 0 : 1].push(surface([x, y]) - model);
    }
  }
  assert.deepEqual(bands.map(b => [b.length, b.filter(d => Math.abs(d) > 1).length]), [[238, 119], [591, 4]]);
  for (const band of bands) {
    band.sort((a, b) => a - b);
    console.log('DMP OK − PolygonZ: počet / nad 1 m v absolutní hodnotě / P10, P50, P90',
      band.length, band.filter(d => Math.abs(d) > 1).length, [.1, .5, .9].map(p => round(band[Math.floor(p * band.length)])));
  }
  for (const [a, b] of shell.ridge) {
    const samples = [0, .25, .5, .75, 1].map(t => a.map((v, i) => v + t * (b[i] - v)));
    const ok = samples.map(surface), g1 = samples.map(laser);
    assert.ok(ok.every(v => Math.abs(v - shell.peak) < 1 && datum + top - v > 5));
    console.log('Hřeben OK / 1G', ok.map(round), g1.map(round));
  }
  for (const p of [[135, -565], [135, -568]]) {
    const en = toEN(p);
    assert.ok(!inRing(p, ring) && !inRing(en, footprint));
    assert.ok(!inRing(en, zps) && Math.abs(ground(en) - surface(en)) < .1);
    console.log('Dvůr', p, [ground(en), surface(en), laser(en)].map(round));
  }
  const check = [-742602.72, -1042469.36];
  near(surface(check), 195.445);
  near(laser(check), 189.848);
  console.log('Rozpor #619 OK / 1G', [surface(check), laser(check)].map(round));
}

// Jednorázový překlad. Při dotazech se už nepoužívá ani tento archiv, ani doplněk.
async function compile() {
  const digest = await fileDigest(archive);
  assert.equal(digest.bytes, SOURCES.buildings.bytes);
  evidence.archive = digest.sha256;
  assert.equal(evidence.archive, inputs.archive);
  const records = readShapeArchive(archive, 'BD3_Prah71', krovakBounds(batch.bounds));
  const shell = sourceShell(records.filter(r => r.id === 71038));
  await survey(shell);
  const objects = prepareObjects(records, datum);
  assert.deepEqual(candidates, [{ id, iprId: 71038 }]);
  const rows = matchBuildings(tile.buildings, objects, [{ slot, ...candidates[0] }]);
  const accepted = acceptedObjects(rows, objects);
  assert.deepEqual(accepted.map(o => o.id), [71038]);
  const files = encodeTiles(accepted);
  assert.deepEqual(files.map(f => f.file), ['t_0_-2.bin']);
  const bytes = verify('roof', files[0].bytes);
  const faces = bindIprBuildingTile(decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile),
    new Map([[slot, id]]), [{ slot, id }]).get(id);
  const roof = fitIprRoof(rec, faces, base);
  assert.ok(roof);
  near(roof.eave + datum, shell.eave);
  const peak = Math.max(...roof.near.flat().map(p => p[1]));
  near(peak + datum - shell.peak, -.048);
  near(top - peak, 6.422);
  console.log('Shoda / dosazení', rows[0].candidates, roof.seamWidth);
  console.log('Paty / starý vrchol / rozdíl ke zdroji', feet.map(round), top, top + datum - shell.peak);
  for (const [i, [x, z]] of ring.entries()) {
    const [u, w] = ring[(i + 1) % ring.length];
    const joins = roof.joins.filter(({ a, b }) => [a, b].every(([px, , pz]) =>
      Math.abs((px - x) * (w - z) - (pz - z) * (u - x)) < 1e-5));
    assert.ok(joins.length);
    console.log('Napojení', i, [joins[0].a, ...joins.map(j => j.b)].map(p => round(p[1])));
  }
  const profile = compileProfile({ id, ring, feet, roof, evidence });
  assert.equal(readProfile(profile).length, 22);
  const damaged = JSON.parse(profile);
  damaged.caps[0][0][1] += .01;
  assert.throws(() => readProfile(JSON.stringify(damaged)), /změněný profil/);
  console.log('Profil', profile.length, sha(profile));
  return { profile, roof };
}

const { profile, roof } = await compile();

// Oddělená reference: skutečné indexy workeru, v blízkém detailu včetně říms.
// Výpadek = sestavení bez mapy náhrad, ne prázdný svět.
function meshes(replacement) {
  const placed = tile.buildings.map(rec => {
    const h = contour(rec.p).map(p => height(...p));
    return { rec, base: Math.min(...h), top: Math.max(...h) + rec.h, streetHeight: height };
  });
  const grid = buildingGrid(placed);
  markShopEdges(placed, tile.pois);
  markGableEdges(placed, tile.roads, grid);
  markFreeEdges(placed, grid);
  markArcades(placed, tile.roads);
  const info = placed.find(p => p.rec === rec);
  const { passages } = decodeBase(checked('public/data/world/base.bin',
    'f29da871923175f3924bd48aec841a95b27e6ff27b6e9f2a7034ce3dd8097fc7'));
  assert.ok(!passagePlanner(passages.filter(isBuildingPassage), height)([rec.p]));
  assert.ok(rec.t !== 'city_wall' && !rec.minH && !rec.holes?.length && !info.arcades && !isHiddenBuilding(rec) && !isChurchBuilding(rec));
  const lod = decodeLod(checked('public/data/world/lod.bin',
    'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'));
  const b = only(lod.tiles.find(t => t.tx === 0 && t.tz === -2).buildings);
  assert.deepEqual(b.p, rec.p);
  assert.equal(b.h, rec.h);
  if (replacement) info.iprRoof = replacement;
  const list = [{ b: { ...b, h: top - base }, tx: 0, tz: -2, base }];
  return [
    buildTileQuadrants([info], isHiddenBuilding, 250, -750).find(Boolean),
    buildLodGeometry(list, height, true, replacement && new Map([[id, info]])),
  ].map(({ position, index }) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    return new Mesh(geometry);
  });
}

function triangles({ geometry: g }) {
  return Array.from({ length: g.index.count / 3 }, (_, i) =>
    [0, 1, 2].map(j => new Vector3().fromBufferAttribute(g.attributes.position, g.index.getX(i * 3 + j))));
}

function rays666() {
  const rays = [];
  for (const [z, yaw] of [[-561, 0], [-589, Math.PI]]) for (const high of [false, true]) {
    const eye = new Vector3(135, high ? 21 : height(135, z) + 1.7, z);
    for (const length of [6, 27, 46]) for (let i = high ? -90 : 0; i <= (high ? 0 : 135); i++) {
      const c = Math.cos(i / 100);
      const dir = new Vector3(-Math.sin(yaw) * c, Math.sin(i / 100), -Math.cos(yaw) * c);
      rays.push([eye, eye.clone().addScaledVector(dir, length)]);
    }
  }
  assert.equal(rays.length, 1362);
  return rays;
}

function indexOfProfile() {
  const index = new GridIndex(16);
  for (const part of readProfile(profile)) index.add('0,-2', part, ...bboxOf(part.p));
  return index;
}

function faceHit(mesh, eye, end) {
  const dir = end.clone().sub(eye);
  const far = dir.length();
  return new Raycaster(eye, dir.normalize(), 0, far).intersectObject(mesh, false)[0]?.distance ?? null;
}

function compare(mesh, rays) {
  const index = indexOfProfile();
  const results = [], hits = [];
  let tooShort = 0, missed = 0, displaced = 0, through = 0, maxError = 0;
  for (const [eye, end] of rays) {
    const ref = faceHit(mesh, eye, end);
    const { hit, distance } = cameraBuildingRay(eye, end, index);
    near(distance, hit === null ? eye.distanceTo(end) : Math.max(0, hit - .4));
    hits.push(ref);
    results.push([hit, distance]);
    if (ref === null) {
      if (hit !== null) tooShort++;
      continue;
    }
    if (distance > ref + .001) through++;
    if (hit === null) missed++;
    else {
      const error = Math.abs(hit - ref);
      if (error > .001) displaced++;
      maxError = Math.max(maxError, error);
    }
  }
  const skin = canonical(triangles(mesh).map(t => t.map(p => p.toArray())));
  return {
    rays: rays.length, skin: sha(JSON.stringify(skin)), count: skin.length, free: hits.filter(h => h === null).length,
    tooShort, missed, displaced, through, maxError,
    reference: sha(JSON.stringify(hits.map(h => h === null ? null : Math.round(h * 1e5)))),
    result: sha(JSON.stringify(results)),
  };
}

const rays = rays666();
const fitted = meshes(roof), fallback = meshes();
const reports = [...fitted, ...fallback].map(m => compare(m, rays));
console.log('S IPR LOD0/1, bez doplňku LOD0/1', reports);

// Otisky živých měření #666 z obou prohlížečů: SHA-256 JSON vzdáleností
// v 10 µm (null = bez zásahu).
assert.equal(reports[0].reference, 'e4facbdf55b273eee93c5143958e753ef440a7e129ccd712bbd700a30764eb95');
assert.deepEqual(reports[0], reports[1]);
assert.equal(new Set(reports.map(r => r.result)).size, 1);
reports.slice(0, 2).forEach(checkFitted);

// Při startu uvnitř není vzdálenost k rubu délkou dovoleného ramene.
// Zvlášť měříme výstup a zvlášť nulový parametr prvního dotyku s objemem.
function probes(mesh) {
  const index = indexOfProfile();
  const cast = (a, b) => cameraBuildingRay(a, b, index);
  const back = new Mesh(mesh.geometry);
  back.material.side = BackSide;
  for (const [a, b, c] of triangles(mesh)) {
    const center = a.clone().add(b).add(c).divideScalar(3);
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const outside = center.clone().addScaledVector(normal, .01);
    const inside = center.clone().addScaledVector(normal, -.01);
    near(faceHit(mesh, outside, inside), .01);
    near(faceHit(back, inside, outside), .01);
    const out = cast(outside, inside), start = cast(inside, outside);
    near(out.hit, .01);
    assert.deepEqual([out.distance, start.hit, start.distance], [0, 0, 0]);
  }
  for (const [i, [x, z]] of ring.entries()) {
    const [u, w] = ring[(i + 1) % ring.length];
    const normal = new Vector3(w - z, 0, x - u).normalize().multiplyScalar(Math.sign(ringArea(ring)));
    for (const t of [.1, .5, .9]) for (const y of [4, 7.89, 8.1, 10, 12.31]) {
      const center = new Vector3(x + (u - x) * t, y, z + (w - z) * t);
      const a = center.clone().add(normal), b = center.clone().sub(normal);
      const ref = faceHit(mesh, a, b), result = cast(a, b);
      if (y < 7.9) near(ref, 1);
      if (y > 12.3) assert.equal(ref, null);
      if (ref === null) assert.equal(result.hit, null);
      else near(result.hit, ref);
      near(result.distance, ref === null ? 2 : ref - .4);
    }
  }
  for (const [x, z] of [[135, -575], [127, -565], [127, -573], [135, -565], [132, -570]]) {
    const eye = new Vector3(x, 21, z), end = new Vector3(x, 3.5, z);
    const hit = faceHit(mesh, eye, end);
    if (inRing([x, z], ring)) {
      assert.ok(hit !== null);
      near(cast(eye, end).hit, hit);
      assert.equal(cast(end, eye).hit, 0);
    } else {
      assert.equal(hit, null);
      assert.equal(cast(eye, end).hit, null);
    }
  }
  // Spodek není součástí renderované fasády. Sonda jej uzavírá pod zemí.
  for (const [x, z] of [[135, -575], [127, -565]]) {
    const below = new Vector3(x, base - 4, z);
    near(cast(below, new Vector3(x, 6, z)).hit, 1);
  }
  const corner = new Vector3(131.2, 5, -570.5);
  for (const p of [[138, 5, -570.5], [132, 5, -562], [136, 5, -565]]) {
    const end = new Vector3(...p);
    assert.equal(faceHit(mesh, corner, end), null);
    assert.equal(cast(corner, end).hit, null);
  }
}
fitted.forEach(probes);
if (process.argv.includes('--strict')) {
  requireAgreement(reports);
} else {
  // Známá vada je povinná negativní kontrola, nikoli výjimka v bráně vydání.
  assert.equal(reports[2].reference, '0441c82b2f880e66d4fcbdb66d2afdb8b9d0eede505a8ee979a63894c7796d76');
  assert.deepEqual(reports.slice(2).map(r => [r.count, r.free, r.tooShort, r.missed, r.displaced, r.through]), [
    [92, 708, 0, 298, 170, 460], [16, 662, 0, 344, 170, 506],
  ]);
  assert.throws(() => requireAgreement(reports), /Rozdílný plášť/);
  console.log('NEVYDAT: náhrada při výpadku má jiný objem.');
}
