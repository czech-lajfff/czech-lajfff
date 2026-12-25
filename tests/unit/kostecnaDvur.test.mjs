import { describe, expect, it } from 'vitest';
import { checkAnchor, compareEpochs, envelope, heightAt, pixel, sampleCell }
  from '../../tools/ipr-3d/kostecna-dvur.mjs';

// Umělý hřeben ve čtvrtině buňky; ani střed, ani žádný ze čtyř rohů není maximem.
function strip(a, b, low, high) {
  const p = [a, low, -2], q = [b, high, -2], r = [b, high, 2], s = [a, low, 2];
  return [[p, q, r], [p, r, s]];
}
const roof = [...strip(-2, .25, 201, 210), ...strip(.25, 2, 210, 203)];
const grid = Array.from({ length: 25 }, (_, i) => [(i % 5 - 2) / 5, (Math.floor(i / 5) - 2) / 5, 208]);

describe('Řez deskou, ne vzorek DSM', () => {
  it('zachová vrchol na průsečíku hřebene s hranou buňky', () => {
    expect(heightAt(roof, [0, 0])).toBe(209);
    expect(envelope(roof, [0, 0])).toMatchObject({ full: true, min: 207, max: 210 });
  });

  it('při posunu nezapočte vzdálený vrchol před rozšířením', () => {
    expect(envelope(roof, [-.5, 0]).max).toBe(209);
    expect(envelope(roof, [-.5, 0], .25).max).toBe(210);
  });

  it('nevyruší stejně velký překryv a díru, neextrapoluje mimo krytinu', () => {
    const half = strip(-1, 0, 208, 208);
    expect(envelope([...half, ...half], [0, 0])).toMatchObject({ full: false, gap: .5, overlap: .5 });
    expect(() => heightAt(half, [.1, 0])).toThrow(/deska/);
    expect(() => heightAt([...half, ...strip(-1, 0, 209, 209)], [-.2, 0])).toThrow(/deska/);
    expect(() => envelope([], [0, 0])).toThrow(/mimo/);
  });
});

describe('Vodorovné a výškové datum', () => {
  it('počítá řádky od severu a rozlišuje střed od dotazu i v záporných souřadnicích', () => {
    expect(pixel([[201, 202], [203, 204]], -2, -3, .5, [-1.5, -3.5]))
      .toEqual({ center: [-1.25, -3.75], height: 204 });
  });

  it('odmítne záměnu os, posun o půl pixelu a relativní y místo Bpv', () => {
    const expected = [-742860.5, -1042800.5, 208.739];
    const [e, n, h] = expected;
    checkAnchor([e, n, h + .0005], expected);
    for (const bad of [[n, e, h], [e - .5, n, h], [e, n, h - 185.1], [e, NaN, h]]) {
      expect(() => checkAnchor(bad, expected)).toThrow(/převodu/);
    }
  });

  it('nepokračuje za hranou rastru ani na NoData', () => {
    for (const v of [NaN, null, -9999, undefined]) {
      expect(() => pixel([[v]], 0, 0, 1, [0, 0])).toThrow(/pixelu/);
    }
    expect(() => pixel([[201]], 0, 0, 1, [1, 0])).toThrow(/pixelu/);
  });
});

describe('Bodové kampaně', () => {
  it('odhalí smíšenou buňku i s jediným vysokým bodem; maximum není typická výška', () => {
    expect(sampleCell(grid, [0, 0]).bands).toBeNull();
    const mixed = [[-.4, -.4, 211], ...grid.slice(1)];
    expect(sampleCell(mixed, [0, 0])).toMatchObject({ median: 208, max: 211, jump: 3,
      bands: [{ count: 24 }, { count: 1 }] });
  });

  it('nezamění díru za souseda, duplicitu, NoData ani posunutou síť', () => {
    for (const bad of [grid.slice(1), [grid[1], ...grid.slice(1)], [[-.4, -.4, -9999], ...grid.slice(1)],
      grid.map(([x, y, z]) => [x + .1, y, z])]) {
      expect(() => sampleCell(bad, [0, 0])).toThrow(/DMP OK/);
    }
  });

  it('měří proti desce v každém XY zvlášť, nikoli ve středu ani na nejvyšším sousedu', () => {
    const box = [-1, -1, 1, 1], laser = [[.05, .1, 209.2]];
    const ok = grid.map(([x, y]) => [x + .1, y + .1, x === 0 && y === 0 ? 210 : 208]);
    ok[13][2] = 213;
    const { pairs: [p] } = compareEpochs(laser, ok, roof, box);
    expect(p.oldDelta).toBeCloseTo(0);
    expect(p.newDelta).toBeCloseTo(.6);
    expect(p.change).toBeCloseTo(.8);
    expect(p.shiftedMin).toBeCloseTo(-1.2);
    expect(() => compareEpochs([], ok, roof, box)).toThrow(/vzorky/);
    expect(() => compareEpochs(laser, ok.filter((_, i) => i !== 12), roof, box)).toThrow(/protějšek/);
  });
});
