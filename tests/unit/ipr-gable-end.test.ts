import { describe, expect, it } from 'vitest';
import type { IprFace, RoofPoint } from '../../src/data/ipr3d';
import { fitIprRoof } from '../../src/world/iprRoof';
// @ts-expect-error Offline nástroj nemá deklaraci pro TypeScript.
import { proposeGableEnd } from '../../tools/ipr-3d/gable-end.mjs';

// Severní obvod má poslední půlmilimetr bez napojení. Výšky se liší,
// aby záměna krajů či dosazení vodorovné výplně nemohly projít.
function fixture(reverse = false, offset = 0, width = 1 / 2048) {
  const corner = [offset + 8, 12, 0], cut = [offset + 8 - width, 11, 0];
  const points = [[offset, 10, 0], corner, [offset + 8, 10, 6], [offset, 10, 6]];
  const near = [[corner, cut, points[2]], [cut, points[0], points[2]], [points[0], points[3], points[2]]];
  const joins = points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    const nx = [0, 1, 0, -1][i], nz = [-1, 0, 1, 0][i];
    return { a, b: i ? b : cut, nx, nz };
  });
  if (reverse) {
    points.reverse();
    joins.reverse();
    for (const j of joins) [j.a, j.b] = [j.b, j.a];
  }
  const rec = { p: Float32Array.from(points.flatMap(([x, , z]) => [x, z])) };
  const roof = { eave: 9, joins, near, farJoins: structuredClone(joins), far: structuredClone(near),
    risers: [] as typeof joins, farRisers: [] as typeof joins, details: [] as typeof near };
  return { rec, roof, cut, corner };
}

describe('Důkaz konce štítu v hotové triangulaci', () => {
  it.each([false, true])('zachová oba konce a líc ven (obrácený obrys: %s)', reverse => {
    const { rec, roof, cut, corner } = fixture(reverse);
    const original = structuredClone(roof);
    const end = proposeGableEnd(rec, roof);
    expect(roof).toEqual(original);
    for (const j of [end.near, end.far]) {
      expect([j.a, j.b]).toEqual(reverse ? [corner, cut] : [cut, corner]);
      expect([Math.abs(j.nx), j.nz]).toEqual([0, -1]);
    }
    roof.joins.push(end.near);
    roof.farJoins.push(end.far);
    expect(proposeGableEnd(rec, roof)).toBeNull();
  });

  it.each([[0, 0], [2048, 1 / 16384], [0, .002]])('odmítne nulový, slitý či dlouhý interval %s/%s', (x, length) => {
    const { rec, roof } = fixture(false, x, length);
    expect(proposeGableEnd(rec, roof)).toBeNull();
  });

  it('prověří skutečný ořez a obě triangulace bez posunu okapu', () => {
    const rec = { id: 1, h: 12, p: Float32Array.of(0, 0, 8, 0, 8, 50, 0, 50) };
    const a: RoofPoint = [0, 11, 0], b: RoofPoint = [8, 12, 0], cut: RoofPoint = [8 - 1 / 2048, 11, 0];
    const c: RoofPoint = [8, 9, 50], d: RoofPoint = [0, 9, 50];
    const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });
    const roof = fitIprRoof(rec, [face(b, cut, c), face(cut, a, c), face(a, d, c)], 0)!;
    const before = structuredClone(roof);
    const end = proposeGableEnd(rec, roof);
    expect(roof).toEqual(before);
    expect(roof.eave).toBe(9);
    for (const j of [end.near, end.far]) expect([j.a, j.b]).toEqual([cut, b]);
  });

  const cases: [string, (input: ReturnType<typeof fixture>) => void][] = [
    ['konec uvnitř hrany', ({ rec }) => { rec.p[2]++; }],
    ['bez doložené krytiny', ({ roof }) => { roof.near.shift(); }],
    ['chybějící důkaz jen v LOD1', ({ roof }) => { roof.far.shift(); }],
    ['dvojí krytina', ({ roof }) => { roof.near.push(roof.near[0]); }],
    ['druhý souběžný interval v mezích onEdge', ({ roof, cut }) => {
      roof.near.push([[cut[0], 11, .00005], [8, 11, .00005], [8, 10, 4]]);
    }],
    ['více mezer po obvodu', ({ roof }) => { roof.joins.splice(2, 1); }],
    ['styk vnitřního obrysu bez samostatného důkazu', ({ rec }) => {
      Object.assign(rec, { holes: [Float32Array.of(1, 1, 2, 1, 2, 2)] });
    }],
    ['vnitřní T-spoj', ({ roof, cut }) => {
      roof.far.push([[8 - 1 / 4096, 12, 0], [9, 12, 2], [cut[0], 12, 2]]);
    }],
    ['překrývající deska bez společného vrcholu', ({ roof }) => {
      roof.near.push([[7, 11, -1], [8, 12, 2], [9, 11, -1]]);
    }],
    ['nulová plocha po Float32', ({ roof }) => { roof.eave = 11 - 1e-8; }],
    ['dolní konec pod okapem', ({ roof }) => { roof.eave = 11.5; }],
    ['opačné vinutí', ({ roof }) => { roof.near[0].reverse(); }],
    ['převrácená normála', ({ roof }) => { roof.joins[0].nz = 1; }],
    ['deska na vnější straně', ({ roof }) => { roof.near[0][2] = [8, 11, -3]; roof.near[0].reverse(); }],
    ['neplatný okap', ({ roof }) => { roof.eave = -Infinity; }],
    ['nečíselná výška', ({ cut }) => { cut[1] = NaN; }],
    ['výškový schod v rohu', ({ roof }) => { roof.near.push([[8, 14, 0], [9, 14, 1], [10, 14, 1]]); }],
    ['skutečný stupeň v LOD1', ({ roof, cut, corner }) => {
      roof.farRisers.push({ a: cut, b: corner, nx: 0, nz: -1 });
    }],
    ['jiná výška v LOD1', ({ roof }) => { roof.far[0][1][1]++; roof.farJoins[0].b[1]++; }],
    ['překrytí již existujícím detailem', ({ roof, corner, cut }) => {
      roof.details.push([corner, cut, [8, 10, 0]]);
    }],
  ];
  it.each(cases)('bez návrhu: %s', (_, change) => {
    const input = fixture();
    change(input);
    expect(proposeGableEnd(input.rec, input.roof)).toBeNull();
  });
});
