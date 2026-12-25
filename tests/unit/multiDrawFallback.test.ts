import { describe, expect, it } from 'vitest';
import { compactPlan, coversPlan, newPlan, planDrawCalls, PlanInput, planFallbackDraws } from '../../src/core/multiDrawFallback';

// geometrie: id instance = id geometrie, rezervy za sebou po 6 indexech (2 bajty na index)
const BPE = 2;
const geoStart = (id: number) => id * 6;
const geoEnd = (id: number) => id * 6 + 6;
const range = (geo: number, count = 6) => [geo * 6 * BPE, count] as const;

function plan(items: { start: number; count: number; id: number }[], same: ((a: number, b: number) => boolean) | null, sort = true) {
  return planFallbackDraws(items.length, items.map((i) => i.start), items.map((i) => i.count), items.map((i) => i.id), BPE,
    (id) => geoStart(id % 100), (id) => geoEnd(id % 100), same, sort);
}

describe('planFallbackDraws', () => {
  it('stejnou geometrii více instancí kreslí jako jednu instanční skupinu', () => {
    // instance 10, 11, 12 sdílejí geometrii 0 (rozsah 0), instance 13 má geometrii 2
    const [s0, c0] = range(0), [s2, c2] = range(2);
    const p = plan([{ start: s0, count: c0, id: 10 }, { start: s2, count: c2, id: 13 }, { start: s0, count: c0, id: 11 }, { start: s0, count: c0, id: 12 }], null);
    expect(p.count).toBe(4);
    expect([...p.instances.subarray(0, 4)]).toEqual([3, 0, 0, 1]);
    // indirect: hlava a členové za sebou (gl_DrawID + gl_InstanceID)
    expect([...p.ids.subarray(0, 3)]).toEqual([10, 11, 12]);
    expect(planDrawCalls(p)).toBe(2);
  });

  it('sousední geometrie se stejnou maticí sloučí do jednoho rozsahu', () => {
    const items = [0, 1, 2].map((g) => ({ start: range(g)[0], count: 4, id: g }));
    const p = plan(items, () => true);
    expect(p.count).toBe(1);
    // od začátku první po konec poslední (zbytek rezerv jsou degenerované trojúhelníky)
    expect(p.starts[0]).toBe(0);
    expect(p.counts[0]).toBe(2 * 6 + 4);
    expect(p.ids[0]).toBe(0);
  });

  it('neslučuje přes mezeru (skrytá nebo smazaná geometrie mezi) ani s jinou maticí', () => {
    const gap = plan([0, 2].map((g) => ({ start: range(g)[0], count: 6, id: g })), () => true);
    expect(planDrawCalls(gap)).toBe(2);
    const other = plan([0, 1].map((g) => ({ start: range(g)[0], count: 6, id: g })), (a, b) => a === b);
    expect(planDrawCalls(other)).toBe(2);
    const none = plan([0, 1].map((g) => ({ start: range(g)[0], count: 6, id: g })), null);
    expect(planDrawCalls(none)).toBe(2);
  });

  it('bez řazení (průhledný materiál) zachová pořadí a seskupí jen sousední položky', () => {
    const [s0, c0] = range(0), [s1, c1] = range(1);
    const items = [{ start: s0, count: c0, id: 10 }, { start: s1, count: c1, id: 11 }, { start: s0, count: c0, id: 12 }];
    const p = plan(items, null, false);
    expect([...p.ids.subarray(0, 3)]).toEqual([10, 11, 12]);
    expect(planDrawCalls(p)).toBe(3);
  });

  it('sloučený rozsah už nepřijme instance stejné geometrie', () => {
    const p = plan([{ start: range(0)[0], count: 6, id: 0 }, { start: range(1)[0], count: 6, id: 1 }, { start: range(1)[0], count: 6, id: 101 }], () => true);
    // 0+1 sloučené, instance 101 (geometrie 1) samostatně
    expect(p.count).toBe(2);
    expect(p.counts[0]).toBe(12);
    expect(p.instances[1]).toBe(1);
  });
});

