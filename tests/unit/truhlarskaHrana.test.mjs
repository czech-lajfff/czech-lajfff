import { describe, expect, it } from 'vitest';
import { applyPlan, chainPlan, points } from '../../tools/ipr-3d/truhlarska-hrana.mjs';
import { collectIprLodNeighbours, restoreIprLodSeams } from '../../src/world/iprLodSeams';

const rec = (id, ...p) => ({ id, p: Float32Array.from(p) });
const a = rec(7, 0, 0, 4, 0, 5, 4, 4, 8, 0, 8);
const b = rec(9, 4, 0, 9, 0, 10, 5, 9, 10, 3.75, 10, 4, 8, 5, 4);
const short = rec(7, 0, 0, 4, 0, 4, 8, 0, 8);
const long = rec(9, 4, 0, 9, 0, 10, 5, 9, 10, 3.75, 10);
const plan = (full = [a, b], coarse = [short, long], active = [7]) => chainPlan(full, coarse, active);
const reverse = r => rec(r.id, ...points(r.p).reverse().flat());

describe('jedna delší tětiva plochého souseda', () => {
  it('vrátí zlom a konec společného řetězce i přes počátek kruhu', () => {
    const neighbours = collectIprLodNeighbours([a, b], [a]);
    expect(restoreIprLodSeams([short, long], neighbours, new Map([[7, a]])).size).toBe(0);
    expect(plan().after).toEqual([...b.p]);
    expect(plan([reverse(a), b], [reverse(short), reverse(long)]).after).toEqual([
      3.75, 10, 9, 10, 10, 5, 9, 0, 4, 0, 5, 4, 4, 8,
    ]);
    expect(plan().free).toEqual([
      [3.75, 10],
      [4, 8],
    ]);
  });

  it('rozpozná volný úsek i na druhém konci, nevybírá ale mezi dvěma opravami', () => {
    const mirror = r => rec(10, ...points(r.p).flatMap(([x, z]) => [4 - x, z]));
    const left = rec(7, 0, 0, 4, 0, 4, 8, 0, 8, -1, 4);
    const both = rec(7, 0, 0, 4, 0, 5, 4, 4, 8, 0, 8, -1, 4);
    expect(plan([left, mirror(b)], [short, mirror(long)]).after).toEqual([...mirror(b).p]);
    expect(plan([both, b, mirror(b)], [short, long, mirror(long)])).toBeNull();
    const twoFree = rec(9, ...long.p, 3.9, 9, 4, 8, 5, 4);
    expect(plan([a, twoFree])).toBeNull();
  });

  it('nemění zdroj, výšky ani jiné domy; náhrada nesmí přežít výpadek', () => {
    const list = [short, long].map(b => ({ b, base: 3 }));
    const roofs = new Map([[7, { iprRoof: {} }]]);
    const fixed = applyPlan(list, roofs, plan());
    expect(fixed[0]).toBe(list[0]);
    expect(fixed[1]).toEqual({ b, base: 3 });
    expect(fixed[1].b.p).not.toBe(b.p);
    expect([...long.p]).toEqual(plan().before);
    for (const empty of [undefined, new Map(), new Map([[7, {}]]), new Map([[8, { iprRoof: {} }]])])
      expect(applyPlan(list, empty, plan())).toBe(list);
    const changed = [{ b: reverse(long) }];
    expect(applyPlan(changed, roofs, plan())).toBe(changed);
    expect(plan(undefined, undefined, [])).toBeNull();
    expect(plan(undefined, undefined, [7, 9])).toBeNull();
  });

  it('nepropojí těsně posunutý, jednostranný ani už opravený obrys', () => {
    expect(plan([rec(7, 0, 0, 4, 0, 5.00001, 4, 4, 8, 0, 8), b])).toBeNull();
    expect(plan([rec(7, 0, 0, 4, 0, 5, 4, 3.9, 8, 0, 8), b])).toBeNull();
    expect(plan([rec(7, 7, 0, 4, 0, 5, 4, 4, 8, 7, 8), b], [rec(7, 7, 0, 4, 0, 4, 8, 7, 8), long])).toBeNull();
    expect(plan(undefined, [short, b])).toBeNull();
  });

  it('odmítne dvojí nárok včetně části volné hrany a kolize 32bitových klíčů', () => {
    for (const extra of [
      { ...a, id: 77 },
      { ...b, id: 9 + 2 ** 32 },
      rec(77, 3.875, 9, 3.75, 10, 2, 10),
      rec(77, 4, 0, 5, 4, 6, 1),
    ])
      expect(plan([a, b, extra])).toBeNull();
    for (const extra of [long, { ...long, id: 10 }, short]) expect(plan(undefined, [short, long, extra])).toBeNull();
  });

  it('neopravuje dvory, hradby, možný hřeben, cizí kotvy ani křížení', () => {
    expect(plan([a, { ...b, holes: [rec(0, 6, 1, 7, 1, 7, 2).p] }])).toBeNull();
    for (const q of [
      { ...long, t: 'city_wall' },
      rec(9, 4, 0, 9, 0, 9, 10, 3.75, 10),
      rec(9, 4, 0, 9, 0, 10, 6, 9, 10, 3.75, 10),
      rec(9, 4, 0, 9, 10, 10, 5, 9, 0, 3.75, 10),
      rec(9, 4, 0, 9, 0, 9, 0, 10, 5, 9, 10, 3.75, 10),
    ])
      expect(plan(undefined, [short, q])).toBeNull();
    // Plný obrys uhýbá zubu, v hrubém ten úhyb chybí.
    const narrow = rec(9, 4, 0, 4.5, 0, 6, 4, 4.5, 8, 6, 10, 3.75, 10, 4, 8, 5, 4);
    const reduced = rec(9, 4, 0, 4.5, 0, 4.5, 8, 6, 10, 3.75, 10);
    expect(plan([a, narrow], [short, reduced])).toBeNull();
  });
});
