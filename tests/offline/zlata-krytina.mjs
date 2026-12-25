// npx vite-node tests/offline/zlata-krytina.mjs --raw=/…/data-raw [--spolu]
// --spolu pouze v dočasné kopii s #674, #685 a iprRoof z #659.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, excluded } from '../../tools/ipr-3d/candidates/p1-hrad.mjs';
import { inspectSurface } from '../../tools/ipr-3d/fragment-seams.mjs';
import { asPolygon, clipTriangle, cross, triangulateFace } from '../../tools/ipr-3d/geometry.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { iprToLocal, krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { coverage, proposeRoof } from '../../tools/ipr-3d/roof-overlap.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { breakdown, offset, probe, splitStep } from '../../tools/ipr-3d/zlata-krytina.mjs';

const together = process.argv.includes('--spolu');
const raw = process.argv.find(a => a.startsWith('--raw='))?.slice(6);
const source = SOURCES.buildings, path = join(rawDirectory(raw), source.file);
assert.deepEqual(await fileDigest(path), { bytes: source.bytes, sha256: source.sha256 });
const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const close = (x, y, eps = 1e-6) => assert.ok(Math.abs(x - y) < eps, x + ' ≠ ' + y);
const terrain = decodeTerrain(read('terrain.bin')), datum = terrain.waterLevelAsl;
const tiles = [-2, -1].map(z => decodeTile(read('world/' + tileFile(-3, z))));
const north = tiles[0].buildings, house = north[3];
const { id, iprId } = excluded.find(b => b.id === house.id);
assert.deepEqual([id, iprId], [26426910, 68895]);
const records = readShapeArchive(path, 'BD3_Prah71', krovakBounds(batch.bounds));
const objects = prepareObjects(records, datum);
const match = matchBuildings(north, objects, [{ id, iprId, slot: 1 }]);
const picked = acceptedObjects(match, objects);
assert.deepEqual(picked.map(b => b.id), [iprId]);
assert.ok(picked[0].faces.every(f => f.kind === 1));
const original = picked[0].faces.map(f => f.points);
const own = records.filter(r => r.id === iprId);
const roofs = own.filter(r => r.type === 'Strecha');
const local = p => iprToLocal(p, datum);
const [x0, y0] = roofs[0].rings[0][0];
const native = ([x, y, h]) => [x - x0, h, y - y0];
const triangles = f => roofs.flatMap(r => triangulateFace(r.rings.map(ring => ring.map(f))));
assert.deepEqual(triangles(local), original);
assert.deepEqual(picked[0].dates, ['200908']);
const parents = roofs.flatMap(r => triangulateFace(r.rings.map(ring => ring.map(local))).map(() => r.record));
assert.deepEqual(parents, [45446, 45446, 45447, 45448, 45448, 97887, 97887]);
const wall = own.find(r => r.type === 'Stena' && r.record === 45449).rings[0].map(local);
const parts = splitStep(original[0], original[5], wall);
assert.ok(parts);
const split = [parts[0], ...original.slice(1), parts[1]];
assert.equal(proposeRoof(picked[0].faces), null);

function levels(b) {
  const heights = Array.from({ length: b.p.length / 2 }, (_, i) => sampleHeight(terrain, b.p[i * 2], b.p[i * 2 + 1]));
  return { base: Math.min(...heights), top: Math.max(...heights) + b.h };
}
const ring = Array.from({ length: house.p.length / 2 }, (_, i) => [house.p[2 * i], house.p[2 * i + 1]]);
const footprint = asPolygon(ring);
const { base, top } = levels(house);
const control = pack(original);
assert.equal(control.sha256, '6720388e0436995ab126e3d17041c07c82eeaf5697493256b21495bc0ec802ed');
// Tři pokusy s jednou osou převzatou ze skutečného dekodéru.
const byAxis = [0, 1, 2].map(axis => {
  const changed = original.map((t, i) => t.map((p, j) =>
    p.map((v, k) => k === axis ? control.decoded[i][j][k] : v)));
  return breakdown(changed);
});
assert.equal(house.h, 4.3);
for (const { position } of meshes(house, house)) {
  close(Math.max(...position.filter((_, i) => i % 3 === 1)), Math.fround(top));
}
const report = {
  source: source.sha256, parents, byAxis, match: match[0].candidates, native: breakdown(triangles(native)),
  heights: { datum, base, top, h: house.h, low: original[5][1][1], high: original[0][0][1] },
};

