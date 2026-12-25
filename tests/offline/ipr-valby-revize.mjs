// Z A přes vite-node --dir=… (výstup dočasného B). Původní brána #642:
// vazby, plochy, normály, líce/ruby, obvod i sousedé v devíti dlaždicích.
import './petrin-strahov.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildTileGeometry, buildLodGeometry } from '../../src/world/buildingGeometry';
import { isCityWall } from '../../src/world/cityWalls';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { sampleHeight } from '../../src/world/heightfield';
import { collectIprLodNeighbours } from '../../src/world/iprLodSeams';
import { fitIprRoof } from '../../src/world/iprRoof';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const trial = process.argv.find(s => s.startsWith('--dir=')).slice(6);
const issued = 'public/data/ipr-3d';
const read = (dir, file) => readFileSync(join(dir, file));
const json = (dir, file) => JSON.parse(read(dir, file));
const world = 'public/data/world';
assert.deepEqual(worldPipelineHash(), json(world, 'pipeline.json'));
const terrain = decodeTerrain(read('public/data', 'terrain.bin'));
const height = (x, z) => sampleHeight(terrain, x, z);
const blocks = decodeLod(read(world, 'lod.bin')).tiles;
const manifest = json(trial, 'manifest.json');
const links = json(trial, 'osm-links.json');

// Pevné paprsky #642 / #659: oko a střed původní mezery, nikoli nově
// vybrané body po opravě. Datový podklad © IPR Praha, CC BY 4.0.
// Řez od domu po souseda: uvnitř domu, volná mezera, uvnitř souseda.
const houses = [
  {
    tx: -4, id: 27580898, neighbour: 278037144, pairs: 13, fills: 18,
    expected: [275.900, 276.036, 276.036],
    section: [[-1633, 404.3], [-1633, 402.5], [-1633, 400.5]],
    probes: [
      [[-1631.705654, 94.295467, 407.529282], [-1631.650879, 94.116582, 407.599991]],
      [[-1633.289394, 95.500041, 411.899994], [-1633.199951, 95.321156, 411.899994]],
      [[-1634.724885, 94.291965, 422.346000], [-1634.775208, 94.113079, 422.272057]],
    ],
  }, {
    tx: -5, id: 34686714, neighbour: 6268801, pairs: 15, fills: 16,
    expected: [295.037, 304.964, 309.324],
    section: [[-2178.38, 161.57], [-2178.85, 161.03], [-2179.33, 160.49]],
    probes: [
      [[-2174.580608, 112.469453, 162.943593], [-2174.650024, 112.290567, 162.999996]],
      [[-2174.983856, 111.906129, 161.283237], [-2175.070740, 111.727243, 161.261997]],
    ],
  },
];

const files = houses.map(h => tileFile(h.tx, 0));
const old = json(issued, 'manifest.json'), oldLinks = json(issued, 'osm-links.json');
assert.deepEqual(readdirSync(trial).sort(), [...readdirSync(issued), ...files].sort());
assert.deepEqual(manifest.inputs, old.inputs);
assert.deepEqual(links.bridges, oldLinks.bridges);
for (const [file, hash] of Object.entries(oldLinks.sources)) assert.equal(links.sources[file], hash, file);
assert.deepEqual(manifest.tiles.filter(t => !files.includes(t.file)), old.tiles);
for (const { file } of old.tiles) assert.deepEqual(read(trial, file), read(issued, file), file);
const extra = manifest.tiles.filter(t => files.includes(t.file));
assert.deepEqual(extra.map(t => t.slots.length), [1, 1]);
const added = new Set(extra.flatMap(t => t.slots));
assert.equal(added.size, 2);
assert.equal(links.buildings.length, oldLinks.buildings.length + 2);
assert.equal(manifest.objects.length, old.objects.length + 2);
assert.deepEqual(manifest.objects.filter(o => !added.has(o.slot)), old.objects);
assert.deepEqual(links.buildings.filter(b => !added.has(b.slot)), oldLinks.buildings);
for (const dir of [issued, trial]) {
  const size = readdirSync(dir).map(f => {
    const data = read(dir, f), gzip = gzipSync(data, { level: 9 }).length;
    if (files.includes(f)) assert.ok(gzip < 16 * 1024);
    return { file: f, bytes: data.length, gzip };
  });
  const sum = k => size.reduce((s, f) => s + f[k], 0);
  assert.ok(sum('gzip') < 48 * 1024);
  console.log({ bytes: sum('bytes'), gzip: sum('gzip'), nove: size.filter(f => files.includes(f.file)) });
}

function levels(p) {
  const ys = Array.from({ length: p.length / 2 }, (_, i) => height(p[2 * i], p[2 * i + 1]));
  return { base: Math.min(...ys), max: Math.max(...ys) };
}

function triangles(mesh) {
  const result = [];
  for (let i = 0; i < mesh.index.length; i += 3) {
    result.push(Array.from(mesh.index.subarray(i, i + 3), k => new Vector3().fromArray(mesh.position, k * 3)));
  }
  return result;
}

