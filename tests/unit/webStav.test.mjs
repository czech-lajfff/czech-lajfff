import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { cisla, nactiStav, overBudovy, overTokeny } from '../../web/stav.mjs';

const skutecna = () => nactiStav(fileURLToPath(new URL('../../web/data', import.meta.url)));

describe('stav projektu na webu', () => {
  it('čísla v repozitáři jsou úplná a součty sedí', () => {
    const { budovy, plochaProcent } = skutecna();
    expect(budovy.casti).toHaveLength(57);
    expect(plochaProcent).toBeGreaterThan(0);
  });

  it('chybějící soubor sestavení zastaví', () => expect(() => nactiStav('/neexistuje')).toThrow(/chybí/));

  it.each([
    ['součet částí', (d) => { d.casti[0].budovy++; }, /součet částí/],
    ['chybějící část', (d) => { d.casti.pop(); }, /57 různých/],
    ['část dvakrát', (d) => { d.casti[1].nazev = d.casti[0].nazev; }, /chybí Praha/],
    ['víc postavených než všech', (d) => { d.casti[0].postavene = d.casti[0].budovy + 1; }, /větší než celek/],
    ['číslo světa bez popisku', (d) => { d.svet[0].en = ''; }, /svet/],
  ])('budovy: %s', (_, pokaz, chyba) => {
    const d = structuredClone(skutecna().budovy);
    pokaz(d);
    expect(() => overBudovy(d)).toThrow(chyba);
  });

  it.each([
    ['součet dnů', (d) => { d.dny[0].tokeny++; }, /součet dny/],
    ['součet modelů', (d) => { d.modely[0].tokeny++; }, /součet modely/],
    ['model u jiného poskytovatele', (d) => { d.modely[0].poskytovatel = 'Nikdo'; }, /nedávají jeho součet/],
    ['mezera ve dnech', (d) => { d.dny[1].tokeny += d.dny[0].tokeny; d.dny.splice(0, 1); d.dny[0].den = '2020-01-01'; }, /po sobě/],
  ])('tokeny: %s', (_, pokaz, chyba) => {
    const d = structuredClone(skutecna().tokeny);
    pokaz(d);
    expect(() => overTokeny(d)).toThrow(chyba);
  });

  it('podíl se zaokrouhluje dolů a nepatrný není nula', () => {
    const { podil, velke } = cisla('en');
    expect([podil(9999, 10000), podil(1, 1), podil(1, 100000), podil(0, 5), podil(0, 0)]).toEqual(['99.9%', '100%', '<\u00a00.1%', '0%', '–']);
    expect([velke(60.34e9), velke(912e6), velke(4800)]).toEqual(['60.3\u00a0billion', '912\u00a0million', '4,800']);
    expect(cisla('cs').podil(1, 3)).toBe('33,3\u00a0%');
  });
});
