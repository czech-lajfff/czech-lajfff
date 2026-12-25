import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { candidates, excluded } from '../../tools/ipr-3d/candidates/p1-sever-2.mjs';
import { activeSpan, axis, bindOutlines, clipStep, evidenceIssues, ring, surface, trialProfile } from '../../tools/ipr-3d/porici-profile.mjs';

const selection = [...candidates, ...excluded];
const tile = decodeTile(readFileSync(new URL('../../public/data/world/t_2_-1.bin', import.meta.url)));
const infos = tile.buildings.map(rec => ({ rec, base: 5 }));
const links = bindOutlines(infos, selection);

describe('Vazby diagnostiky Na Poříčí', () => {
  it('ověří i západního souseda s otvorem a přesahem z 2/−1', () => {
    const { rec } = links[2].info;
    const points = ring(rec.p);
    expect(points.some(([x]) => x < 1000)).toBe(true);
    expect(rec.holes).toHaveLength(1);
    expect([points[0], points.at(-1)]).toEqual(ring(links[1].info.rec.p).slice(2, 4));
  });

  it('nevezme první ze dvou dílů, jiný dům ani chybějící obrys', () => {
    const { info } = links[0];
    expect(() => bindOutlines([...infos, info], selection)).toThrow(/členění/);
    expect(() => bindOutlines(infos.filter(o => o !== info), selection)).toThrow(/Chybí/);
    expect(() => bindOutlines(infos, [{ ...selection[0], iprId: 77288 }, ...selection.slice(1)])).toThrow(/vazba/);
  });

  it('odmítne i stejný obrys v opačném směru či s jiným začátkem', () => {
    const { info } = links[1], points = ring(info.rec.p);
    const bind = p => bindOutlines(infos.map(b => b !== info ? b : {
      ...b, rec: { ...b.rec, p: Float32Array.from(p.flat()) },
    }), selection);
    expect(() => bind([...points].reverse())).toThrow(/směr/);
    expect(() => bind([...points.slice(1), points[0]])).toThrow(/obrys/);
  });

  it('odmítne novou výšku, portál, ztracený dvůr a neplatnou patu', () => {
    const { info } = links[2];
    for (const change of [{ passage: {} }, { arcades: [{}] }, { base: NaN },
    { rec: { ...info.rec, h: 17 } }, { rec: { ...info.rec, holes: [] } }]) {
      expect(() => bindOutlines(infos.map(b => b === info ? { ...b, ...change } : b), selection)).toThrow();
    }
  });

  it('nepřijme chybějící data, jinou revizi ani jinou hladinu terénu', () => {
    const face = { id: links[0].iprId, date: '200908' };
    expect(() => trialProfile(links[0], [], null, 185.1)).toThrow(/revize/);
    expect(() => trialProfile(links[0], [{ ...face, date: '201008' }], null, 185.1)).toThrow(/revize/);
    expect(() => trialProfile(links[0], [face], null, 185)).toThrow(/terénu/);
  });
});

describe('Lokální strop v Bpv', () => {
  const box = [[998, 0], [1002, 0], [1002, 2], [998, 2]];
  const hole = [[998.5, .5], [998.5, 1.5], [999, 1.5], [999, .5]];
  const left = [[998, 198, 0], [1000, 200, 0], [1000, 200, 2]];
  const right = [[1000, 208, 0], [1002, 210, 0], [1000, 208, 2]];
  const at = surface([box, hole], [left, [left[0], left[2], [998, 198, 2]], right, [right[2], right[1], [1002, 210, 2]]]);

  it('nerozlévá maximum přes stupeň na x = 1000', () => {
    expect(at(999.999, 1).top).toBeCloseTo(199.999, 7);
    expect(at(1000, 1).top).toBe(208);
    expect(at(1000.001, 1).top).toBeCloseTo(208.001, 7);
    expect(at(998, 1).top).toBe(198);
    expect(at(998.9, 1)).toBeNull();
    expect(at(997.999, 1)).toBeNull();
  });

  it('nepředstírá měření v mezeře', () => {
    const partial = surface([box], [right]);
    expect(partial(999.8, 1).gap).toBeCloseTo(.2);
    expect(() => partial(998, 1)).toThrow(/Nepodložená/);
    expect(() => at(NaN, 1)).toThrow();
    expect(() => surface([box], [])).toThrow();
    expect(() => surface([box], [[left[0], left[1], [998, NaN, 2]]])).toThrow();
  });

  it('nezamění strany na šikmé hraně', () => {
    const west = axis([1021.2, -310], [1010.1, -333.6]);
    const [x, z] = west.at(16.304, .8);
    expect(x).toBeGreaterThan(west.at(16.304)[0]);
    const [s, d] = west.project(x, z);
    expect(s).toBeCloseTo(16.304, 8);
    expect(d).toBeCloseTo(.8, 8);
  });
});

describe('Řezy stěnou', () => {
  const step = { a: [0, 208, 0], b: [4, 208, 0], lowA: 202, lowB: 202 };

  it('odřízne stupeň i přes dvůr a interpoluje obě kóty', () => {
    const outline = [[0,-1],[4,-1],[4,1],[0,1]];
    const court = [[1,-.5],[1,.5],[3,.5],[3,-.5]];
    const parts = clipStep({ ...step, b: [4,212,0], lowB: 206 }, [outline, court]);
    expect(parts).toHaveLength(2);
    expect(parts[0].b).toEqual([1,209,0]);
    expect(parts[1].lowA).toBe(205);
  });

  it('nezakládá stupeň na zemi, rozlišuje hlavu a paprsek', () => {
    expect(activeSpan(step, 200.19, false)).toBeNull();
    expect(activeSpan(step, 200.2, false)).not.toBeNull();
    expect(activeSpan(step, 201.99, true)).toBeNull();
    expect(activeSpan(step, 202, true)).not.toBeNull();
    expect(activeSpan(step, 207.8, false)).not.toBeNull();
    expect(activeSpan(step, 207.801, false)).toBeNull();
    expect(activeSpan(step, 208, true)).not.toBeNull();
    expect(activeSpan(step, 208.001, true)).toBeNull();
  });

  it('ořízne i šikmý spodek a vršek před testem poloměru', () => {
    const slope = { ...step, a: [0, 204, 0], lowB: 206 };
    expect(activeSpan(slope, 205, true)).toEqual({ ax: 1, az: 0, bx: 3, bz: 0 });
    expect(activeSpan(slope, 205, false).ax).toBeCloseTo(1.2);
    expect(() => activeSpan({ ...slope, lowA: 209 }, 205, true)).toThrow();
    expect(() => activeSpan({ ...slope, lowB: undefined }, 205, false)).toThrow();
  });
});

it('neschválí ani shodné povrchy místo zaměřeného okapu, odliší rozpor a chybějící podklad', () => {
  const stats = { k: 3, min: 198.9, median: 199, max: 199.1 };
  const sample = { name: 'žlab', reference: 199, laser: stats, stereo: stats };
  expect(evidenceIssues([sample])).toEqual([['žlab', 'chybí nezávislé zaměření konkrétní hrany']]);
  const issues = evidenceIssues([{ ...sample, reference: 198, laser: null }]);
  expect(issues).toContainEqual(['žlab', 'neúplné okolí']);
  expect(issues).toContainEqual(['žlab', 'OK', 'rozpor']);
  expect(() => evidenceIssues([])).toThrow();
  expect(() => evidenceIssues([{ ...sample, laser: { ...stats, min: NaN } }])).toThrow();
});
