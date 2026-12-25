// npx vite-node tests/offline/ipr-petrin-pruceli.mjs [--dir=…] [--pred] [--srovnat=…]
// Na čistém checkoutu otisky vydaných domů, s dočasným převodem navíc řada pod okapem.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeIprTile, bindIprBuildingTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, markShopEdges } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { probe } from '../../tools/ipr-3d/candidates/p1-petrin.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.split('=')[1];
const dir = arg('dir') ?? 'public/data/ipr-3d', before = process.argv.includes('--pred');
const read = file => readFileSync(join(dir, file));
const manifest = JSON.parse(read('manifest.json')), links = JSON.parse(read('osm-links.json'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const streetHeight = (x, z) => sampleHeight(terrain, x, z);
const digests = {};
const digest = mesh => sha(Buffer.concat([mesh.position, mesh.index, mesh.normal, mesh.color, mesh.extra]
  .map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength))));

function inspect(g, base, eave) {
  // Pod okapem je východní stěna jediná s normálou k +x a s délkou 21,7 m.
  const east = [], others = [];
  for (let i = 0; i < g.position.length / 3; i++) {
    const p = Array.from(g.position.subarray(3 * i, 3 * i + 3));
    const a = Array.from(g.extra.subarray(4 * i, 4 * i + 4));
    if (p[1] > eave + .001) assert.ok(a[1] <= 0, 'Nad okapem nesmí být okna.');
    if (g.normal[3 * i] > .99 && Math.abs(a[2] - 21.7) < .001) east.push({ p, a });
    else others.push([p, a]);
  }
  assert.equal(east.length, before ? 4 : 8);
  const [a, b, c, d] = east.slice(-4);
  assert.ok([c, d].every(v => Math.abs(v.p[1] - eave) < .001));
  assert.deepEqual(east.slice(0, 2).map(v => Math.round(v.a[3] * 20) / 20), [-320123, 6.15]);
  if (!before) {
    assert.deepEqual([a.p, b.p], [east[3].p, east[2].p]);
    assert.ok(a.p[1] - base > .5 + 3.12 && a.a[1] > 3.12);
  }
  // Rozbalení podle Buildings.ts, na skutečných vrcholech po převodu do Float32.
  const rise = v => Math.max(0, Math.floor(-v.a[3] / 160000)) / 4;
  const h = b.a[3] - 3.3, origin = a.p[1] - a.a[1];
  const sill = origin + 3.3 + .7 * h / 3.3, head = origin + 3.3 + 2.9 * h / 3.3;
  const mask = Array.from({ length: 7 }, (_, i) => {
    const u = (i + .5) / 7;
    return Number(origin + 3.6 + rise(a) * (1 - u) + rise(b) * u <= sill);
  }).join('');
  assert.equal(mask, before ? '0001111' : '1111111');
  assert.ok(head < eave, 'Celá šambrána se vejde pod okap.');
  console.error({ mask, sill, head, eave, vertices: g.position.length / 3, triangles: g.index.length / 3 });
  return sha(JSON.stringify(others));
}

for (const { file, slots, sha256 } of manifest.tiles) {
  const selected = links.buildings.filter(b => slots.includes(b.slot));
  if (!selected.length) continue;
  const [, tx, tz] = file.match(/^t_(-?\d+)_(-?\d+)\.bin$/).map(Number);
  const bytes = read(file), world = readFileSync('public/data/world/' + file);
  assert.equal(sha(bytes), sha256);
  assert.equal(sha(world), links.sources['world/' + file]);
  const faces = bindIprBuildingTile(decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz),
    new Map(selected.map(b => [b.slot, b.id])), links.buildings);
  const tile = decodeTile(world), placed = tile.buildings.map(rec => ({ rec }));
  markShopEdges(placed, tile.pois);
  for (const { id, slot } of selected) {
    const info = placed.find(p => p.rec.id === id), { rec } = info;
    const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => streetHeight(rec.p[i * 2], rec.p[i * 2 + 1]));
    const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
    const iprRoof = fitIprRoof(rec, faces.get(id), base);
    assert.ok(iprRoof, String(id));
    const house = { ...info, base, top, streetHeight, iprRoof };
    const near = buildTileGeometry([house], () => false);
    const far = buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[id, house]]));
    const fallback = buildTileGeometry([{ ...house, iprRoof: undefined }], () => false);
    if (id === probe.id) assert.equal(manifest.objects.find(o => o.slot === slot).id, probe.iprId);
    digests[id] = [id === probe.id ? inspect(near, base, iprRoof.eave) : digest(near), digest(far), digest(fallback)];
  }
}
assert.equal(Object.keys(digests).length, links.buildings.length);
if (arg('dir')) assert.ok(digests[probe.id], 'Chybí pokusná střecha.');
if (arg('srovnat')) assert.deepEqual(digests, JSON.parse(readFileSync(arg('srovnat'))));
console.log(JSON.stringify(digests, null, 2));
