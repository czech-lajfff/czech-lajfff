// npx vite-node tests/dev/ipr-risers.mjs [--probe=/…/t_1_0.bin] [--save=A.json | --compare=A.json]
// Kontrola indexovaných sítí bez rendereru. Dočasný převod #602: docs/IPR-RISERS.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { roofFile } from '../lib/ipr-catalog.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry.ts';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { fitIprRoof } from '../../src/world/iprRoof.ts';

const arg = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);
const read = path => Uint8Array.from(readFileSync(path)).buffer;
const terrain = decodeTerrain(read('public/data/terrain.bin'));
const catalog = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
assert.ok(!(arg('save') && arg('compare')), 'Zvolte buď zápis A, nebo porovnání B.');
const before = arg('compare') && JSON.parse(readFileSync(arg('compare')));
const result = {};

function rays(triangles, point, normal, expected) {
  const hit = (sign, cull) => {
    const ray = new Ray(point.clone().addScaledVector(normal, sign * .01), normal.clone().multiplyScalar(-sign));
    return triangles.filter(t => {
      const q = ray.intersectTriangle(...t, cull, new Vector3());
      return q && q.distanceTo(point) < .001;
    }).length;
  };
  const counts = [hit(1, true), hit(-1, true), hit(1, false), hit(-1, false)];
  assert.deepEqual(counts, [expected, 0, expected, expected], 'Líc, rub a oba směry bez ořezu v ' + point.toArray());
}

function checkSide(triangles, { a, b, lowA, lowB, nx, nz }) {
  assert.equal(lowA, a[1]);
  const v = p => new Vector3(...p.map(Math.fround));
  const points = [v(a), v(b), v([b[0], lowB, b[2]])], n = new Vector3(nx, 0, nz);
  const added = triangles.filter(t => points.every(p => t.some(q => q.equals(p))));
  assert.equal(added.length, 1, 'Právě jeden nový nenulový trojúhelník');
  const [p, q, r] = added[0];
  const cross = q.clone().sub(p).cross(r.clone().sub(p));
  assert.ok(cross.dot(n) > 0, 'Líc podle indexů');
  const center = p.clone().add(q).add(r).divideScalar(3);
  for (const corner of points) rays(triangles, center.clone().lerp(corner, .5), n, 1);

  // Zásah shora na obou stranách musí potvrdit, že normála míří k nižší desce.
  const middle = points[0].clone().lerp(points[1], .5);
  const height = sign => {
    const ray = new Ray(middle.clone().addScaledVector(n, sign * .005).setY(1000), new Vector3(0, -1, 0));
    const hits = triangles.flatMap(t => {
      const q = ray.intersectTriangle(...t, true, new Vector3());
      return q ? [q.y] : [];
    });
    assert.ok(hits.length);
    return Math.max(...hits);
  };
  assert.ok(height(-1) > height(1), 'Sklon proti normále');
  // V rovině boku nesmí ležet jiná stěna přes stejný úsek.
  const along = points[1].clone().sub(points[0]).setY(0);
  const len = along.length();
  along.normalize();
  for (const t of triangles) {
    if (t === added[0] || !t.every(x => Math.abs(n.dot(x.clone().sub(p))) < .0002)) continue;
    const d = t.map(x => along.dot(x.clone().sub(points[0])));
    assert.ok(Math.max(...d) <= .0002 || Math.min(...d) >= len - .0002, 'Překryv stěn');
  }
  return { triangle: added[0], area: cross.length() / 2 };
}

function inspect(key, g, steps, probe) {
  const vertex = i => new Vector3().fromArray(g.position, g.index[i] * 3);
  const triangles = [];
  let reversed = 0;
  for (let i = 0; i < g.index.length; i += 3) {
    const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
    const cross = b.clone().sub(a).cross(c.clone().sub(a));
    if (!cross.lengthSq()) continue;
    const normal = new Vector3().fromArray(g.normal, g.index[i] * 3);
    if (!normal.y && cross.dot(normal) < 0) reversed++;
    triangles.push([a, b, c]);
  }
  if (probe) {
    const count = arg('save') ? 0 : 1;
    rays(triangles, new Vector3(680.90994, 28.9, 168.44971), new Vector3(.98058, 0, -.19612).normalize(), count);
    assert.equal(reversed, 0);
    assert.equal(steps.length, 2 + count);
  }
  const old = before?.[key];
  let side;
  if (before) {
    assert.ok(old && [0, 1].includes(steps.length - old.steps), key);
    assert.equal(reversed, old.reversed, key);
    if (steps.length > old.steps) {
      side = checkSide(triangles, steps.at(-1));
      console.log(key, '+1 bok, m²:', side.area.toFixed(5));
      if (probe) assert.ok(Math.abs(side.area - .251) < .001);
    }
  }
  const hash = createHash('sha256');
  for (const t of triangles) if (t !== side?.triangle) {
    hash.update(new Float32Array(t.flatMap(p => p.toArray())));
  }
  const digest = hash.digest('hex');
  if (old) assert.equal(digest, old.digest, key + ': ostatní plochy včetně pořadí vrcholů');
  result[key] = { steps: steps.length, reversed, digest };
}

function tile(file, rows, buffer, probe = false) {
  const { buildings, tx, tz } = decodeTile(read('public/data/world/' + file));
  const measured = decodeIprTile(buffer, tx, tz);
  for (const { id, slot } of rows) {
    const rec = buildings.find(b => b.id === id);
    const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
    const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
    const iprRoof = fitIprRoof(rec, measured.get(slot), base);
    assert.ok(iprRoof, String(id));
    const info = { rec, base, top, iprRoof };
    inspect(id + '/LOD0', buildTileGeometry([info], () => false), iprRoof.risers, probe);
    inspect(id + '/LOD1', buildLodGeometry([{ b: rec, base, tx, tz }], undefined, true, new Map([[id, info]])), iprRoof.farRisers, probe);
  }
}

for (const [file, rows] of Object.entries(catalog)) {
  const issued = rows.filter(r => !(arg('probe') && r.id === 30751771));
  if (issued.length) tile(file, issued, read('public/data/ipr-3d/' + roofFile(file)));
}
console.log('Kontrolovaných domů bez sondy:', Object.keys(result).length / 2);
if (arg('probe')) {
  const buffer = read(arg('probe'));
  assert.equal(createHash('sha256').update(new Uint8Array(buffer)).digest('hex'),
    '0ba3002cad57c7e213b3d68516d2746fbf4416158374cbadcc79dd44dca6f4aa');
  tile('t_1_0.bin', [{ id: 30751771, slot: 30 }], buffer, true);
}
if (before) assert.deepEqual(Object.keys(result).sort(), Object.keys(before).sort());
if (arg('save')) writeFileSync(arg('save'), JSON.stringify(result, null, 2));
