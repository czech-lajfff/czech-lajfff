// Část #550. Pouze lokální čtení, žádné zápisy do registru. Vstupy: docs/IPR-ZITNA-SOUSEDE.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromFile } from 'geotiff';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry.ts';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof.ts';
import { isHiddenBuilding } from '../../src/world/landmarkRules.ts';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { batch, excluded, probe } from '../../tools/ipr-3d/candidates/p1-jih-1.mjs';
import { inRing } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { contact, frame, height, section } from '../../tools/ipr-3d/zitna-neighbours.mjs';

const raw = process.argv.find(s => s.startsWith('--raw='))?.slice(6);
const fixed = process.argv.includes('--s-659');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = (file, hash) => {
  const bytes = readFileSync('public/data/' + file);
  assert.equal(sha(bytes), hash, file);
  return bytes;
};
const archive = join(rawDirectory(raw), 'BD3_Prah_6-2_shp.zip');
assert.equal((await fileDigest(archive)).sha256, '39263bb2471c940f33f6d5bab6f710ccf3b7e1fe6af7908bedc029753cc73732');
const terrain = decodeTerrain(read('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const datum = terrain.waterLevelAsl, ground = (x, z) => sampleHeight(terrain, x, z);
const near = decodeTile(read('world/t_1_2.bin', 'e5728cb1eb185a92fe035e402a2e2f9ef3baacf54f05066bcb0eb9da093c2770')).buildings;
const far = decodeLod(read('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'))
  .tiles.find(t => t.tx === 1 && t.tz === 2).buildings;
const selection = [probe.id, 31518928, 31518919].map((id, i) =>
  ({ id, slot: 100 + i, iprId: excluded.find(b => b.id === id).iprId }));
const faces = readShapeArchive(archive, batch.stem, krovakBounds(batch.bounds));
const objects = prepareObjects(faces, datum);
const accepted = acceptedObjects(matchBuildings(near, objects, selection), objects);
assert.deepEqual(accepted.map(o => o.id), selection.map(b => b.iprId));
const [file] = encodeTiles(accepted);
assert.equal(sha(file.bytes), '9a4902c94c3fe78cfeb9467bf97c169c6dc33984905aa040bd6f5d4264d222e1');
const decoded = bindIprBuildingTile(decodeIprTile(Uint8Array.from(file.bytes).buffer, ...batch.tile),
  new Map(selection.map(b => [b.slot, b.id])), selection);
assert.equal(decoded?.size, 3);

// Stejné středy pixelů všech výřezů, bez interpolace nebo domýšlení chybějících dat.
async function raster(name, hash) {
  const path = join(raw, name + '.tif');
  assert.equal((await fileDigest(path)).sha256, hash);
  const tiff = await fromFile(path);
  try {
    const image = await tiff.getImage();
    assert.deepEqual(image.getBoundingBox(), [-742420, -1044250, -742300, -1044130]);
    assert.deepEqual([image.getWidth(), image.getHeight()], [240, 240]);
    const [values] = await image.readRasters();
    return (e, n) => {
      const col = Math.floor((e + 742420) * 2), row = Math.floor((-1044130 - n) * 2);
      assert.ok(col >= 0 && col < 240 && row >= 0 && row < 240);
      const y = values[row * 240 + col];
      assert.ok(y > 100 && y < 600);
      return y;
    };
  } finally { await tiff.close(); }
}
const laser = await raster('dmp1g', '7df375cad3dc225e2f46e485c8711db8f75215aa4dd9b1ffaba1fda39ef83375');
const correlation = await raster('dmp', 'beb93bc63d69c2743cf4f2f18648997585a12a01441cf9b3856d6e0d77cda5ca');
const terrain5g = await raster('dmr5g', '416ceb7e6ff4eb48d07c4011aa1f8056de4f3d505439d2b253781cde861b3340');
function check([x, z]) {
  const en = wgsToKrovak(...toLatLon(x, z));
  return { x, z, en, laser: laser(...en), ok: correlation(...en), dmr: terrain5g(...en), game: ground(x, z) + datum };
}

const range = a => a.length ? [Math.min(...a), Math.max(...a)] : null;
const coords = p => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[2 * i + 1]]);
const levels = b => range(coords(b.p).map(p => ground(...p)));
const mainRoof = faces => faces.filter(f => f.kind === 1 && Math.abs(roofNormal(f.points)[1]) >= .02).map(f => f.points);
const absolute = triangles => triangles.map(tri => tri.map(([x, y, z]) => [x, y + datum, z]));