function check(mesh, far, roof, house) {
  const faces = triangles(mesh), edges = new Map();
  let fills = 0, pairs = 0;
  for (const [i, tri] of faces.entries()) {
    const ids = mesh.index.subarray(i * 3, i * 3 + 3);
    const vertical = mesh.normal[3 * ids[0] + 1] === 0;
    const fill = vertical && tri.some(p => p.y > roof.eave + .001);
    if (fill) fills++;
    for (const k of ids) {
      if (far) assert.equal(mesh.extra[k * 4 + 2], Number(fill), 'Příznak slepé výplně');
      else if (fill) assert.deepEqual([...mesh.extra.subarray(4 * k, 4 * k + 4)], [0, -1, 0, 0]);
    }
    if (vertical) continue;
    for (let j = 0; j < 3; j++) {
      const a = tri[j], b = tri[(j + 1) % 3];
      const key = [a, b].map(p => [p.x, p.z].join()).sort().join('/');
      if (edges.has(key)) {
        // Přesná shoda včetně Y po Float32, v opačném směru.
        assert.deepEqual(edges.get(key), [b, a], key);
        pairs++;
      } else edges.set(key, [a, b]);
    }
  }
  assert.deepEqual([pairs, fills], [house.pairs, house.fills]);
  return faces;
}

function hits(tris, ray, limit = Infinity) {
  const list = [];
  for (const tri of tris) {
    const q = ray.intersectTriangle(...tri, true, new Vector3());
    if (q && q.distanceTo(ray.origin) < limit) list.push(q.y);
  }
  return list;
}

for (const house of houses) {
  const { tx, id, neighbour } = house, file = tileFile(tx, 0);
  const { buildings } = decodeTile(read(world, file));
  const place = id => {
    const rec = buildings.find(b => b.id === id);
    assert.ok(rec && !isHiddenBuilding(rec));
    const { base, max } = levels(rec.p);
    return { rec, base, top: max + rec.h, streetHeight: height };
  };
  const info = place(id), adjacent = place(neighbour);
  const { slot } = links.buildings.find(b => b.id === id);
  const tile = decodeIprTile(Uint8Array.from(read(trial, file)).buffer, tx, 0);
  const roof = info.iprRoof = fitIprRoof(info.rec, tile.get(slot), info.base);
  const roofs = new Map([[id, info]]);
  const neighbours = collectIprLodNeighbours(buildings, [info.rec]);
  assert.equal(neighbours.size, 0, 'Samostatná valba nemá sdílet štít');
  const list = blocks.find(t => t.tx === tx && t.tz === 0).buildings.filter(b => !isHiddenBuilding(b)).map(b => {
    if (isCityWall(b)) return { b, base: 0, tx, tz: 0 };
    const { base, max } = levels(b.p);
    return { b: { ...b, h: b.h + (max - base) }, base, tx, tz: 0 };
  });
  const far = rows => buildLodGeometry(rows, height, true, roofs, neighbours);
  const mesh = [buildTileGeometry([info], isHiddenBuilding), far(list.filter(row => row.b.id === id))];
  if (tx === -4) {
    // Kódy aFac.w na obou koncích východní fasády pro rozbor chybějících
    // oken. Nezamykat vadný počet oken jako očekávaný výsledek.
    const original = buildTileGeometry([{ ...info, iprRoof: undefined }], isHiddenBuilding);
    for (const g of [original, mesh[0]]) {
      const wall = Array.from({ length: g.position.length / 3 }, (_, i) => i)
        .filter(i => g.normal[3 * i] > .99 && g.extra[4 * i + 2] > 0);
      assert.equal(wall.length, 4);
      console.log('Východ čp. 393 [z, aFac.w]', wall.slice(0, 2).map(i => [g.position[3 * i + 2], g.extra[4 * i + 3]]));
    }
  }
  const rest = list.filter(row => row.b.id !== id);
  assert.deepEqual(far(rest), buildLodGeometry(rest, height, true), 'Změna okolí LOD1');
  const block = far(list), fallback = buildLodGeometry(list, height, true);
  assert.deepEqual([(block.position.length - fallback.position.length) / 3, block.index.length - fallback.index.length],
    tx === -4 ? [62, 72] : [74, 84]);
  const surroundings = [triangles(buildTileGeometry([adjacent], isHiddenBuilding)), triangles(far(rest))];
  for (const [level, g] of mesh.entries()) {
    const skin = check(g, level, roof, house);
    for (const [other, around] of surroundings.entries()) {
      // Pro 1/1 použít přímo celý blok. Smíšené řezy jsou syntetické:
      // soused uvnitř téže dlaždice ve hře nepřepíná samostatně.
      const scene = level && other ? triangles(block) : skin.concat(around);
      for (const [eye, mid] of house.probes) {
        const p = new Vector3(...eye), dir = new Vector3(...mid).sub(p).normalize();
        for (const dy of [-.05, 0, .05]) {
          const ray = new Ray(p.clone().setY(p.y + dy), dir);
          assert.equal(hits(skin, ray, .4).length, 1, 'Průhled ' + mid);
          assert.equal(hits(scene, ray, .4).length, 1, 'Průhled nebo překryv v okolí ' + mid);
        }
      }
      const section = house.section.map(([x, z]) => hits(scene, new Ray(new Vector3(x, 200, z), new Vector3(0, -1, 0))));
      assert.deepEqual(section.map(h => h.length), [1, 0, 1]);
      const heights = section.flat().map(y => +(y + terrain.waterLevelAsl).toFixed(3));
      assert.deepEqual(heights, [house.expected[0], house.expected[1 + other]]);
      console.log(id, level + '/' + other, 'řez Bpv', heights, 'sond včetně kontrol', 3 * house.probes.length);
    }
  }
  for (const k of ['index', 'position']) assert.deepEqual(mesh[0][k], mesh[1][k], k);
}
