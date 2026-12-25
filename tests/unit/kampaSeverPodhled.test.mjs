import { expect, it } from 'vitest';
import { bankAt, bankMargin, ends, frame, inspect, reject, sweep } from '../../tools/ipr-3d/kampa-sever-podhled.mjs';

const hull = { fore: 5, aft: 4.46, halfWidth: 1.5 };
const straight = { offset: 0, slope: 0 };
const strip = sweep(ends(0, straight, 1), hull);
const domain = [[-3, -3], [3, -3], [3, 3], [-3, 3]];
const banks = [[[-3, -3], [-3, 3]], [[3, -3], [3, 3]]];
function roof(h) {
  const [a, b, c, d] = domain.map(([s, n]) => [s, h(s, n), n]);
  return [[a, b, c], [c, d, a]];
}
const high = roof(() => 4);
const test = (band, mesh) => inspect(band, domain, mesh, 0, 3.03, true);

it('pravá normála osy v souřadnicích hry a zpětný převod', () => {
  const { local, world } = frame({ x: -936, z: 43, ux: -0.6, uz: -0.8, length: 10 });
  expect(world([0, 5])).toEqual([-932, 40]);
  for (const v of local(world([5, 5]))) expect(v).toBeCloseTo(5, 12);
});

it('příď a motor přesahují dráhu středu a při obrácení si vymění konce', () => {
  const extent = band => band.map(p => p[1]).sort((a, b) => a - b);
  const reverse = sweep(ends(0, straight, -1), hull);
  expect(extent(strip)[0]).toBeCloseTo(-13.01);
  expect(extent(strip)[3]).toBeCloseTo(13.55);
  expect(extent(reverse)[0]).toBeCloseTo(-13.55);
  expect(extent(reverse)[3]).toBeCloseTo(13.01);
  expect(() => sweep([[0, 0], [0, 0]], hull)).toThrow();
});

it('šikmý průjezd otáčí i šířku, délku a oba boky', () => {
  const band = sweep([[0, 0], [3, 4]], hull);
  expect(band[2][0]).toBeCloseTo(4.8);
  expect(band[2][1]).toBeCloseTo(8.9);
  expect(band[1][0]).toBeCloseTo(7.2);
  expect(band[1][1]).toBeCloseTo(7.1);
  expect(bankMargin(banks, 0, { offset: 0, slope: 0.5 }, 1.8)).toBeLessThan(0);
});

it('platný umělý podhled, ale nikoli nedoložené uzavření téhož tvaru', () => {
  const ok = test(strip, high);
  expect(ok.area).toBeCloseTo(18);
  expect(reject(ok, 1, 0)).toEqual([]);
  expect(inspect(strip, domain, high, 0, 3.03, false).reasons).toContain('nedoložený podhled');
});

it('mimo pás ani na pouhém dotyku není změřená výška', () => {
  for (const offset of [7, 4.5]) {
    const shifted = sweep(ends(0, { offset, slope: 0 }, 1), hull);
    expect(test(shifted, high)).toMatchObject({ critical: null, reasons: ['mimo pás'] });
  }
  expect(() => bankAt(banks[0], 3.001)).toThrow();
});

it('na hraně kolizního kruhu odmítne i průjezd s volným trupem', () => {
  const course = { offset: 1.2, slope: 0 };
  const side = bankMargin(banks, 0, course, 1.8);
  expect(side).toBe(0);
  expect(bankMargin(banks, 0, course, hull.halfWidth)).toBeGreaterThan(0);
  expect(reject(test(strip, high), side, 0)).toContain('dotyk nebo překročení břehu');
  expect(reject(test(strip, high), 1, 0.01)).toContain('mimo souvislou vodu');
});

it('střed by prošel, bok se pod svažitý líc nevejde', () => {
  const sloping = roof(s => 3.2 - s * 0.2);
  const narrow = sweep(ends(0, straight, 1), { ...hull, halfWidth: 0.01 });
  expect(test(narrow, sloping).reasons).toEqual([]);
  const result = test(strip, sloping);
  expect(result.critical.s).toBeCloseTo(1.5);
  expect(result.critical.gap).toBeCloseTo(2.9);
  expect(result.reasons).toContain('nedostatečná výška');
});

it('i nízký výstupek mezi paprsky a přesný dotyk jsou závada', () => {
  const tip = [[0.02, 3, 0.12], [0.03, 3, 0.15], [0.04, 3, 0.12]];
  expect(test(strip, [...high, tip]).critical.gap).toBeCloseTo(3);
  expect(test(strip, roof(() => 3.03)).reasons).toContain('nedostatečná výška');
});

it('mezera v pokrytí se neztratí ani zdvojením druhého trojúhelníku', () => {
  const partial = test(strip, [high[0], high[0]]);
  expect(partial.unknown).toBeCloseTo(9);
  expect(partial.reasons).toContain('neúplné pokrytí');
  expect(test(strip, []).unknown).toBeCloseTo(18);
});

it('Bpv a výška nad hladinou se liší i v nenulovém říčním úseku', () => {
  const result = inspect(strip, domain, roof(() => 188.36), 185.1 + 0.3, 3.03, true);
  expect(result.critical.margin).toBeCloseTo(-0.07);
  expect(() => inspect(strip, domain, high, NaN, 3.03, true)).toThrow();
  expect(() => test(strip, [[[0, 0, 0], [0, 1, 0], [0, 1, 1]]])).toThrow();
});