// Skutečné indexované horní plochy izolovaného domu; bez uličních dekorací.
function mesh({ position, index, normal }) {
  const top = [], all = [], walls = [];
  for (let i = 0; i < index.length; i += 3) {
    const tri = Array.from(index.subarray(i, i + 3), j => new Vector3().fromArray(position, 3 * j));
    all.push(tri);
    if (normal[3 * index[i] + 1] > 0) top.push(tri.map(p => p.toArray()));
    else if (!normal[3 * index[i] + 1]) walls.push(tri);
  }
  assert.ok(top.length);
  return { top: absolute(top), all, walls };
}
function geometry(rec, block, iprRoof) {
  const [base, max] = levels(rec), [low, high] = levels(block);
  const info = { rec, base, top: max + rec.h, iprRoof };
  const b = { ...block, h: block.h + (high - low) };
  return [mesh(buildTileGeometry([info], isHiddenBuilding)),
    mesh(buildLodGeometry([{ b, base: low, tx: 1, tz: 2 }], ground, true, iprRoof && new Map([[rec.id, info]])))];
}

// Je to skutečně prázdný pás mezi dvěma líci? Svisle bez ořezu rubů,
// příčně se zahazováním rubu z bodu ve štěrbině 3 m nad terénem.
function checkWalls(pair, axis) {
  const tests = [];
  for (let i = 1; i < 12; i++) {
    const s = axis.length * i / 12;
    const [left, right] = pair.map(b => section(local(axis, b.top), s));
    const a = Math.max(...left.map(l => l[1][0])), b = Math.min(...right.map(l => l[0][0]));
    assert.ok(b > a);
    const [x, z] = axis.world(s, (a + b) / 2);
    const down = new Ray(new Vector3(x, 100, z), new Vector3(0, -1, 0));
    const from = new Vector3(x, ground(x, z) + 3, z);
    for (const [j, t] of [a, b].entries()) {
      const [u, v] = axis.world(s, t);
      const target = new Vector3(u, from.y, v);
      const ray = new Ray(from, target.clone().sub(from).normalize());
      const { all } = pair[j];
      assert.ok(!all.some(tri => down.intersectTriangle(...tri, false, new Vector3())));
      assert.ok(all.some(tri => ray.intersectTriangle(...tri, true, new Vector3())?.distanceTo(target) < .0002));
    }
    tests.push({ s, width: b - a });
  }
  return tests;
}