close(report.native.overlap, .000838646, 1e-9);
byAxis.forEach(({ overlap }, i) => close(overlap, [.075481430, .000838571, 0][i], 1e-9));

// V obou případech jen kopie. Neexistující blok č. 12 pro LOD1 vkládáme
// do izolovaného volání funkce, nikoli do vydaného souboru.
function meshes(rec, block, iprRoof) {
  const placed = { rec, ...levels(rec), iprRoof };
  const { base, top } = levels(block);
  const entry = { b: { ...block, h: top - base }, base, tx: -3, tz: -2 };
  return [buildTileGeometry([placed], isHiddenBuilding),
    buildLodGeometry([entry], undefined, true, iprRoof && new Map([[rec.id, placed]]))];
}

// Oba klíny výplně: na hraně nad vodorovnou deskou 97887 je výška
// triangulovaného pásu lineární. Nový dotaz na nejbližší desku uprostřed
// najde ale přímo spodní hranu. Vzdálenost špičky od obrysu odliší boky.
function profiles(fitted, decoded) {
  const shape = coverage(decoded).shape;
  const strip = fitted.filter(t => {
    const { sum, outside } = coverage([t], shape);
    return Math.abs(sum - outside) < 1e-8;
  });
  const point = ([x, z]) => [x, 0, z];
  const sides = strip.flatMap(t => t.flatMap((p, i) => {
    const q = t[(i + 1) % 3];
    if (Math.abs(Math.abs(p[1] - q[1]) - .6) > 1e-6) return [];
    const [high, tip] = p[1] > q[1] ? [p, q] : [q, p];
    const mid = high.map((v, k) => (v + tip[k]) / 2);
    const low = decoded.slice(5, 7).flatMap(t => t.filter((a, j) => {
      const { distance, t: u } = offset(a, t[(j + 1) % 3], mid);
      return u > 0 && u < 1 && Math.abs(distance) < 1e-8;
    }));
    if (!low.length) return [];
    assert.equal(low.length, 1);
    const onBoundary = ring.some((a, j) => {
      const { distance, t } = offset(point(a), point(ring[(j + 1) % ring.length]), tip);
      return t >= 0 && t <= 1 && Math.abs(distance) < 1e-8;
    });
    return [{ high, tip, onBoundary, linear: mid[1], measured: low[0][1] }];
  })).sort((a, b) => a.tip[2] - b.tip[2]);
  assert.deepEqual(sides.map(s => s.onBoundary), [true, false]);
  for (const s of sides) close(s.linear - s.measured, .3);
  return sides;
}

function inspect(mesh, fitted) {
  const { position, index } = mesh;
  const all = Array.from({ length: index.length / 3 }, (_, i) => [0, 1, 2].map(j => {
    const k = index[3 * i + j] * 3;
    return Array.from(position.slice(k, k + 3));
  }));
  const upper = all.filter(t => cross(t)[1] > 0);
  assert.deepEqual(upper, fitted.map(t => t.map(p => p.map(Math.fround))));
  const defects = inspectSurface(upper).defects;
  assert.ok(defects.every(d => d.state === 'otevřený'));
  const cuts = defects.map(d => probe(d, all)).sort((a, b) => a.z - b.z);
  const bytes = [position, mesh.normal, mesh.color, mesh.extra, index].reduce((s, a) => s + a.byteLength, 0);
  return { vertices: position.length / 3, triangles: all.length, bytes, position: sha(position), index: sha(index),
    fitted: breakdown(fitted, footprint), mesh: breakdown(upper, footprint), cuts };
}

