import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { mixedPanel, stablePanel, stableRoof } from '../../src/data/iprStable.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';
import { hasIprFill } from '../../src/world/iprWallMesh';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';

it('malý půdorys vyžaduje stabilní determinant a výšku v obou mřížkách', () => {
  const a = [-1500, 40, -100], b = [-1499.9, 40, -100], c = [-1500, 40.01, -99.95];
  expect(Math.abs(roofNormal([a, b, c])[1])).toBeLessThan(.02);
  expect(stablePanel([a, b, c])).toBe(true);
  expect(stablePanel([a, c, b])).toBe(false);
  expect(stablePanel([a, b, [-1500, 42, -100]])).toBe(false);
  expect(stablePanel([a, b, [-1500, 42, -99.95]])).toBe(false);
  // Na celočíselné mřížce dvě různé polohy, po Float32 jedna.
  expect(stablePanel([a, [-1499.99996, 40, -100], c])).toBe(false);
  // Všechny tři body zůstanou různé, ale chyba převáží determinant.
  expect(stablePanel([a, b, [-1499.95, 40, -99.999991]])).toBe(false);
});

const read = f => Uint8Array.from(readFileSync('public/data/' + f)).buffer;
const rounded = p => p.map(Math.fround);

it.each([
  [-2, 0, 4133, 30872480, 0, 0], [-2, 0, 4134, 36975860, 0, 0], [-5, 0, 4629, 34686709, 4, 0],
  [-3, 0, 4042, 29169107, 3, 3],
  [-3, -1, 3916, 77397, 0, 6], [0, 1, 1243, 31516049, 0, 11],
  [0, 0, 2532, 173673227, 2, 19], [0, 0, 2533, 927257805, 0, 32],
  [0, 0, 2531, 173673110, 1, 1], [1, 0, 1332, 30774546, 2, 0], [-3, 0, 4041, 29169152, 1, 10],
  [0, 0, 2530, 173673013, 0, 2], [-1, -1, 216, 27820691, 1, 14],
  [1, 0, 1331, 30751773, 1, 12], [-3, 0, 4040, 29169206, 1, 1],
  [-2, -1, 4385, 30872470, 1, 13],
  [-2, 0, 4132, 36975861, 1, 21],
  [-3, -1, 3915, 29112562, 1, 9],
  [-4, -1, 4543, 31616969, 5, 0], [-3, -1, 3912, 4440724, 2, 20],
  [0, 1, 1242, 88192, 3, 40],
  [-1, -1, 214, 27820478, 5, 8],
  [0, 0, 2528, 5117185, 0, 29], [0, 0, 2529, 173673094, 0, 12],
  [-3, -1, 3914, 73472, 1, 0], [-3, 0, 4039, 29169102, 0, 5],
  [1, -1, 2403, 179172296, 0, 17], [-1, -1, 215, 67242, 1, 0],
  [-3, -1, 3913, 74162, 8, 14], [-3, 0, 4038, 30325783, 5, 2],
])(
  'D121–133 %i/%i ověří krytinu, obě kóty stupňů a obrys i v přehledu',
  (tx, tz, slot, id, small, count) => {
    const file = 't_' + tx + '_' + tz + '.bin';
    const rec = decodeTile(read('world/' + file)).buildings.find(b => b.id === id);
    const faces = decodeIprTile(read('ipr-3d/' + file), tx, tz).get(slot);
    const plates = faces.filter(f => f.kind === 1).map(f => f.points);
    const tiny = plates.filter(t => Math.abs(roofNormal(t)[1]) < .02);
    expect(tiny).toHaveLength(small);
    expect(tiny.every(stablePanel)).toBe(true);
    expect(plates.every(stablePanel)).toBe(slot !== 2532 && slot !== 4042 && slot !== 1242 && slot !== 214 && slot !== 3915 && slot !== 216);
    expect(plates.every(mixedPanel)).toBe(true);
    expect(stableRoof(id, faces)).toBe(true);
    if (slot === 4134) expect(() => stableRoof(id + 1, faces)).toThrow();
    else expect(stableRoof(id + 1, faces)).toBe(false);
    const roof = fitIprRoof(rec, faces, 0);
    const shape = [rec.p, ...(rec.holes ?? [])].map(r =>
      Array.from({ length: r.length / 2 + 1 }, (_, i) => [r[2*i % r.length], r[(2*i+1) % r.length]]));
    for (const [mesh, risers, joins] of [[roof.near, roof.risers, roof.joins], [roof.far, roof.farRisers, roof.farJoins]]) {
      const gpu = mesh.map(t => t.map(rounded));
      const { gap, outside, overlap } = coverage(gpu, [shape]);
      expect(gap + outside).toBeLessThan(.002);
      expect(overlap).toBeLessThan(1e-8);
      expect(gpu.every(t => roofNormal(t)[1] > 0)).toBe(true);
      const edges = new Set(gpu.flatMap(t => t.map((a, i) => [a, t[(i+1) % 3]].join())));
      if ([4385, 4132, 3915, 2530, 216, 1331, 4040, 3916, 1243, 2531, 2532, 2533, 1332, 4041, 4042, 4133, 4134, 4629].includes(slot)) {
        for (const join of joins) {
          expect(edges.has([rounded(join.b), rounded(join.a)].join())).toBe(true);
          if (!hasIprFill(join, roof.eave)) {
            expect(rounded(join.a)[1]).toBe(Math.fround(roof.eave));
            expect(rounded(join.b)[1]).toBe(Math.fround(roof.eave));
          }
        }
      }
      expect(risers).toHaveLength(count);
      for (const { a, b, lowA, lowB } of risers) {
        expect(edges.has([rounded(a), rounded(b)].join())).toBe(true);
        expect(edges.has([rounded([b[0], lowB, b[2]]), rounded([a[0], lowA, a[2]])].join())).toBe(true);
        expect(Math.fround(a[1])).toBeGreaterThanOrEqual(Math.fround(lowA));
        expect(Math.fround(b[1])).toBeGreaterThanOrEqual(Math.fround(lowB));
      }
    }
    const changed = tiny[0] ?? plates[0];
    const altered = structuredClone(faces);
    const triangle = altered[faces.findIndex(f => f.points === changed)].points;
    triangle[0][1] += .001;
    expect(() => stableRoof(id, altered)).toThrow();
    for (const invalid of [altered, faces.filter(f => f.points !== changed), [...faces, faces[0]]]) {
      expect(fitIprRoof(rec, invalid, 0)).toBeNull();
    }
    expect(fitIprRoof({ ...rec, holes: rec.holes?.length ? [] : [rec.p] }, faces, 0)).toBeNull();
  });

