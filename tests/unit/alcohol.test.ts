import { it, expect } from 'vitest';
import { readAlcohol, drinkAlcohol, advanceAlcohol, impairment } from '../../src/player/alcohol';
const h = 3600000;
const beer = (body = 'man') => drinkAlcohol(readAlcohol(), 'item.beer', body, 0);
it('půllitr postupně dosáhne vrcholu a odezní mezi 2,5 a 3 hodinami', () => {
  const peak = advanceAlcohol(beer(), .75*h);
  expect(peak.level).toBeCloseTo(19.725 / 56 - .125 * .75);
  expect(advanceAlcohol(beer(), .5*h).level).toBeLessThan(peak.level);
  expect(advanceAlcohol(beer(), 2.5*h).level).toBeGreaterThan(0);
  expect(advanceAlcohol(beer(), 3*h).level).toBe(0);
  expect(advanceAlcohol(beer('woman'), .75*h).level).toBeGreaterThan(peak.level);
  expect(advanceAlcohol(beer('man-broad'), .75*h).level).toBeLessThan(peak.level);
});
it('návrat offline uprostřed vstřebávání více nápojů odpovídá průběžnému hraní', () => {
  const s = drinkAlcohol(beer(), 'item.wine', 'woman', h/4);
  const mid = readAlcohol(JSON.parse(JSON.stringify(advanceAlcohol(s, h/2))));
  expect(advanceAlcohol(mid, h).level).toBeCloseTo(advanceAlcohol(s, h).level, 10);
  expect(advanceAlcohol(mid, 0)).toEqual(mid);
  expect(drinkAlcohol(mid, 'item.nonAlcBeer', 'man', h)).toEqual(mid);
  expect(readAlcohol({ at: 1, level: NaN })).toEqual(readAlcohol());
});
it('tři piva působí silněji než jedno', () => {
  const three = drinkAlcohol(drinkAlcohol(beer(), 'item.beer', 'man', 0), 'item.beer', 'man', 0);
  expect(impairment(advanceAlcohol(three, .75*h).level)).toBeGreaterThan(impairment(advanceAlcohol(beer(), .75*h).level));
});
it.each([['item.beer10', 15.78], ['item.wine', 18.936], ['item.shot', 12.624]] as const)(
  '%s odpovídá dávce %s g etanolu', (key, grams) => {
    const s = drinkAlcohol(readAlcohol(), key, 'neznámé tělo', 100);
    expect(advanceAlcohol(s, 100 + .75*h).level).toBeCloseTo(grams / 56 - .125*.75);
  });
