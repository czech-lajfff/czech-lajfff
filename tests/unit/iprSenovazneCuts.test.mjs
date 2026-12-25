import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { closedJoint, senovazneCuts, senovazneProof, senovazneTile } from '../../tools/ipr-3d/senovazne-cuts.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

const read = file => readFileSync('public/data/' + file);
const { slot, osm, pair: [i, j] } = senovazneProof;
const { buildings, tx, tz } = decodeTile(read('world/' + senovazneTile));
const after = decodeIprTile(Uint8Array.from(read('ipr-3d/' + senovazneTile)).buffer, tx, tz).get(slot);

// Obnovit přesně původní triangulaci desky 68830 z dekódovaných bodů.
const [a, d, c] = after[i].points, b = after[j].points[2];
const before = after.slice();
before[i] = { kind: 1, points: [b, c, a] };
before[j] = { kind: 1, points: [a, d, b] };

it('Senovážné: oba stupně končí v C, i po kvantování musí být na opačných stranách', () => {
  const left = { a: before[29].points[2], b: before[29].points[0] };
  const right = { a: before[26].points[2], b: before[26].points[0] };
  const grid = p => p.map(v => Math.round(v * 10));
  const edges = { faces: before, left, right, a, b, c, grid };
  const source = [[[a, d, b, c]], [[c, left.b, b]], [[c, a, right.a]]];
  expect(closedJoint(source, edges)).toBe(true);
  expect(closedJoint(source.slice(0, 2), edges)).toBe(false);
  expect(closedJoint(source, { ...edges, grid: () => [0, 0, 0] })).toBe(false);
  const changed = structuredClone(source);
  changed[1][0][0][1] += .001;
  expect(closedJoint(changed, edges)).toBe(false);
  expect(() => senovazneCuts([], 185.1)).toThrow(/68830/);
});

it('Senovážné 1300: výměna jediné úhlopříčky odstraní 0,11 m² překryvu bez změny kót', () => {
  const digest = faces => createHash('sha256').update(encodeTiles([{ slot, faces }])[0].bytes).digest('hex');
  expect(after[j].points).toEqual([c, d, b]);
  expect(digest(before)).toBe(senovazneProof.before);
  expect(digest(after)).toBe(senovazneProof.output);
  expect(() => verifyRoofCut({ slot, faces: before }, senovazneProof)).toThrow(/vstup/);

  const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
  expect(skin(before).filter(t => cross(t)[1] > 0)).toEqual([before[i].points]);
  const original = coverage(skin(before));
  expect(original.overlap).toBeCloseTo(.11, 8);
  const fixed = coverage(skin(after), original.shape);
  expect(fixed.gap + fixed.outside + fixed.overlap).toBeLessThan(1e-8);
  expect(skin(after).every(t => cross(t)[1] <= -.02)).toBe(true);

  const terrain = decodeTerrain(read('terrain.bin'));
  const rec = buildings.find(b => b.id === osm);
  const ring = p => Array.from({ length: p.length / 2 }, (_, k) => [p[2 * k], p[2 * k + 1]]);
  const base = Math.min(...ring(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(p => [...ring(p), [p[0], p[1]]])];
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  expect(roof.eave).toBe(old.eave);
  expect(roof.details).toEqual(old.details);
  const peak = triangles => Math.max(...triangles.flat().map(p => p[1]));
  for (const lod of ['near', 'far']) {
    expect(peak(roof[lod])).toBe(peak(old[lod]));
    expect(coverage(old[lod]).overlap).toBeGreaterThan(LIMIT);
    const { gap, outside, overlap } = coverage(roof[lod], footprint);
    expect(gap + outside + overlap).toBeLessThan(LIMIT);
  }
});
