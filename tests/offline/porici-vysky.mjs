// npx vite-node tests/offline/porici-vysky.mjs --raw=… [--probe=…] [--strict]
// Jen rozbor, žádné zápisy do hry. Zdroje, osy, odvození a reprodukce: docs/IPR-PORICI-VYSKY.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeIprTile, bindIprBuildingTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildTileGeometry, buildLodGeometry } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { batch, candidates, stem } from '../../tools/ipr-3d/candidates/p1-sever-2.mjs';
import { asPolygon, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { checkedOsmWay } from './porici-osm.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = arg('raw');
assert.ok(dir, 'Zadejte --raw=… dle docs/IPR-PORICI-VYSKY.md.');
const sha = data => createHash('sha256').update(data).digest('hex');
function checked(file, digest) {
  const d = readFileSync(file);
  assert.equal(sha(d), digest, file);
  return d;
}
const terrain = decodeTerrain(checked('public/data/terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const datum = terrain.waterLevelAsl, height = (x, z) => sampleHeight(terrain, x, z);
const world = decodeTile(checked('public/data/world/t_2_-1.bin', '00c4a7424bf3f506105c9f15fa326b05d9259291482a21ab8ad59fc301459aa3'));
const { bbox } = JSON.parse(readFileSync('public/data/world/index.json'));
const lod = decodeLod(checked('public/data/world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07')).tiles.find(t => t.tx === 2 && t.tz === -1);
const ruian = JSON.parse(checked(join(dir, 'so.json'), '80ad1e8e706fb74860088fd3544340091ac4a539c4a6b7b9504f8e850eb0e6a2'));
const osmVersions = {
  433226393: { version: 3, sha256: 'a7000258e1dc6348d87b535f67b9c4a5c015256d09b9fcacedde2611262060bd' },
  176619072: { version: 2, sha256: '541047444a81c18f55ffa9dcd7f93176704ee06b513f5d01b1b057f55c5b8183' },
};
const ways = candidates.map(({ id }) => checkedOsmWay(JSON.parse(readFileSync(join(dir, id + '.json'))), id, osmVersions[id]));
const survey = JSON.parse(readFileSync('tools/data/surveyed-building-roofs.json')).entries;
const path = join(dir, 'east.zip');
assert.equal((await fileDigest(path)).sha256, '7686a1be632e55b5da12366d3edbb12021483ce2e0ec761222edf2867d0df106');
const raw = readShapeArchive(path, stem, krovakBounds(batch.bounds));
const objects = prepareObjects(raw, datum);
const selection = candidates.map((c, i) => ({ ...c, slot: 101 + i }));
const selected = acceptedObjects(matchBuildings(world.buildings, objects, selection), objects);
assert.equal(selected.length, 2);
const files = encodeTiles(selected);
assert.equal(files.length, 1);
const [{ bytes }] = files;
assert.equal(sha(bytes), '12e35cfa03e46f3d28b9ae21afa9fe6083234a35b0e9d181dcf9100030e5aefd');
const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, ...batch.tile);
const bound = bindIprBuildingTile(decoded, new Map(selection.map(o => [o.slot, o.id])), selection);
assert.equal(bound.size, 2);

// Srovnávat v původních XY, ne přiřazovat kótu bodu vzdálenému o šířku přesahu.
function cloud(name, digest) {
  return checked(join(dir, name + '.txt'), digest).toString().trim().split('\n').map(l => l.split(' ').map(Number));
}
const ground = cloud('DMR5G', '236982c6f09e3af5d8a07d975053ea942fe3d5fb51617119f2aac394f272ad43');
const laser = cloud('DMP1G', '05ffaa78614c96af248449ca373ea4c113db02cec3fe641b3ff4f221da123ae0');
const surface = cloud('DMPOK-LAZ', 'd0b5f412fed35ed7dba0d566ccb6bfa0e4c9a18cedf25ec7800e72df9d0953a5');
function samples(x, z) {
  const [e, n] = wgsToKrovak(...toLatLon(x, z));
  const nearest = (points, radius) => points.flatMap(([u, v, h, cls, gps, contrast]) => {
    const d = Math.hypot(u - e, v - n);
    return d <= radius ? [{ u, v, h, cls, gps, contrast, d }] : [];
  }).sort((a, b) => a.d - b.d);
  const ok = nearest(surface, .4);
  assert.ok(ok.length);
  const heights = ok.map(p => p.h);
  return { x, z, e, n, game: height(x, z) + datum, dmr: nearest(ground, 12)[0],
    dmp: nearest(laser, 2).slice(0, 4), ok: ok[0], count: ok.length,
    range: [Math.min(...heights), Math.max(...heights)], contrastMax: Math.max(...ok.map(p => p.contrast)) };
}

const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const levels = rec => {
  const y = ring(rec.p).map(p => height(...p));
  return { rec, base: Math.min(...y), top: Math.max(...y) + rec.h };
};
const point = ([x, y, z]) => [x, y + datum, z];
const failures = [];
const profiles = [];
// Svislý řez plochou Stena: odlišit dolní hranu zdrojového modelu, DMR a herní terén.
function walls(id) {
  return raw.filter(o => o.id === id && o.type === 'Stena').map(o =>
    o.rings[0].map(p => iprToLocal(p, 0)));
}
// DMP 1G: dvojice na zlomu mezi modelem terénu a střechou, nikoli dvě
// nezávislá měření. Nenutit spárování tam, kde pod nízkým křídlem chybí pata.
function pairedHeights(wall, base) {
  const ends = wall.filter(p => p[1] === base).map(([x, , z]) => wgsToKrovak(...toLatLon(x, z)));
  assert.equal(ends.length, 2);
  const [[x, z], [u, v]] = ends, len = Math.hypot(u - x, v - z);
  const dx = (u - x) / len, dz = (v - z) / len;
  const values = [];
  for (const [a, b, h, cls] of laser) {
    const s = (a - x) * dx + (b - z) * dz;
    if (cls !== 6 || h < 195 || s < 2 || s > len - 2 || Math.abs((a - x) * dz - (b - z) * dx) > 1.5) continue;
    const low = laser.filter(([e, n, y, c]) => c === 6 && y < 193 && Math.abs(Math.hypot(e - a, n - b) - .1) <= .011);
    if (low.length === 1) values.push(h - low[0][2]);
  }
  values.sort((a, b) => a - b);
  const n = values.length;
  return n ? { n, min: values[0], median: (values[(n - 1) >> 1] + values[n >> 1]) / 2, max: values.at(-1) } : { n };
}
const sections = [
  [1061, 77169, 1045.85, -323.20], [1061, 77169, 1039.65, -340.33],
  [1062, 77288, 1028.28, -313.49], [1062, 77288, 1021.365, -332.85],
  [1062, 77288, 1017.115, -331.20], [1063, 77367, 1014.81, -306.115],
].map(([house, id, x, z]) => {
  const center = r => [0, 2].map(k => r.reduce((s, p) => s + p[k], 0) / r.length);
  const hits = walls(id).filter(r => {
    const [u, v] = center(r);
    return r.length === 4 && Math.hypot(u - x, v - z) < .02;
  });
  assert.equal(hits.length, 1, [x, z].join(','));
  const r = hits[0], y = r.map(p => p[1]);
  const base = Math.min(...y), eave = Math.max(...y);
  assert.ok(y.every(v => v === base || v === eave));
  const at = samples(...center(r));
  return { house, base, eave, wall: eave - base, aboveNearest: eave - at.dmr.h, pairs: pairedHeights(r, base), at };
});

// Nezávisle řez hotovými indexy; žádný předpoklad, že napojení okapu kopíruje zdroj.
function hit(mesh, origin, dir, limit) {
  const { position, index, extra } = mesh;
  const ray = new Ray(new Vector3(...origin), new Vector3(...dir));
  const v = i => new Vector3().fromArray(position, 3 * index[i]);
  let best = null;
  for (let i = 0; i < index.length; i += 3) {
    const p = ray.intersectTriangle(v(i), v(i + 1), v(i + 2), true, new Vector3());
    if (!p) continue;
    const d = p.distanceTo(ray.origin);
    if (d <= limit && (!best || d < best.d)) best = { d, asl: p.y + datum, width: extra[4 * index[i] + 2] };
  }
  return best;
}
for (const [i, { id, iprId }] of candidates.entries()) {
  const house = 1061 + i;
  const osm = ways[i];
  assert.equal(osm.nodes[0], osm.nodes.at(-1));
  const tags = osm.tags, code = +tags['ref:ruian:building'];
  assert.equal(tags.source, 'cuzk:ruian');
  assert.equal(code, [21656461, 21656479][i]);
  assert.equal(tags['building:levels'], '1');
  for (const k of ['height', 'roof:levels', 'building:part', 'min_height', 'building:min_level']) assert.ok(!(k in tags));
  assert.ok(!survey[id]);
  const so = ruian.features.find(f => f.attributes.kod === code).attributes;
  assert.equal(+so.cisladomovni, house);
  const rec = world.buildings.find(o => o.id === id), far = lod.buildings.find(o => o.id === id);
  assert.equal(rec.h, 3.3 * +tags['building:levels'] + 1);
  assert.equal(far.h, rec.h);
  const info = levels(rec), { base, top } = levels(far);
  const roof = fitIprRoof(rec, bound.get(id), info.base);
  assert.ok(roof);
  const shape = asPolygon(ring(rec.p)), block = asPolygon(ring(far.p));
  const filled = multiArea(polygon.difference(block, shape)), lost = multiArea(polygon.difference(shape, block));
  assert.ok(!rec.holes?.length && !far.holes?.length);
  const variants = [undefined, roof].map(iprRoof => {
    const placed = { ...info, iprRoof };
    const near = buildTileGeometry([placed], isHiddenBuilding);
    const distant = buildLodGeometry([{ b: { ...far, h: top - base }, base, tx: 2, tz: -1 }], height, true,
      iprRoof ? new Map([[id, placed]]) : undefined);
    const c = new Collision({ bbox, heightAt: height }, { walls: [] });
    c.addTile('2,-1', [placed]);
    const outline = ring(rec.p);
    const meshes = [near, distant];
    // Uvnitř zářezu mezi křídly nesmí mít izolovaný dům strop ani objem.
    const [cx, cz] = house === 1061 ? [1039, -342] : [1019.6, -331];
    const court = meshes.map(mesh => hit(mesh, [cx, 55, cz], [0, -1, 0], 60)?.asl ?? null);
    if (court.some(h => h !== null) || c.inside(cx, cz, 191 - datum)) failures.push([house, !!iprRoof, 'dvůr']);
    const edges = outline.map(([x, z], edge) => {
      const [u, v] = outline[(edge + 1) % outline.length], l = Math.hypot(u - x, v - z);
      const nx = (v - z) / l, nz = (x - u) / l, mx = (x + u) / 2, mz = (z + v) / 2;
      const at = (d, y) => ({ x: mx + d * nx, y, z: mz + d * nz });
      const y = 195.5 - datum, a = at(.4, y), b = at(-.4, y);
      const cross = [c.blocksExit(a, b), c.blocksExit(b, a)];
      const faces = meshes.map(mesh => hit(mesh, [a.x, y, a.z], [-nx, 0, -nz], .8));
      if (!cross.every(Boolean) || !faces.every(Boolean)) failures.push([house, !!iprRoof, edge, '195,5 m']);
      const upper = hit(near, [a.x, 204 - datum, a.z], [-nx, 0, -nz], .8);
      if (edge === 1 && !(upper?.width > 0)) failures.push([house, !!iprRoof, 'uliční pás']);
      return { edge, mx, mz, cross, faces, upper };
    });
    // 2 mm od obrysu východně a 80 cm stejným směrem, včetně dosazovaného pásu.
    const party = house === 1062 ? [.25, .6, .85].map(t => {
      const x = rec.p[4] + t * (rec.p[6] - rec.p[4]), z = rec.p[5] + t * (rec.p[7] - rec.p[5]);
      const at = dx => meshes.map(m => hit(m, [x + dx, 55, z], [0, -1, 0], 60)?.asl);
      const edge = at(.002), inside = at(.8);
      // Pod doloženou vysokou částí nesmí vzniknout propad, nad nízkým křídlem falešná zeď.
      const [min, max] = t === .25 ? [210, 213] : t === .6 ? [206, 210] : [201, 204];
      if (![...edge, ...inside].every(h => h >= min && h <= max)) failures.push([house, !!iprRoof, '1063', t]);
      return { t, x, z, edge, inside, reference: samples(x + .8, z) };
    }) : [];
    return { trial: !!iprRoof, collisionTop: info.top + datum, blockTop: top + datum, court, edges, party };
  });
  const model = objects.find(o => o.id === iprId);
  assert.deepEqual(model.dates, ['200908']);
  // Přímý průmět uzlů sousedních zdí na západní hranu 1062. V místě schodu
  // zůstanou obě výšky téhož domu. Přímka osazení není zdrojový profil.
  const west = [];
  if (house === 1062) {
    const [x, z, u, v] = rec.p.slice(4, 8), length = Math.hypot(u - x, v - z);
    const dx = (u - x) / length, dz = (v - z) / length;
    for (const neighbor of [iprId, 77367]) {
      for (const [a, h, b] of walls(neighbor).flat()) {
        const s = (a - x) * dx + (b - z) * dz, gap = (b - z) * dx - (a - x) * dz;
        if (h < 195 || s < -.5 || s > length + .5 || Math.abs(gap) > .2) continue;
        if (!west.some(w => w.id === neighbor && w.s === s && w.h === h)) west.push({ id: neighbor, a, b, s, gap, h });
      }
    }
    west.sort((a, b) => a.s - b.s);
    for (const id of [iprId, 77367]) {
      assert.ok(west.some(a => a.id === id && west.some(b => b.id === id && a.s === b.s && a.h - b.h > 5)));
    }
  }
  profiles.push({ house, west, id, version: osm.version, ruianLevels: so.pocetpodlazi, vertices: ring(rec.p), filled, lost,
    eave: roof.eave + datum, details: [bound.get(id).filter(f => f.kind === 2).length, roof.details.length],
    profiles: [roof.joins, roof.farJoins].map(joins => joins.map(({ a, b }) => [point(a), point(b)])),
    steps: [roof.risers, roof.farRisers].map(list => list.map(({ a, b, lowA, lowB }) =>
      [point(a), point(b), lowA + datum, lowB + datum])),
    variants });
}
const checks = [[1049, -334.4], [1016.5, -331], [1014, -328], [1013, -328], [1018.35, -316.25],
  [1015, -322], [1014.28, -324.76], [1015.21, -334.86]].map(([x, z]) => samples(x, z));
console.log(JSON.stringify({ sha: sha(bytes), sections, checks, profiles, failures }, null, 2));
if (arg('probe')) writeFileSync(arg('probe'), bytes, { flag: 'wx' });
if (process.argv.includes('--strict')) assert.equal(failures.length, 0, 'Neodpovídá zeď, kolize nebo fasáda. Viz failures.');
