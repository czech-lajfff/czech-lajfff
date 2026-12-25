import { expect, it } from 'vitest';
import { correctCollapsedNormals, indexedFaces, measure } from '../../tools/ipr-3d/zitna-precision.mjs';

function mesh(triangles) {
  const position = Float32Array.from(triangles.flat(2));
  const index = Uint16Array.from(triangles.flat().keys());
  const normal = Float32Array.from(triangles.flatMap(t => t.flatMap(() => measure(t).normal)));
  return { position, index, normal };
}

// Rozdíl 20 µm v x u 512 m ve Float32 zmizí, ale rozdíl 10 µm v y zůstane.
const a = [512, 10.00001, 0], b = [512, 12, 8], c = [512.00002, 10, 0];
const strip = [a, b, c], d = [511, 10, 0];
const top = [b, a, d], bottom = [c, b, [516, 10, 0]], wall = [a, [512, 8, 0], d];
const patch = [strip, top, bottom, wall];

it('přepočte jen normály doloženého styku, i když svislá hrana pokračuje dolů', () => {
  const g = mesh(patch), copy = structuredClone(g);
  const { geometry, cases } = correctCollapsedNormals(g, [strip, top, bottom]);
  expect(g).toEqual(copy);
  expect(cases).toHaveLength(1);
  const [item] = cases;
  expect(item.result).toBe('oprava normály');
  expect(item.before.projected).toBeGreaterThan(0);
  expect(item.after.projected).toBe(0);
  expect(item.after.area).toBeGreaterThan(0);
  expect(item.edges.map(e => e[0].indices)).toEqual([[3, 4], [6, 7], [9, 10]]);
  copy.normal.set([1, 0, -0, 1, 0, -0, 1, 0, -0]);
  expect(geometry).toEqual(copy);
  expect(correctCollapsedNormals(geometry, [strip]).cases[0].result).toBe('již opraveno');
});

it('ponechá i menší nenulový průmět než u zaniklého klínu', () => {
  const tiny = [[512, 10, 0], [512, 11, .01], [512 + 2 ** -14, 10, 0]];
  const g = mesh([tiny]);
  const { projected } = measure(indexedFaces(g)[0].points);
  expect(projected).toBeGreaterThan(0);
  expect(projected).toBeLessThan(1e-6);
  expect(correctCollapsedNormals(g, [tiny])).toEqual({ geometry: g, cases: [] });
});

it('svislý uzávěr výplně #637 neměl průmět už před Float32', () => {
  // Datový podklad © IPR Praha, CC BY 4.0; odvození a otisk v IPR-ZITNA-PRESNOST.md.
  const side = [[592.2997874021715, 60, 1121.7020409391528], [591.8, 60, 1126.5], [591.8, 60.5, 1126.5]];
  const g = mesh([side]);
  expect(measure(side).projected).toBe(0);
  expect(measure(indexedFaces(g)[0].points).area).toBeCloseTo(1.205984, 6);
  expect(correctCollapsedNormals(g, [side])).toEqual({ geometry: g, cases: [] });
});

it.each([
  ['chybějící soused', [strip, top, wall]],
  ['jiná výška', [strip, top, [[512, 10.001, 0], b, bottom[2]], wall]],
  ['souhlasný směr', [strip, [a, b, d], bottom, wall]],
  ['dvojí překrytí', [...patch, bottom]],
  ['částečné překrytí', [...patch, [a, [512, 10.000005, 0], d]]],
])('odmítne nedoložený styk: %s', (_, triangles) => {
  const g = mesh(triangles);
  const result = correctCollapsedNormals(g, [strip]);
  expect(result.cases[0].result).toBe('nedoložený styk');
  expect(result.geometry).toEqual(g);
});

it('nezmění sdílený vrchol ani cizí normálu', () => {
  const g = mesh(patch);
  g.index[4] = 0;
  expect(correctCollapsedNormals(g, [strip]).cases[0].result).toBe('sdílený index');
  g.index[4] = 4;
  g.normal[0] = 1;
  expect(correctCollapsedNormals(g, [strip]).cases[0].result).toBe('jiné normály');
});

it('nezamění úplný zánik ani obrat se svislým stykem', () => {
  const lost = [[512, 10, 0], b, c];
  const flipped = [[512, 10, 0], [512.00004, 11, 1], [512.00009, 10, 2]];
  const g = mesh([lost, flipped]);
  const result = correctCollapsedNormals(g, [lost, flipped]);
  expect(result.cases.map(t => t.result)).toEqual(['zánik 3D', 'obrat']);
  expect(result.geometry).toEqual(g);
});

it('nespáruje duplicitní síť ani jiné pořadí indexů', () => {
  expect(() => correctCollapsedNormals(mesh([strip, strip]), [strip])).toThrow('jednoznačná vazba');
  const g = mesh([strip]);
  g.index.reverse();
  expect(() => correctCollapsedNormals(g, [strip])).toThrow('jednoznačná vazba');
});
