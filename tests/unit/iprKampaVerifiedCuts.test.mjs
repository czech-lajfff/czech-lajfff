import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { kampaDiagonal, kampaVerifiedCuts, verifyKampaBorder } from '../../tools/ipr-3d/kampa-verified-cuts.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';

const read = file => readFileSync('public/data/' + file);
const file = 't_-2_0.bin', slot = 4125, id = 71478;
const world = unpackWorldSync(read('world/' + file));
const after = decodeIprTile(Uint8Array.from(read('ipr-3d/' + file)).buffer, -2, 0).get(slot);
// Rekonstrukce předchozího IPRB pouze obrácením jedné úhlopříčky.
const before = after.slice();
const [a, d, c] = after[40].points, b = after[43].points[2];
before[40] = { kind: 1, points: [a, b, c] };
before[43] = { kind: 1, points: [d, b, a] };

it('Kampa 4125: oba celé otisky IPRB, stejná hranice, žádná záměna vstupu', () => {
  verifyKampaBorder(before, after);
  expect(() => verifyKampaBorder(after, after)).toThrow(/IPRB/);
  expect(() => verifyKampaBorder(before, before)).toThrow(/IPRB/);
  const object = { slot, id: 82797, faces: before, sheet: '57-1', invalid: [] };
  const rows = [{ slot, status: 'accepted', osmIds: [id], candidates: [{ id: object.id }] }];
  const hash = createHash('sha256').update(world).digest('hex');
  expect(() => kampaVerifiedCuts(file, rows, [object], hash)).toThrow(/vstup 4125/);
});

it('mění jen vnitřní úhlopříčku, nikoliv výškový zlom nebo převrácený zdroj', () => {
  const u = [-500, 10, 2], v = [-498, 10, 2], w = [-499, 10, 3], p = [-500, 10, 0];
  expect(kampaDiagonal([u, v, w], [p, v, u])).toEqual([[u, p, w], [w, p, v]]);
  expect(() => kampaDiagonal([u, v, [-499, 10.01, 3]], [p, v, u])).toThrow(/Zlom/);
  expect(() => kampaDiagonal([u, v, [-499, 10, 1]], [p, v, u])).toThrow(/úhlopříčka/);
});

it('71478: v obou LOD zachová dvůr, výšky i detaily, bez dvojího krytí na východě', () => {
  const terrain = decodeTerrain(read('terrain.bin'));
  const rec = decodeTile(world).buildings.find(r => r.id === id);
  const coarse = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === -2 && t.tz === 0);
  expect(coarse.buildings.find(r => r.id === id).p).toEqual(rec.p);
  const rings = [rec.p, ...rec.holes].map(p => {
    const points = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
    return [...points, points[0]];
  });
  const base = Math.min(...rings[0].map(([x, z]) => sampleHeight(terrain, x, z)));
  const old = fitIprRoof(rec, before, base), fixed = fitIprRoof(rec, after, base);
  expect(fixed.eave).toBe(old.eave);
  expect(fixed.details).toEqual(old.details);
  const peak = tris => Math.max(...tris.flat().map(p => p[1]));
  for (const lod of ['near', 'far']) {
    expect(coverage(old[lod]).overlap).toBeCloseTo(.2, 8);
    expect(peak(fixed[lod])).toBe(peak(old[lod]));
    const { gap, outside, overlap } = coverage(fixed[lod], [rings]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});