it('D123 připouští strmou velkou desku jen se stabilní výškou i po kvantování', () => {
  const a = [0, 20, 0], b = [1, 20, 0], c = [0, 23, 1];
  expect(stablePanel([a, b, c])).toBe(false);
  expect(mixedPanel([a, b, c])).toBe(true);
  expect(mixedPanel([a, c, b])).toBe(false);
  expect(mixedPanel([a, b, [0, 20.03, .01]])).toBe(false);
  // Sklon 300, chyba polohy 4 µm znamená chybu výšky přes 1 mm.
  expect(mixedPanel([a, b, [0, 29, .030004]])).toBe(false);
  // Při přechodu pod práh na GPU už musí vyhovět i limitu sklonu.
  expect(mixedPanel([a, b, [0, 21, .02]])).toBe(false);
});

it('D124 nedovolí dvěma platným blokům ve stejné dlaždici vyměnit vlastníky', () => {
  const tile = decodeIprTile(read('ipr-3d/t_0_0.bin'), 0, 0);
  expect(() => stableRoof(5117185, tile.get(2529))).toThrow();
  expect(() => stableRoof(173673094, tile.get(2528))).toThrow();
});

it('Nerudova zachová dvůr a jediný styk na hraně 26 v obou úrovních', () => {
  const tile = 't_-3_-1.bin';
  const rec = decodeTile(readFileSync('public/data/world/' + tile)).buildings.find(b => b.id === 86058);
  const bytes = Uint8Array.from(readFileSync('public/data/ipr-3d/' + tile)).buffer;
  const faces = decodeIprTile(bytes, -3, -1).get(3918);
  const roof = fitIprRoof(rec, faces, 12.927058894427883);
  const footprint = [rec.p, ...rec.holes].map(ring => Array.from({ length: ring.length / 2 + 1 },
    (_, i) => [ring[2 * i % ring.length], ring[(2 * i + 1) % ring.length]]));
  expect(roof.seamWidth).toBeLessThan(2.281);
  for (const [surface, joins] of [[roof.near, roof.joins], [roof.far, roof.farJoins]]) {
    const { gap, outside, overlap } = coverage(surface, [footprint]);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
    const contact = p => Math.hypot(p[0] + 1356.92357, p[2] - 3.46872) < .0001;
    const incoming = joins.filter(j => contact(j.b));
    const outgoing = joins.filter(j => contact(j.a));
    expect(incoming).toHaveLength(1);
    expect(outgoing).toHaveLength(1);
    expect(incoming[0].b.map(Math.fround)).toEqual(outgoing[0].a.map(Math.fround));
  }
  expect(fitIprRoof(rec, faces.slice(1), 12.927058894427883)).toBeNull();
});