// Svislý rozdíl ve shodném x/z; není automaticky trhlinou (např. stupeň u dvora).
function splits(triangles) {
  const vertices = triangles.flat(), result = [];
  for (const [x, , z] of vertices) {
    if (result.some(p => Math.hypot(p.x - x, p.z - z) < 1e-6)) continue;
    const [lo, hi] = range(vertices.filter(([a, , b]) => Math.hypot(a - x, b - z) < 1e-6).map(p => p[1]));
    if (hi - lo > 1e-6) result.push({ x, z, lo, hi, delta: hi - lo });
  }
  return result;
}
const houses = selection.map(({ id, iprId }, i) => {
  const rec = near.find(b => b.id === id), block = far.find(b => b.id === id);
  const object = accepted[i], base = levels(rec)[0];
  const original = absolute(mainRoof(object.faces)), quantized = absolute(mainRoof(decoded.get(id)));
  const full = fitIprRoof(rec, object.faces, base);
  const fit = fitIprRoof(rec, decoded.get(id), base);
  assert.ok(fit && !isHiddenBuilding(block));
  const walls = faces.filter(f => f.id === iprId && f.type === 'Stena').flatMap(f => f.rings.flat());
  const foot = walls.reduce((a, b) => a[2] < b[2] ? a : b);
  const [x, , z] = iprToLocal(foot, datum);
  const measured = geometry(rec, block, fit), fallback = geometry(rec, block);
  const roofs = [fit.near, fit.far].map(absolute);
  if (id === probe.id) {
    // Tatáž množina jako v #626: svislé trojúhelníky od okapu výše.
    const counts = measured.map(({ walls }) => walls.filter(tri => tri.every(p => p.y >= fit.eave - .0001)).length);
    assert.deepEqual(counts, [51, fixed ? 51 : 49]);
  }
  const summary = {
    id, iprId, dates: object.dates, foot: { y: foot[2], ...check([x, z]) },
    ground: levels(rec).map(h => h + datum), dmr: range(coords(rec.p).map(p => check(p).dmr)),
    source: range(original.flat().map(p => p[1])), eave: fit.eave + datum, filler: fit.seamWidth,
    before: full && { eave: full.eave + datum, filler: full.seamWidth, max: [full.near, full.far].map(t =>
      Math.max(...t.flat().map(p => p[1])) + datum) },
    max: roofs.map(r => Math.max(...r.flat().map(p => p[1]))),
    details: fit.details.length, inverted: fit.details.filter(t => roofNormal(t)[1] < 0).length,
    collapsed: measured.map(m => m.top.filter(t => roofNormal(t)[1] === 0)),
    splits: roofs.map(splits), triangles: [fallback, measured].map(lods => lods.map(t => t.top.length)),
  };
  return { rec, original, quantized, fallback, measured, summary };
});
const [home, east, north] = houses;
const points = coords(home.rec.p);
const report = { houses: houses.map(h => h.summary), contacts: {} };
const local = (axis, mesh) => mesh.map(t => t.map(axis.local));
for (const [name, other, axis] of [
  ['východ', east, frame(points[6], points[5], 1)],
  ['sever', north, frame(points[2], points[3], -1)],
]) {
  const { length } = axis;
  const source = [home, other].map(b => local(axis, b.original));
  const rays = {};
  const variants = { IPR: source, IPR3: [home, other].map(b => local(axis, b.quantized)) };
  for (const [mode, a, b] of [['blok', home.fallback, other.fallback], ['sonda', home.measured, other.fallback],
    ['oba', home.measured, other.measured]]) {
    for (const i of [0, 1]) for (const j of [0, 1]) {
      const key = mode + i + j;
      variants[key] = [local(axis, a[i].top), local(axis, b[j].top)];
      rays[key] = checkWalls([a[i], b[j]], axis);
    }
  }
  const profiles = {};
  for (const [key, [a, b]] of Object.entries(variants)) {
    const parts = contact(a, b, 0, length, key.startsWith('IPR') ? undefined : 'boky', .75);
    const ends = parts.flatMap(p => p.limits ?? []);
    const lengths = {};
    for (const p of parts) lengths[p.kind] = (lengths[p.kind] ?? 0) + p.end - p.start;
    if (rays[key]) {
      assert.ok(Math.abs(lengths['štěrbina'] - length) < 1e-6);
      const [min, max] = range(ends.map(p => p.width));
      assert.ok(Math.abs(min) < .0001 && Math.abs(max - (other === east ? .06924 : .14393)) < .0001);
    }
    const across = [.25, .5, .75].map(f => [section(a, f * length), section(b, f * length)]);
    const along = [section(a, -2, true), section(b, 2, true)];
    profiles[key] = { lengths, width: range(ends.map(p => p.width)), left: range(ends.map(p => p.leftY)),
      right: range(ends.map(p => p.rightY)), step: range(ends.map(p => p.rightY - p.leftY)), parts, across, along };
  }
  const samples = [];
  const outside = [-4, 4].map(t => check(axis.world(-4, t)));
  const middle = Object.fromEntries(Object.entries(variants).map(([key, pair]) => {
    const [left, right] = pair.map(t => section(t, length / 2));
    const a = Math.max(...left.map(l => l[1][0])), b = Math.min(...right.map(l => l[0][0]));
    return [key, { rims: [a, b], level: [height(left, a), height(right, b)],
      inside: [height(left, -2), height(right, 2)] }];
  }));
  for (const s of [1, length / 4, length / 2, 3 * length / 4, length - 1]) {
    const cuts = source.map(t => section(t, s));
    for (const t of [-4, -2, -1, 0, 1, 2, 4]) {
      samples.push({ s, t, ...check(axis.world(s, t)), ipr: cuts.map(cut => height(cut, t)) });
    }
  }
  const delta = ([a, b]) => b - a;
  const center = samples.filter(p => p.s === length / 2 && Math.abs(p.t) === 2);
  assert.equal(center.length, 2);
  for (const step of [delta(middle.IPR.inside), ...['laser', 'ok'].map(k => delta(center.map(v => v[k])))]) {
    assert.ok(other === east ? step > 2 : Math.abs(step) < .3);
  }
  for (const key of Object.keys(rays)) {
    if (key.startsWith('sonda')) assert.ok(profiles[key].step[1] < 0);
    if (key.startsWith('oba')) {
      assert.ok(delta(middle[key].level) < 0, 'Na výplni se obrací pořadí.');
      assert.ok(other === east ? delta(middle[key].inside) > 2 : Math.abs(delta(middle[key].inside)) < .1);
    }
  }
  report.contacts[name] = { length, profiles, samples, outside, middle, rays };
  if (other === east) {
    // Odskočení východního křídla za vnitřním rohem. Pás souběžně
    // s 31518928 končí dřív než jeho severní fasáda.
    const s = length + 1.5;
    const court = {};
    const open = axis.world(s, -5);
    assert.ok(!near.some(rec => inRing(open, coords(rec.p))), 'Kontrolní bod uvnitř obrysu OSM.');
    // Nezaměnit odskočení obou půdorysů se štěrbinou: podél prodloužené
    // osy soused pokračuje, ale předcházející křídlo na druhé straně končí.
    assert.ok(inRing(axis.world(s, 1), coords(other.rec.p)));
    assert.ok(inRing(axis.world(length - 1, -5), points));
    for (const key of ['IPR', 'IPR3', 'blok00', 'oba00', 'oba11']) {
      const pair = variants[key];
      court[key] = contact(...pair, s - .1, s + .1, 'dvůr');
      assert.ok(court[key].every(p => p.kind === 'dvůr' && p.limits.every(v => v.left < -5 && v.right > -5)));
    }
    report.court = { s, court, ground: check(open) };
  }
}
const [a, b, c] = report.houses;
assert.deepEqual([a.inverted, b.inverted, c.inverted], [0, 2, 2]);
assert.deepEqual(a.splits.map(list => list.length), [2, fixed ? 2 : 6]);
assert.deepEqual(c.splits.map(list => list.length), [0, fixed ? 0 : 5]);
const edge = report.contacts.východ.profiles;
assert.ok(edge.IPR.width[0] < 0 && edge.IPR3.width[1] > .017);
assert.ok(Math.abs(edge.sonda11.left[1] - edge.sonda00.left[1] - (fixed ? 0 : .057617)) < .00001);
assert.ok(Math.abs(a.max[1] - a.max[0] - (fixed ? 0 : .044706)) < .00001);
console.log(JSON.stringify(report));
