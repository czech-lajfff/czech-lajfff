import { describe, expect, it } from 'vitest';
import { jointRidge } from '../../tools/ipr-3d/kostecna-ridge.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';

// Fiktivní sedlo. Hranice OSM x = 0, hranice desek x = 0,3.
// U každé dvojice vrcholů na společném švu je stejná výška.
function house(left, right, u, v) {
  const column = x => [[x,8,0], [x,12,5], [x,8,10]];
  const [a,b,c] = column(u), [d,e,f] = column(v);
  const original = [[a,b,d], [b,e,d], [b,c,e], [c,f,e]].map(points => ({ kind: 1, points }));
  return { rec: { p: [left,0, right,0, right,10, left,10], h: 8 }, base: 0,
    original, faces: structuredClone(original) };
}
const pair = () => [house(-8,0,-8,.3), house(0,8,.3,8)];
const solve = p => jointRidge(p, fitIprRoof);

describe('Ořez společného hřebene do dvou původních půdorysů', () => {
  it('převádí jen doložený pruh, nenatahuje výplň mezi nízkými konci', () => {
    const input = pair(), snapshot = structuredClone(input);
    const [a,b] = input.map(h => fitIprRoof(h.rec, h.faces, h.base));
    expect(b.seamWidth).toBeCloseTo(.3);
    const result = solve(input);
    expect(result.source.area).toBeCloseTo(3);
    expect(result.tile.donor).toBe(0);
    expect(result.roofs[0]).toEqual(a);
    expect(result.roofs[1].seamWidth).toBe(0);
    for (const layer of ['near','far']) {
      const wall = roof => roof[layer].flat().filter(([x]) => x === 0);
      expect(Math.max(...wall(b).map(p => p[1]))).toBe(8);
      for (const roof of result.roofs) expect(wall(roof)).toContainEqual([0,12,5]);
      expect(result.roofs[1][layer].flat().every(([x]) => x >= 0)).toBe(true);
    }
    expect(input).toEqual(snapshot);
  });

  it('nevyžaduje ID, pevné pořadí ani orientaci obrysů', () => {
    const p = pair().reverse();
    p[0].rec.p = [0,10, 8,10, 8,0, 0,0];
    expect(solve(p).tile.donor).toBe(1);
  });

  it.each([0,1])('nepůjčí desku při výpadku strany %i', i => {
    const p = pair();
    p[i].faces = undefined;
    expect(solve(p)).toBeNull();
    expect(solve([p[1-i]])).toBeNull();
  });

  it('nepovažuje shodu po kvantování za doklad návaznosti', () => {
    const p = pair();
    // Zdrojové švy se o 1 cm míjejí, dlaždice je totožná.
    p[1].original = house(0,8,.31,8).original;
    expect(solve(p)).toBeNull();
    p[1].original = pair()[1].original;
    for (const q of new Set(p[1].original.flatMap(f => f.points))) q[1] += .01;
    expect(solve(p)).toBeNull();
  });

  it('odmítá i jednostrannou ztrátu nebo dvojí pokrytí v IPR3', () => {
    const p = pair();
    p[0].faces.pop();
    expect(solve(p)).toBeNull();
    const q = pair();
    q[1].faces.push(q[1].faces[0]);
    expect(solve(q)).toBeNull();
  });

  it('při jiné hraně OSM ani při dvou stejně vysokých plochách nezasahuje', () => {
    const p = pair();
    p[0].rec.p[2] += .00001;
    expect(solve(p)).toBeNull();
    const q = pair();
    for (const h of q) for (const f of [...h.faces, ...h.original]) for (const a of f.points) a[1] = 12;
    expect(solve(q)).toBeNull();
  });

  it('stejná hrana bez pokračování sklonu svahu nestačí', () => {
    const p = pair();
    for (const data of [p[1].original, p[1].faces]) data[0].points[2][1] -= 1;
    expect(solve(p)).toBeNull();
  });

  it('nepoužije společné řešení jen pro jeden detail', () => {
    const broken = (...args) => {
      const r = fitIprRoof(...args);
      r.farJoins = [];
      return r;
    };
    expect(jointRidge(pair(), broken)).toBeNull();
  });
});
