import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { petrinCuts } from '../../tools/ipr-3d/petrin-cuts.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

const read = path => readFileSync('public/data/' + path);
const borders = JSON.parse(readFileSync('tools/ipr-3d/borders/t_-4_0.json'));
const terrain = decodeTerrain(read('terrain.bin'));
const batch = petrinCuts([], terrain.waterLevelAsl, borders);
const { tx, tz, buildings } = decodeTile(read('world/' + batch.tile));
const tile = decodeIprTile(Uint8Array.from(read('ipr-3d/' + batch.tile)).buffer, tx, tz);
const sha = data => createHash('sha256').update(data).digest('hex');
const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);
const vertices = faces => new Set(faces.flatMap(f => f.points.map(p => p.join())));
const peak = tris => Math.max(...tris.flat().map(p => p[1]));

function digest({ slot, ipr: id, border }, faces) {
  const borders = border && new Map([[slot, { ...border, input: sha(JSON.stringify(faces)) }]]);
  const files = encodeTiles([{ slot, id, faces }], { borders });
  expect(files.map(f => f.file)).toEqual([batch.tile]);
  return sha(files[0].bytes);
}

// Bez archivů: obnovit z IPRB původní úhlopříčky i pořadí při ořezu.
// První pole udává indexy dekódovaných ploch, druhé jejich původní
// trojice jako indexy do spojeného seznamu bodů právě těchto ploch.
it.each([
  [1811, .55, [22, 23, 24, 26], [[3, 1, 2], [2, 0, 3], [11, 8, 6], [7, 11, 6]]],
  [1812, .91, [14, 16, 17, 30, 32, 53], [[3, 2, 0], [1, 8, 3], [1, 3, 0], [14, 11, 9], [10, 14, 9], [8, 17, 3]]],
  [1813, .12, [4, 5, 8, 9], [[5, 2, 0], [0, 1, 5], [0, 7, 8], [8, 1, 0]]],
  [1814, .12, [3, 4], [[5, 2, 0], [0, 1, 5]]],
  [1815, .21, [3, 6, 9, 11], [[5, 0, 2], [5, 0, 1], [2, 11, 0], [7, 11, 2]]],
])('Petřín %i: obě triangulace, všechny kóty a osazení v obou LOD', (slot, overlap, indices, triangles) => {
  const proof = batch.proofs.find(p => p.slot === slot);
  const after = tile.get(slot), before = after.slice();
  const points = indices.flatMap(i => after[i].points);
  indices.forEach((i, k) => { before[i] = { kind: 1, points: triangles[k].map(j => points[j]) }; });
  expect(digest(proof, before)).toBe(proof.original);
  expect(digest(proof, after)).toBe(proof.output);
  expect(vertices(after)).toEqual(vertices(before));
  expect(coverage(skin(before)).overlap).toBeCloseTo(overlap, 8);
  expect(coverage(skin(after)).overlap).toBeLessThan(1e-8);
  batch.checkCover(before, after, true, proof);
  expect(() => batch.checkCover(before, before, true, proof)).toThrow();
  expect(() => verifyRoofCut({ slot, faces: before }, proof, batch)).toThrow(/vstup/);

  const rec = buildings.find(b => b.id === proof.osm);
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(ring => {
    const pts = Array.from({ length: ring.length / 2 }, (_, i) => [ring[2 * i], ring[2 * i + 1]]);
    return [...pts, pts[0]];
  })];
  const base = Math.min(...footprint[0][0].map(([x, z]) => sampleHeight(terrain, x, z)));
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  expect(roof.eave).toBe(old.eave);
  for (const lod of ['near', 'far']) {
    expect(peak(roof[lod])).toBe(peak(old[lod]));
    const { gap, outside, overlap } = coverage(roof[lod], footprint);
    expect(gap + outside + overlap).toBeLessThan(.01);
  }
});

it('nepřijme chybějící přesah, jiný list ani překryv v plné přesnosti', () => {
  const other = borders.filter(p => p.slot !== 1811);
  expect(() => petrinCuts([], 0, other)).toThrow(/přesah/);
  const first = borders.find(p => p.slot === 1811);
  expect(() => petrinCuts([], 0, [...other, { ...first, sheet: '58-1' }])).toThrow(/přesah/);
  const faces = tile.get(1811);
  const proof = { ...batch.proofs[0], outline: coverage(skin(faces)).shape };
  batch.checkCover(faces, faces, false, proof);
  const duplicate = [...faces, faces.find(f => f.kind === 1)];
  expect(() => batch.checkCover(duplicate, faces, false, proof)).toThrow(/zdroje/);
});
