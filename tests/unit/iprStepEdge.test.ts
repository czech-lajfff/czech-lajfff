import { expect, it } from 'vitest';
import type { RoofPoint } from '../../src/data/ipr3dCodec.mjs';
import { roofNormal, type IprRoof } from '../../src/world/iprRoof';
import { joinStepEdge } from '../../src/world/iprStepEdge';

type Triangle = IprRoof['near'][number];

// V B končí styk desek 9 a 12 m. Šikmý okraj nižší desky stoupá k A.
// Obě výplně sdílejí AC, okap AD má uprostřed výšku 11 m.
function sample(sign = 1, height = 10, gap = .02) {
  const a: RoofPoint = [0, height, 0], b: RoofPoint = [-gap * sign, 12, 1];
  const c: RoofPoint = [-.01 * sign, 12, 3], d: RoofPoint = [0, 12, 2];
  const face = (u: RoofPoint, v: RoofPoint, w: RoofPoint): Triangle => sign > 0 ? [u, v, w] : [u, w, v];
  const strip = [face(a, b, c), face(a, c, d)];
  const mesh = () => [
    ...strip,
    face([b[0], 9, 1], [...a], [-2 * sign, 9, 1]),
    face([...c], [...b], [-2 * sign, 12, 1]),
    face([...d], [...c], [sign, 12, 3]),
  ];
  const eave = { a, b: d, nx: sign, nz: 0 };
  const len = Math.hypot(gap, 1);
  const side = { a, b, lowA: height, lowB: 9, nx: -sign / len, nz: -gap / len };
  const roof: IprRoof = {
    near: mesh(), far: mesh(), details: [], eave: 9, seamWidth: gap,
    joins: [eave], farJoins: [{ ...eave, a: d, b: a }], risers: [side], farRisers: [side],
  };
  return { roof, run: () => joinStepEdge(roof, strip, side) };
}

it.each([1, -1])('vede stupeň na okap, líc míří od vyšší výplně k nižší (směr %i)', sign => {
  const { roof, run } = sample(sign);
  const area = (mesh: Triangle[]) => mesh.reduce((s, t) => s + roofNormal(t)[1] / 2, 0);
  const original = structuredClone(roof.near);
  run();
  for (const [mesh, joins, [step]] of [
    [roof.near, roof.joins, roof.risers], [roof.far, roof.farJoins, roof.farRisers],
  ] as const) {
    expect(mesh.slice(3)).toEqual(original.slice(2));
    expect(area(mesh)).toBeCloseTo(area(original), 12);
    expect(mesh.every(t => roofNormal(t)[1] > 0)).toBe(true);
    expect(step.a).toEqual([0, 11, 1]);
    expect([step.lowA, step.lowB, step.b[1]]).toEqual([11, 9, 12]);
    expect(step.nz).toBe(-1);
    expect(joins[0].b).toBe(step.a);
    expect(joins[1].a).toBe(step.a);
    expect(mesh[0]).toContainEqual([step.b[0], 9, 1]);
    expect(mesh[1]).toContain(step.b);
    expect(mesh[0]).toContain(step.a);
    expect(mesh[1]).toContain(step.a);
  }
});

it('nemění vodorovnou spodní hranu ani širokou výplň', () => {
  for (const { roof, run } of [sample(1, 9 + 1e-12), sample(1, 10, .1)]) {
    const before = structuredClone(roof);
    run();
    expect(roof).toEqual(before);
  }
});

it.each(['near', 'far'] as const)('při nejednoznačnosti v %s zachová obě sítě', key => {
  for (const change of [
    (m: Triangle[]) => m[2].reverse(),
    (m: Triangle[]) => { m[3][1][1] += .01; },
    (m: Triangle[]) => m.pop(),
    (m: Triangle[]) => m.push(m[3]),
    (m: Triangle[]) => m.push([[-.001, 8, .2], [-.001, 8, .4], [0, 8, .3]]),
  ]) {
    const { roof, run } = sample();
    change(roof[key]);
    const before = structuredClone(roof);
    run();
    expect(roof).toEqual(before);
  }
});
