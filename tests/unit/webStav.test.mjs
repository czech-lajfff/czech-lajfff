import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { cisla, nactiStav, overBudovy, overPamet, overTokeny, stav } from '../../web/stav.mjs';
import { zakazaneSlovo } from '../../web/sablona.mjs';
import cs from '../../web/texty/cs.mjs';
import en from '../../web/texty/en.mjs';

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

  // Ukázková čísla jen pro test; do vydání patří naměřená v web/data/stav-pamet.json.
  const pamet = { platiK: '2026-12-28', puvodni: { sha: 'aaaaaaa', datum: '2026-12-20', ramMB: 2000, vramMB: 1000 }, dnes: { sha: 'bbbbbbb', datum: '2026-12-28', ramMB: 1500, vramMB: 1100 } };
  const stranky = (p) => {
    const nastaveni = JSON.parse(readFileSync(new URL('../../web/nastaveni.json', import.meta.url), 'utf8')), ven = {};
    stav({ data: { ...skutecna(), pamet: p }, s: nastaveni, texty: { cs, en }, verze: (f) => f, zapis: (url, html, j) => { ven[j] = html; } });
    return ven;
  };

  it('paměť v Ultra: úspora i nárůst se spočítají a ukážou pravdivě', () => {
    const { cs: c, en: e } = stranky(overPamet(pamet)), text = (h) => h.replace(/\u00a0/g, ' ');
    for (const x of ['Paměť v Ultra', '<b>400 MB</b> paměti ubráno dohromady', 'to je 13,3 %', '−25,0 %', 'ubráno 500 MB', '+10,0 %', 'přibylo 100 MB', '20. prosince 2026']) expect(text(c)).toContain(x);
    for (const x of ['Memory in Ultra', '<b>400 MB</b> less memory altogether', '500 MB less', '100 MB more', '13.3%']) expect(text(e)).toContain(x);
    const horsi = stranky({ ...pamet, dnes: { ...pamet.dnes, ramMB: 2400 } });
    expect(text(horsi.cs)).toContain('<b>500 MB</b> paměti dohromady přibylo');
    expect([zakazaneSlovo(c), zakazaneSlovo(e)]).toEqual([null, null]);
  });

  it('bez měření se oddíl o paměti nezobrazí', () => expect(stranky(null).cs).not.toContain('Paměť v Ultra'));

  it.each([
    ['chybí sha', (d) => { delete d.dnes.sha; }, /sha/],
    ['nulová paměť', (d) => { d.puvodni.vramMB = 0; }, /kladné/],
    ['data pozpátku', (d) => { d.dnes.datum = '2026-12-19'; }, /po sobě/],
  ])('paměť: %s', (_, pokaz, chyba) => {
    const d = structuredClone(pamet);
    pokaz(d);
    expect(() => overPamet(d)).toThrow(chyba);
  });

  it('podíl se zaokrouhluje dolů a nepatrný není nula', () => {
    const { podil, velke } = cisla('en');
    expect([podil(9999, 10000), podil(1, 1), podil(1, 100000), podil(0, 5), podil(0, 0)]).toEqual(['99.9%', '100%', '<\u00a00.1%', '0%', '–']);
    expect([velke(60.34e9), velke(912e6), velke(4800)]).toEqual(['60.3\u00a0billion', '912\u00a0million', '4,800']);
    expect(cisla('cs').podil(1, 3)).toBe('33,3\u00a0%');
  });
});