function pack(tris) {
  const clipped = tris.flatMap(t => clipTriangle(t, [-1500, -1000, -1000, -500]));
  assert.deepEqual(clipped, tris);
  const files = encodeTiles([{ slot: 1, faces: tris.map(points => ({ kind: 1, points })) }]);
  assert.deepEqual(files.map(f => f.file), [tileFile(-3, -2)]);
  const { bytes } = files[0];
  const faces = decodeIprTile(Uint8Array.from(bytes).buffer, -3, -2).get(1);
  assert.equal(faces.length, tris.length);
  const decoded = faces.map(f => f.points);
  assert.ok(decoded.every(t => cross(t)[1] < -.02));
  return { faces, decoded, bytes: bytes.length, sha256: sha(bytes) };
}

for (const [name, tris] of Object.entries({ A: original, B: split })) {
  const { faces, decoded, bytes, sha256 } = name === 'A' ? control : pack(tris);
  const roof = fitIprRoof(house, faces, base);
  assert.ok(roof && !roof.details.length);
  const before = breakdown(tris, coverage(original).shape);
  const after = breakdown(decoded, coverage(control.decoded).shape);
  const placed = meshes(house, house, roof);
  const lod = placed.map((mesh, i) => inspect(mesh, i ? roof.far : roof.near));
  const sides = profiles(roof.near, decoded);
  assert.deepEqual(profiles(roof.far, decoded), sides);
  for (const risers of [roof.risers, roof.farRisers]) {
    assert.equal(risers.length, 2);
    assert.deepEqual(risers[1].a, sides[0].tip);
    assert.deepEqual(risers[1].b, sides[0].high);
  }
  const eave = roof.eave - top;
  close(roof.eave, decoded[5][1][1]);
  close(eave, 5.399405);
  const step = t => t[0][0][1] - t[5][1][1];
  close(step(tris), .606);
  close(step(decoded), .6);
  const distance = t => offset(t[0][0], t[0][1], t[5][1]);
  const result = { before, after, offset: [distance(tris), distance(decoded)],
    bytes, sha256, eave, seamWidth: roof.seamWidth, sides, risers: roof.risers, lod };
  if (name === 'A') {
    for (const t of [roof.near, roof.far]) {
      // Původ dvojic ještě před Float32: 1 a 8 leží na deskách, 16 je celý mimo ně.
      close(coverage([t[1]], coverage(decoded.slice(0, 2)).shape).outside, 0, 1e-8);
      close(coverage([t[8]], coverage(decoded.slice(5, 7)).shape).outside, 0, 1e-8);
      const filler = coverage([t[16]], coverage(decoded).shape);
      close(filler.sum, filler.outside, 1e-8);
    }
    for (const [stage, area] of [[before, .000838571], [after, .049856425]]) {
      close(stage.overlap, area, 1e-9);
      assert.deepEqual(stage.pairs.map(p => [p.i, p.j]), [[0, 5]]);
    }
  } else {
    for (const stage of [before, after]) close(stage.overlap + stage.outside, 0, 1e-8);
    close(before.gap, .000392326, 1e-9);
    close(after.gap, .025143575, 1e-9);
    assert.deepEqual(decoded[0][1], [decoded[5][1][0], decoded[0][0][1], decoded[5][1][2]]);
  }
  for (const [level, { fitted, mesh, cuts }] of lod.entries()) {
    close(fitted.gap + fitted.outside, 0, 1e-8);
    close(fitted.overlap, after.overlap, 1e-8);
    close(mesh.overlap, name === 'A' ? .049912602 : 0, 1e-9);
    const steps = cuts.filter(c => c.height > .59);
    assert.deepEqual(steps.map(c => c.hits.length > 0), name === 'A' ? [true, false] : [true, true, false]);
    for (const c of steps) {
      close(c.height, .599998);
      assert.ok(c.hits.every(h => h.vertical));
    }
    const small = cuts.filter(c => c.height <= .59).map(c => c.height).sort((a, b) => a - b);
    const middle = name === 'A' ? .008743 : .006645;
    const expected = level && !together ? [.005417, middle, middle, .013107] : [];
    assert.equal(small.length, expected.length);
    small.forEach((v, i) => close(v, expected[i]));
    if (name === 'A') {
      assert.deepEqual(fitted.pairs.map(p => [p.i, p.j]), [[1, 8]]);
      assert.deepEqual(mesh.pairs.map(p => [p.i, p.j]), [[1, 8], [1, 16]]);
      close(mesh.pairs[0].area, .049909554, 1e-9);
      close(mesh.pairs[1].area, .000003047, 1e-9);
      close(steps[1].x, -1179.337, .0005);
      close(steps[1].z, -516.104, .0005);
    }
  }
  if (together) result.neighbours = await neighbours(placed, name);
  report[name] = result;
}
console.log(JSON.stringify(report, null, 2));

