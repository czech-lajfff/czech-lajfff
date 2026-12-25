import { expect, it } from 'vitest';
import type { RoofPoint } from '../../src/data/ipr3d';
import type { IprRoof } from '../../src/world/iprRoof';
import { joinStepFan } from '../../src/world/iprStepJoin';

type Mesh = IprRoof['near'];

// Tři patra: konec stupně 13/10 v A, hrana AB v 10, deska CD v 7.
// Pás mezi AB a CD se směrem k B zužuje. U F končí stupeň 14/13.
function fan(mirror = false, width = .04) {
  const point = (x: number, y: number, z: number): RoofPoint => [mirror ? -x : x, y, z];
  const a = point(0, 13, 0), b = point(10, 10, 0), c = point(9, 7, .01);
  const d = point(6, 7, .015), e = point(5, 10, width), f = point(-1, 14, 0);
  const strip: Mesh = [[a, c, b], [a, d, c], [a, e, d], [e, a, f],
    [b, c, point(10, 10, 1)], [d, e, point(5, 7, 1)]];
  const plates: Mesh = [
    [point(0, 10, 0), b, point(0, 11, -1)],
    [c, d, point(6, 7, 1)],
    [point(-1, 13, 0), a, point(-1, 13, -1)],
    [point(-2, 14, 0), f, point(-1, 14, -1)],
  ];
  if (mirror) for (const t of [...strip, ...plates]) t.reverse();
  const side = { a: b, b: a, lowA: 10, lowB: 10, nx: 0, nz: -1 };
  const estimate = { a: point(9, 9.9, .01), b: point(6, 9.9, .015), lowA: 7, lowB: 7, nx: 0, nz: 1 };
  const joins = [b, e].flatMap(p => [1, -1].map(nz => ({ a: p, b: [p[0], 10, nz] as RoofPoint, nx: 1, nz: 0 })));
  const roof: IprRoof = {
    near: [...plates, ...strip], far: [...structuredClone(plates), ...strip].reverse(), details: [],
    joins, farJoins: structuredClone(joins), eave: 7, seamWidth: width,
    risers: [side, estimate], farRisers: [side],
  };
  return { roof, strip, side, plates };
}

it.each([false, true])('napojí stupně na skutečné hrany obou sítí (zrcadlení: %s)', mirror => {
  const { roof, strip, side, plates } = fan(mirror);
  const before = structuredClone(plates);
  const plan = () => strip.map(t => t.map(([x, , z]) => [x, z]));
  const outline = plan();
  joinStepFan(roof, strip, side);
  expect(plates).toEqual(before);
  expect(plan()).toEqual(outline);
  expect(strip.slice(0, 3).flat().every(p => p[1] === 10)).toBe(true);
  for (const [mesh, steps] of [[roof.near, roof.risers], [roof.far, roof.farRisers]] as const) {
    expect(steps).toHaveLength(5);
    expect(steps).not.toContain(side);
    expect(steps.filter(s => s.lowA === 7 && s.lowB === 7)).toHaveLength(1);
    // Horní a dolní hranu stěny skutečně nese po jednom trojúhelníku
    // v opačných polorovinách. Kóty ověřujeme na obou koncích.
    for (const { a, b, lowA, lowB, nx, nz } of steps) {
      const match = (p: RoofPoint, q: RoofPoint) => p[0] === q[0] && p[2] === q[2];
      const neighbours = mesh.filter(t => t.some(p => match(p, a)) && t.some(p => match(p, b)));
      expect(neighbours).toHaveLength(2);
      const levels = neighbours.map(t => {
        const [x, , z] = t.find(p => !match(p, a) && !match(p, b))!;
        const dot = (x - a[0]) * nx + (z - a[2]) * nz;
        return [Math.sign(dot), t.find(p => match(p, a))![1], t.find(p => match(p, b))![1]];
      });
      expect(levels).toContainEqual([-1, a[1], b[1]]);
      expect(levels).toContainEqual([1, lowA, lowB]);
    }
  }
});

it.each(['výška', 'mezera', 'duplicita', 'detail', 'okap', 'částečný bok', 'široký pás'])(
  'odmítne celý zásah při nesouladu: %s', reason => {
    const { roof, strip, side, plates } = fan(false, reason === 'široký pás' ? .15 : .04);
    const [c, d] = plates[1];
    if (reason === 'výška') roof.far.at(-2)![0][1] += .01;
    if (reason === 'mezera') roof.far.pop();
    if (reason === 'duplicita') roof.near.push(plates[1]);
    if (reason === 'detail') roof.details.push([c, d, [6, 10, .015]]);
    if (reason === 'okap') roof.farJoins.pop();
    if (reason === 'částečný bok') roof.farRisers.push({ ...side, a: c, b: [7.5, 7, .0125] });
    const before = structuredClone(roof);
    joinStepFan(roof, strip, side);
    expect(roof).toEqual(before);
  });
