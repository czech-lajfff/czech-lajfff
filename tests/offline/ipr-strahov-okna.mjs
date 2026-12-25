// npx vite-node tests/offline/ipr-strahov-okna.mjs [--pred] [--srovnat=…] [--bez-strahova]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { readCatalogs } from '../lib/ipr-catalog.mjs';
import { decodeIprTile, bindIprBuildingTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, markShopEdges } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { clippedIprRow } from '../../src/world/iprEavesWindows';
import { fitIprRoof } from '../../src/world/iprRoof';
import { candidates } from '../../tools/ipr-3d/candidates/p1-strahov.mjs';

const before = process.argv.includes('--pred'), withStrahov = !process.argv.includes('--bez-strahova');
const baseFile = process.argv.find(s => s.startsWith('--srovnat='))?.slice(10);
const read = file => readFileSync('public/data/ipr-3d/' + file);
const groups = readCatalogs();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const streetHeight = (x, z) => sampleHeight(terrain, x, z);
const hashes = {};
const digest = g => sha(Buffer.concat([g.position, g.normal, g.index, g.color, g.extra]
  .map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength))));

function inspect(g, rec, eave) {
  assert.ok(Math.abs(eave - 109.60) < .001);
  const x = rec.p[0], z = rec.p[1], dx = rec.p[2] - x, dz = rec.p[3] - z;
  const length = Math.hypot(dx, dz), nx = dz / length, nz = -dx / length;
  const point = i => new Vector3().fromArray(g.position, i * 3);
  const indices = g.index;
  for (const column of [392, 393, 394]) {
    const d = x * nz - z * nx - (column + .5) * 3.1;
    assert.ok(d > 0 && d < length);
    for (const y of [107.1, 109.56]) {
      const ray = new Ray(new Vector3(x - d * nz + nx, y, z + d * nx + nz), new Vector3(-nx, 0, -nz));
      let hits = 0;
      for (let k = 0; k < indices.length; k += 3) {
        const ids = [...indices.slice(k, k + 3)];
        const hit = ray.intersectTriangle(...ids.map(point), true, new Vector3());
        if (!hit || hit.distanceTo(ray.origin) > 1.01) continue;
        hits++;
        assert.ok(Math.abs(hit.distanceTo(ray.origin) - 1) < .001);
        assert.equal(Math.max(...ids.map(i => point(i).y)), Math.fround(eave));
        for (const i of ids) assert.deepEqual([...g.extra.slice(4 * i, 4 * i + 4)], [-5, 0, 0, before ? 0 : 160]);
      }
      assert.equal(hits, 1, 'Jediný líc plné stěny před kamerou.');
    }
  }
  assert.ok(g.extra.some((v, i) => i % 4 === 2 && v === 1), 'Slepé výplně musí zůstat.');
  for (let i = 0; i < g.position.length / 3; i++) {
    const j = 4 * i + 3;
    assert.equal(g.extra[j], !before && i < 16 ? 160 : 0);
    // Jediná povolená odlišnost v A/B byla právě ověřena.
    g.extra[j] = 0;
  }
}

for (const { manifest, links } of groups) for (const { file, slots, sha256 } of manifest.tiles) {
  const selected = links.buildings.filter(b => slots.includes(b.slot));
  if (!selected.length) continue;
  const logical = file.replace('.roofs.bin', '.bin');
  const [, tx, tz] = logical.match(/^t_(-?\d+)_(-?\d+)\.bin$/).map(Number);
  const bytes = read(file), world = readFileSync('public/data/world/' + logical);
  assert.equal(sha(bytes), sha256);
  assert.equal(sha(world), links.sources['world/' + logical]);
  const faces = bindIprBuildingTile(decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz),
    new Map(selected.map(b => [b.slot, b.id])), links.buildings);
  const tile = decodeTile(world), placed = tile.buildings.map(rec => ({ rec }));
  markShopEdges(placed, tile.pois);
  for (const { id, slot } of selected) {
    const info = placed.find(p => p.rec.id === id), { rec } = info;
    const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => streetHeight(rec.p[i * 2], rec.p[i * 2 + 1]));
    const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
    const iprRoof = fitIprRoof(rec, faces.get(id), base);
    assert.ok(iprRoof);
    const house = { ...info, base, top, streetHeight, iprRoof };
    const near = buildTileGeometry([house], () => false);
    const far = buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[id, house]]));
    const fallback = buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true);
    if (id === candidates[0].id) {
      assert.equal(manifest.objects.find(o => o.slot === slot).id, candidates[0].iprId);
      inspect(far, rec, iprRoof.eave);
    } else if (slot > 25) {
      const row = clippedIprRow(base, iprRoof.eave);
      for (let i = 0; i < far.extra.length / 4; i++) {
        const wall = far.normal[i * 3 + 1] === 0 && !far.extra[i * 4 + 2];
        assert.equal(far.extra[i * 4 + 3], wall ? row : 0, 'Řada oken v nové dávce ' + id);
      }
    } else assert.ok(far.extra.every((v, i) => i % 4 !== 3 || v === 0), 'Změna dříve vydaného domu ' + id);
    hashes[id] = [digest(near), digest(far), digest(fallback)];
  }
}
assert.equal(Object.keys(hashes).length, groups.reduce((n, g) => n + g.links.buildings.length, 0));
assert.equal(Object.hasOwn(hashes, candidates[0].id), withStrahov);
if (baseFile) assert.deepEqual(hashes, JSON.parse(readFileSync(baseFile)));
console.log(JSON.stringify(hashes, null, 2));