// Nevytvářet druhé řešení obrysů. Jen v kombinované kopii znovu použít
// B z #674 a dvě konfigurace 84 z #685. Skutečné indexy, obě pořadí.
async function neighbours(placed, name) {
  const { retain, inspect: inspect514 } = await import('../../tools/ipr-3d/zlata-ulicka-lod.mjs');
  const { modes, sections, surface, variants } = await import('../../tools/ipr-3d/zlata-dvanact.mjs');
  const trial = retain(decodeLod(read('world/lod.bin')), tiles, isHiddenBuilding);
  const blocks = lod => lod.tiles.find(t => t.tx === -3 && t.tz === -2).buildings;
  const coarse = blocks(trial).find(b => b.id === north[84].id);
  const options = variants(north[84], coarse);
  const indices = [3, 84, 90, 91];
  assert.deepEqual(indices.map(i => north[i].id), [id, 1568419071, 1568419078, 1568419079]);
  const result = {};
  for (const [label, option, hash] of [
    ['A', 0, '412c395d00a2c61d99c0fc6a108f59c7dd7cc87fc4fae86a501b0a838a82f9e3'],
    ['C', 3, '9c210cf20cc1a5f8a6473ff6dd8044c38985f26b28946a5ea722a603cac247dc'],
  ]) {
    coarse.p = options[option].p;
    const bytes = encodeLod(trial);
    assert.equal(sha(bytes), hash);
    const list = blocks(decodeLod(bytes)), rows = new Map(), cuts = {};
    for (const i of indices) {
      const rec = north[i], block = list.find(b => b.id === rec.id);
      if (i !== 84) assert.deepEqual(block.p, rec.p);
      const pair = i === 3 ? placed : meshes(rec, block);
      rows.set(i, { rec, lod: pair.map(m => surface(rec, m)) });
    }
    for (const [j, b] of indices.entries()) for (const a of indices.slice(0, j)) {
      const forward = sections(rows.get(a), rows.get(b));
      const reverse = sections(rows.get(b), rows.get(a));
      for (const mode of modes) {
        const f = forward[mode], r = reverse[mode[1] + mode[0]];
        close(f.intersection, r.intersection, 1e-8);
        if (a === 3 && b === 84) {
          const farGap = label === 'A' && mode[1] === '1';
          const [gap, overlap, area] = name === 'A' ? [.532791, -.052311, .346272] : [.532809, -.052293, .346224];
          close(f.middle[0], farGap ? gap : overlap);
          close(f.intersection, farGap ? 0 : area);
        } else if (a === 84 && b === 91) {
          const farGap = label === 'A' && mode[0] === '1';
          close(f.middle[0], farGap ? .741495 : -.057356);
          close(f.intersection, farGap ? 0 : .149017);
        } else if (a === 3 && b === 90) {
          close(f.middle[0], -.022616);
          close(f.intersection, .151325);
        } else {
          close(f.intersection, 0, 1e-8);
          if (b === 91) close(f.middle[0], a === 3 ? .008913 : .008899);
        }
      }
      cuts[a + '/' + b] = forward;
    }
    result[label] = cuts;
  }
  for (const mesh of placed) {
    const { openings } = inspect514(mesh, house);
    assert.equal(openings.filter(o => !o.blocked).length, 1);
  }
  return result;
}
