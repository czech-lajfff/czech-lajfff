// npx vite-node tests/offline/porici-profil.mjs --raw=… [--browser=…] [--strict] [--probe]
// Výhradně diagnostika, bez zápisu do světa. Viz docs/IPR-PORICI-PROFIL.md.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { buildTileGeometry, buildLodGeometry, markArcades } from '../../src/world/buildingGeometry';
import { containsBody } from '../../src/world/buildingContainment';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { batch, candidates, excluded, stem } from '../../tools/ipr-3d/candidates/p1-sever-2.mjs';
import { axis, bindOutlines, evidenceIssues, ring, sha, trialProfile } from '../../tools/ipr-3d/porici-profile.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { checkedOsmWay } from './porici-osm.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = arg('raw');
assert.ok(dir && isAbsolute(dir) && relative(process.cwd(), dir).startsWith('../'),
  'Zadejte --raw=… mimo projekt podle docs/IPR-PORICI-PROFIL.md');
const json = file => JSON.parse(readFileSync(file));
function checked(file, hash) {
  const bytes = readFileSync(file);
  assert.equal(sha(bytes), hash, 'Změněný vstup: ' + file);
  return bytes;
}
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, json('public/data/world/pipeline.json'));
assert.equal(pipeline.pipelineHash, 'dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612');
const dem = decodeTerrain(checked('public/data/terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const datum = dem.waterLevelAsl, height = (x, z) => sampleHeight(dem, x, z);
const world = (file, hash) => checked('public/data/world/' + file + '.bin', hash);
const tile = decodeTile(world('t_2_-1', '00c4a7424bf3f506105c9f15fa326b05d9259291482a21ab8ad59fc301459aa3'));
const westTile = decodeTile(world('t_1_-1', '57102919487875b9cd827dbb18458e29279461b9486f1ed3c8705ce1d03999dc'));
const lod = decodeLod(world('lod', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'));
const base = decodeBase(world('base', 'f29da871923175f3924bd48aec841a95b27e6ff27b6e9f2a7034ce3dd8097fc7'));
checked('src/data/passageIds.json', '524d36c206911a21cba2b53760d2076fce01a9c1ea785a79a6c51493ed067854');
const plan = passagePlanner(base.passages.filter(isBuildingPassage), height);
function place(rec) {
  const y = ring(rec.p).map(p => height(...p));
  return { rec, base: Math.min(...y), top: Math.max(...y) + rec.h };
}
const infos = tile.buildings.map(place);
markArcades(infos, tile.roads);
const links = bindOutlines(infos.map(b => ({ ...b, passage: plan([b.rec.p, ...b.rec.holes ?? []]) })), [...candidates, ...excluded]);
const portal = infos.find(b => b.rec.id === 36737322);
portal.passage = plan([portal.rec.p, ...portal.rec.holes ?? []]);
assert.ok(portal.passage);
for (const { info: { rec } } of links) {
  assert.ok(!westTile.buildings.some(b => b.id === rec.id) && !isHiddenBuilding(rec));
  assert.deepEqual(lod.tiles.filter(t => t.buildings.some(b => b.id === rec.id)).map(t => [t.tx, t.tz]), [[2, -1]]);
}
// Obálka odpovědi OSM obsahuje proměnlivý identifikátor procesu.
// Připnout celé pořadí uzlů a všechny značky, ne jen počet pater.
const ruian = JSON.parse(checked(join(dir, 'so.json'), '80ad1e8e706fb74860088fd3544340091ac4a539c4a6b7b9504f8e850eb0e6a2'));
for (const [i, code] of [21656461, 21656479, 21656487].entries()) {
  const so = ruian.features.filter(f => f.attributes.kod === code);
  assert.deepEqual(so.map(f => +f.attributes.cisladomovni), [1061 + i]);
  if (i === 2) continue;
  const osmId = links[i].info.rec.id;
  const { tags } = checkedOsmWay(json(join(dir, osmId + '.json')), osmId, [
    { version: 3, sha256: 'a7000258e1dc6348d87b535f67b9c4a5c015256d09b9fcacedde2611262060bd' },
    { version: 2, sha256: '541047444a81c18f55ffa9dcd7f93176704ee06b513f5d01b1b057f55c5b8183' },
  ][i]);
  assert.equal(+tags['ref:ruian:building'], code);
}
const archive = join(dir, 'east.zip');
assert.equal((await fileDigest(archive)).sha256, '7686a1be632e55b5da12366d3edbb12021483ce2e0ec761222edf2867d0df106');
const raw = readShapeArchive(archive, stem, krovakBounds(batch.bounds));
const outline = i => ring(links[i].info.rec.p);
const line = (i, j) => axis(outline(i)[j], outline(i)[(j + 1) % outline(i).length]);
const west = line(1, 2);
assert.deepEqual(outline(1).slice(2, 4), [outline(2)[0], outline(2).at(-1)]);
const profiles = links.map(b => trialProfile(b, raw, west, datum));

// Nezávislé kruhové výřezy v EPSG:5514. Žádné body ani výběr podle H do výstupu.
function cloud(layer, hash) {
  return checked(join(dir, layer + '.txt'), hash).toString().trim().split('\n').map(l => l.split(' ', 3).map(Number));
}
const laser = cloud('DMP1G', '05ffaa78614c96af248449ca373ea4c113db02cec3fe641b3ff4f221da123ae0');
const stereo = cloud('DMPOK-LAZ', 'd0b5f412fed35ed7dba0d566ccb6bfa0e4c9a18cedf25ec7800e72df9d0953a5');
const ground = cloud('DMR5G', '236982c6f09e3af5d8a07d975053ea942fe3d5fb51617119f2aac394f272ad43');
function survey(name, x, z, i, model) {
  const [e, n] = wgsToKrovak(...toLatLon(x, z));
  const stats = (points, radius) => {
    const values = points.filter(([u, v]) => (u - e) ** 2 + (v - n) ** 2 <= radius ** 2).map(p => p[2]).sort((a, b) => a - b);
    const k = values.length;
    return k ? { k, min: values[0], median: (values[(k - 1) >> 1] + values[k >> 1]) / 2, max: values.at(-1) } : null;
  };
  const stereoStats = stats(stereo, .4);
  assert.ok(stereoStats, 'Chybí vzorek ' + name);
  // Středy Stena leží mimo OSM, s DMP srovnávat originál, ne přisunutou střechu.
  const trial = profiles[i].at(x, z);
  const reference = model ?? trial?.top;
  return {
    name, x, z, e, n, reference, trial, laser: stats(laser, .4), laserWide: stats(laser, 1.5),
    stereo: stereoStats, dmr: stats(ground, 3), terrain: height(x, z) + datum
  };
}
function eave(name, x, z, i) {
  const walls = raw.filter(f => f.id === links[i].iprId && f.type === 'Stena' && f.rings[0].length === 4);
  const centers = walls.map(f => {
    const points = f.rings[0].map(p => iprToLocal(p, 0));
    const avg = k => points.reduce((v, p) => v + p[k] / 4, 0);
    const heights = new Set(points.map(p => p[1]));
    return { x: avg(0), z: avg(2), heights };
  }).filter(c => Math.hypot(x - c.x, z - c.z) < .02);
  assert.equal(centers.length, 1);
  const [c] = centers;
  assert.equal(c.heights.size, 2);
  return survey(name, c.x, c.z, i, Math.max(...c.heights));
}
const measurements = [
  eave('1061 ulice', 1045.85, -323.20, 0), eave('1062 ulice', 1028.28, -313.49, 1),
  eave('1062 žlab', 1017.115, -331.20, 1), eave('1063 ulice', 1014.81, -306.115, 2),
  survey('1061 práh obchodu', 1051.38049, -327.95878, 0, height(1051.38049, -327.95878) + datum),
];
// Tři odsazené řezy po fasádě, bez hledání vyšších bodů. Kontrola,
// zda se závěr změní při měření uvnitř pásu střechy místo přímo na hraně.
const transects = [[0, 1], [1, 1], [1, 4], [2, 0]].map(([i, j], k) => {
  const { name, x, z } = measurements[k];
  const edge = line(i, j), [s, d] = edge.project(x, z);
  return [-2, 0, 2].map(ds => {
    const [a, b] = [.6, 1.2].map(dd => survey(name, ...edge.at(s + ds, d + dd), i).stereo);
    return { name, ds, a, b, intercept: 2 * a.median - b.median };
  });
});
const stepS = [];
for (const i of [1, 2]) {
  const ends = profiles[i].steps.flatMap(({ a, b }) => [a, b]).map(([x, , z]) => west.project(x, z));
  const hits = ends.filter(([, d]) => Math.abs(d) < 1e-6);
  assert.equal(hits.length, 1);
  const s = hits[0][0];
  stepS.push(s);
  for (const ds of [-.8, .8]) for (const d of [-.8, .8]) {
    measurements.push(survey('s=' + s.toFixed(3) + ' ' + ds + '/' + d, ...west.at(s + ds, d), d > 0 ? 1 : 2));
  }
}

// Podmínky z inspect v #657, včetně původních směrů a kontrol mimo dvojici.
const round = v => +v.toFixed(3);
const sections = [];
function section(name, point, heights, shared = false) {
  for (const [asl, expected] of heights) sections.push({ name, point, asl, expected, shared });
}
const edgePoint = (i, j, t) => {
  const l = line(i, j);
  return d => l.at(l.length * t, -d);
};
for (const [name, i, j, t, high, clear, shared] of [
  ['1061 ulice', 0, 1, .5, 206.5, 208], ['1061 dvůr', 0, 5, .5, 206.5, 209],
  ['1062 ulice', 1, 1, .5, 206, 208], ['1062 dvůr', 1, 8, .5, 206, 208], ['1062 nízké křídlo', 1, 4, .5, 197, 199],
  ['1062 / 1061', 1, 0, .5, 210, 213, true], ['1062 / 1063 jih', 1, 2, .25, 205, 213, true], ['1062 / 1063 sever', 1, 2, .85, 201, 213, true],
]) section(name, edgePoint(i, j, t), [[191.5, true], [194, true], [195.5, true], [high, true], [clear, false]], shared);
for (const [name, x, z, nx, nz] of [['U Hájků sever', 1054.188, -296.324, -.455, -.890], ['U Hájků jih', 1062.493, -280.114, .450, .893]]) {
  const h = height(x, z) + datum;
  section(name, d => [x + nx * d, z + nz * d], [[h, false], [h + 3.9, true]]);
}
section('dvůr 1063', d => [1008 + d, -320], [[191, false], [196, false]]);

// Adaptér pro vodorovné řezy: původní Collision, jen v paměti zkoušky.
// Soused i průchod zůstávají načtené. Do objemu nevkládat falešné dílčí domy.
const index = checked('public/data/world/index.json', '565903e655321ec97b9cbd368f9eb65708b14cfcb9b68e9d714d90bbf67b4cbf');
const terrain = { bbox: JSON.parse(index).bbox, heightAt: height };
function collision(buildings) {
  const c = new Collision(terrain, { walls: [] });
  c.addTile('2,-1', buildings);
  return c;
}
function query({ move, ray, inside }, point, asl) {
  const y = asl - datum;
  return [1, -1].map(sign => {
    const [x, z] = point(.4 * sign), [u, v] = point(-.4 * sign), [a, b] = point(.1 * sign);
    const push = move.resolve(a, b, .2, y);
    return {
      exit: move.blocksExit({ x, y, z }, { x: u, y, z: v }), hit: push.hit, ray: round(ray.rayDistance(x, z, u, v, y)),
      inside: inside(x, z, y), push: round((push.x - a) * (x - u) + (push.z - b) * (z - v))
    };
  });
}
function replay(placed, trial) {
  const move = collision(trial ? [portal] : [portal, ...placed]);
  const ray = trial ? collision([portal]) : move;
  const inside = (x, z, y) => move.inside(x, z, y) || trial && profiles.some(({ at }, i) => {
    const info = placed[i];
    const ceiling = at(x, z);
    return !!ceiling && containsBody({ info: { ...info, top: ceiling.top - datum }, bottom: info.base - 3 }, x, z, y, height);
  });
  return (point, asl) => {
    if (trial) for (const [c, isRay] of [[move, false], [ray, true]]) {
      c.addSegs('profil', profiles.flatMap(p => p.segments(asl, isRay)));
    }
    return query({ move, ray, inside }, point, asl);
  };
}
function inspect(run) {
  const misses = [];
  const collision = sections.map(({ name, point, asl, expected, shared }) => {
    const directions = run(point, asl);
    for (const [i, d] of directions.entries()) {
      if (!(d.exit === expected && d.hit === expected && (expected ? d.push > 0 : d.push === 0)
        && Math.abs(d.ray - (expected ? .4 : .8)) < .002)) misses.push([name, round(asl), i, 'stěna']);
      if (!(shared && i === 0) && d.inside !== (i === 1 && expected)) misses.push([name, round(asl), i, 'objem']);
    }
    return { name, asl: round(asl), expected, shared, directions };
  });
  assert.equal(collision.length, 46);
  return { collision, misses };
}

// Sonda #617 jen pro kontrolu vzhledu, nikoli vstup do trialProfile.
const selection = candidates.map((c, i) => ({ ...c, slot: 101 + i }));
const objects = prepareObjects(raw, datum);
const matches = matchBuildings(tile.buildings, objects, selection);
const files = encodeTiles(acceptedObjects(matches, objects));
assert.equal(files.length, 1);
const [{ bytes }] = files;
const probe = sha(bytes);
assert.equal(probe, '12e35cfa03e46f3d28b9ae21afa9fe6083234a35b0e9d181dcf9100030e5aefd');
const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile);
const bound = bindIprBuildingTile(decoded, new Map(selection.map(o => [o.slot, o.id])), selection);
function hit({ position, index, extra }, origin, direction, limit) {
  const ray = new Ray(new Vector3(...origin), new Vector3(...direction));
  const vertex = i => new Vector3().fromArray(position, 3 * index[i]);
  let best = null;
  for (let i = 0; i < index.length; i += 3) {
    const p = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), true, new Vector3());
    if (!p) continue;
    const d = p.distanceTo(ray.origin);
    if (d <= limit && (!best || d < best.d)) best = { d, asl: p.y + datum, width: extra[4 * index[i] + 2] };
  }
  return best;
}
const down = (mesh, x, z) => hit(mesh, [x, 55, z], [0, -1, 0], 60)?.asl ?? null;
const horizontal = (mesh, point, h) => {
  const [x, z] = point(.4), [u, v] = point(-.4);
  return hit(mesh, [x, h - datum, z], [(u - x) / .8, 0, (v - z) / .8], .8);
};
function boundaries(run) {
  // 1063 je jeden dům v 2/−1, nikoli nová zeď v x = 1000.
  const seam = [999.999, 1000, 1000.001].map(x => profiles[2].at(x, -322).top);
  assert.ok(Math.max(...seam) - Math.min(...seam) < .01);
  for (const h of [195.5, 214]) {
    const through = run(d => [1000 + d, -322], h);
    assert.ok(through.every(d => !d.exit && !d.hit && d.ray === .8 && d.inside === (h === 195.5)));
  }
  // Rozlišit strany přímo na styku. Při s = 18 je ve 205 m plný jen soused.
  const between = run(d => west.at(18, d), 205);
  assert.deepEqual(between.map(d => d.inside), [false, true]);
  assert.ok(between.every(d => d.exit && d.hit && d.ray === .4));
  const jumps = stepS.map((s, j) => {
    const p = profiles[j + 1];
    const sides = [-.002, 0, .002].map(ds => p.at(...west.at(s + ds)).top);
    assert.ok(sides[0] - sides[2] > [5, 10][j]);
    assert.ok(Math.abs(sides[0] - sides[1]) < .01);
    const { a, b, lowA, lowB } = p.steps.find(({ a, b }) => [a, b].some(([x, , z]) => Math.abs(west.project(x, z)[1]) < 1e-6));
    const cut = axis([a[0], a[2]], [b[0], b[2]]);
    const upper = (a[1] + b[1]) / 2, lower = (lowA + lowB) / 2;
    for (const [h, block] of [[lower - 2, false], [(upper + lower) / 2, true], [upper + .5, false]]) {
      const row = run(d => cut.at(cut.length / 2, d), h);
      assert.ok(row.every(d => d.exit === block && d.hit === block && d.ray === (block ? .4 : .8)));
      assert.equal(row.filter(d => d.inside).length, block ? 1 : h < lower ? 2 : 0);
    }
    return { s, sides, upper, lower };
  });
  // Při pohybu je mez o 20 cm níž než u paprsku. U volume
  // ověřit práh samostatně o 40 cm uvnitř, nikoli pod okapem.
  const thresholds = [[0, 1], [1, 1], [1, 4]].map(([i, j]) => {
    const point = edgePoint(i, j, .5);
    const wall = profiles[i].at(...point(0)).top, volume = profiles[i].at(...point(-.4)).top;
    for (const delta of [-.01, .01]) {
      assert.ok(run(point, wall - .2 + delta).every(d => d.exit === (delta < 0)));
      assert.ok(run(point, wall + delta).every(d => d.ray === (delta < 0 ? .4 : .8)));
      assert.equal(run(point, volume - .2 + delta)[1].inside, delta < 0);
    }
    return { i, j, wall, volume };
  });
  return { seam, between, jumps, thresholds };
}
function variant(ipr) {
  const placed = links.map(({ info }, i) => {
    if (!ipr || i === 2) return info;
    const iprRoof = fitIprRoof(info.rec, bound.get(info.rec.id), info.base);
    assert.ok(iprRoof);
    return { ...info, iprRoof };
  });
  const old = replay(placed, false), run = replay(placed, true);
  const before = inspect(old), after = inspect(run);
  // Celý záznam inspect, nejen počty chyb. Jeho shodu s oběma
  // prohlížeči a všemi režimy ověřuje níže --browser.
  assert.equal(sha(JSON.stringify(before)), 'fbd079a31008f331a5f9b8f5c6e31d12ef53ede7f1d5c7551dd57db722365f4d');
  assert.deepEqual(after.misses, []);
  const houses = placed.slice(0, 2).map((b, i) => {
    const { rec: { id } } = b;
    const far = lod.tiles.find(t => t.tx === 2 && t.tz === -1).buildings.find(r => r.id === id);
    const { base, top } = place(far);
    const meshes = [buildTileGeometry([b], isHiddenBuilding),
    buildLodGeometry([{ b: { ...far, h: top - base }, base, tx: 2, tz: -1 }], height, true, ipr ? new Map([[id, b]]) : undefined)];
    const court = i ? [1019.6, -331] : [1039, -342];
    assert.equal(profiles[i].at(...court), null);
    const center = d => [court[0] + d, court[1]];
    assert.ok(!old(center, 191).some(d => d.inside));
    assert.ok(!run(center, 191).some(d => d.inside));
    const edges = outline(i).map((_, j) => {
      const point = edgePoint(i, j, .5);
      const faces = meshes.map(mesh => !!horizontal(mesh, point, 195.5));
      const blocked = fn => fn(point, 195.5).map(d => d.exit);
      const was = blocked(old), now = blocked(run);
      assert.deepEqual(faces, [ipr, ipr]);
      assert.deepEqual(was, [false, false]);
      assert.deepEqual(now, [true, true]);
      return { j, faces, was, now, ...profiles[i].at(...point(0)) };
    });
    const party = i ? [.25, .6, .85].flatMap((t, j) => [.002, .8].map(dx => {
      const [u, z] = edgePoint(i, 2, t)(0), x = u + dx;
      const [min, max] = [[210, 213], [206, 210], [201, 204]][j];
      const { top } = profiles[i].at(x, z);
      assert.ok(top >= min && top <= max);
      const drawn = meshes.map(m => down(m, x, z));
      return { t, dx, drawn, top, pass: drawn.every(h => h >= min && h <= max) };
    })) : [];
    const windows = horizontal(meshes[0], edgePoint(i, 1, .5), 204)?.width > 0;
    return { id, edges, party, windows, court: meshes.map(m => down(m, ...court)) };
  });
  return { before, after, houses, limits: boundaries(run) };
}
const missing = variant(false), present = variant(true);
assert.deepEqual(missing.before, present.before);
assert.deepEqual(missing.after, present.after);
assert.deepEqual(missing.limits, present.limits);
const { before, after, limits } = missing;
const issues = evidenceIssues(measurements);
for (const [mode, { houses }] of [['bez IPR', missing], ['s IPR', present]]) {
  for (const { id, windows, edges, court, party } of houses) {
    if (!windows) issues.push([mode, id, 'uliční pás']);
    if (court.some(y => y !== null)) issues.push([mode, id, 'zakrytý dvůr']);
    for (const { j, faces, now } of edges) if (faces.some(visible => visible !== now[0])) issues.push([mode, id, j, 'stěna']);
    for (const { t, dx, pass } of party) if (!pass) issues.push([mode, id, t, dx, 'západ']);
  }
}
// Počítat řezy jako #657, nikoli jednotlivé paprsky: v A tři, v B dva.
for (const [mode, n] of [['bez IPR', 3], ['s IPR', 2]]) {
  const failed = issues.filter(r => r[0] === mode && r.at(-1) === 'západ');
  assert.equal(new Set(failed.map(r => r[2])).size, n);
}
assert.ok(issues.some(r => r[0] === '1062 žlab' && r.at(-1) === 'rozpor'));
if (arg('browser')) for (const browser of ['chromium', 'firefox']) {
  const read = key => json(join(arg('browser'), browser, key + '.json'));
  const a = read('main'), b = read('davka'), c = read('chybi');
  assert.deepEqual(a.shape, c.shape);
  assert.notDeepEqual(a.shape.near, b.shape.near);
  assert.notDeepEqual(a.shape.far, b.shape.far);
  for (const result of [a, b, c]) {
    assert.deepEqual(result.observation, before);
    assert.deepEqual(result.door, a.door);
    assert.equal(result.door.osm, 354692390);
    assert.ok(Math.abs(result.door.y + datum - measurements[4].reference) < .001);
  }
}
console.log(JSON.stringify({
  pipeline, probe, measurements, transects, limits, before, after,
  missing: missing.houses, present: present.houses, issues,
}, null, 2));
if (process.argv.includes('--strict')) assert.equal(issues.length, 0, 'Nevydávat: nedoložené kóty nebo neshoda s kresbou. Viz issues.');
// Volitelně pouze binární sonda #617 pro místní server #657 do externího RAW.
if (process.argv.includes('--probe')) writeFileSync(join(dir, 'sonda.bin'), bytes, { flag: 'wx' });
