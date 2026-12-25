import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { closedSteps, kampaProofs, kampaTile } from '../../tools/ipr-3d/kampa-cuts.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

it('vyžaduje obě svislé stěny až do společného konce schodu', () => {
  const a = [0, 3, 0], b = [2, 5, 0], c = [1, 4, 0];
  const left = { a: [1, 5, 0], b: [2, 6, 0] }, right = { a: [0, 4, 0], b: c };
  const walls = [[[c, left.a, left.b, b]], [[c, a, right.a]]];
  const edges = { a, b, c, left, right };
  expect(closedSteps(walls, edges)).toBe(true);
  expect(closedSteps(walls.slice(0, 1), edges)).toBe(false);
  expect(closedSteps(walls, { ...edges, right: { ...right, b: left.a } })).toBe(false);
  const changed = structuredClone(walls);
  changed[0][0][0][1] += .00001;
  expect(closedSteps(changed, edges)).toBe(false);
});

const read = file => readFileSync('public/data/' + file);
const terrain = decodeTerrain(read('terrain.bin'));
const { buildings, tx, tz } = decodeTile(read('world/' + kampaTile));
const tile = decodeIprTile(Uint8Array.from(read('ipr-3d/' + kampaTile)).buffer, tx, tz);
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const peak = tris => Math.max(...tris.flat().map(p => p[1]));
function ring(p) {
  const points = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  return [...points, points[0]];
}

it.each(kampaProofs)('Kampa $slot: odstraní jediný převrácený klín, zachová kóty a detaily', proof => {
  const { slot, osm, pair: [i, j] } = proof;
  const after = tile.get(slot);
  const [a, d, c] = after[i].points, b = after[j].points[2];
  expect(after[j].points).toEqual([c, d, b]);
  // Vrátit jen původní úhlopříčku. Pořadí bodů je dáno triangulací SHP.
  const before = after.slice();
  before[i] = { kind: 1, points: [b, c, a] };
  before[j] = { kind: 1, points: slot === 4115 ? [d, b, a] : [b, a, d] };
  const digest = faces => createHash('sha256').update(encodeTiles([{ slot, faces }])[0].bytes).digest('hex');
  expect(digest(before)).toBe(proof.before);
  expect(digest(after)).toBe(proof.output);
  // Zaokrouhlené plochy nesmějí projít místo originálu z připnutého listu.
  expect(() => verifyRoofCut({ slot, faces: before }, proof)).toThrow(/vstup/);
  expect(skin(before).filter(t => cross(t)[1] > 0)).toEqual([before[i].points]);
  const original = coverage(skin(before));
  expect(original.overlap).toBeCloseTo(slot === 4115 ? 1.76 : .10, 8);
  const fixed = coverage(skin(after), original.shape);
  expect(fixed.gap + fixed.outside + fixed.overlap).toBeLessThan(1e-8);

  const rec = buildings.find(r => r.id === osm);
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(ring)];
  const base = Math.min(...footprint[0][0].map(([x, z]) => sampleHeight(terrain, x, z)));
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  expect(roof.eave).toBe(old.eave);
  expect(roof.details).toEqual(old.details);
  // 8243 zůstává celý, 8244 končí na obrysu OSM a v C má nulovou výšku.
  if (proof.walls) for (const steps of [roof.risers, roof.farRisers]) {
    expect(steps).toContainEqual(expect.objectContaining({
      a: [-541.6, 22.6, 384.1], b: [-541.2, 22.6, 383.8], lowA: b[1], lowB: c[1],
    }));
    const end = steps.find(s => s.b.every((v, k) => v === c[k]));
    expect(end.lowB).toBe(c[1]);
    expect(end.lowA).toBeLessThan(end.a[1]);
  }
  for (const lod of ['near', 'far']) {
    expect(peak(roof[lod])).toBeCloseTo(peak(old[lod]), 9);
    expect(Math.fround(peak(roof[lod]))).toBe(Math.fround(peak(old[lod])));
    expect(coverage(old[lod]).overlap).toBeGreaterThan(.01);
    const { gap, outside, overlap } = coverage(roof[lod], footprint);
    expect(gap + outside + overlap).toBeLessThan(.01);
  }
});