describe('compactPlan: nesousední rozsahy jedním kreslením', () => {
  const index = Uint32Array.from({ length: 40 }, (_, i) => 100 + i);
  const plan = (rs: [number, number, number][]) => {
    const p = newPlan(rs.length);
    rs.forEach(([s, c, id], i) => { p.starts[i] = s * 4; p.counts[i] = c; p.ids[i] = id; p.instances[i] = 1; });
    p.count = rs.length;
    return p;
  };
  it('složí indexy rozsahů za sebou', () => {
    const r = compactPlan(plan([[0, 3, 0], [10, 6, 1], [30, 3, 2]]), index, 4, () => true)!;
    expect(r.count).toBe(12);
    expect([...r.data.subarray(0, 12)]).toEqual([100, 101, 102, 110, 111, 112, 113, 114, 115, 130, 131, 132]);
  });
  it('různé matice, instanční skupina nebo jediný rozsah = null', () => {
    expect(compactPlan(plan([[0, 3, 0], [10, 3, 1]]), index, 4, (a, b) => a === b)).toBeNull();
    expect(compactPlan(plan([[0, 3, 0]]), index, 4, () => true)).toBeNull();
    const p = plan([[0, 3, 0], [0, 3, 1]]); p.instances[0] = 2; p.instances[1] = 0;
    expect(compactPlan(p, index, 4, () => true)).toBeNull();
  });
  it('použije dost velký výstupní buffer, malý zvětší', () => {
    const out = new Uint32Array(64);
    expect(compactPlan(plan([[0, 3, 0], [10, 3, 1]]), index, 4, () => true, out)!.data).toBe(out);
    const big = compactPlan(plan([[0, 3, 0], [10, 3, 1]]), index, 4, () => true, new Uint32Array(2))!;
    expect(big.data.length).toBeGreaterThanOrEqual(6);
  });
});

describe('PlanInput', () => {
  it('hlásí změnu seznamu i verzí, jinak ne', () => {
    const p = new PlanInput(), ids = Uint32Array.of(1, 4, 6), starts = Int32Array.of(0, 12, 24), counts = Int32Array.of(6, 6, 6);
    expect(p.update(3, ids, starts, counts, 1, 1, 1, true)).toBe(true);
    expect(p.update(3, ids, starts, counts, 1, 1, 1, true)).toBe(false);
    expect(p.update(2, ids, starts, counts, 1, 1, 1, true)).toBe(true);
    expect(p.update(2, ids, starts, counts, 1, 1, 1, true)).toBe(false);
    ids[1] = 5;
    expect(p.update(2, ids, starts, counts, 1, 1, 1, true)).toBe(true);
    counts[0] = 3;
    expect(p.update(2, ids, starts, counts, 1, 1, 1, true)).toBe(true);
    for (const [m, c, x] of [[2, 1, 1], [2, 2, 1], [2, 2, 2]]) {
      expect(p.update(2, ids, starts, counts, m, c, x, true)).toBe(true);
      expect(p.update(2, ids, starts, counts, m, c, x, true)).toBe(false);
    }
    expect(p.update(2, ids, starts, counts, 2, 2, 2, false)).toBe(true);
  });
});

describe('coversPlan', () => {
  const items = (geos: number[]) => plan(geos.map((g) => ({ start: range(g)[0], count: 6, id: g })), null);
  const covers = (have: number[], need: number[], spare: number) => { const h = items(have); return coversPlan(h.starts, h.counts, h.count, items(need), BPE, spare); };
  it('složené indexy stačí, když rozsahy jen ubyly a zbytek není velký', () => {
    expect(covers([1, 3, 5, 7], [1, 3, 5, 7], 0)).toBe(true);
    expect(covers([1, 3, 5, 7], [1, 5, 7], 0.34)).toBe(true);
    expect(covers([1, 3, 5, 7], [1, 5, 7], 0.3)).toBe(false);
    expect(covers([1, 3, 5, 7], [1, 4, 7], 1)).toBe(false);
    expect(covers([1, 3], [1, 3, 9], 1)).toBe(false);
  });
  it('pozná rozsah uvnitř sloučeného', () => {
    const need = items([2]);
    expect(coversPlan([range(1)[0]], [18], 1, need, BPE, 3)).toBe(true);
    expect(coversPlan([range(1)[0]], [8], 1, need, BPE, 3)).toBe(false);
  });
});
