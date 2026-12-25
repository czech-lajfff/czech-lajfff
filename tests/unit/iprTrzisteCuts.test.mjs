import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { trzisteCuts } from '../../tools/ipr-3d/trziste-cuts.mjs';
import { verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

const read = file => readFileSync('public/data/' + file);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const { tile, proofs } = trzisteCuts;
const world = unpackWorldSync(read('world/' + tile));
const { tx, tz, buildings } = decodeTile(world);
const roofs = decodeIprTile(Uint8Array.from(read('ipr-3d/' + tile)).buffer, tx, tz);
const terrain = decodeTerrain(read('terrain.bin'));
const face = (...points) => ({ kind: 1, points });
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const peak = tris => Math.max(...tris.flat().map(p => p[1]));
function ring(p) {
  const points = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  return [...points, points[0]];
}

it.each(proofs)('Tržiště $slot: zachová vrcholy, obvod a kóty i při kombinaci řezů', proof => {
  const { slot, osm, cuts: [{ pair: [i, j] }] } = proof;
  const after = roofs.get(slot);
  const digest = faces => sha(encodeTiles([{ slot, faces }])[0].bytes);
  expect(sha(world)).toBe(trzisteCuts.worldHash);
  expect(digest(after)).toBe(proof.output);

  // Rekonstrukce obou původních úhlopříček z BIN, bez archivu SHP.
  const before = after.slice();
  let partial;
  if (slot === 4026) {
    // Kodek vynechal dvě zhroucené plochy, indexy 28 a 27 jsou nyní 26 a 25.
    const [a, d, c] = after[26].points, b = after[25].points[2];
    expect(after[25].points).toEqual([c, d, b]);
    before[26] = face(b, c, a);
    before[25] = face(a, d, b);
    partial = before.slice();
  }
  const [a, d, c] = after[i].points, b = after[j].points[2];
  expect(after[j].points).toEqual([c, d, b]);
  before[i] = face(b, c, a);
  before[j] = slot === 4025 ? face(b, a, d) : face(d, b, a);
  expect(digest(before)).toBe(proof.before);
  expect(() => verifyRoofCut({ slot, faces: before }, proof, trzisteCuts)).toThrow(/vstup slotu/);
  expect(coverage(skin(before)).overlap).toBeCloseTo(slot === 4025 ? .4 : .2, 8);
  trzisteCuts.checkCover(before, after, true, proof);
  if (partial) expect(() => trzisteCuts.checkCover(before, partial, true, proof)).toThrow(/změna pokrytí/);

  const rec = buildings.find(b => b.id === osm);
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(ring)];
  const base = Math.min(...ring(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  expect(roof.eave).toBe(old.eave);
  expect(roof.details).toEqual(old.details);
  for (const lod of ['near', 'far']) {
    expect(peak(roof[lod])).toBeCloseTo(peak(old[lod]), 9);
    const { gap, outside, overlap } = coverage(roof[lod], footprint);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});

it('Tržiště 4028: obě úrovně uzavřou i dvůr po výměně úhlopříčky 0–2 za 1–3', () => {
  const faces = roofs.get(4028);
  expect(sha(JSON.stringify(faces))).toBe('c9160a8512eb342dd07635c569f43a6408f633feb9d4d84fba499d01a9ef108d');
  const [a, b, d] = faces[5].points;
  const c = faces[6].points[1];
  expect(faces[6]).toEqual(face(b, c, d));
  const before = faces.slice();
  before[5] = face(c, d, a);
  before[6] = face(a, c, b);
  expect(coverage(skin(before)).overlap).toBeGreaterThan(.33);
  expect(coverage(skin(faces)).overlap).toBeLessThan(1e-8);
  const rec = buildings.find(b => b.id === 73785);
  expect(rec.holes).toHaveLength(1);
  const ref = [[rec.p, ...rec.holes].map(ring)];
  const base = Math.min(...ring(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const roof = fitIprRoof(rec, faces, base);
  expect(roof.eave).toBeCloseTo(19.1, 8);
  for (const [mesh, joins] of [[roof.near, roof.joins], [roof.far, roof.farJoins]]) {
    const { gap, outside, overlap } = coverage(mesh, ref);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    const gpu = p => p.map(Math.fround);
    expect(mesh.every(t => cross(t)[1] > 0 && cross(t.map(gpu))[1] > 0)).toBe(true);
    const key = p => [Math.fround(p[0]), Math.fround(p[2])].join();
    expect(joins.map(j => key(j.a)).sort()).toEqual(joins.map(j => key(j.b)).sort());
  }
});
