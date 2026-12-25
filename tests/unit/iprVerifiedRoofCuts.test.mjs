import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { coverage, proposeRoof } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { verifiedRoofCuts, verifyRoofCut } from '../../tools/ipr-3d/verified-roof-cuts.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const face = (...points) => ({ kind: 1, points });
const a = [-1201, 6, 2.01], b = [-1205, 6, 2.11], c = [-1203, 6, 2.0595];
const d = [-1203, 6, 4], q = [-1203, 3, 1];
const low = ([x, , z]) => [x, 3, z];
const detail = { kind: 2, points: [a, b, low(a)] };
const wedge = [face(b, c, a), face(b, a, d)];
const adjacent = [face(a, c, q), face(c, b, q)];
const object = { slot: 1, faces: [...wedge, ...adjacent, detail] };
const input = o => sha(JSON.stringify(o.faces));
const output = o => sha(encodeTiles([o])[0].bytes);
const fixed = { ...object, faces: [face(a, d, c), face(c, d, b), ...adjacent, detail] };
const proof = { pair: [0, 1], input: input(object), output: output(fixed) };

it('odliší společnou hranu jedné desky od schodu; nezmění obvod, detail ani vstup', () => {
  const copy = structuredClone(object);
  expect(proposeRoof(object.faces)).toBeNull();
  expect(verifyRoofCut(object, proof)).toEqual(fixed);
  expect(verifyRoofCut(object, proof)).toEqual(fixed);
  expect(object).toEqual(copy);
  const step = { ...object, faces: [...wedge, face(low(a), low(c), q), face(low(c), low(b), q)] };
  const proposal = proposeRoof(step.faces);
  expect(proposal).not.toBeNull();
  const expected = { ...step, faces: proposal };
  expect(verifyRoofCut(step, { input: input(step), output: output(expected) })).toEqual(expected);
});

it('nepřijme změnu vstupu, výstupu, dlaždice světa ani chybějící vazbu', () => {
  expect(() => verifyRoofCut(object, { ...proof, before: output(fixed) })).toThrow(/původní IPR3/);
  expect(() => verifyRoofCut(fixed, proof)).toThrow(/vstup/);
  expect(() => verifyRoofCut(object, { ...proof, output: output(object) })).toThrow(/výstup/);
  const others = [object];
  expect(verifiedRoofCuts('t_-4_0.bin', [], others, '')).toBe(others);
  expect(() => verifiedRoofCuts('t_-3_0.bin', [], others, '')).toThrow(/obrysy/);
  expect(() => verifiedRoofCuts('t_-3_0.bin', [], others, sha(world))).toThrow(/vazba/);
});

it('ani nový otisk nestačí pro otevřený či dvojí styk, výškový zlom nebo překryv ve zdroji', () => {
  const attempt = faces => verifyRoofCut({ ...object, faces }, { ...proof, input: input({ faces }) });
  expect(() => attempt([...wedge, adjacent[0]])).toThrow(/protějšek/);
  expect(() => attempt([...object.faces, adjacent[0]])).toThrow(/protějšek/);
  expect(() => attempt([face(b, [c[0], 7, c[2]], a), wedge[1], ...adjacent])).toThrow(/hrana|zlom/);
  expect(() => attempt([...object.faces, face([-1202, 8, 3], [-1202.1, 8, 3], [-1202, 8, 2.9])])).toThrow(/zdroj/);
});

const read = file => readFileSync('public/data/' + file);
const world = unpackWorldSync(read('world/t_-3_0.bin'));
const terrain = decodeTerrain(read('terrain.bin'));
const buildings = decodeTile(world).buildings;
const tile = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-3_0.bin')).buffer, -3, 0);
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const vertices = faces => new Set(faces.flatMap(f => f.points.map(p => p.join(','))));
const peak = surface => Math.max(...surface.flat().map(p => p[1]));

// Indexy po dekódování (ne indexy SHP). Obnovit původní úhlopříčku pro
// srovnání se stavem před řezem, bez závislosti testu na surovém archivu.
it.each([
  [4015, 4440722, 37, 39, .09],
  [4016, 29169285, 1, 3, .17],
  [4017, 30790257, 6, 7, .27],
])('Tržiště, slot %i: stejný okap a hřeben, obrys i dvory v obou LOD', (slot, id, i, j, overlap) => {
  const after = tile.get(slot), skin = after.filter(f => f.kind === 1);
  const [a, d, c] = skin[i].points, b = skin[j].points[2];
  expect(skin[j].points).toEqual([c, d, b]);
  const before = after.map(f => f === skin[i] ? face(b, c, a) : f === skin[j] ? face(b, a, d) : f);
  expect(vertices(after)).toEqual(vertices(before));
  const project = faces => coverage(faces.filter(f => f.kind === 1).map(f => f.points));
  expect(project(before).overlap).toBeCloseTo(overlap, 8);
  expect(project(after).overlap).toBeLessThan(1e-8);
  const rec = buildings.find(b => b.id === id);
  const base = Math.min(...points(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
  const old = fitIprRoof(rec, before, base), roof = fitIprRoof(rec, after, base);
  expect(roof.eave).toBe(old.eave);
  expect(roof.details).toEqual(old.details);
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(p => [...points(p), [p[0], p[1]]])];
  for (const lod of ['near', 'far']) {
    expect(peak(roof[lod])).toBeCloseTo(peak(old[lod]), 9);
    expect(coverage(old[lod], footprint).overlap).toBeGreaterThanOrEqual(.01);
    const { gap, outside, overlap } = coverage(roof[lod], footprint);
    expect(gap + outside + overlap).toBeLessThan(.01);
  }
});
