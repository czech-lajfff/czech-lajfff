import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import polygon from 'polygon-clipping';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { ujezdCuts } from '../../tools/ipr-3d/ujezd-verified-cuts.mjs';
import { verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

const read = file => readFileSync('public/data/' + file);
const sha = data => createHash('sha256').update(data).digest('hex');
const { tile, worldHash, proofs } = ujezdCuts;
const world = unpackWorldSync(read('world/' + tile));
const terrain = decodeTerrain(read('terrain.bin'));
const decoded = decodeIprTile(Uint8Array.from(read('ipr-3d/' + tile)).buffer, -3, 1);

// Z BIN lze vrátit původní úhlopříčky na mřížce, ne původní přesnost.
// U přesahu musí souhlasit i celé pokračování za hranou z = 500.
function restore(after, proof) {
  const before = after.slice();
  for (const { packed: [i, j], record } of proof.plates) {
    const [a, b, d] = after[i].points, c = after[j].points[1];
    before[i] = { kind: 1, points: [a, b, c] };
    before[j] = { kind: 1, points: record === 25662 ? [a, c, d] : [c, d, a] };
  }
  return before;
}

it.each(proofs)('Újezd $slot: celý slot před a po řezu, beze změny okolí', proof => {
  const { slot, ipr, neighbour } = proof;
  const digest = faces => {
    const input = sha(JSON.stringify(faces));
    const borders = neighbour ? new Map([[slot, { owner: tile, neighbour, ipr, input }]]) : undefined;
    const files = encodeTiles([{ slot, id: ipr, faces }], { borders });
    expect(files.map(t => t.file)).toEqual([tile]);
    return sha(files[0].bytes);
  };
  const after = decoded.get(slot), before = restore(after, proof);
  expect(sha(world)).toBe(worldHash);
  expect(digest(before)).toBe(proof.original);
  expect(digest(after)).toBe(proof.output);
  expect(() => verifyRoofCut({ slot, faces: before }, proof, ujezdCuts)).toThrow(/vstup slotu/);
  ujezdCuts.checkCover(before, after, true, proof);
  const changed = structuredClone(after);
  changed.at(-1).points[0][1] += .1;
  expect(() => ujezdCuts.checkCover(before, changed, true, proof)).toThrow();
});

it.each(proofs)('Újezd $slot: přesný obrys bez překryvu v obou LOD', proof => {
  const rec = decodeTile(world).buildings.find(b => b.id === proof.osm);
  const p = rec.p;
  const ring = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
  const base = Math.min(...ring.map(([x, z]) => sampleHeight(terrain, x, z)));
  const after = decoded.get(proof.slot), before = restore(after, proof);
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  if (proof.slot === 421) {
    // Ořez před sjednocením stále selže. Obrácený postup nesmí
    // spolknout překryv ani změnit pokrytí v žádné z úrovní.
    const clipped = before.slice(0, 2).map(({ points }) => {
      const edge = points.map(([x, , z]) => [x, z]);
      return polygon.intersection([[...ring, ring[0]]], [[...edge, edge[0]]]);
    });
    expect(() => polygon.union(...clipped)).toThrow(/ring/i);
    expect(fitIprRoof(rec, [...before, before[0]], base)).toBeNull();
    for (const surface of [old.near, old.far]) {
      const { gap, outside, overlap, degenerate } = coverage(surface, [[[...ring, ring[0]]]]);
      expect(degenerate).toBe(0);
      expect(gap + outside + overlap).toBeLessThan(1e-8);
    }
  }
  for (const lod of ['near', 'far']) {
    if (proof.slot === 420) {
      expect(coverage(old[lod]).overlap).toBeCloseTo(.0358, 4);
      expect(roof[lod].flat().some(p => p[2] < 500)).toBe(true);
      expect(roof[lod].flat().some(p => p[2] > 500)).toBe(true);
    }
    const { gap, outside, overlap } = coverage(roof[lod], [[[...ring, ring[0]]]]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
});

it('odchylku posuzuje uvnitř desky, nestačí stejné vrcholy', () => {
  const panel = dy => {
    const [a, b, c, d] = [[0, 0, 10], [0, 0, 0], [4, 2, 0], [4, 2 + dy, 10]];
    return [{ kind: 1, points: [c, d, a] }, { kind: 1, points: [a, b, c] }];
  };
  // Průsečík úhlopříček je uprostřed: 1,5 mm ano, 2,5 mm ne.
  const source = panel(.003);
  const fixed = ujezdCuts.cut(source, proofs[1]);
  ujezdCuts.checkCover(source, fixed, false, proofs[1]);
  expect(() => ujezdCuts.cut(panel(.005), proofs[1])).toThrow('Zlom desky');
  expect(() => ujezdCuts.checkCover(source, fixed, true, proofs[1])).toThrow('Jiná rovina');
});
