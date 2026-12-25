import { expect, it } from 'vitest';
import { CHECK_CASES, judgeCheck, policePay, roadsideCheck } from './roadsideCheck';

it('semínko určuje řidiče, pokuta drží zákonné rozpětí a výsledky jsou různé', () => {
  const checks = Array.from({ length: 400 }, (_, i) => roadsideCheck(i));
  expect(roadsideCheck(12)).toEqual(checks[12]);
  expect(new Set(checks.map(c => c.kind.id)).size).toBe(CHECK_CASES.length);
  const clean = checks.filter(c => c.kind.id === 'clean').length / checks.length;
  expect(clean).toBeGreaterThan(0.3);
  expect(clean).toBeLessThan(0.6);
  for (const { kind, fine } of checks) {
    if (!kind.fine) expect(fine).toBe(0);
    else { expect(fine).toBeGreaterThanOrEqual(kind.fine[0]); expect(fine).toBeLessThanOrEqual(kind.fine[1]); }
  }
});

it('rozhodnutí musí odpovídat zjištění', () => {
  const of = (id: string) => CHECK_CASES.find(c => c.id === id)!;
  expect(judgeCheck(of('clean'), 'release')).toBe('right');
  expect(judgeCheck(of('clean'), 'fine')).toBe('noGrounds');
  expect(judgeCheck(of('phone'), 'warn')).toBe('mild');
  expect(judgeCheck(of('phone'), 'report')).toBe('noGrounds');
  expect(judgeCheck(of('lights'), 'warn')).toBe('right');
  expect(judgeCheck(of('alcohol'), 'fine')).toBe('notOnSpot');
  expect(judgeCheck(of('alcohol'), 'release')).toBe('mild');
  expect(judgeCheck(of('licence'), 'report')).toBe('right');
});

it('služební příjem se platí za čas, ne za pokuty, a má strop na jeden případ', () => {
  expect(policePay(600)).toBe(54);
  expect(policePay(1800)).toBe(162);
  expect(policePay(1e6)).toBe(162);
  expect(policePay(-1)).toBe(0);
  expect(policePay(Number.NaN)).toBe(0);
});
