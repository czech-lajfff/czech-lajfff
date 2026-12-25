import { describe, expect, it } from 'vitest';
import { advanceAlcohol, drinkAlcohol, drivingBanned, hangover, readAlcohol, soberAt, type Alcohol } from '../../src/player/alcohol';
import { collapses, DOZE_AFTER_SECONDS, energyCeiling, Exhaustion, fitForWork, refuseDrink, usableEnergy } from '../../src/player/condition';
import { advanceEnergy, readEnergy, resumeEnergy } from '../../src/player/energy';

const H = 3600000;
const T0 = 1000 * H;
const evening = (count: number, key = 'item.beer', gapH = .5): Alcohol => {
  let s = readAlcohol();
  for (let i = 0; i < count; i++) s = drinkAlcohol(s, key, 'man', T0 + i * gapH * H);
  return s;
};
const at = (s: Alcohol, hours: number) => advanceAlcohol(s, T0 + hours * H);

describe('zákaz řízení', () => {
  it('platí hned po napití, než se hladina projeví, a končí až po vystřízlivění', () => {
    const s = evening(1);
    expect(s.level).toBe(0);
    expect(drivingBanned(s)).toBe(true);
    expect(drivingBanned(at(s, 2))).toBe(true);
    expect(drivingBanned(at(s, 3))).toBe(false);
    expect(drivingBanned(readAlcohol())).toBe(false);
  });
  it('odhad vystřízlivění sedí s průběžným výpočtem', () => {
    const s = evening(4), end = soberAt(s);
    expect(advanceAlcohol(s, end - H / 10).level).toBeGreaterThan(0);
    expect(advanceAlcohol(s, end + 1).level).toBe(0);
  });
});

describe('kocovina', () => {
  it('po jednom pivu nepřijde, po těžkém večeru vrcholí kolem vystřízlivění a do dalšího večera zmizí', () => {
    expect(hangover(at(evening(1), 4))).toBe(0);
    const heavy = evening(6); // vrchol kolem 1,8 ‰
    expect(hangover(at(heavy, 2.5))).toBe(0); // poslední pivo se ještě vstřebává
    expect(hangover(at(heavy, 10))).toBeGreaterThan(hangover(at(heavy, 5)));
    const best = Math.max(...Array.from({ length: 48 }, (_, i) => hangover(at(heavy, i / 2 + 4))));
    expect(best).toBeGreaterThan(.4);
    expect(hangover(at(heavy, 30))).toBe(0);
    expect(at(heavy, 30)).toEqual({ at: T0 + 30 * H, level: 0, doses: [] });
  });
  it('návrat po noci dá stejný stav jako průběžné počítání, i přes uložení', () => {
    const s = evening(6);
    let step = s;
    for (let h = 2.6; h <= 14; h += .1) step = readAlcohol(JSON.parse(JSON.stringify(at(step, h))));
    const jump = at(s, 14);
    expect(at(step, 14).peak!).toBeCloseTo(jump.peak!, 1);
    expect(hangover(at(step, 14))).toBeCloseTo(hangover(jump), 1);
  });
  it('snižuje využitelnou energii, zásobu ne', () => {
    const s = at(evening(8, 'item.shot', .1), 16);
    expect(energyCeiling(s)).toBeLessThan(90);
    expect(energyCeiling(s)).toBeGreaterThanOrEqual(60);
    expect(usableEnergy(100, s)).toBe(energyCeiling(s));
    expect(usableEnergy(20, s)).toBe(20);
    expect(energyCeiling(readAlcohol())).toBe(100);
  });
  it('starší uložení bez vrcholu se načte beze změny a kocovinu nevymyslí', () => {
    const old = { at: T0, level: 1.2, doses: [] };
    expect(readAlcohol(old)).toEqual(old);
    expect(hangover(advanceAlcohol(readAlcohol(old), T0 + 9 * H))).toBe(0);
    expect(readAlcohol({ ...old, peak: 'x', drankAt: 5 })).toEqual(old);
  });
});

describe('práce, obsluha a kolaps', () => {
  it('do práce nesmí pod vlivem ani vyčerpaný', () => {
    expect(fitForWork({ level: 80 }, evening(1))).toBe('condition.workDrunk');
    expect(fitForWork({ level: 9 }, readAlcohol())).toBe('condition.workTired');
    expect(fitForWork({ level: 10 }, readAlcohol())).toBeNull();
  });
  it('zjevně opilému obsluha nenalije; kolaps přijde za jedno pití nejvýš jednou', () => {
    expect(refuseDrink(at(evening(3), 1.75))).toBe(false);
    const s = at(evening(13, 'item.shot', .02), 1);
    expect(refuseDrink(s)).toBe(true);
    expect(collapses(s)).toBe(true);
    const held = { ...s, detox: true };
    expect(collapses(held)).toBe(false);
    const again = drinkAlcohol(held, 'item.shot', 'man', s.at + H);
    expect(collapses(advanceAlcohol(readAlcohol(JSON.parse(JSON.stringify(again))), s.at + H * 1.1))).toBe(false);
    expect(drinkAlcohol(advanceAlcohol(held, s.at + 60 * H), 'item.beer', 'man', s.at + 60 * H).detox).toBeUndefined();
  });
});

describe('starší uložení bez času posledního nápoje', () => {
  it('na záchytku jede jednou a po vystřízlivění může znovu', () => {
    const old = readAlcohol({ at: T0, level: 3, doses: [] });
    expect(collapses(old)).toBe(true);
    let s: Alcohol = { ...old, detox: true };
    for (let i = 1; i <= 4; i++) {
      s = readAlcohol(JSON.parse(JSON.stringify(advanceAlcohol(s, T0 + i * H / 2))));
      expect(s.level).toBeGreaterThan(2.5);
      expect(collapses(s)).toBe(false);
    }
    expect(advanceAlcohol(s, T0 + 30 * H)).toEqual({ at: T0 + 30 * H, level: 0, doses: [] });
  });
});

describe('zdřímnutí a vyčerpání', () => {
  it('zdřímnutí obnovuje polovičním tempem do 75 % a odpočatého neunaví', () => {
    const s = { ...readEnergy(), level: 10, at: T0 };
    expect(advanceEnergy(s, T0 + 2 * H, 'nap')).toEqual({ level: 22.5, at: T0 + 2 * H, rest: 'awake' });
    expect(advanceEnergy(s, T0 + 40 * H, 'nap').level).toBe(75);
    expect(advanceEnergy({ ...s, level: 90 }, T0 + H, 'nap').level).toBe(90);
    // zavřená simulace při zdřímnutí pokračuje stejně
    expect(resumeEnergy(s, T0 + 2 * H).level).toBe(22.5);
  });
  it('nejdřív varuje, po minutě usne a znovu začne až po dalším bdění', () => {
    const e = new Exhaustion();
    expect(e.update(5, true, 1)).toBeNull();
    expect(e.update(0, false, 1)).toBeNull();
    expect(e.update(0, true, 1)).toBe('warn');
    expect(e.update(0, false, 100)).toBeNull();
    let slept = 0;
    for (let i = 1; i < DOZE_AFTER_SECONDS; i++) if (e.update(0, true, 1) === 'sleep') slept = i;
    expect(slept).toBe(DOZE_AFTER_SECONDS - 1);
    expect(e.update(0, true, 1)).toBe('warn');
  });
});
