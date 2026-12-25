import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { cross } from '../../tools/ipr-3d/geometry.mjs';
import { hradcanyCuts } from '../../tools/ipr-3d/hradcany-cuts.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles, QUANTIZATION } from '../../tools/ipr-3d/tiles.mjs';
import { plateBatch, verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

const read = file => readFileSync('public/data/' + file);
const sha = data => createHash('sha256').update(data).digest('hex');
const { tile, worldHash, proofs: [proof] } = hradcanyCuts;
const { slot, osm, cuts } = proof;
const world = unpackWorldSync(read('world/' + tile));
const after = decodeIprTile(Uint8Array.from(read('ipr-3d/' + tile)).buffer, -5, -1).get(slot);

// Kodek u tohoto slotu zachoval pořadí všech 150 ploch. Obnovíme jen
// původní úhlopříčky, nikoli souřadnice před zaokrouhlením.
const before = after.slice();
for (const { pair: [i, j] } of cuts) {
  const [a, d, c] = after[i].points, b = after[j].points[2];
  before[i] = { kind: 1, points: [b, c, a] };
  before[j] = { kind: 1, points: [a, d, b] };
}

it('Trčkovský palác: souhlasí oba IPR3, zaokrouhlený vstup nesmí nahradit originál', () => {
  const digest = faces => sha(encodeTiles([{ slot, faces }])[0].bytes);
  expect(sha(world)).toBe(worldHash);
  expect(digest(before)).toBe(proof.original);
  expect(digest(after)).toBe(proof.output);
  expect(() => verifyRoofCut({ slot, faces: before }, proof, plateBatch(hradcanyCuts))).toThrow(/vstup slotu 796/);
  const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
  const flipped = faces => faces.flatMap(({ kind, points }, i) => kind === 1 && cross(points)[1] > 0 ? [i] : []);
  expect(flipped(before)).toEqual([22, 39]);
  expect(flipped(after)).toEqual([]);
  const old = coverage(skin(before));
  expect(old.overlap).toBeCloseTo(.18, 8);
  const { gap, outside, overlap } = coverage(skin(after), old.shape);
  expect(gap + outside + overlap).toBeLessThan(1e-8);
});

it('stupně se smějí vystřídat jen v přesně společném vrcholu', () => {
  const [b, c, a] = before[39].points;
  const edge = (t, i) => ({ t, a: t[i], b: t[(i + 1) % 3] });
  const left = edge(before[9].points, 0), right = edge(before[10].points, 1);
  const grid = p => p.map(v => Math.round(v * QUANTIZATION));
  const check = changes => cuts[1].joint({ faces: before, left, right, a, b, c, grid, ...changes });
  expect(check({})).toBe(true);
  expect(check({ c: [c[0], c[1] + .001, c[2]] })).toBe(false);
  expect(check({ b: [b[0], left.b[1] + .001, b[2]] })).toBe(false);
  expect(check({ right: { ...right, t: left.t } })).toBe(false);
});

it('osazení zachová okap, hřeben, detaily i dvůr v obou LOD', () => {
  const terrain = decodeTerrain(read('terrain.bin'));
  const rec = decodeTile(world).buildings.find(b => b.id === osm);
  const ring = p => Array.from({ length: p.length / 2 + 1 },
    (_, i) => [p[2 * i % p.length], p[(2 * i + 1) % p.length]]);
  const footprint = [[rec.p, ...rec.holes].map(ring)];
  const base = Math.min(...ring(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  expect(roof.eave).toBe(old.eave);
  expect(roof.details).toEqual(old.details);
  const peak = triangles => Math.max(...triangles.flat().map(p => p[1]));
  for (const lod of ['near', 'far']) {
    expect(peak(roof[lod])).toBe(peak(old[lod]));
    expect(coverage(old[lod], footprint).overlap).toBeCloseTo(.1789115354, 8);
    const { gap, outside, overlap } = coverage(roof[lod], footprint);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});
