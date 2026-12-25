// Pouze měření v paměti. Příprava pokusu A/B a otisky: docs/IPR-SVETLIK.md.
// Datový podklad © IPR Praha, CC BY 4.0; obrysy © přispěvatelé OpenStreetMap, ODbL 1.0.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile, decodeLod, decodeTerrain, tileFile } from '../../src/data/worldCodec.mjs';
import { buildTileGeometry, buildLodGeometry, markShopEdges } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import * as street from '../../tools/ipr-3d/candidates/p1-narodni.mjs';
import * as klarov from '../../tools/ipr-3d/candidates/p1-mala.mjs';
import { prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const arg = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const before = process.argv.includes('--pred');
assert.ok(arg('raw') && arg('ipr') && before !== !!arg('srovnat'), 'Viz docs/IPR-SVETLIK.md');
const read = file => readFileSync('public/data/' + file);
const hash = data => createHash('sha256').update(data).digest('hex');
const digest = data => hash(JSON.stringify(data));
const terrain = decodeTerrain(read('terrain.bin'));
const lod = decodeLod(read('world/lod.bin')).tiles;
const height = (x, z) => sampleHeight(terrain, x, z);
function levels({ p }) {
  const values = Array.from({ length: p.length / 2 }, (_, i) => height(p[2*i], p[2*i+1]));
  return [Math.min(...values), Math.max(...values)];
}

// Na rozdíl od otisku trojic zachytí změnu číslování i neodkazovaný vrchol.
function measure(file, bytes, rows, trial = false) {
  const { tx, tz, buildings, pois } = decodeTile(read('world/' + file));
  const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
  assert.equal(decoded.size, rows.length);
  const far = lod.find(t => t.tx === tx && t.tz === tz);
  return rows.map(({ id, slot }) => {
    const rec = buildings.find(b => b.id === id);
    const [base, max] = levels(rec);
    const iprRoof = fitIprRoof(rec, decoded.get(slot), base);
    assert.ok(iprRoof);
    const info = { rec, base, top: max + rec.h, iprRoof, streetHeight: height };
    markShopEdges([info], pois);
    const b = far.buildings.find(o => o.id === id);
    const [low, high] = levels(b);
    const item = { b: { ...b, h: b.h + (high - low) }, tx, tz, base: low };
    const meshes = [buildTileGeometry([info], () => false), buildLodGeometry([item], height, true, new Map([[id, info]]))];
    return { id, lods: meshes.map((g, i) => trial ? inspect(g, i, iprRoof.eave) :
      { position: hash(g.position), index: hash(g.index), triangles: g.index.length / 3 }) };
  });
}

// V indexech krytiny hledej celé protisměrné hrany, bez znalosti risers.
// Svislý řez přes mezeru: jednou z líce, nikdy z rubu, oboustranně právě jednou.
const same = (p, q) => p.x === q.x && p.z === q.z;
const normal = ([a, b, c]) => b.clone().sub(a).cross(c.clone().sub(a));
function inspect(g, level, eave) {
  const mesh = [];
  for (let i = 0; i < g.index.length; i += 3) {
    const t = [0, 1, 2].map(j => new Vector3().fromArray(g.position, g.index[i + j] * 3));
    if (t.some(p => p.y < Math.fround(eave))) continue;
    const n = normal(t);
    assert.ok(n.y >= 0 && n.dot(new Vector3().fromArray(g.normal, 3 * g.index[i])) > 0);
    if (level && !n.y) assert.ok(g.index.subarray(i, i + 3).every(k => g.extra[4*k + 2] === 1));
    mesh.push(t);
  }
  const cover = mesh.filter(t => normal(t).y > 0);
  assert.equal(cover.length, 56);
  const edges = cover.flatMap(t => t.map((a, i) => [a, t[(i+1)%3]]));
  const cuts = [], tips = [];
  for (const [a, b] of edges) for (const [c, d] of edges) {
    if (!same(a, d) || !same(b, c) || a.y + b.y <= c.y + d.y + .001) continue;
    assert.ok(a.y >= d.y && b.y >= c.y);
    const n = new Vector3(a.z - b.z, 0, b.x - a.x).normalize();
    const length = Math.hypot(a.x - b.x, a.z - b.z);
    const tip = a.equals(d) || b.equals(c);
    if (tip) {
      assert.ok(Math.abs(length - 4.29536) < .0001 && n.x > .20 && n.z > .97);
      assert.deepEqual([Math.min(a.y, b.y), Math.max(a.y, b.y), c.y, d.y], [28.5, 29.5, 28.5, 28.5]);
      tips.push([a, b, a.equals(d) ? c : d]);
    }
    const expected = before && tip ? [0, 0, 0, 0] : [1, 0, 1, 1];
    const sample = (s, v) => {
      const point = d.clone().lerp(c, s).lerp(a.clone().lerp(b, s), v);
      const count = triangles => [true, false].flatMap(cull => [1, -1].map(side => {
        const ray = new Ray(point.clone().addScaledVector(n, side * .002), n.clone().multiplyScalar(-side));
        return triangles.filter(t => ray.intersectTriangle(...t, cull, new Vector3())?.distanceTo(point) < .001).length;
      }));
      const hits = count(mesh);
      // U špičky může 1 mm zahrnout i prudký svah za hledaným bokem.
      const slope = count(cover);
      if (s === .5) assert.deepEqual(slope, [0, 0, 0, 0]);
      else if (slope.some(Boolean)) assert.deepEqual(slope, [0, 1, 1, 1]);
      assert.deepEqual(hits, expected.map((n, i) => n + slope[i]), JSON.stringify({ point, hits }));
      return hits;
    };
    cuts.push({ length, tip, hits: sample(.5, .5) });
    if (tip) for (const s of [.05, .25, .75, .95]) for (const v of [.1, .5, .9]) sample(s, v);
  }
  assert.equal(cuts.length, 13);
  assert.equal(tips.length, 2);
  const original = mesh.filter(t => !tips.some(side => side.every(p => t.some(q => q.equals(p)))));
  assert.equal(mesh.length, before ? 107 : 109);
  // Referenční indexované trojice nad okapem z #697, včetně pořadí a orientace.
  const signature = ts => digest(ts.map(t => t.map(p => p.toArray())));
  assert.equal(signature(original), [
    '1286ab8d487c0a8d45238c23a2ce2b97e759f1f684e2496a3286c8c70f90dba0',
    '0acb8164348394c695fd8107642f5293b127a2ac11f9adfaa0e79aacf49114ff',
  ][level]);
  return { cuts, triangles: mesh.length, sha256: signature(mesh), cover: signature(cover) };
}

const registry = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
const released = Object.entries(registry).flatMap(([file, rows]) => measure(file, read('ipr-3d/' + file), rows));
assert.equal(released.length, 17);
const control = tileFile(...klarov.batch.tile);
assert.ok(!registry[control]);
const archive = join(rawDirectory(arg('raw')), SOURCES.buildings.file);
assert.equal(hash(readFileSync(archive)), SOURCES.buildings.sha256);
const records = readShapeArchive(archive, 'BD3_Prah71', krovakBounds(klarov.batch.bounds));
const objects = prepareObjects(records, terrain.waterLevelAsl);
// Pořadí jen v paměti kodeku, žádná aktivace D5.
const rows = klarov.candidates.map((c, i) => ({ ...c, slot: i + 1 }));
const [packed] = encodeTiles(rows.map(({ iprId, slot }) => {
  const o = objects.find(o => o.id === iprId);
  assert.ok(o && !o.invalid.some(f => f.type === 'Strecha'));
  return { ...o, slot };
}));
assert.equal(packed.file, control);
const controls = measure(control, packed.bytes, rows);
const file = tileFile(...street.batch.tile);
assert.ok(!registry[file]);
const bytes = readFileSync(join(arg('ipr'), file));
assert.equal(hash(bytes), '386b56cb13ce2e3ed9b9b16d0a97bd168890cd15071358e1221d31a169f23005');
const [slot] = decodeIprTile(Uint8Array.from(bytes).buffer, ...street.batch.tile).keys();
const [trial] = measure(file, bytes, [{ ...street.candidates[0], slot }], true);
if (!before) {
  const a = JSON.parse(readFileSync(arg('srovnat')));
  assert.equal(a.before, true);
  assert.deepEqual(released, a.released);
  assert.deepEqual(controls, a.controls);
  assert.deepEqual(trial.lods.map(l => l.cover), a.trial.lods.map(l => l.cover));
}
console.log(JSON.stringify({ before, trial, released, controls }, null, 2));
